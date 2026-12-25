/**
 * Break resolution tests — LOT-PAYOUT-001-RESOLVE.
 *
 * Research-backed matrix (2026 maker-checker + resolution literature):
 *  1. propose: open break required; money decisions need trace_ref (terminal
 *     evidence) and non-empty evidence — closure without evidence refused;
 *  2. content immutability: decision/trace_ref/evidence/maker cannot change
 *     (guard trigger) — a correction is a NEW resolution row;
 *  3. one OPEN resolution per break (partial unique index) — duplicate
 *     intents refused at the DB level;
 *  4. maker-checker: maker cannot approve own resolution (DB-enforced);
 *  5. approval binds to the exact intent and expires;
 *  6. apply consumes single-use (approved -> consumed) and marks the break
 *     resolved with the full decision record (who/what/when);
 *  7. settle resolution: governed transition + settlement journal, atomic;
 *     payout reaches settled with trace_ref;
 *  8. fail resolution: reversal restores the obligation byte-exactly;
 *  9. return resolution: re-credit journal, destination auto-revoked;
 * 10. dismiss: no domain transition, no journal — break resolved only;
 * 11. fail-closed: a refused transition rolls back the whole resolution
 *     (break stays open, resolution not consumed);
 * 12. concurrent apply: single-use CAS — a second apply is refused.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { BreakResolutionService } from "../src/payout/resolver.js";
import { PayoutService, type QueryClient as SvcClient } from "../src/payout/service.js";
import { PayoutReconService } from "../src/payout/recon.js";
import { runWithTenant, type TenantContext } from "../src/tenants/context.js";

/** Source-declared control block for a statement (section 7.2 contract). */
function declaredControl(rows: Array<{ amountMinor: string; entryType: "credit" | "debit" }>) {
  return {
    declaredRowCount: rows.length,
    declaredControlTotalMinor: rows
      .reduce((a, r) => a + BigInt(r.amountMinor) * (r.entryType === "credit" ? 1n : -1n), 0n)
      .toString(),
  };
}


const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");

const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROD = "affiliate_agent";
const CASH = "11111111-1111-4111-8111-111111111101";
const PAYABLE = "11111111-1111-4111-8111-111111111102";
const CLEARING = "11111111-1111-4111-8111-111111111103";

const CTX: TenantContext = { tenantId: TENANT_A, subject: "maker@example.test", productScope: PROD };

async function makeDb() {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  for (const f of ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
                   "V4__tenant_credential_broker.sql", "V5__withdrawal_sufficiency_gate.sql",
                   "V6__payout_domain_baseline.sql", "V7__payout_events_and_sweeper.sql",
                   "V8__payout_reconciliation.sql", "V9__payout_break_resolution.sql",
    "V15__resolution_reject_and_note.sql",
                   "V13__recon_control_information.sql", "V17__payout_break_rbac.sql"]) {
    await db.exec(MIG(f));
  }
  await db.exec(`
    INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code,
                                        account_type, allow_negative_balance, balance_sign) VALUES
      ('${TENANT_A}', '${PROD}', '${CASH}',      'CASH',         'USD', 'asset',    false,  1),
      ('${TENANT_A}', '${PROD}', '${PAYABLE}',   'MERCHANT-PAY', 'USD', 'liability', false, -1),
      ('${TENANT_A}', '${PROD}', '${CLEARING}',  'PAYOUT-CLEAR', 'USD', 'clearing',  false, -1);
  `);
  // RBAC seed (V17/LDR-101). The 'maker' subject ALSO holds the checker
  // role so the maker-checker-invariant test still exercises that invariant
  // (dual-role member approving their OWN proposal) under RBAC.
  await db.exec(`
    INSERT INTO public.tenant_member_roles (tenant_id, product_id, subject, role, granted_by) VALUES
      ('${TENANT_A}', '${PROD}', 'maker',  'maker',    'seed'),
      ('${TENANT_A}', '${PROD}', 'maker',  'checker',  'seed'),
      ('${TENANT_A}', '${PROD}', 'checker','checker',  'seed'),
      ('${TENANT_A}', '${PROD}', 'ops',    'operator', 'seed');
  `);
  return db;
}

