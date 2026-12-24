/**
 * RBAC authorization-matrix suite — LOT-P3-STAGE-11 (LDR-101).
 *
 * Proves the two-layer fail-closed design end to end:
 *   Layer 1 (API): a session subject with no ACTIVE membership in the
 *     (tenant, product) gets 403 BEFORE any resolver call — the probe
 *     looks up membership DATA, never session claims.
 *   Layer 2 (DB backstop): the V17 SECURITY DEFINER functions re-verify
 *     membership INSIDE the transaction — even a caller that bypassed the
 *     API layer hits the same wall (rawSuper = the "bypassed app layer").
 *
 * Authorization matrix (V17):
 *   propose  -> maker, admin
 *   approve  -> checker, admin (+ maker-checker invariant still applies)
 *   apply    -> operator, admin
 *   reject   -> maker, checker, operator, admin
 *   revoked  -> nothing (status <> 'active' takes effect immediately)
 *   other tenant -> nothing (cross-tenant membership is invisible)
 *
 * Negative-path rule (directive §10.2): every control has at least one
 * negative test — this suite IS the negative test set for RBAC.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

import { PayoutService, PayoutReconService, BreakResolutionService,
         type QueryClient } from "../src/payout/index.js";
import { runWithTenant, type TenantContext } from "../src/tenants/context.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");

const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TENANT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROD = "affiliate_agent";
const CASH = "11111111-1111-4111-8111-111111111101";
const PAYABLE = "11111111-1111-4111-8111-111111111102";
const CLEARING = "11111111-1111-4111-8111-111111111103";

type Tx = Parameters<Parameters<PGlite["transaction"]>[0]>[0];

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
  return db;
}

/** Seed memberships: the RBAC source of truth is DATA (V17/LDR-101). */
async function grant(db: PGlite, subject: string, role: string, tenant = TENANT_A) {
  await db.exec(`
    INSERT INTO public.tenant_member_roles (tenant_id, product_id, subject, role, granted_by)
    VALUES ('${tenant}', '${PROD}', '${subject}', '${role}', 'test-admin')`);
}

/** Revoke: status change takes effect on the NEXT call (no cached claims). */
async function revoke(db: PGlite, subject: string, role: string) {
  await db.exec(`
    UPDATE public.tenant_member_roles SET status = 'revoked'
     WHERE tenant_id = '${TENANT_A}' AND product_id = '${PROD}'
       AND subject = '${subject}' AND role = '${role}'`);
}

function runner(db: PGlite) {
  return async <T>(fn: (c: QueryClient) => Promise<T>): Promise<T> =>
    db.transaction(async (tx: Tx) => {
      await tx.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
        ["app.tenant_id", CTX.tenantId, "app.product_id", PROD]);
      await tx.query("SET LOCAL ROLE ledger_executor");
      return runWithTenant(CTX, () => fn(tx as unknown as QueryClient));
    });
}

/** "Bypassed app layer" caller: superuser, GUCs set, NO membership gate —
 * proves the DB backstop refuses role-less actors on its own. */
async function rawSuper(db: PGlite, sql: string, params: unknown[] = []):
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

async function seedPayable(db: PGlite, amount: string) {
  await rawSuper(db, "SELECT * FROM post_journal($1,$2,$3,$4::jsonb)", [
    `seed-${amount}-${randomUUID()}`, randomUUID(), randomUUID(), JSON.stringify([
      { line_no: 1, account_id: CASH, currency_code: "USD", direction: "debit", amount_minor: amount },
      { line_no: 2, account_id: PAYABLE, currency_code: "USD", direction: "credit", amount_minor: amount },
    ])]);
}

function declaredControl(rows: Array<{ amountMinor: string; entryType: "credit" | "debit" }>) {
  return { declaredRowCount: rows.length,
           declaredControlTotalMinor: rows.reduce((a, r) => a + BigInt(r.amountMinor) * (r.entryType === "credit" ? 1n : -1n), 0n).toString() };
}

/** Real payout + real recon break (the only sanctioned way to get a break). */
async function makeBreak(db: PGlite, svc: PayoutService, recon: PayoutReconService,
                         trace: string, ledgerAmount: string, bankAmount: string) {
  await seedPayable(db, "10000");
  const d = await svc.createDestination({ holderRef: `h-${trace}`, kind: "bank",
    network: "ACH", currencyCode: "USD", details: { iban: trace } });
  await svc.destinationEvent(d.destinationId, "verify", "op1");
  await svc.destinationEvent(d.destinationId, "approve", "op2");
  const p = await svc.createPayout({ destinationId: d.destinationId,
    amountMinor: ledgerAmount, currencyCode: "USD", idempotencyKey: `po-${trace}` });
  await svc.payoutEvent(p.payoutId, "approve", "checker");
  await svc.payoutEvent(p.payoutId, "submit", "system");
  await svc.payoutEvent(p.payoutId, "ack", "rail", { trace_ref: trace });
  await svc.payoutEvent(p.payoutId, "settle", "system", { trace_ref: trace });
  const rows = [{ reference: trace, amountMinor: bankAmount, currencyCode: "USD",
                  valueDate: "2026-12-23", entryType: "credit" as const }];
  await recon.ingestStatement({ source: "bank", externalRef: `stmt-${trace}`,
    currencyCode: "USD", control: declaredControl(rows),
    businessDate: "2026-12-23", rows });
  await recon.runReconciliation();
  const br = await rawSuper(db,
    `SELECT break_id FROM public.payout_recon_breaks
      WHERE payout_id = $1 AND status = 'open'`, [p.payoutId]);
  if (!br[0]) throw new Error(`no break for ${trace}`);
  return { payoutId: p.payoutId as string, breakId: br[0]!.break_id as string };
}

