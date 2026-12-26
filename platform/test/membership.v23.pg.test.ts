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
const T3 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const P = "affiliate_agent";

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
  "V23__membership_security_hardening.sql"];

before(async () => {
  if (!DATABASE_URL) return;
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_v23 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_v23 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_v23 (id) VALUES (1)");
  }
  await admin.end();
});

const GUC = (c: Client, t: string) => c.query(`SELECT set_config('app.tenant_id', '${t}', false), set_config('app.product_id', '${P}', false)`);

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
const first = (r: any): string => String(Object.values(r.rows[0])[0]);

test('P23-01: proposer cannot reject their own change (P13-01 closed)', { skip: !DATABASE_URL }, async () => {
  const a = await ctx(T);
  await seedAdmin(a, T, 'admin-alice');
  await seedAdmin(a, T, 'admin-bob');
  const id = first(await a.query(`SELECT private.propose_member_change('admin-bob', 'revoke', 'admin', 'admin-alice')`));
  await assert.rejects(() => a.query(`SELECT private.reject_member_change('${id}', 'admin-alice', 'self-reject')`),
    /maker-checker violation: proposer cannot reject own change/);
  const r = await a.query(`SELECT private.reject_member_change('${id}', 'admin-bob', 'not needed now')`);
  const rejected = Object.values(r.rows[0])[0] as { status: string };
  assert.equal(rejected.status, 'rejected');
  await a.end();
});

test('P23-02: concurrent applies cannot remove the last admin (P13-03 closed)', { skip: !DATABASE_URL }, async () => {
  const a = new Client({ connectionString: DATABASE_URL }); await a.connect();
  const b = new Client({ connectionString: DATABASE_URL }); await b.connect();
  await GUC(a, T2); await GUC(b, T2);
  await seedAdmin(a, T2, 'admin-x');
  await seedAdmin(a, T2, 'admin-y');
  // two pending revokes (different targets), each proposed when 2 admins exist
  const idY = first(await a.query(`SELECT private.propose_member_change('admin-y', 'revoke', 'admin', 'admin-x')`));
  const idX = first(await a.query(`SELECT private.propose_member_change('admin-x', 'revoke', 'admin', 'admin-y')`));
  await a.query(`SELECT private.approve_member_change('${idY}', 'admin-y', 30)`);
  await b.query(`SELECT private.approve_member_change('${idX}', 'admin-x', 30)`);
  const p1 = a.query(`SELECT private.apply_member_change('${idY}', 'admin-x')`).then(() => 'okY', e => String(e.message));
  const p2 = b.query(`SELECT private.apply_member_change('${idX}', 'admin-y')`).then(() => 'okX', e => String(e.message));
  const [r1, r2] = await Promise.all([p1, p2]);
  const okCount = [r1, r2].filter(x => x.startsWith('ok')).length;
  assert.equal(okCount, 1, `exactly one apply succeeds (got: ${r1} | ${r2})`);
  // invariant: at least one active admin remains
  const left = await a.query(`SELECT count(*)::int AS n FROM public.tenant_member_roles WHERE tenant_id='${T2}' AND product_id='${P}' AND role='admin' AND status='active'`);
  assert.equal(left.rows[0].n, 1, `exactly one admin remains (got ${left.rows[0].n})`);
  await a.end(); await b.end();
});

test('P23-03: session_user recorded alongside claimed actor (P13-02 detection)', { skip: !DATABASE_URL }, async () => {
  const a = await ctx(T3);
  await seedAdmin(a, T3, 'admin-alice');
  await seedAdmin(a, T3, 'admin-bob');
  const id = first(await a.query(`SELECT private.propose_member_change('admin-carol', 'grant', 'admin', 'admin-alice')`));
  await a.query(`SELECT private.approve_member_change('${id}', 'admin-bob', 30)`);
  await a.query(`SELECT private.apply_member_change('${id}', 'admin-alice')`);
  const audit = await a.query(`SELECT detail FROM public.membership_change_audit WHERE change_id='${id}' AND event='consumed'`);
  assert.equal(audit.rows[0].detail.session_user, 'postgres');
  // regression: reject without reason still refused
  const id2 = first(await a.query(`SELECT private.propose_member_change('admin-dave', 'grant', 'admin', 'admin-alice')`));
  await assert.rejects(() => a.query(`SELECT private.reject_member_change('${id2}', 'admin-bob', NULL)`), /reason is required/);
  await a.end();
});
