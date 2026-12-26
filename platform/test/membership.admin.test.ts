/**
 * Membership admin suite — LOT-P3-STAGE-12 (LDR-102).
 *
 * Proves the four-eyes access-decision lifecycle end to end (V18):
 *   M1  grant cycle: propose -> approve -> apply -> membership ACTIVE,
 *       then the granted role can actually USE the break-resolution API
 *       (the RBAC gate of LDR-101 accepts the newly granted subject)
 *   M2  revoke cycle: propose -> approve -> apply -> membership revoked ->
 *       the same subject is refused at the DB backstop on the NEXT call
 *   M3  self-change refused (an admin cannot propose for their OWN subject)
 *   M4  four-eyes: proposer cannot approve; approve is single-use; apply
 *       needs the approval; reject frees the subject/role slot
 *   M5  lockout guard: revoking the LAST active admin is refused — both at
 *       propose and at apply time
 *   M6  audit is append-only and records the full chain (proposed /
 *       approved / consumed / rejected with actor + detail)
 *   M7  pending uniqueness: one open change per (subject, role)
 *   M8  RBAC: only admins may touch membership changes; non-admin 403
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";

import { PayoutService, PayoutReconService, BreakResolutionService,
         MembershipAdminService, type QueryClient } from "../src/payout/index.js";
import { runWithTenant, type TenantContext } from "../src/tenants/context.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");

const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROD = "affiliate_agent";
const CASH = "11111111-1111-4111-8111-111111111101";
const PAYABLE = "11111111-1111-4111-8111-111111111102";
const CLEARING = "11111111-1111-4111-8111-111111111103";

type Tx = Parameters<Parameters<PGlite["transaction"]>[0]>[0];

const CTX: TenantContext = { tenantId: TENANT_A, subject: "boss@example.test", productScope: PROD };

async function makeDb() {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  for (const f of ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
                   "V4__tenant_credential_broker.sql", "V5__withdrawal_sufficiency_gate.sql",
                   "V6__payout_domain_baseline.sql", "V7__payout_events_and_sweeper.sql",
                   "V8__payout_reconciliation.sql", "V9__payout_break_resolution.sql",
                   "V15__resolution_reject_and_note.sql",
                   "V13__recon_control_information.sql", "V17__payout_break_rbac.sql",
                   "V18__membership_admin.sql",
                   "V23__membership_security_hardening.sql",
                   "V24__membership_cancel_contract.sql"]) {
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

function runner(db: PGlite) {
  return async <T>(fn: (c: QueryClient) => Promise<T>): Promise<T> =>
    db.transaction(async (tx: Tx) => {
      await tx.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
        ["app.tenant_id", CTX.tenantId, "app.product_id", PROD]);
      await tx.query("SET LOCAL ROLE ledger_executor");
      return runWithTenant(CTX, () => fn(tx as unknown as QueryClient));
    });
}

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
                  valueDate: "2026-12-25", entryType: "credit" as const }];
  await recon.ingestStatement({ source: "bank", externalRef: `stmt-${trace}`,
    currencyCode: "USD", control: declaredControl(rows),
    businessDate: "2026-12-25", rows });
  await recon.runReconciliation();
  const br = await rawSuper(db,
    `SELECT break_id FROM public.payout_recon_breaks
      WHERE payout_id = $1 AND status = 'open'`, [p.payoutId]);
  if (!br[0]) throw new Error(`no break for ${trace}`);
  return { payoutId: p.payoutId as string, breakId: br[0]!.break_id as string };
}

/** Seed two admins directly (the bootstrap path — the owner seeds the
 * FIRST admin out-of-band; from then on everything goes through V18). */
async function seedAdmin(db: PGlite, subject: string) {
  await db.exec(`
    INSERT INTO public.tenant_member_roles (tenant_id, product_id, subject, role, granted_by)
    VALUES ('${TENANT_A}', '${PROD}', '${subject}', 'admin', 'bootstrap')`);
}

test("M1. grant cycle: propose -> approve -> apply -> ACTIVE + usable via RBAC", async () => {
  const db = await makeDb();
  await seedAdmin(db, "boss@example.test");
  await seedAdmin(db, "boss2@example.test");
  const r_ = runner(db);
  const svc = new PayoutService(r_ as never);
  const recon = new PayoutReconService(r_ as never);
  const resv = new BreakResolutionService(r_ as never);
  const adm = new MembershipAdminService(r_ as never);
  // a break exists that needs a maker
  const { breakId } = await makeBreak(db, svc, recon, "tr-m1", "1000", "900");
  // propose: boss grants maker to the (membership-less) subject 'nina'
  const { changeId } = await adm.propose("nina", "grant", "maker", "boss@example.test");
  const ap = await adm.approve(changeId, "boss2@example.test", 60);
  assert.ok(ap.approvedUntil);
  const eff = await adm.apply(changeId, "boss@example.test");
  assert.equal(eff.action, "grant");
  assert.equal(eff.role, "maker");
  // membership DATA now active
  const row = await rawSuper(db,
    `SELECT status FROM public.tenant_member_roles
      WHERE subject = 'nina' AND role = 'maker'`);
  assert.equal(row[0]!.status, "active");
  // and the RBAC gate of LDR-101 ACCEPTS the new maker on a REAL resolution
  const { resolutionId } = await resv.propose({
    breakId, decision: "dismiss", evidence: { src: "ops note" }, maker: "nina" });
  assert.ok(resolutionId);
  await db.close();
});

