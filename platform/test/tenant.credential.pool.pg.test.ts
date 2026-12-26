import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client } from "pg";
import { parse } from "pg-connection-string";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { runWithTenant, type TenantContext } from "../src/tenants/context.js";
import { provisionTenantRole } from "../src/tenants/credential-broker.js";
import {
  issueTenantCredential,
  revokeTenantCredential,
} from "../src/tenants/credential-issuer.js";
import { TenantCredentialPool } from "../src/tenants/tenant-credential-pool.js";

// TenantCredentialPool integration test — REAL SCRAM logins per tenant.
// Skip-guarded via TENANT_CRED_TEST_DATABASE_URL (cluster with
// scram-sha-256 in pg_hba; the shared migration-owned cluster is not
// suitable because roles there are migration-owned).
const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const P = "affiliate_agent";
const ROLE_A = `lot_${T_A.replace(/-/g, "")}_${P}`;
const ROLE_B = `lot_${T_B.replace(/-/g, "")}_${P}`;

function hostPort() {
  const cfg = parse(DATABASE_URL!) as unknown as import("pg").ClientConfig;
  return { host: cfg.host || "/workspace/pgdata/scram-cluster", port: Number(cfg.port || 5432), database: cfg.database || "postgres" };
}

const MIGS = ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
  "V3__outbox_delivery_baseline.sql", "V4__tenant_credential_broker.sql",
  "V25__tenant_credential_issuance.sql"];

before(async () => {
  if (!DATABASE_URL) return;
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_v25pool (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_v25pool WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_v25pool (id) VALUES (1)");
  }
  await admin.query(`
    INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code, account_type) VALUES
      ('${T_A}', '${P}', '11111111-1111-4111-8111-111111111101', 'A-CASH', 'USD', 'asset'),
      ('${T_B}', '${P}', '22222222-2222-4222-8222-222222222201', 'B-CASH', 'USD', 'asset')
    ON CONFLICT DO NOTHING`);
  await provisionTenantRole(admin as never, T_A, P);
  await provisionTenantRole(admin as never, T_B, P);
  await admin.end();
});

async function mgmt() {
  const c = new Client({ connectionString: DATABASE_URL });
  await c.connect();
  return c;
}

const CTX_A: TenantContext = { tenantId: T_A, subject: "a@example.test", productScope: "affiliate_agent" };
const CTX_B: TenantContext = { tenantId: T_B, subject: "b@example.test", productScope: "affiliate_agent" };

test("P26-01: dedicated pools authenticate as tenant roles; concurrent A/B transactions stay isolated", { skip: !DATABASE_URL }, async () => {
  const m = await mgmt();
  const credA = await issueTenantCredential(m as never, T_A, P);
  const credB = await issueTenantCredential(m as never, T_B, P);
  const { host, port, database } = hostPort();
  const poolA = new TenantCredentialPool({ tenantId: T_A, productId: P, roleName: credA.roleName, password: credA.password, host, port, database });
  const poolB = new TenantCredentialPool({ tenantId: T_B, productId: P, roleName: credB.roleName, password: credB.password, host, port, database });

  const [rA, rB] = await Promise.all([
    runWithTenant(CTX_A, () => poolA.withTenantTransaction(async (c) => {
      const w = await c.query("SELECT session_user AS su");
      assert.equal(w.rows[0].su, ROLE_A);
      return (await c.query("SELECT account_code FROM public.ledger_accounts")).rows.map((r: any) => r.account_code);
    })),
    runWithTenant(CTX_B, () => poolB.withTenantTransaction(async (c) => {
      const w = await c.query("SELECT session_user AS su");
      assert.equal(w.rows[0].su, ROLE_B);
      return (await c.query("SELECT account_code FROM public.ledger_accounts")).rows.map((r: any) => r.run = r.account_code);
    })),
  ]);
  assert.deepEqual(rA, ["A-CASH"]);
  assert.deepEqual(rB, ["B-CASH"]);

  await poolA.close(); await poolB.close(); await m.end();
});

