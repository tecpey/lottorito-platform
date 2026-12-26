import { test, before } from "node:test";
import assert from "node:assert/strict";
import { Client } from "pg";
import { parse } from "pg-connection-string";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  issueTenantCredential,
  revokeTenantCredential,
} from "../src/tenants/credential-issuer.js";
import { tenantRoleName, provisionTenantRole } from "../src/tenants/credential-broker.js";

// Real-PostgreSQL credential issuance test (V25) — runs against a cluster
// whose pg_hba enforces scram-sha-256, so LOGIN credentials are exercised
// END-TO-END: the tenant role actually authenticates with the minted secret.
// Skip-guarded: set TENANT_CRED_TEST_DATABASE_URL to enable.
const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const P = "affiliate_agent";
const ROLE_A = tenantRoleName(T_A, P);
const ROLE_B = tenantRoleName(T_B, P);

const MIGS = ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
  "V3__outbox_delivery_baseline.sql", "V4__tenant_credential_broker.sql",
  "V25__tenant_credential_issuance.sql"];

before(async () => {
  if (!DATABASE_URL) return;
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_v25 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_v25 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_v25 (id) VALUES (1)");
  }
  // two tenants with one ledger account each
  await admin.query(`
    INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code, account_type) VALUES
      ('${T_A}', '${P}', '11111111-1111-4111-8111-111111111101', 'A-CASH', 'USD', 'asset'),
      ('${T_B}', '${P}', '22222222-2222-4222-8222-222222222201', 'B-CASH', 'USD', 'asset')
    ON CONFLICT DO NOTHING`);
  await provisionTenantRole(admin as never, T_A, P);
  await provisionTenantRole(admin as never, T_B, P);
  await admin.end();
});

/** Management connection (migration owner) for broker/issuer calls. */
async function mgmt() {
  const c = new Client({ connectionString: DATABASE_URL });
  await c.connect();
  return c;
}

/** Connect AS a tenant role with its minted password (real SCRAM auth). */
async function asTenant(role: string, password: string) {
  const base = parse(DATABASE_URL!) as unknown as import("pg").ClientConfig;
  const c = new Client({ ...base, user: role, password });
  await c.connect();
  return c;
}

test("P25-01: issued credential authenticates via real SCRAM; session_user is the tenant role; RLS keyed on it", { skip: !DATABASE_URL }, async () => {
  const m = await mgmt();
  const cred = await issueTenantCredential(m as never, T_A, P);
  assert.equal(cred.roleName, ROLE_A);
  assert.match(cred.password, /^[A-Za-z0-9_-]{43}$/);
  const s = await asTenant(ROLE_A, cred.password);
  const who = await s.query("SELECT session_user");
  assert.equal(who.rows[0].session_user, ROLE_A);
  // sees own row, never tenant B's
  const rows = await s.query("SELECT account_code FROM public.ledger_accounts ORDER BY account_code");
  assert.deepEqual(rows.rows.map((r: any) => r.account_code), ["A-CASH"]);
  await s.end();

  // forged GUC gains nothing: label B, identity still A
  await s2forged(cred.password);
  await m.end();
});
async function s2forged(password: string) {
  const c = await asTenant(ROLE_A, password);
  await c.query("SELECT set_config('app.tenant_id', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', false)");
  const rows = await c.query("SELECT account_code FROM public.ledger_accounts ORDER BY account_code");
  assert.deepEqual(rows.rows.map((r: any) => r.account_code), ["A-CASH"], "forged GUC must not cross tenants");
  await c.end();
}

test("P25-02: wrong password is rejected by the server (SCRAM failure)", { skip: !DATABASE_URL }, async () => {
  const m = await mgmt();
  const cred = await issueTenantCredential(m as never, T_B, P);
  await assert.rejects(() => asTenant(ROLE_B, cred.password.slice(0, 42) + "X"),
    /password authentication failed|authentication failed/i);
  await m.end();
});