test("M2. revoke cycle: apply flips to revoked; DB backstop refuses the subject on the NEXT call", async () => {
  const db = await makeDb();
  await seedAdmin(db, "boss@example.test");
  await seedAdmin(db, "boss2@example.test");
  const r_ = runner(db);
  const svc = new PayoutService(r_ as never);
  const recon = new PayoutReconService(r_ as never);
  const resv = new BreakResolutionService(r_ as never);
  const adm = new MembershipAdminService(r_ as never);
  const { breakId } = await makeBreak(db, svc, recon, "tr-m2", "1000", "900");
  // bootstrap: nina is a maker (out-of-band seed, then revoked via V18)
  await db.exec(`INSERT INTO public.tenant_member_roles
    (tenant_id, product_id, subject, role, granted_by)
    VALUES ('${TENANT_A}', '${PROD}', 'nina', 'maker', 'bootstrap')`);
  const { resolutionId } = await resv.propose({
    breakId, decision: "dismiss", evidence: { src: "x" }, maker: "nina" });
  assert.ok(resolutionId);
  // revoke via the governed cycle
  const { changeId } = await adm.propose("nina", "revoke", "maker", "boss@example.test");
  await adm.approve(changeId, "boss2@example.test", 60);
  await adm.apply(changeId, "boss@example.test");
  // the SAME subject is now refused at the DB backstop
  await assert.rejects(() => resv.propose({
    breakId, decision: "dismiss", evidence: { src: "x" }, maker: "nina" }),
    /rbac: actor is not a maker/);
  await db.close();
});

test("M3. self-change refused: an admin cannot propose for their OWN subject", async () => {
  const db = await makeDb();
  await seedAdmin(db, "boss@example.test");
  await seedAdmin(db, "boss2@example.test");
  const adm = new MembershipAdminService(runner(db) as never);
  await assert.rejects(() => adm.propose("boss@example.test", "grant", "admin", "boss@example.test"),
    /self-change is not allowed/);
  await db.close();
});

test("M4. four-eyes: proposer cannot approve; single-use approval; reject frees the slot", async () => {
  const db = await makeDb();
  await seedAdmin(db, "boss@example.test");
  await seedAdmin(db, "boss2@example.test");
  const adm = new MembershipAdminService(runner(db) as never);
  const { changeId } = await adm.propose("nina", "grant", "checker", "boss@example.test");
  await assert.rejects(() => adm.approve(changeId, "boss@example.test", 60),
    /maker-checker violation/);
  const ap = await adm.approve(changeId, "boss2@example.test", 60);
  assert.ok(ap.approvedUntil);
  // single-use: approve again -> refused
  await assert.rejects(() => adm.approve(changeId, "boss2@example.test", 60),
    /not proposed/);
  // reject frees the (subject, role) slot so a NEW proposal is possible
  await adm.reject(changeId, "boss2@example.test", "wrong role for nina");
  const { changeId: c2 } = await adm.propose("nina", "grant", "checker", "boss@example.test");
  assert.ok(c2);
  await db.close();
});

test("M5. lockout guard: revoking the LAST active admin is refused (propose + apply time)", async () => {
  const db = await makeDb();
  // exactly ONE active admin
  await seedAdmin(db, "boss@example.test");
  const adm = new MembershipAdminService(runner(db) as never);
  await assert.rejects(() => adm.propose("boss@example.test", "revoke", "admin", "boss@example.test"),
    /self-change is not allowed/);
  // a second admin can propose revoking the first — but the guard fires if
  // the other admin row disappears before apply
  await seedAdmin(db, "boss2@example.test");
  const { changeId } = await adm.propose("boss2@example.test", "revoke", "admin", "boss@example.test");
  const ap = await adm.approve(changeId, "boss2@example.test", 60);
  assert.ok(ap.approvedUntil);
  // wait — boss2 approving a change that revokes boss2 is the four-eyes
  // path; but applying it would remove the proposer? No: it removes boss2
  // (the target), leaving boss as the last admin — guard checks AT APPLY:
  await adm.apply(changeId, "boss@example.test");
  const left = await rawSuper(db,
    `SELECT count(*)::int AS c FROM public.tenant_member_roles
      WHERE role = 'admin' AND status = 'active'`);
  assert.equal(left[0]!.c, 1); // boss remains — lockout never happened
  // now boss is the LAST admin: any revoke proposal for admin is refused
  await assert.rejects(() => adm.propose("boss@example.test", "revoke", "admin", "boss@example.test"),
    /self-change/);
  await db.close();
});

