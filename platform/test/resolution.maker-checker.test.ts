/**
 * Maker-checker hardening suite — stage-7 fixes MC-1/2/3 (LDR-099),
 * section 8.2 of the governance directive. Runs the REAL service paths
 * (PayoutService + PayoutReconService) on the real V6/V8/V9/V13/V15 schema
 * via PGlite — no direct table writes that the production role cannot do.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { runWithTenant, type TenantContext } from "../src/tenants/context.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROD = "affiliate_agent";

async function makeDb() {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  for (const m of ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
    "V4__tenant_credential_broker.sql", "V5__withdrawal_sufficiency_gate.sql",
    "V6__payout_domain_baseline.sql", "V7__payout_events_and_sweeper.sql",
    "V8__payout_reconciliation.sql", "V13__recon_control_information.sql",
    "V9__payout_break_resolution.sql", "V15__resolution_reject_and_note.sql",
    "V17__payout_break_rbac.sql"]) await db.exec(MIG(m));
  await db.exec(`
    INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code,
                                        account_type, allow_negative_balance, balance_sign) VALUES
      ('${TENANT_A}', '${PROD}', '${CASH}',      'CASH',         'USD', 'asset',    false,  1),
      ('${TENANT_A}', '${PROD}', '${PAYABLE}',   'MERCHANT-PAY', 'USD', 'liability', false, -1),
      ('${TENANT_A}', '${PROD}', '${CLEARING}',  'PAYOUT-CLEAR', 'USD', 'clearing',  false, -1);
  `);
  // RBAC seed (V17/LDR-101): memberships are DATA, seeded by the tenant admin.
  // maker-3 ALSO holds the checker role so MC5 still exercises the
  // maker-checker invariant itself (a dual-role member approving their OWN
  // proposal) rather than the new RBAC gate.
  await db.exec(`
    INSERT INTO public.tenant_member_roles (tenant_id, product_id, subject, role, granted_by) VALUES
      ('${TENANT_A}', '${PROD}', 'maker-1',   'maker',    'seed'),
      ('${TENANT_A}', '${PROD}', 'maker-2',   'maker',    'seed'),
      ('${TENANT_A}', '${PROD}', 'maker-3',   'maker',    'seed'),
      ('${TENANT_A}', '${PROD}', 'maker-3',   'checker',  'seed'),
      ('${TENANT_A}', '${PROD}', 'maker-4',   'maker',    'seed'),
      ('${TENANT_A}', '${PROD}', 'checker-1', 'checker',  'seed'),
      ('${TENANT_A}', '${PROD}', 'checker-2', 'checker',  'seed'),
      ('${TENANT_A}', '${PROD}', 'checker-4', 'checker',  'seed'),
      ('${TENANT_A}', '${PROD}', 'op-1',      'operator', 'seed');
  `);
  return db;
}

type Tx = Parameters<Parameters<PGlite["transaction"]>[0]>[0];
const CTX: TenantContext = { tenantId: TENANT_A, subject: "mk@test", productScope: PROD };

function runner(db: PGlite) {
  return async <T>(fn: (c: never) => Promise<T>): Promise<T> =>
    db.transaction(async (tx: Tx) => {
      await tx.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
        ["app.tenant_id", TENANT_A, "app.product_id", PROD]);
      await tx.query("SET LOCAL ROLE ledger_executor");
      return runWithTenant(CTX, () => fn(tx as never));
    });
}

async function raw(db: PGlite, sql: string, params: unknown[] = []):
  Promise<Array<Record<string, unknown>>> {
  let out: Array<Record<string, unknown>> = [];
  await db.transaction(async (tx: Tx) => {
    await tx.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
      ["app.tenant_id", TENANT_A, "app.product_id", PROD]);
    await tx.query("SET LOCAL ROLE ledger_executor");
    const r = await tx.query(sql, params);
    out = r.rows as Array<Record<string, unknown>>;
  });
  return out;
}

/** Fixed account ids (V2 baseline layout, seeded at makeDb). */
const CASH = "11111111-1111-4111-8111-111111111101";
const PAYABLE = "11111111-1111-4111-8111-111111111102";
const CLEARING = "11111111-1111-4111-8111-111111111103";
async function seedPayable(db: PGlite, amount: string) {
  await raw(db, "SELECT * FROM post_journal($1,$2,$3,$4::jsonb)", [
    `seed-${amount}-${randomUUID()}`, randomUUID(), randomUUID(), JSON.stringify([
      { line_no: 1, account_id: CASH, currency_code: "USD", direction: "debit", amount_minor: amount },
      { line_no: 2, account_id: PAYABLE, currency_code: "USD", direction: "credit", amount_minor: amount },
    ])]);
}

