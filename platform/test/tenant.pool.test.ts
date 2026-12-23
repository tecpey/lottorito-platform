/**
 * TenantPool integration tests — P1 audit findings PB2/PB3/PB5 (LOT-P1).
 *
 * The pool was previously UNTESTED (audit finding PB2) and its header
 * comment claimed an assert-clean check that did not exist (PB3). These
 * tests exercise the REAL pg driver over the REAL wire protocol against an
 * in-process PGlite socket server:
 *
 *  1. checkout runs the callback inside a transaction with the tenant GUC set;
 *  2. the GUC dies with the transaction (SET LOCAL) — next checkout on the
 *     SAME pooled connection must not see the previous tenant (no leak);
 *  3. cross-tenant concurrency stays isolated (PB5);
 *  4. a failing callback ROLLs BACK — no partial writes escape;
 *  5. malformed tenant id fails closed BEFORE any SQL runs.
 *
 * Note: TenantPool is the trusted-backend path (shared role + GUC). The
 * per-tenant-login path (session_user identity) is the broker integration,
 * which is owner-gated (PB1) — see the P1 audit report.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TenantPool } from "../src/tenants/pool.js";
import { runWithTenant, type TenantContext } from "../src/tenants/context.js";
import { startPgliteServer, type PgliteServer } from "./helpers/pglite-server.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");

const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TENANT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROD = "affiliate_agent";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const CTX_A: TenantContext = { tenantId: TENANT_A, subject: "a@t", productScope: PROD };
const CTX_B: TenantContext = { tenantId: TENANT_B, subject: "b@t", productScope: PROD };

async function makeDbWithAccounts(): Promise<{ db: PGlite; srv: PgliteServer }> {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await db.exec(MIG("V1__tenant_rls_baseline.sql"));
  await db.exec(MIG("V2__ledger_baseline.sql"));
  // seed: two accounts for A (RLS-visible), none for B
  await db.exec(`
    INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code, account_type) VALUES
      ('${TENANT_A}', '${PROD}', '11111111-1111-4111-8111-111111111101', 'A-CASH', 'USD', 'asset'),
      ('${TENANT_A}', '${PROD}', '11111111-1111-4111-8111-111111111102', 'A-CLEAR', 'USD', 'asset');
  `);
  const srv = await startPgliteServer(db);
  return { db, srv };
}

/** The trusted-backend path runs as ledger_executor (production pattern);
 * a superuser connection would bypass RLS and prove nothing.
 * Contract (audit-verified): the pool sets app.tenant_id; the SERVICE sets
 * app.product_id (payout service.ts:96) — both GUCs gate the V2 policies. */
const countAccounts = (c: { query: (s: string, p?: unknown[]) => Promise<{ rows: { c: number }[] }> }) =>
  c.query("SELECT set_config($1,$2,true)", ["app.product_id", PROD])
    .then(() => c.query("SET LOCAL ROLE ledger_executor"))
    .then(() => c.query("SELECT count(*)::int AS c FROM public.ledger_accounts"))
    .then(r => r.rows[0]!.c);

test("pool: callback runs inside a tx with the tenant GUC set; RLS scopes visibility", async () => {
  const { db, srv } = await makeDbWithAccounts();
  const pool = new TenantPool({ connectionString: `postgres://postgres@127.0.0.1:${srv.port}/postgres` });
  const seen = await runWithTenant(CTX_A, () =>
    pool.withTenantTransaction(async (c) => {
      const guc = await c.query<{ v: string | null }>("SELECT current_setting('app.tenant_id', true) AS v");
      return { guc: guc.rows[0]!.v, count: await countAccounts(c) };
    }));
  assert.equal(seen.guc, TENANT_A);
  assert.equal(seen.count, 2); // A's rows visible through RLS
  await pool.close(); await srv.close(); await db.close();
});

test("pool: GUC dies with the tx — same pooled connection must not leak the previous tenant", async () => {
  const { db, srv } = await makeDbWithAccounts();
  const pool = new TenantPool({ connectionString: `postgres://postgres@127.0.0.1:${srv.port}/postgres` });
  // checkout 1: tenant A, then release the connection back to the pool
  await runWithTenant(CTX_A, () => pool.withTenantTransaction(async (c) => {
    await countAccounts(c);
  }));
  // checkout 2 (likely the SAME pooled connection): A must not appear
  const leaked = await runWithTenant(CTX_B, () => pool.withTenantTransaction(async (c) => {
    const guc = await c.query<{ v: string | null }>("SELECT current_setting('app.tenant_id', true) AS v");
    return { guc: guc.rows[0]!.v, count: await countAccounts(c) };
  }));
  assert.equal(leaked.guc, TENANT_B);      // set fresh by THIS checkout
  assert.equal(leaked.count, 0);           // B sees nothing — no A leak
  await pool.close(); await srv.close(); await db.close();
});

test("pool: concurrent A/B checkouts stay isolated (PB5)", async () => {
  const { db, srv } = await makeDbWithAccounts();
  const pool = new TenantPool({ connectionString: `postgres://postgres@127.0.0.1:${srv.port}/postgres`, max: 2 });
  const [ra, rb] = await Promise.all([
    runWithTenant(CTX_A, () => pool.withTenantTransaction(countAccounts)),
    runWithTenant(CTX_B, () => pool.withTenantTransaction(countAccounts)),
  ]);
  assert.equal(ra, 2);
  assert.equal(rb, 0);
  await pool.close(); await srv.close(); await db.close();
});

test("pool: a failing callback rolls back — no partial writes escape", async () => {
  const { db, srv } = await makeDbWithAccounts();
  const pool = new TenantPool({ connectionString: `postgres://postgres@127.0.0.1:${srv.port}/postgres` });
  await assert.rejects(() => runWithTenant(CTX_A, () => pool.withTenantTransaction(async (c) => {
    await c.query(
      "INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code, account_type) VALUES ($1,$2,$3,$4,$5,$6)",
      [TENANT_A, PROD, "11111111-1111-4111-8111-111111111103", "A-EXTRA", "USD", "asset"]);
    throw new Error("boom mid-transaction");
  })), /boom/);
  // after rollback the extra row must not exist
  const n = await db.query<{ c: number }>("SELECT count(*)::int AS c FROM public.ledger_accounts");
  assert.equal(n.rows[0]!.c, 2);
  await pool.close(); await srv.close(); await db.close();
});

test("pool: malformed tenant id fails closed BEFORE any SQL runs", async () => {
  const { db, srv } = await makeDbWithAccounts();
  const pool = new TenantPool({ connectionString: `postgres://postgres@127.0.0.1:${srv.port}/postgres` });
  const bad: TenantContext = { tenantId: "not-a-uuid", subject: "x", productScope: PROD };
  await assert.rejects(() => runWithTenant(bad, () => pool.withTenantTransaction(async () => 1)),
    /not a valid UUID/);
  await pool.close(); await srv.close(); await db.close();
});