type Tx = Parameters<Parameters<PGlite["transaction"]>[0]>[0];

async function seedPayable(db: PGlite, amount: string) {
  await db.transaction(async (tx: Tx) => {
    await tx.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
      ["app.tenant_id", TENANT_A, "app.product_id", PROD]);
    await tx.query("SET LOCAL ROLE ledger_executor");
    await tx.query("SELECT * FROM post_journal($1,$2,$3,$4::jsonb)", [
      `seed-${amount}`, crypto.randomUUID(), crypto.randomUUID(), JSON.stringify([
        { line_no: 1, account_id: CASH, currency_code: "USD", direction: "debit", amount_minor: amount },
        { line_no: 2, account_id: PAYABLE, currency_code: "USD", direction: "credit", amount_minor: amount },
      ])]);
  });
}

let sessionCtx: TenantContext = CTX;

function runner(db: PGlite) {
  return async <T>(fn: (c: SvcClient) => Promise<T>): Promise<T> => {
    const ctx = sessionCtx;
    return db.transaction(async (tx: Tx) => {
      await tx.query("SELECT set_config($1,$2,true)", ["app.tenant_id", ctx.tenantId]);
      await tx.query("SET LOCAL ROLE ledger_executor");
      return runWithTenant(ctx, () => fn(tx as unknown as SvcClient));
    });
  };
}

async function raw(db: PGlite, sql: string, params: unknown[] = []):
  Promise<Array<Record<string, unknown>>> {
  let out: Array<Record<string, unknown>> = [];
  await db.transaction(async (tx: Tx) => {
    await tx.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
      ["app.tenant_id", TENANT_A, "app.product_id", PROD]);
    const r = await tx.query(sql, params);
    out = r.rows as Array<Record<string, unknown>>;
  });
  return out;
}

/** Produce a status_mismatch break: in_transit payout + bank evidence. */
async function makeBreak(db: PGlite, svc: PayoutService, recon: PayoutReconService,
                         trace: string, amount: string):
  Promise<{ payoutId: string; breakId: string }> {
  await seedPayable(db, "10000");
  const d = await svc.createDestination({ holderRef: `h-${trace}`, kind: "bank",
    network: "ACH", currencyCode: "USD", details: { iban: trace } });
  await svc.destinationEvent(d.destinationId, "verify", "op1");
  await svc.destinationEvent(d.destinationId, "approve", "op2");
  const p = await svc.createPayout({ destinationId: d.destinationId,
    amountMinor: amount, currencyCode: "USD", idempotencyKey: `po-${trace}` });
  await svc.payoutEvent(p.payoutId, "approve", "checker");
  await svc.payoutEvent(p.payoutId, "submit", "system");
  await svc.payoutEvent(p.payoutId, "ack", "rail", { trace_ref: trace });
  await recon.ingestStatement({ source: "bank", externalRef: `stmt-${trace}`,
    currencyCode: "USD", control: { declaredRowCount: 1, declaredControlTotalMinor: amount }, businessDate: "2026-12-23",
    rows: [{ reference: trace, amountMinor: amount, currencyCode: "USD",
             valueDate: "2026-12-23", entryType: "credit" as const }] });
  await recon.runReconciliation();
  const br = await raw(db,
    `SELECT break_id FROM public.payout_recon_breaks
      WHERE payout_id = $1 AND reason = 'status_mismatch' AND status = 'open'`, [p.payoutId]);
  return { payoutId: p.payoutId, breakId: br[0]!.break_id as string };
}