/** Real payout through the service, submitted (in flight). */
async function makeSubmittedPayout(db: PGlite, svc: any, trace: string, amount: string) {
  const d = await svc.createDestination({ holderRef: `h-${trace}`, kind: "bank",
    network: "ACH", currencyCode: "USD", details: { iban: trace } });
  await svc.destinationEvent(d.destinationId, "verify", "op1");
  await svc.destinationEvent(d.destinationId, "approve", "op2");
  const p = await svc.createPayout({ destinationId: d.destinationId,
    amountMinor: amount, currencyCode: "USD", idempotencyKey: `po-${trace}` });
  await svc.payoutEvent(p.payoutId, "approve", "checker");
  await svc.payoutEvent(p.payoutId, "submit", "system");
  return { payoutId: p.payoutId as string, destId: d.destinationId as string };
}

function bankRows(trace: string, amount: string) {
  return [{ reference: trace, amountMinor: amount, currencyCode: "USD",
            valueDate: "2026-12-23", entryType: "credit" as const }];
}
function declaredControl(rows: Array<{ amountMinor: string }>) {
  return { declaredRowCount: rows.length,
           declaredControlTotalMinor: rows.reduce((a, r) => a + Number(r.amountMinor), 0).toString() };
}

/** Break the REAL way: recon produces an open amount_mismatch break. */
async function seedBreakViaRecon(db: PGlite, svc: any, recon: any, trace: string, ledgerAmount: string, bankAmount: string) {
  await seedPayable(db, "10000");
  const { payoutId } = await makeSubmittedPayout(db, svc, trace, ledgerAmount);
  await svc.payoutEvent(payoutId, "ack", "rail", { trace_ref: trace });
  await svc.payoutEvent(payoutId, "settle", "system", { trace_ref: trace });
  await recon.ingestStatement({ source: "bank", externalRef: `stmt-${trace}`,
    currencyCode: "USD", control: declaredControl(bankRows(trace, bankAmount)),
    businessDate: "2026-12-23", rows: bankRows(trace, bankAmount) });
  await recon.runReconciliation();
  const breaks = await recon.openBreaks();
  const brk = breaks.find((b: any) => b.payoutId === payoutId);
  if (!brk) throw new Error(`no break for ${payoutId}`);
  return { payoutId, breakId: brk.breakId as string };
}

test("MC1. reject frees the break WITHOUT executing the wrong decision", async () => {
  const db = await makeDb();
  const { PayoutService } = await import("../src/payout/service.js");
  const { PayoutReconService } = await import("../src/payout/recon.js");
  const { BreakResolutionService } = await import("../src/payout/resolver.js");
  const r_ = runner(db);
  const svc = new PayoutService(r_ as never);
  const recon = new PayoutReconService(r_ as never);
  const resv = new BreakResolutionService(r_ as never);
  const { breakId } = await seedBreakViaRecon(db, svc, recon, "tr-mc1", "1000", "900");
  const { resolutionId } = await resv.propose({
    breakId, decision: "settle", traceRef: "rail-trace-1",
    evidence: { src: "rail-dashboard" }, maker: "maker-1" });
  const r = await resv.reject(resolutionId, "checker-1", "wrong decision: rail never confirmed");
  assert.equal(r.status, "rejected");
  // the break is OPEN again — a new proposal is now possible (lock freed)
  const again = await resv.propose({
    breakId, decision: "fail", traceRef: "provider-fail-1",
    evidence: { src: "provider" }, maker: "maker-1" });
  assert.ok(again.resolutionId);
  const v = await resv.get(resolutionId);
  assert.equal(v!.status, "rejected");
  assert.equal(v!.rejectedBy, "checker-1");
  assert.match(v!.rejectReason!, /wrong decision/);
  await db.close();
});

/** Superuser raw path (PGlite default role) — reaches triggers/guards
 *  directly, bypassing grants; test-only, mirrors recon suite patterns. */
async function rawSuper(db: PGlite, sql: string, params: unknown[] = []):
  Promise<Array<Record<string, unknown>>> {
  let out: Array<Record<string, unknown>> = [];
  await db.transaction(async (tx: Tx) => {
    const r = await tx.query(sql, params);
    out = r.rows as Array<Record<string, unknown>>;
  });
  return out;
}

test("MC2. raw-UPDATE rejects also require the reject record (guard enforced)", async () => {
  const db = await makeDb();
  const { PayoutService } = await import("../src/payout/service.js");
  const { PayoutReconService } = await import("../src/payout/recon.js");
  const { BreakResolutionService } = await import("../src/payout/resolver.js");
  const r_ = runner(db);
  const svc = new PayoutService(r_ as never);
  const recon = new PayoutReconService(r_ as never);
  const resv = new BreakResolutionService(r_ as never);
  const { breakId } = await seedBreakViaRecon(db, svc, recon, "tr-mc2", "1000", "900");
  const { resolutionId } = await resv.propose({
    breakId, decision: "dismiss", evidence: { note: "not a money break" }, maker: "maker-1" });
  // a bare status flip without the reject record is refused by the guard
  // (superuser path reaches the trigger; production writes go through the
  // definer functions — both are covered)
  await assert.rejects(() => rawSuper(db,
    "UPDATE public.payout_break_resolutions SET status = 'rejected' WHERE resolution_id = $1",
    [resolutionId]), /reject requires rejected_by/);
  await db.close();
});