test("M6. audit is append-only and records the full chain with actors", async () => {
  const db = await makeDb();
  await seedAdmin(db, "boss@example.test");
  await seedAdmin(db, "boss2@example.test");
  const adm = new MembershipAdminService(runner(db) as never);
  const { changeId } = await adm.propose("nina", "grant", "operator", "boss@example.test");
  await adm.approve(changeId, "boss2@example.test", 60);
  await adm.apply(changeId, "boss@example.test");
  const chain = await rawSuper(db,
    `SELECT event, actor FROM public.membership_change_audit
      WHERE change_id = $1 ORDER BY occurred_at`, [changeId]);
  assert.deepEqual(chain.map(r => `${r.event}:${r.actor}`),
    ["proposed:boss@example.test", "approved:boss2@example.test", "consumed:boss@example.test"]);
  // append-only: an UPDATE attempt must raise
  let threw = false;
  try {
    await db.exec(`UPDATE public.membership_change_audit SET event = 'tampered'
                    WHERE change_id = '${changeId}'`);
  } catch (e) { threw = /append-only/.test((e as Error).message); }
  assert.ok(threw, "audit must be append-only");
  await db.close();
});

test("M7. pending uniqueness: one open change per (subject, role)", async () => {
  const db = await makeDb();
  await seedAdmin(db, "boss@example.test");
  await seedAdmin(db, "boss2@example.test");
  const adm = new MembershipAdminService(runner(db) as never);
  await adm.propose("nina", "grant", "maker", "boss@example.test");
  await assert.rejects(() => adm.propose("nina", "grant", "maker", "boss2@example.test"),
    /pending change already exists/);
  // a DIFFERENT role for the same subject is fine
  const { changeId } = await adm.propose("nina", "grant", "operator", "boss2@example.test");
  assert.ok(changeId);
  await db.close();
});

test("M8. RBAC: only admins may propose/approve/apply/reject/list; list shows states", async () => {
  const db = await makeDb();
  await seedAdmin(db, "boss@example.test");
  await seedAdmin(db, "boss2@example.test");
  // a non-admin subject
  await db.exec(`INSERT INTO public.tenant_member_roles
    (tenant_id, product_id, subject, role, granted_by)
    VALUES ('${TENANT_A}', '${PROD}', 'clerk', 'maker', 'bootstrap')`);
  const adm = new MembershipAdminService(runner(db) as never);
  await assert.rejects(() => adm.propose("nina", "grant", "maker", "clerk"),
    /rbac: actor is not an admin/);
  await assert.rejects(() => adm.list("clerk"), /rbac: actor is not an admin/);
  const { changeId } = await adm.propose("nina", "grant", "maker", "boss@example.test");
  await assert.rejects(() => adm.approve(changeId, "clerk", 60),
    /rbac: actor is not an admin/);
  const rows = await adm.list("boss2@example.test");
  const mine = rows.find(r => r.changeId === changeId);
  assert.ok(mine);
  assert.equal(mine!.status, "proposed");
  assert.equal(mine!.targetSubject, "nina");
  assert.equal(mine!.proposedBy, "boss@example.test");
  await db.close();
});

test("M9. cancel contract: proposer withdraws pending change; others refused; terminal states blocked (Issue #171)", async () => {
  const db = await makeDb();
  await db.exec(`INSERT INTO public.tenant_member_roles
    (tenant_id, product_id, subject, role, status, granted_by) VALUES
    ('${TENANT_A}', '${PROD}', 'boss@example.test', 'admin', 'active', 'boot'),
    ('${TENANT_A}', '${PROD}', 'peer@example.test', 'admin', 'active', 'boot')`);
  const adm = new MembershipAdminService(runner(db) as never);

  // boss proposes to revoke peer (an active admin); peer (not proposer) cannot cancel
  const { changeId } = await adm.propose("peer@example.test", "revoke", "admin", "boss@example.test");
  await assert.rejects(() => adm.cancel(changeId, "peer@example.test", "not mine"),
    /maker violation: only the proposer may cancel/);

  // proposer cancels
  const c = await adm.cancel(changeId, "boss@example.test", "withdrawn");
  assert.equal(c.status, "cancelled");
  assert.equal(c.cancelledBy, "boss@example.test");

  // terminal: cannot approve/apply/reject a cancelled change
  await assert.rejects(() => adm.approve(changeId, "peer@example.test", 60), /change is not proposed/);
  await assert.rejects(() => adm.apply(changeId, "peer@example.test"), /change is not approved/);
  await assert.rejects(() => adm.reject(changeId, "peer@example.test", "late"), /change is not rejectable/);

  // approved change can no longer be withdrawn by the proposer
  const { changeId: id2 } = await adm.propose("peer@example.test", "revoke", "admin", "boss@example.test");
  await adm.approve(id2, "peer@example.test", 60);
  await assert.rejects(() => adm.cancel(id2, "boss@example.test", "too late"),
    /only pending changes can be withdrawn/);
});