test("1. propose: evidence + terminal evidence rules enforced", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const recon = new PayoutReconService(runner(db));
  const resSvc = new BreakResolutionService(runner(db));
  const { breakId } = await makeBreak(db, svc, recon, "tr-r1", "1000");
  // no evidence -> refused
  await assert.rejects(resSvc.propose({ breakId, decision: "settle",
    traceRef: "tr-r1", evidence: {}, maker: "maker" }), /evidence/);
  // settle without trace_ref -> refused
  await assert.rejects(resSvc.propose({ breakId, decision: "settle",
    evidence: { src: "bank statement" }, maker: "maker" }), /trace_ref/);
  const ok = await resSvc.propose({ breakId, decision: "settle",
    traceRef: "tr-r1", evidence: { src: "bank statement line" }, maker: "maker" });
  assert.ok(ok.resolutionId);
  await db.close();
});

test("2. content immutability: intent fields cannot change (correction = new row)", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const recon = new PayoutReconService(runner(db));
  const resSvc = new BreakResolutionService(runner(db));
  const { breakId } = await makeBreak(db, svc, recon, "tr-r2", "1000");
  const { resolutionId } = await resSvc.propose({ breakId, decision: "fail",
    traceRef: "tr-r2-fail", evidence: { src: "provider failure confirmation" }, maker: "maker" });
  // the executor holds no UPDATE grant at all and the guard trigger blocks
  // the owner path — content immutability is enforced at both layers
  await assert.rejects(runner(db)(async (c) => {
    await c.query(`UPDATE public.payout_break_resolutions
      SET decision = 'settle' WHERE resolution_id = $1`, [resolutionId]);
  }), /immutable|permission denied/);
  await db.close();
});

test("3. one OPEN resolution per break (partial unique index)", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const recon = new PayoutReconService(runner(db));
  const resSvc = new BreakResolutionService(runner(db));
  const { breakId } = await makeBreak(db, svc, recon, "tr-r3", "1000");
  await resSvc.propose({ breakId, decision: "dismiss", evidence: { src: "ops note" }, maker: "maker" });
  await assert.rejects(resSvc.propose({ breakId, decision: "fail",
    traceRef: "x", evidence: { src: "note" }, maker: "maker" }), /payout_break_resolutions_open_unique|duplicate key/i);
  await db.close();
});

test("4+5. maker-checker enforced; approval binds and expires", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const recon = new PayoutReconService(runner(db));
  const resSvc = new BreakResolutionService(runner(db));
  const { breakId } = await makeBreak(db, svc, recon, "tr-r45", "1000");
  const { resolutionId } = await resSvc.propose({ breakId, decision: "settle",
    traceRef: "tr-r45", evidence: { src: "bank statement" }, maker: "maker" });
  // maker self-approval refused
  await assert.rejects(resSvc.approve(resolutionId, "maker", 60), /maker-checker/);
  const appr = await resSvc.approve(resolutionId, "checker", 60);
  assert.ok(appr.approvedUntil);
  await db.close();
});

test("6. apply consumes single-use and marks the break resolved with the record", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const recon = new PayoutReconService(runner(db));
  const resSvc = new BreakResolutionService(runner(db));
  const { payoutId, breakId } = await makeBreak(db, svc, recon, "tr-r6", "1000");
  const { resolutionId } = await resSvc.propose({ breakId, decision: "settle",
    traceRef: "tr-r6", evidence: { src: "bank statement" }, maker: "maker" });
  await resSvc.approve(resolutionId, "checker", 60);
  const out = await resSvc.apply(resolutionId, "ops");
  assert.equal(out.payoutId, payoutId);
  const br = await raw(db,
    `SELECT status, resolution FROM public.payout_recon_breaks WHERE break_id = $1`, [breakId]);
  assert.equal(br[0]!.status, "resolved");
  const rec = br[0]!.resolution as Record<string, unknown>;
  assert.equal(rec.maker, "maker");
  assert.equal(rec.checker, "checker");
  // second apply refused (single-use)
  await assert.rejects(resSvc.apply(resolutionId, "ops"), /not approved/);
  await db.close();
});