test("P26-02: cross-context mismatch fails closed (tenant B context on pool A)", { skip: !DATABASE_URL }, async () => {
  const m = await mgmt();
  const credA = await issueTenantCredential(m as never, T_A, P);
  const { host, port, database } = hostPort();
  const poolA = new TenantCredentialPool({ tenantId: T_A, productId: P, roleName: credA.roleName, password: credA.password, host, port, database });
  await assert.rejects(() =>
      runWithTenant(CTX_B, () => poolA.withTenantTransaction(async () => "x")),
    /tenant context does not match this credential pool/);
  await poolA.close(); await m.end();
});

test("P26-03: writes go through RLS with the real session identity; tenant cannot stamp another tenant's rows", { skip: !DATABASE_URL }, async () => {
const m = await mgmt();
  const credA = await issueTenantCredential(m as never, T_A, P);
  const { host, port, database } = hostPort();
  const poolA = new TenantCredentialPool({ tenantId: T_A, productId: P, roleName: credA.roleName, password: credA.password, host, port, database });
  // insert as tenant A works
  await runWithTenant(CTX_A, () => poolA.withTenantTransaction(async (c) => {
    await c.query(`INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code, account_type)
      VALUES ('${T_A}', '${P}', '11111111-1111-4111-8111-111111111102', 'A-CLEAR', 'USD', 'clearing')`);
  }));
  // cross-tenant stamping is rejected by RLS (WITH CHECK)
  await assert.rejects(() =>
      runWithTenant(CTX_A, () => poolA.withTenantTransaction(async (c) => {
        await c.query(`INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code, account_type)
          VALUES ('${T_B}', '${P}', '22222222-2222-4222-8222-222222222202', 'EVIL', 'USD', 'asset')`);
      })),
    /row-level security|violates row-level/i);
  // tenant B still sees only its own rows (now 2 rows for A, 1 for B)
  const credB = await issueTenantCredential(m as never, T_B, P);
  const poolB = new TenantCredentialPool({ tenantId: T_B, productId: P, roleName: credB.roleName, password: credB.password, host, port, database });
  const nB = await runWithTenant(CTX_B, () => poolB.withTenantTransaction(async (c) =>
    (await c.query("SELECT count(*)::int AS n FROM public.ledger_accounts")).rows[0].n));
  assert.equal(nB, 1);
  await poolA.close(); await poolB.close(); await m.end();
});

test("P26-04: revoke -> pool credential stops working for NEW checkouts; close() is the documented remedy", { skip: !DATABASE_URL }, async () => {
  const m = await mgmt();
  const credA = await issueTenantCredential(m as never, T_A, P);
  const { host, port, database } = hostPort();
  const poolA = new TenantCredentialPool({ tenantId: T_A, productId: P, roleName: credA.roleName, password: credA.password, host, port, database });
  assert.ok(await poolA.healthy());
  await revokeTenantCredential(m as never, T_A, P);
  // idle-timeout keeps old connections; force a fresh checkout after ending all
  await poolA.close();
  const poolA2 = new TenantCredentialPool({ tenantId: T_A, productId: P, roleName: credA.roleName, password: credA.password, host, port, database });
  assert.equal(await poolA2.healthy(), false, "new checkouts with the revoked secret must fail");
  await poolA2.close().catch(() => {});
  await m.end();
});

test("P26-05: pool keeps working across many sequential checkouts (no context bleed)", { skip: !DATABASE_URL }, async () => {
  const m = await mgmt();
  const credA = await issueTenantCredential(m as never, T_A, P);
  const { host, port, database } = hostPort();
  const poolA = new TenantCredentialPool({ tenantId: T_A, productId: P, roleName: credA.roleName, password: credA.password, host, port, database, max: 2 });
  for (let i = 0; i < 12; i++) {
    const su = await runWithTenant(CTX_A, () => poolA.withTenantTransaction(async (c) =>
      (await c.query("SELECT session_user AS su")).rows[0].su));
    assert.equal(su, ROLE_A);
  }
  await poolA.close(); await m.end();
});

after(async () => { /* pools closed in-test */ });