test("MC3. terminal rows are never rejectable (consumed cannot flip back)", async () => {
  const db = await makeDb();
  const { PayoutService } = await import("../src/payout/service.js");
  const { PayoutReconService } = await import("../src/payout/recon.js");
  const { BreakResolutionService } = await import("../src/payout/resolver.js");
  const r_ = runner(db);
  const svc = new PayoutService(r_ as never);
  const recon = new PayoutReconService(r_ as never);
  const resv = new BreakResolutionService(r_ as never);
  const { breakId } = await seedBreakViaRecon(db, svc, recon, "tr-mc3", "1000", "900");
  const { resolutionId } = await resv.propose({
    breakId, decision: "dismiss", evidence: { note: "ok" }, maker: "maker-1" });
  await resv.approve(resolutionId, "checker-1");
  await resv.apply(resolutionId, "op-1");
  await assert.rejects(() => resv.reject(resolutionId, "checker-1", "too late"),
    /not rejectable: consumed/);
  await db.close();
});

test("MC4. approval note is bound once and immutable afterwards", async () => {
  const db = await makeDb();
  const { PayoutService } = await import("../src/payout/service.js");
  const { PayoutReconService } = await import("../src/payout/recon.js");
  const { BreakResolutionService } = await import("../src/payout/resolver.js");
  const r_ = runner(db);
  const svc = new PayoutService(r_ as never);
  const recon = new PayoutReconService(r_ as never);
  const resv = new BreakResolutionService(r_ as never);
  const { breakId } = await seedBreakViaRecon(db, svc, recon, "tr-mc4", "1000", "900");
  const { resolutionId } = await resv.propose({
    breakId, decision: "dismiss", evidence: { note: "ok" }, maker: "maker-2" });
  await resv.approve(resolutionId, "checker-2", 60, "verified against provider portal");
  const v = await resv.get(resolutionId);
  assert.equal(v!.checkerNote, "verified against provider portal");
  // same-status edit of the note is refused (guard; superuser path reaches
  // the trigger directly)
  await assert.rejects(() => rawSuper(db,
    "UPDATE public.payout_break_resolutions SET checker_note = 'tampered' WHERE resolution_id = $1",
    [resolutionId]), /immutable on same-status updates/);
  await db.close();
});

test("MC5. maker still cannot approve own resolution; identities enforced", async () => {
  const db = await makeDb();
  const { PayoutService } = await import("../src/payout/service.js");
  const { PayoutReconService } = await import("../src/payout/recon.js");
  const { BreakResolutionService } = await import("../src/payout/resolver.js");
  const r_ = runner(db);
  const svc = new PayoutService(r_ as never);
  const recon = new PayoutReconService(r_ as never);
  const resv = new BreakResolutionService(r_ as never);
  const { breakId } = await seedBreakViaRecon(db, svc, recon, "tr-mc5", "1000", "900");
  const { resolutionId } = await resv.propose({
    breakId, decision: "dismiss", evidence: { note: "ok" }, maker: "maker-3" });
  await assert.rejects(() => resv.approve(resolutionId, "maker-3"),
    /maker-checker violation/);
  await assert.rejects(() => resv.approve(resolutionId, "   "),
    /checker identity is required/);
  await assert.rejects(() => resv.reject(resolutionId, "", "x"), /actor identity is required/);
  await assert.rejects(() => resv.reject(resolutionId, "checker-3", "  "), /reason is required/);
  await db.close();
});

test("MC6. rejected resolution cannot be approved or applied (one-way machine)", async () => {
  const db = await makeDb();
  const { PayoutService } = await import("../src/payout/service.js");
  const { PayoutReconService } = await import("../src/payout/recon.js");
  const { BreakResolutionService } = await import("../src/payout/resolver.js");
  const r_ = runner(db);
  const svc = new PayoutService(r_ as never);
  const recon = new PayoutReconService(r_ as never);
  const resv = new BreakResolutionService(r_ as never);
  const { breakId } = await seedBreakViaRecon(db, svc, recon, "tr-mc6", "1000", "900");
  const { resolutionId } = await resv.propose({
    breakId, decision: "dismiss", evidence: { note: "ok" }, maker: "maker-4" });
  await resv.reject(resolutionId, "checker-4", "duplicate of another intent");
  await assert.rejects(() => resv.approve(resolutionId, "checker-4"),
    /not proposed: rejected/);
  await assert.rejects(() => resv.apply(resolutionId, "op-1"),
    /not approved: rejected/);
  await db.close();
});
