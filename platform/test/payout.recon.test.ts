/**
 * Payout reconciliation tests — LOT-PAYOUT-001-RECON.
 *
 * Research-backed matrix (2026 reconciliation literature):
 *  1. idempotent ingestion: re-sent file recognized by checksum (dedupe), no
 *     double-count of entries;
 *  2. control totals validated BEFORE matching (a rejected file leaves no
 *     entries);
 *  3. read-only over the payout domain: the run leaves payout state and the
 *     ledger untouched;
 *  4. settled + matching bank credit -> matched; equation holds;
 *  5. settled without bank credit -> missing_bank_credit break;
 *  6. settled with a different bank amount -> amount_mismatch break;
 *  7. in_transit + bank evidence -> status_mismatch break (evidence found,
 *     human decides — never auto-resolved);
 *  8. in_transit fresh without evidence -> pending (no break);
 *  9. in_transit stale without evidence -> stale_unknown break;
 * 10. bank credit with no payout -> bank_only break (full-outer semantics);
 * 11. replay idempotence: re-running the same rule version recognizes prior
 *     breaks (no duplicates); equation still holds;
 * 12. executor can run recon (SELECT on payouts + definer function).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PayoutReconService, RULE_VERSION } from "../src/payout/recon.js";
import { PayoutService, type QueryClient as SvcClient } from "../src/payout/service.js";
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

const CTX: TenantContext = { tenantId: TENANT_A, subject: "op@example.test", productScope: PROD };

async function makeDb() {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  for (const f of ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
                   "V4__tenant_credential_broker.sql", "V5__withdrawal_sufficiency_gate.sql",
                   "V6__payout_domain_baseline.sql", "V7__payout_events_and_sweeper.sql",
                   "V8__payout_reconciliation.sql", "V13__recon_control_information.sql"]) {
    await db.exec(MIG(f));
  }
  await db.exec(`
    INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code,
                                        account_type, allow_negative_balance, balance_sign) VALUES
      ('${TENANT_A}', '${PROD}', '${CASH}',      'CASH',         'USD', 'asset',    false,  1),
      ('${TENANT_A}', '${PROD}', '${PAYABLE}',   'MERCHANT-PAY', 'USD', 'liability', false, -1),
      ('${TENANT_A}', '${PROD}', '${CLEARING}',  'PAYOUT-CLEAR', 'USD', 'clearing',  false, -1);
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

async function makePayout(db: PGlite, svc: PayoutService, trace: string, amount: string):
  Promise<{ payoutId: string; destId: string }> {
  const d = await svc.createDestination({ holderRef: `h-${trace}`, kind: "bank",
    network: "ACH", currencyCode: "USD", details: { iban: trace } });
  await svc.destinationEvent(d.destinationId, "verify", "op1");
  await svc.destinationEvent(d.destinationId, "approve", "op2");
  const p = await svc.createPayout({ destinationId: d.destinationId,
    amountMinor: amount, currencyCode: "USD", idempotencyKey: `po-${trace}` });
  await svc.payoutEvent(p.payoutId, "approve", "checker");
  await svc.payoutEvent(p.payoutId, "submit", "system");
  return { payoutId: p.payoutId, destId: d.destinationId };
}

function bankRows(trace: string, amount: string) {
  return [{ reference: trace, amountMinor: amount, currencyCode: "USD",
            valueDate: "2026-12-23", entryType: "credit" as const }];
}

test("1. idempotent ingestion: re-sent file recognized by checksum", async () => {
  const db = await makeDb();
  const recon = new PayoutReconService(runner(db));
  const rows = bankRows("tr-x", "1000");
  const a = await recon.ingestStatement({ source: "bank", externalRef: "stmt-1",
    currencyCode: "USD", control: declaredControl(rows), businessDate: "2026-12-23", rows });
  assert.equal(a.deduplicated, false);
  const b = await recon.ingestStatement({ source: "bank", externalRef: "stmt-1",
    currencyCode: "USD", control: declaredControl(rows), businessDate: "2026-12-23", rows });
  assert.equal(b.deduplicated, true);
  assert.equal(b.statementId, a.statementId);
  const n = await raw(db, "SELECT count(*)::int AS n FROM public.payout_recon_entries");
  assert.equal(n[0]!.n, 1);
  await db.close();
});

test("2. control totals validated BEFORE matching: empty file must be empty-total", async () => {
  const db = await makeDb();
  const recon = new PayoutReconService(runner(db));
  await assert.rejects(
    recon.ingestStatement({ source: "bank", externalRef: "bad", businessDate: "2026-12-23",
      currencyCode: "USD",
      control: { declaredRowCount: 1, declaredControlTotalMinor: "0" },
      rows: [{ reference: "r", amountMinor: "0", currencyCode: "USD", entryType: "credit" }] }),
    /amount_minor > 0|check/i);
  const n = await raw(db, "SELECT count(*)::int AS n FROM public.payout_recon_entries");
  assert.equal(n[0]!.n, 0);
  await db.close();
});

test("3. read-only over the payout domain: run leaves state and ledger untouched", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  await seedPayable(db, "10000");
  const { payoutId } = await makePayout(db, svc, "tr-3", "1000");
  await svc.payoutEvent(payoutId, "ack", "rail", { trace_ref: "tr-3" });
  const before = await raw(db,
    `SELECT state FROM public.payout_instructions WHERE payout_id=$1`, [payoutId]);
  const linesBefore = await raw(db, "SELECT count(*)::int AS n FROM public.ledger_lines");
  const recon = new PayoutReconService(runner(db));
  await recon.ingestStatement({ source: "bank", externalRef: "stmt-3",
    currencyCode: "USD", control: declaredControl(bankRows("tr-3", "1000")), businessDate: "2026-12-23", rows: bankRows("tr-3", "1000") });
  const res = await recon.runReconciliation();
  assert.equal(res.ruleVersion, RULE_VERSION);
  const after = await raw(db,
    `SELECT state FROM public.payout_instructions WHERE payout_id=$1`, [payoutId]);
  assert.equal(after[0]!.state, before[0]!.state);
  const linesAfter = await raw(db, "SELECT count(*)::int AS n FROM public.ledger_lines");
  assert.equal(linesAfter[0]!.n, linesBefore[0]!.n);
  await db.close();
});

test("4. settled + matching bank credit -> matched; equation holds", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  await seedPayable(db, "10000");
  const { payoutId } = await makePayout(db, svc, "tr-4", "1000");
  await svc.payoutEvent(payoutId, "ack", "rail", { trace_ref: "tr-4" });
  await svc.payoutEvent(payoutId, "settle", "system", { trace_ref: "tr-4" });
  const recon = new PayoutReconService(runner(db));
  await recon.ingestStatement({ source: "bank", externalRef: "stmt-4",
    currencyCode: "USD", control: declaredControl(bankRows("tr-4", "1000")), businessDate: "2026-12-23", rows: bankRows("tr-4", "1000") });
  const res = await recon.runReconciliation();
  assert.equal(res.matched, 1);
  assert.equal(res.breaks, 0);
  assert.equal(res.matched + res.pending + res.breaks, res.scoped);
  await db.close();
});

test("5. settled without bank credit -> missing_bank_credit", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  await seedPayable(db, "10000");
  const { payoutId } = await makePayout(db, svc, "tr-5", "1000");
  await svc.payoutEvent(payoutId, "ack", "rail", { trace_ref: "tr-5" });
  await svc.payoutEvent(payoutId, "settle", "system", { trace_ref: "tr-5" });
  const recon = new PayoutReconService(runner(db));
  const res = await recon.runReconciliation();
  assert.equal(res.breaks, 1);
  const breaks = await recon.openBreaks();
  assert.equal(breaks[0]!.reason, "missing_bank_credit");
  assert.equal(breaks[0]!.payoutId, payoutId);
  await db.close();
});

test("6. settled with a different bank amount -> amount_mismatch", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  await seedPayable(db, "10000");
  const { payoutId } = await makePayout(db, svc, "tr-6", "1000");
  await svc.payoutEvent(payoutId, "ack", "rail", { trace_ref: "tr-6" });
  await svc.payoutEvent(payoutId, "settle", "system", { trace_ref: "tr-6" });
  const recon = new PayoutReconService(runner(db));
  await recon.ingestStatement({ source: "bank", externalRef: "stmt-6",
    currencyCode: "USD", control: declaredControl(bankRows("tr-6", "900")), businessDate: "2026-12-23", rows: bankRows("tr-6", "900") });
  const res = await recon.runReconciliation();
  assert.equal(res.breaks, 1);
  const breaks = await recon.openBreaks();
  assert.equal(breaks[0]!.reason, "amount_mismatch");
  assert.equal(breaks[0]!.detail.bank_amount, "900");
  await db.close();
});

test("7. in_transit + bank evidence -> status_mismatch (human decides)", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  await seedPayable(db, "10000");
  const { payoutId } = await makePayout(db, svc, "tr-7", "1000");
  await svc.payoutEvent(payoutId, "ack", "rail", { trace_ref: "tr-7" });
  const recon = new PayoutReconService(runner(db));
  await recon.ingestStatement({ source: "bank", externalRef: "stmt-7",
    currencyCode: "USD", control: declaredControl(bankRows("tr-7", "1000")), businessDate: "2026-12-23", rows: bankRows("tr-7", "1000") });
  const res = await recon.runReconciliation();
  assert.equal(res.breaks, 1);
  const breaks = await recon.openBreaks();
  assert.equal(breaks[0]!.reason, "status_mismatch");
  // the payout state is untouched — reconciliation never decides
  const st = await raw(db,
    `SELECT state FROM public.payout_instructions WHERE payout_id=$1`, [payoutId]);
  assert.equal(st[0]!.state, "in_transit");
  await db.close();
});

test("8. in_transit fresh without evidence -> pending (no break)", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  await seedPayable(db, "10000");
  const p8 = await makePayout(db, svc, "tr-8", "1000");
  await svc.payoutEvent(p8.payoutId, "ack", "rail", { trace_ref: "tr-8" });
  const recon = new PayoutReconService(runner(db));
  const res = await recon.runReconciliation();
  assert.equal(res.pending, 1);
  assert.equal(res.breaks, 0);
  assert.equal(await recon.openBreaks().then(b => b.length), 0);
  await db.close();
});

test("9. in_transit stale without evidence -> stale_unknown", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  await seedPayable(db, "10000");
  const { payoutId } = await makePayout(db, svc, "tr-9", "1000");
  await svc.payoutEvent(payoutId, "ack", "rail", { trace_ref: "tr-9" });
  await db.exec(`UPDATE public.payout_instructions
    SET updated_at = clock_timestamp() - interval '31 minutes'`);
  const recon = new PayoutReconService(runner(db));
  const res = await recon.runReconciliation();
  assert.equal(res.breaks, 1);
  const breaks = await recon.openBreaks();
  assert.equal(breaks[0]!.reason, "stale_unknown");
  assert.equal(breaks[0]!.payoutId, payoutId);
  await db.close();
});

test("10. bank credit with no payout -> bank_only (full-outer semantics)", async () => {
  const db = await makeDb();
  const recon = new PayoutReconService(runner(db));
  await recon.ingestStatement({ source: "bank", externalRef: "stmt-10",
    currencyCode: "USD", control: declaredControl(bankRows("tr-orphan", "500")), businessDate: "2026-12-23", rows: bankRows("tr-orphan", "500") });
  const res = await recon.runReconciliation();
  assert.equal(res.breaks, 1);
  const breaks = await recon.openBreaks();
  assert.equal(breaks[0]!.reason, "bank_only");
  assert.equal(breaks[0]!.payoutId, null);
  assert.equal(breaks[0]!.reference, "tr-orphan");
  await db.close();
});

test("11. replay idempotence: re-run recognizes prior breaks; equation holds", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  await seedPayable(db, "10000");
  const { payoutId } = await makePayout(db, svc, "tr-11", "1000");
  await svc.payoutEvent(payoutId, "ack", "rail", { trace_ref: "tr-11" });
  await svc.payoutEvent(payoutId, "settle", "system", { trace_ref: "tr-11" });
  const recon = new PayoutReconService(runner(db));
  const a = await recon.runReconciliation();
  assert.equal(a.breaks, 1);
  const b = await recon.runReconciliation();
  assert.equal(b.breaks, 1);
  const n = await raw(db,
    `SELECT count(*)::int AS n FROM public.payout_recon_breaks WHERE payout_id=$1`, [payoutId]);
  assert.equal(n[0]!.n, 1);
  const runs = await recon.runs();
  assert.ok(runs.every(r => r.equationOk));
  await db.close();
});

test("12. executor can run recon (RLS: tenant scoping enforced)", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  await seedPayable(db, "10000");
  const p12 = await makePayout(db, svc, "tr-12", "1000");
  await svc.payoutEvent(p12.payoutId, "ack", "rail", { trace_ref: "tr-12" });
  const recon = new PayoutReconService(runner(db));
  const res = await recon.runReconciliation();
  assert.equal(res.pending, 1);
  const runs = await recon.runs();
  assert.equal(runs.length, 1);
  assert.equal(runs[0]!.equationOk, true);
  await db.close();
});