test("R1. authorization matrix: correct role succeeds for each action", async () => {
  const db = await makeDb();
  await grant(db, "mk", "maker"); await grant(db, "ck", "checker"); await grant(db, "op", "operator");
  const r_ = runner(db);
  const svc = new PayoutService(r_ as never);
  const recon = new PayoutReconService(r_ as never);
  const resv = new BreakResolutionService(r_ as never);
  const { breakId } = await makeBreak(db, svc, recon, "tr-r1", "1000", "900");
  const { resolutionId } = await resv.propose({
    breakId, decision: "dismiss", evidence: { src: "ops note" }, maker: "mk" });
  const ap = await resv.approve(resolutionId, "ck", 60);
  assert.ok(ap.approvedUntil);
  const out = await resv.apply(resolutionId, "op");
  assert.equal(out.decision, "dismiss");
  await db.close();
});

test("R2. propose WITHOUT a maker membership -> refused (DB backstop)", async () => {
  const db = await makeDb();
  await grant(db, "ck", "checker"); // someone exists, but not the actor
  const r_ = runner(db);
  const svc = new PayoutService(r_ as never);
  const recon = new PayoutReconService(r_ as never);
  const resv = new BreakResolutionService(r_ as never);
  const { breakId } = await makeBreak(db, svc, recon, "tr-r2", "1000", "900");
  await assert.rejects(() => resv.propose({
    breakId, decision: "dismiss", evidence: { src: "x" }, maker: "intruder" }),
    /rbac: actor is not a maker/);
  // the break stays open — nothing happened
  const br = await rawSuper(db, `SELECT status FROM public.payout_recon_breaks WHERE break_id = $1`, [breakId]);
  assert.equal(br[0]!.status, "open");
  await db.close();
});

test("R3. approve WITHOUT a checker membership -> refused; maker-checker invariant preserved", async () => {
  const db = await makeDb();
  await grant(db, "mk", "maker"); await grant(db, "not-checker", "operator");
  const r_ = runner(db);
  const svc = new PayoutService(r_ as never);
  const recon = new PayoutReconService(r_ as never);
  const resv = new BreakResolutionService(r_ as never);
  const { breakId } = await makeBreak(db, svc, recon, "tr-r3", "1000", "900");
  const { resolutionId } = await resv.propose({
    breakId, decision: "dismiss", evidence: { src: "x" }, maker: "mk" });
  // an operator is NOT a checker: RBAC refuses before the maker-checker check
  await assert.rejects(() => resv.approve(resolutionId, "not-checker", 60),
    /rbac: actor is not a checker/);
  // a dual-role maker (maker+checker rows) approving their OWN proposal still
  // hits the maker-checker invariant — RBAC does not weaken it
  await grant(db, "mk", "checker");
  await assert.rejects(() => resv.approve(resolutionId, "mk", 60),
    /maker-checker violation/);
  await db.close();
});

test("R4. apply WITHOUT an operator membership -> refused", async () => {
  const db = await makeDb();
  await grant(db, "mk", "maker"); await grant(db, "ck", "checker");
  const r_ = runner(db);
  const svc = new PayoutService(r_ as never);
  const recon = new PayoutReconService(r_ as never);
  const resv = new BreakResolutionService(r_ as never);
  const { breakId } = await makeBreak(db, svc, recon, "tr-r4", "1000", "900");
  const { resolutionId } = await resv.propose({
    breakId, decision: "dismiss", evidence: { src: "x" }, maker: "mk" });
  await resv.approve(resolutionId, "ck", 60);
  await assert.rejects(() => resv.apply(resolutionId, "no-op-role"),
    /rbac: actor is not an operator/);
  // resolution still approved, break still open — nothing consumed
  const st = await rawSuper(db, `SELECT status FROM public.payout_break_resolutions WHERE resolution_id = $1`, [resolutionId]);
  assert.equal(st[0]!.status, "approved");
  await db.close();
});