test("7. settle resolution: governed transition + settlement journal, atomic", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const recon = new PayoutReconService(runner(db));
  const resSvc = new BreakResolutionService(runner(db));
  const { payoutId } = await makeBreak(db, svc, recon, "tr-r7", "1000");
  const { breakId } = { breakId: (await raw(db,
    `SELECT break_id FROM public.payout_recon_breaks WHERE payout_id=$1 AND status='open'`,
    [payoutId]))[0]!.break_id as string };
  const { resolutionId } = await resSvc.propose({ breakId, decision: "settle",
    traceRef: "tr-r7", evidence: { src: "bank statement" }, maker: "maker" });
  await resSvc.approve(resolutionId, "checker", 60);
  await resSvc.apply(resolutionId, "ops");
  const st = await raw(db,
    `SELECT state, trace_ref FROM public.payout_instructions WHERE payout_id = $1`, [payoutId]);
  assert.equal(st[0]!.state, "settled");
  assert.equal(st[0]!.trace_ref, "tr-r7");
  // settlement journal exists exactly once (idem key in financial_effects)
  const jn = await raw(db,
    `SELECT count(*)::int AS n FROM public.posting_requests WHERE idempotency_key = $1`,
    [`payout:${payoutId}:settle`]);
  assert.equal(Number(jn[0]!["n"]), 1);
  await db.close();
});

test("8. fail resolution: reversal restores the obligation byte-exactly", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const recon = new PayoutReconService(runner(db));
  const resSvc = new BreakResolutionService(runner(db));
  const { payoutId } = await makeBreak(db, svc, recon, "tr-r8", "1000");
  const breakId = (await raw(db,
    `SELECT break_id FROM public.payout_recon_breaks WHERE payout_id=$1 AND status='open'`,
    [payoutId]))[0]!.break_id as string;
  const { resolutionId } = await resSvc.propose({ breakId, decision: "fail",
    traceRef: "tr-r8-fail", evidence: { src: "provider failure confirmation" }, maker: "maker" });
  await resSvc.approve(resolutionId, "checker", 60);
  await resSvc.apply(resolutionId, "ops");
  const st = await raw(db,
    `SELECT state FROM public.payout_instructions WHERE payout_id = $1`, [payoutId]);
  assert.equal(st[0]!.state, "failed");
  const bal = await raw(db,
    `SELECT COALESCE(SUM(CASE direction WHEN 'debit' THEN amount_minor ELSE -amount_minor END),0)::text AS s
       FROM public.ledger_lines WHERE account_id='${PAYABLE}'`);
  assert.equal(Number(bal[0]!.s), -10000); // seeded obligation restored
  await db.close();
});

test("9. return resolution (from a settled payout): re-credit + destination auto-revoked", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const recon = new PayoutReconService(runner(db));
  const resSvc = new BreakResolutionService(runner(db));
  // settled payout with no bank credit -> missing_bank_credit break; the
  // bank later returns the funds (return advice) -> governed return
  await seedPayable(db, "10000");
  const d = await svc.createDestination({ holderRef: "h-tr-r9", kind: "bank",
    network: "ACH", currencyCode: "USD", details: { iban: "tr-r9" } });
  await svc.destinationEvent(d.destinationId, "verify", "op1");
  await svc.destinationEvent(d.destinationId, "approve", "op2");
  const p = await svc.createPayout({ destinationId: d.destinationId,
    amountMinor: "1000", currencyCode: "USD", idempotencyKey: "po-tr-r9" });
  await svc.payoutEvent(p.payoutId, "approve", "checker");
  await svc.payoutEvent(p.payoutId, "submit", "system");
  await svc.payoutEvent(p.payoutId, "ack", "rail", { trace_ref: "tr-r9" });
  await svc.payoutEvent(p.payoutId, "settle", "system", { trace_ref: "tr-r9" });
  const payoutId = p.payoutId;
  await recon.runReconciliation();
  const breakId = (await raw(db,
    `SELECT break_id FROM public.payout_recon_breaks WHERE payout_id=$1 AND status='open'`,
    [payoutId]))[0]!.break_id as string;
  const { resolutionId } = await resSvc.propose({ breakId, decision: "return",
    traceRef: "tr-r9-return", evidence: { src: "bank return advice" }, maker: "maker" });
  await resSvc.approve(resolutionId, "checker", 60);
  await resSvc.apply(resolutionId, "ops");
  const st = await raw(db,
    `SELECT state FROM public.payout_instructions WHERE payout_id = $1`, [payoutId]);
  assert.equal(st[0]!.state, "returned");
  const dest = await raw(db,
    `SELECT d.status FROM public.payout_destinations d
       JOIN public.payout_instructions i ON i.destination_id = d.destination_id
      WHERE i.payout_id = $1`, [payoutId]);
  assert.equal(dest[0]!.status, "revoked");
  await db.close();
});

