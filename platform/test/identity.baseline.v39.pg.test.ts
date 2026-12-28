import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client } from "pg";
import { readFileSync, readdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parse } from "pg-connection-string";

// LOT-PROD-USERS-001 — V39 user identity baseline: global users,
// subject anchoring (PK(subject) — no identity spoofing), fail-closed
// resolver, tenant-plane invisibility. Fresh DB, full migration set.
const HERE = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;
const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const MIGS_DIR = join(HERE, "..", "..", "db", "migrations");
const MIG = (f: string) => readFileSync(join(MIGS_DIR, f), "utf8");
const MIGS = readdirSync(MIGS_DIR).filter((f) => f.endsWith(".sql"))
  .sort((a, b) => Number(a.slice(1, a.indexOf("__"))) - Number(b.slice(1, b.indexOf("__"))));

let admin: Client;

before(async () => {
  if (!DATABASE_URL) return;
  admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_v39 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_v39 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_v39 (id) VALUES (1)");
  }
});

after(async () => {
  if (!DATABASE_URL) return;
  await admin.end();
  setTimeout(() => process.exit(0), 1200).unref();
});

test("G15-01: global user + unique email; duplicate email refused", { skip: !DATABASE_URL }, async () => {
  const uid = randomUUID();
  await admin.query("INSERT INTO platform.users (id, email, display_name) VALUES ($1,$2,$3)",
    [uid, "v39-user@example.test", "V39 User"]);
  const dup = await admin.query(
    `INSERT INTO platform.users (id, email) VALUES ($1,$2)`,
    [randomUUID(), "v39-user@example.test"]).catch((e) => ({ code: (e as { code?: string }).code }));
  assert.equal((dup as { code?: string }).code, "23505", "unique email enforced");
});

test("G15-02: subject anchors to exactly one user; re-pointing a subject is refused", { skip: !DATABASE_URL }, async () => {
  const u1 = randomUUID();
  await admin.query("INSERT INTO platform.users (id, email) VALUES ($1,$2)", [u1, "anchor-a@example.test"]);
  await admin.query("INSERT INTO platform.user_subjects (subject, user_id) VALUES ($1,$2)",
    ["sess-anchor-1", u1]);
  const u2 = randomUUID();
  await admin.query("INSERT INTO platform.users (id, email) VALUES ($1,$2)", [u2, "anchor-b@example.test"]);
  // PK(subject): a second row for the same subject is impossible
  const dup = await admin.query(
    "INSERT INTO platform.user_subjects (subject, user_id) VALUES ($1,$2)",
    ["sess-anchor-1", u2]).catch((e) => ({ code: (e as { code?: string }).code }));
  assert.equal((dup as { code?: string }).code, "23505", "subject -> exactly one user (PK)");
});

test("G15-03: resolve_user_subject fail-closed — active resolves, disabled and unknown resolve to NO row", { skip: !DATABASE_URL }, async () => {
  const u = randomUUID();
  await admin.query("INSERT INTO platform.users (id, email) VALUES ($1,$2)", [u, "resolver@example.test"]);
  await admin.query("INSERT INTO platform.user_subjects (subject, user_id) VALUES ($1,$2)", ["sess-res-1", u]);
  const ok = await admin.query("SELECT * FROM private.resolve_user_subject('sess-res-1')");
  assert.equal(ok.rows.length, 1);
  assert.equal(String(ok.rows[0].status), "active");
  // disable -> resolver returns nothing
  await admin.query("UPDATE platform.users SET status='disabled' WHERE id=$1", [u]);
  const off = await admin.query("SELECT * FROM private.resolve_user_subject('sess-res-1')");
  assert.equal(off.rows.length, 0, "disabled user resolves to NO row (fail closed)");
  // unknown subject -> nothing
  const unk = await admin.query("SELECT * FROM private.resolve_user_subject('no-such-subject')");
  assert.equal(unk.rows.length, 0);
});

test("G15-04: tenant_member_roles.user_id link is additive; existing subject rows still work", { skip: !DATABASE_URL }, async () => {
  // legacy-shaped row (subject key, no user link) still valid
  await admin.query(
    `INSERT INTO public.tenant_member_roles (tenant_id, product_id, subject, role, granted_by)
     VALUES ($1,'affiliate_agent','legacy-subject-1','maker','seed') ON CONFLICT DO NOTHING`, [T_A]);
  const legacy = await admin.query(
    `SELECT 1 FROM public.tenant_member_roles WHERE tenant_id=$1 AND subject='legacy-subject-1'`, [T_A]);
  assert.equal(legacy.rowCount, 1);
  // new link path
  const u = randomUUID();
  await admin.query("INSERT INTO platform.users (id, email) VALUES ($1,$2)", [u, "linked@example.test"]);
  await admin.query(
    `INSERT INTO public.tenant_member_roles (tenant_id, product_id, subject, role, granted_by, user_id)
     VALUES ($1,'affiliate_agent','linked-subject-1','checker','seed',$2) ON CONFLICT DO NOTHING`, [T_A, u]);
  const linked = await admin.query(
    `SELECT user_id FROM public.tenant_member_roles WHERE tenant_id=$1 AND subject='linked-subject-1'`, [T_A]);
  assert.equal(String(linked.rows[0].user_id), u);
});

test("G15-05: identity plane is platform-managed — tenant roles hold no grants", { skip: !DATABASE_URL }, async () => {
  const grants = await admin.query(
    `SELECT count(*)::int n FROM information_schema.role_table_grants
     WHERE table_schema='platform' AND table_name IN ('users','user_subjects')
       AND grantee IN ('ledger_executor','ledger_owner')`);
  assert.equal(grants.rows[0].n, 0, "no tenant-plane grants on the identity tables");
  const fn = await admin.query(
    `SELECT count(*)::int n FROM information_schema.role_usage_grants
     WHERE object_name='resolve_user_subject' AND grantee='ledger_executor'`);
  assert.equal(fn.rows[0].n, 0, "resolver not exposed to tenant sessions");
});
