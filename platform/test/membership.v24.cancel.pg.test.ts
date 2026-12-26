import { test, before } from "node:test";
import assert from "node:assert/strict";
import { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const DATABASE_URL = process.env.PAYOUT_TEST_DATABASE_URL;
const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const P = "affiliate_agent";

const GUC = (c: Client, t: string) => c.query(`SELECT set_config('app.tenant_id', '${t}', false), set_config('app.product_id', '${P}', false)`);
const first = (r: any): string => String(Object.values(r.rows[0])[0]);

async function ctx(t: string) {
  const c = new Client({ connectionString: DATABASE_URL });
  await c.connect();
  await GUC(c, t);
  return c;
}
async function seedAdmin(c: Client, t: string, s: string) {
  await c.query(`INSERT INTO public.tenant_member_roles (tenant_id, product_id, subject, role, status, granted_by)
    VALUES ('${t}', '${P}', '${s}', 'admin', 'active', 'boot') ON CONFLICT DO NOTHING`);
}

const MIGS = ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
  "V3__outbox_delivery_baseline.sql", "V4__tenant_credential_broker.sql",
  "V5__withdrawal_sufficiency_gate.sql", "V6__payout_domain_baseline.sql",
  "V7__payout_events_and_sweeper.sql", "V8__payout_reconciliation.sql",
  "V9__payout_break_resolution.sql", "V10__payout_batch_runs.sql",
  "V11__payout_execution_lanes.sql", "V12__destination_fingerprint_rehash.sql",
  "V13__recon_control_information.sql", "V14__batch_lease_takeover.sql",
  "V15__resolution_reject_and_note.sql", "V16__outbox_observability_and_requeue.sql",
  "V17__payout_break_rbac.sql", "V18__membership_admin.sql",
  "V19__tenant_role_revocation.sql", "V20__payout_batch_atomic_fencing.sql",
  "V21__preserve_payout_recon_audit_link.sql",
  "V23__membership_security_hardening.sql",
  "V24__membership_cancel_contract.sql"];
before(async () => {
  if (!DATABASE_URL) return;
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_v24 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_v24 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_v24 (id) VALUES (1)");
  }
  await admin.end();
});

test("P24-01: only the proposer can cancel a pending change", { skip: !DATABASE_URL }, async () => {
  const a = await ctx(T);
  await seedAdmin(a, T, "admin-alice");
  await seedAdmin(a, T, "admin-bob");
  const id = first(await a.query(`SELECT private.propose_member_change('admin-bob', 'revoke', 'admin', 'admin-alice')`));
  // another admin cannot cancel
  await assert.rejects(() => a.query(`SELECT private.cancel_member_change('${id}', 'admin-bob', NULL)`),
    /maker violation: only the proposer may cancel/);
  const r = await a.query(`SELECT private.cancel_member_change('${id}', 'admin-alice', 'withdrawn')`);
  const j = Object.values(r.rows[0])[0] as { status: string; cancelled_by: string };
  assert.equal(j.status, "cancelled");
  assert.equal(j.cancelled_by, "admin-alice");
  await a.end();
});

test("P24-02: approved change can no longer be withdrawn by proposer", { skip: !DATABASE_URL }, async () => {
  const a = await ctx(T);
  await seedAdmin(a, T, "admin-alice");
  await seedAdmin(a, T, "admin-bob");
  const id = first(await a.query(`SELECT private.propose_member_change('admin-bob', 'revoke', 'admin', 'admin-alice')`));
  await a.query(`SELECT private.approve_member_change('${id}', 'admin-bob', 30)`);
  await assert.rejects(() => a.query(`SELECT private.cancel_member_change('${id}', 'admin-alice', NULL)`),
    /only pending changes can be withdrawn/);
  await a.end();
});

test("P24-03: cancel races approve — exactly one terminal state wins", { skip: !DATABASE_URL }, async () => {
  const a = new Client({ connectionString: DATABASE_URL }); await a.connect();
  const b = new Client({ connectionString: DATABASE_URL }); await b.connect();
  await GUC(a, T2); await GUC(b, T2);
  await seedAdmin(a, T2, "admin-x");
  await seedAdmin(a, T2, "admin-y");
  const id = first(await a.query(`SELECT private.propose_member_change('admin-y', 'revoke', 'admin', 'admin-x')`));
  const p1 = a.query(`SELECT private.cancel_member_change('${id}', 'admin-x', 'race')`).then(() => "cancelled", e => String(e.message));
  const p2 = b.query(`SELECT private.approve_member_change('${id}', 'admin-y', 30)`).then(() => "approved", e => String(e.message));
  const [r1, r2] = await Promise.all([p1, p2]);
  const wins = [r1, r2].filter(x => x === "cancelled" || x === "approved");
  assert.equal(wins.length, 1, `exactly one terminal state (got: ${r1} | ${r2})`);
  const st = await a.query(`SELECT status FROM public.tenant_member_changes WHERE change_id='${id}'`);
  assert.equal(st.rows[0].status, wins.includes("cancelled") ? "cancelled" : "approved");
  await a.end(); await b.end();
});

test("P24-04: cancelled change cannot be approved, applied, or rejected", { skip: !DATABASE_URL }, async () => {
  const a = await ctx(T);
  await seedAdmin(a, T, "admin-alice");
  await seedAdmin(a, T, "admin-bob");
  const id = first(await a.query(`SELECT private.propose_member_change('admin-dave', 'grant', 'admin', 'admin-alice')`));
  await a.query(`SELECT private.cancel_member_change('${id}', 'admin-alice', NULL)`);
  await assert.rejects(() => a.query(`SELECT private.approve_member_change('${id}', 'admin-bob', 30)`), /change is not proposed/);
  await assert.rejects(() => a.query(`SELECT private.apply_member_change('${id}', 'admin-bob')`), /change is not approved/);
  await assert.rejects(() => a.query(`SELECT private.reject_member_change('${id}', 'admin-bob', 'late')`), /change is not rejectable/);
  const audit = await a.query(`SELECT detail FROM public.membership_change_audit WHERE change_id='${id}' AND event='cancelled'`);
  assert.equal((audit.rows[0].detail as any).session_user, "postgres");
  await a.end();
});