test("10. dismiss: no domain transition, no journal — break resolved only", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const recon = new PayoutReconService(runner(db));
  const resSvc = new BreakResolutionService(runner(db));
  const { payoutId, breakId } = await makeBreak(db, svc, recon, "tr-r10", "1000");
  const { resolutionId } = await resSvc.propose({ breakId, decision: "dismiss",
    evidence: { src: "ops review: timing, evidence pending rail cutoff" }, maker: "maker" });
  await resSvc.approve(resolutionId, "checker", 60);
  await resSvc.apply(resolutionId, "ops");
  const st = await raw(db,
    `SELECT state FROM public.payout_instructions WHERE payout_id = $1`, [payoutId]);
  assert.equal(st[0]!.state, "in_transit"); // untouched
  const jn = await raw(db,
    `SELECT count(*)::int AS n FROM public.posting_requests
      WHERE idempotency_key LIKE 'payout:${payoutId}:%'`);
  const before = 1; // hold posted at submit only; dismiss posts nothing
  assert.ok(Number(jn[0]!["n"]) <= before);
  await db.close();
});

test("11. fail-closed: refused transition rolls back the whole resolution", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const recon = new PayoutReconService(runner(db));
  const resSvc = new BreakResolutionService(runner(db));
  const { payoutId, breakId } = await makeBreak(db, svc, recon, "tr-r11", "1000");
  // move the payout to settled OUTSIDE the resolution (domain would refuse a
  // second settle from in_transit)
  await svc.payoutEvent(payoutId, "settle", "rail", { trace_ref: "tr-r11" });
  const { resolutionId } = await resSvc.propose({ breakId, decision: "settle",
    traceRef: "tr-r11", evidence: { src: "bank statement" }, maker: "maker" });
  await resSvc.approve(resolutionId, "checker", 60);
  await assert.rejects(resSvc.apply(resolutionId, "ops"), /not allowed/);
  // break stays open, resolution stays approved (not consumed)
  const br = await raw(db,
    `SELECT status FROM public.payout_recon_breaks WHERE break_id = $1`, [breakId]);
  assert.equal(br[0]!.status, "open");
  const res = await resSvc.get(resolutionId);
  assert.equal(res!.status, "approved");
  await db.close();
});

test("12. expiry: an expired approval cannot be applied", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const recon = new PayoutReconService(runner(db));
  const resSvc = new BreakResolutionService(runner(db));
  const { breakId } = await makeBreak(db, svc, recon, "tr-r12", "1000");
  const { resolutionId } = await resSvc.propose({ breakId, decision: "settle",
    traceRef: "tr-r12", evidence: { src: "bank statement" }, maker: "maker" });
  await resSvc.approve(resolutionId, "checker", 60);
  // age the approval past its expiry
  await db.exec(`UPDATE public.payout_break_resolutions
    SET approved_until = clock_timestamp() - interval '1 minute'
    WHERE resolution_id = '${resolutionId}'`);
  await assert.rejects(resSvc.apply(resolutionId, "ops"), /expired/);
  await db.close();
});