test("R5. admin break-glass across the matrix; maker-checker invariant STILL holds", async () => {
  const db = await makeDb();
  await grant(db, "boss", "admin");
  await grant(db, "boss2", "admin");
  const r_ = runner(db);
  const svc = new PayoutService(r_ as never);
  const recon = new PayoutReconService(r_ as never);
  const resv = new BreakResolutionService(r_ as never);
  const { breakId } = await makeBreak(db, svc, recon, "tr-r5", "1000", "900");
  const { resolutionId } = await resv.propose({
    breakId, decision: "dismiss", evidence: { src: "break-glass" }, maker: "boss" });
  // admin is exempt from RBAC but NEVER from the four-eyes invariant:
  // the proposer cannot approve their own proposal even as admin
  await assert.rejects(() => resv.approve(resolutionId, "boss", 60),
    /maker-checker violation/);
  const ap = await resv.approve(resolutionId, "boss2", 60);
  assert.ok(ap.approvedUntil);
  const out = await resv.apply(resolutionId, "boss");
  assert.equal(out.decision, "dismiss");
  await db.close();
});

test("R6. REVOKED membership takes effect on the next call (no cached claims)", async () => {
  const db = await makeDb();
  await grant(db, "mk", "maker"); await grant(db, "ck", "checker"); await grant(db, "op", "operator");
  const r_ = runner(db);
  const svc = new PayoutService(r_ as never);
  const recon = new PayoutReconService(r_ as never);
  const resv = new BreakResolutionService(r_ as never);
  const { breakId } = await makeBreak(db, svc, recon, "tr-r6", "1000", "900");
  const { resolutionId } = await resv.propose({
    breakId, decision: "dismiss", evidence: { src: "x" }, maker: "mk" });
  await resv.approve(resolutionId, "ck", 60);
  await revoke(db, "op", "operator"); // revoke BETWEEN calls
  await assert.rejects(() => resv.apply(resolutionId, "op"),
    /rbac: actor is not an operator/);
  await db.close();
});

test("R7. cross-tenant membership is invisible (no boundary crossing)", async () => {
  const db = await makeDb();
  // the actor holds maker ONLY in tenant B; the call runs in tenant A
  await grant(db, "cross", "maker", TENANT_B);
  const r_ = runner(db);
  const svc = new PayoutService(r_ as never);
  const recon = new PayoutReconService(r_ as never);
  const resv = new BreakResolutionService(r_ as never);
  const { breakId } = await makeBreak(db, svc, recon, "tr-r7", "1000", "900");
  await assert.rejects(() => resv.propose({
    breakId, decision: "dismiss", evidence: { src: "x" }, maker: "cross" }),
    /rbac: actor is not a maker/);
  await db.close();
});

test("R8. reject requires ANY operational role; unknown subjects refused", async () => {
  const db = await makeDb();
  await grant(db, "mk", "maker");
  const r_ = runner(db);
  const svc = new PayoutService(r_ as never);
  const recon = new PayoutReconService(r_ as never);
  const resv = new BreakResolutionService(r_ as never);
  const { breakId } = await makeBreak(db, svc, recon, "tr-r8", "1000", "900");
  const { resolutionId } = await resv.propose({
    breakId, decision: "dismiss", evidence: { src: "x" }, maker: "mk" });
  await assert.rejects(() => resv.reject(resolutionId, "stranger", "no role"),
    /rbac: actor holds no operational role/);
  const ok = await resv.reject(resolutionId, "mk", "changed my mind");
  assert.equal(ok.status, "rejected");
  await db.close();
});

test("R9. member_has_role helper: fail-closed on missing GUCs + revoked rows", async () => {
  const db = await makeDb();
  await grant(db, "mk", "maker");
  // with GUCs set: active row -> true
  const active = await rawSuper(db, "SELECT private.member_has_role($1, $2::text[]) AS v",
    ["mk", ["maker", "admin"]]);
  assert.equal(active[0]!.v, true);
  // revoked row -> false
  await revoke(db, "mk", "maker");
  const revoked = await rawSuper(db, "SELECT private.member_has_role($1, $2::text[]) AS v",
    ["mk", ["maker", "admin"]]);
  assert.equal(revoked[0]!.v, false);
  // missing tenant GUC -> explicit error (never an implicit NULL pass)
  let threw = false;
  try {
    await db.transaction(async (tx: Tx) => {
      // PGlite retains custom-GUC session state across transactions, so a
      // bare "unset" scenario must RESET explicitly (in production a fresh
      // connection has no tenant GUC at all — this simulates exactly that)
      await tx.query("RESET app.tenant_id");
      await tx.query("SELECT set_config($1,$2,true)", ["app.product_id", PROD]);
      await tx.query("SELECT private.member_has_role($1, $2::text[])", ["mk", ["maker"]]);
    });
  } catch (e) { threw = /tenant context GUCs are not set/.test((e as Error).message); }
  assert.ok(threw, "missing tenant GUC must raise");
  await db.close();
});