test("P25-03: rotation — old password stops working, new one works; audit keeps fingerprints only", { skip: !DATABASE_URL }, async () => {
  const m = await mgmt();
  const c1 = await issueTenantCredential(m as never, T_A, P);
  const c2 = await issueTenantCredential(m as never, T_A, P); // rotate
  assert.notEqual(c1.password, c2.password);
  // old secret rejected
  await assert.rejects(() => asTenant(ROLE_A, c1.password), /password authentication failed|authentication failed/i);
  // new secret works
  const s = await asTenant(ROLE_A, c2.password);
  assert.equal((await s.query("SELECT session_user")).rows[0].session_user, ROLE_A);
  await s.end();
  // audit: fingerprint matches sha256(new), no plaintext column exists
  const audit = await m.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema='private_creds' AND table_name='credential_issuance'`);
  const cols = audit.rows.map((r: any) => r.column_name);
  assert.ok(!cols.includes("password") && !cols.includes("secret"), "no plaintext column may exist");
  const fp = await m.query(
    `SELECT password_fp, action FROM private_creds.credential_issuance
      WHERE tenant_id=$1 AND product_id=$2 ORDER BY id DESC LIMIT 2`, [T_A, P]);
  assert.equal(fp.rows[0].action, "issue");
  const { createHash } = await import("node:crypto");
  assert.equal(fp.rows[0].password_fp, createHash("sha256").update(c2.password, "utf8").digest("hex"));
  await m.end();
});

test("P25-04: revoke -> NOLOGIN; new logins with the old secret fail; already-open session unaffected until it ends", { skip: !DATABASE_URL }, async () => {
  const m = await mgmt();
  const cred = await issueTenantCredential(m as never, T_B, P);
  const live = await asTenant(ROLE_B, cred.password);
  await revokeTenantCredential(m as never, T_B, P);
  // already-open connection keeps working (documented semantics)
  const rows = await live.query("SELECT count(*)::int AS n FROM public.ledger_accounts");
  assert.equal(rows.rows[0].n, 1);
  await live.end();
  // NEW authentication with the same secret now fails
  await assert.rejects(() => asTenant(ROLE_B, cred.password),
    /password authentication failed|authentication failed|role .* is not permitted to log in/i);
  const st = await m.query("SELECT rolcanlogin FROM pg_roles WHERE rolname=$1", [ROLE_B]);
  assert.equal(st.rows[0].rolcanlogin, false);
  const ev = await m.query(
    `SELECT action FROM private_creds.credential_issuance
      WHERE tenant_id=$1 AND product_id=$2 ORDER BY id DESC LIMIT 1`, [T_B, P]);
  assert.equal(ev.rows[0].action, "revoke");
  await m.end();
});

test("P25-05: privilege gate — a tenant role can neither issue nor revoke credentials", { skip: !DATABASE_URL }, async () => {
  const m = await mgmt();
  const cred = await issueTenantCredential(m as never, T_A, P);
  const s = await asTenant(ROLE_A, cred.password);
  await assert.rejects(() =>
      s.query("SELECT private_creds.issue_tenant_credential($1, $2, $3)",
        [T_B, P, "x".repeat(43)]),
    /permission denied/);
  await assert.rejects(() =>
      s.query("SELECT private_creds.revoke_tenant_credential($1, $2)", [T_B, P]),
    /permission denied/);
  await s.end();
  await m.end();
});

test("P25-06: fail-closed inputs — short password and unknown binding are refused", { skip: !DATABASE_URL }, async () => {
  const m = await mgmt();
  await assert.rejects(() =>
      m.query("SELECT private_creds.issue_tenant_credential($1, $2, $3)",
        [T_A, P, "tooshort"]),
    /43-char password/);
  await assert.rejects(() =>
      m.query("SELECT private_creds.issue_tenant_credential($1, $2, $3)",
        ["cccccccc-cccc-4ccc-8ccc-cccccccccccc", P, "x".repeat(43)]),
    /no provisioned role binding/);
  await m.end();
});
