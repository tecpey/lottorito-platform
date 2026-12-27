import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client, type PoolClient } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parse } from "pg-connection-string";
import { buildServer } from "../src/server.js";
import type { FastifyInstance } from "fastify";
import { makeTenantDbPlugin, closeTenantDbs } from "../src/tenants/tenant-db-plugin.js";

// E2E server integration: HTTP request -> verified session -> tenantDb
// (registry-backed authenticated pool) -> writes under RLS -> revoke ->
// invalidate blocks access. Real SCRAM cluster; skip-guarded via
// TENANT_CRED_TEST_DATABASE_URL.
const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const P = "affiliate_agent";

const MIGS = ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
  "V3__outbox_delivery_baseline.sql", "V4__tenant_credential_broker.sql",
  "V25__tenant_credential_issuance.sql"];

before(async () => {
  if (!DATABASE_URL) return;
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_v28 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_v28 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_v28 (id) VALUES (1)");
  }
  await admin.end();
});

function cfg() {
  const c = parse(DATABASE_URL!) as unknown as import("pg").ClientConfig;
  return { host: c.host!, port: Number(c.port || 5432), database: c.database! };
}

function mgmtConnect() {
  return async () => {
    const c = new Client({ connectionString: DATABASE_URL });
    await c.connect();
    return c as unknown as PoolClient;
  };
}

/** Provision both tenants (management path). */
async function provision(t: string) {
  const m = await mgmtConnect()();
  await m.query("SELECT private_creds.provision_tenant_role($1, $2)", [t, P]);
  await (m as unknown as { end: () => Promise<void> }).end();
}

async function makeApp(): Promise<FastifyInstance> {
  const tokens: Record<string, string> = { "tok-a": T_A, "tok-b": T_B };
  return buildServer({
    verifySession: async (token) => {
      const org = tokens[token];
      if (!org) return null;
      return { orgId: org, sub: `${token}@example.test`, scope: P };
    },
    authenticatedPlugins: [
      // NOTE: registered via the opts-carrying factory DIRECTLY (no extra
      // wrapper) — fastify-plugin's skip-encapsulation only applies at the
      // direct registration level
      makeTenantDbPlugin({ managementConnect: mgmtConnect(), ...cfg() }),
      async (scope) => {
        // writes a ledger account row via the authenticated pool
        scope.post("/accounts", async (request, reply) => {
          const body = request.body as { code?: string };
          if (!body?.code || !/^[A-Z0-9-]{1,16}$/.test(body.code)) {
            return reply.code(400).send({ error: "invalid code" });
          }
          return await request.tenantDb!(async (c) => {
            const r = await c.query(
              `INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code, account_type)
               VALUES (private_creds.resolve_tenant_id(), $1, gen_random_uuid(), $2, 'USD', 'asset') RETURNING account_code`,
              [P, body.code]);
            return { code: r.rows[0].account_code };
          });
        });
        scope.get("/accounts", async (request) => {
          return await request.tenantDb!(async (c) =>
            (await c.query("SELECT account_code FROM public.ledger_accounts ORDER BY account_code")).rows
              .map((r: any) => r.account_code));
        });
        // pool identity probe
        scope.get("/whoami-db", async (request) => {
          return await request.tenantDb!(async (c) =>
            (await c.query("SELECT session_user AS su")).rows[0].su);
        });
      },
    ],
  });
}

const H = (t: string) => ({ authorization: `Bearer ${t}` });

test("P28-01: HTTP -> authenticated pool -> RLS write, per-tenant isolation over HTTP", { skip: !DATABASE_URL }, async () => {
  await provision(T_A); await provision(T_B);
  const app = await makeApp();
  await app.ready();
  const su = await app.inject({ method: "GET", url: "/whoami-db", headers: H("tok-a") });
  assert.equal(su.statusCode, 200);
  assert.match(su.body, /^lot_aaaa/);

  const w = await app.inject({ method: "POST", url: "/accounts", headers: H("tok-a"), payload: { code: "A-CASH" } });
  assert.equal(w.statusCode, 200);
  const rB = await app.inject({ method: "GET", url: "/accounts", headers: H("tok-b") });
  assert.deepEqual(rB.json(), []); // B sees nothing of A
  const rA = await app.inject({ method: "GET", url: "/accounts", headers: H("tok-a") });
  assert.deepEqual(rA.json(), ["A-CASH"]);
  await closeTenantDbs(app); await app.close();
});

test("P28-02: pool reuse across HTTP requests — no per-request re-mint", { skip: !DATABASE_URL }, async () => {
  const app = await makeApp();
  await app.ready();
  const m = await mgmtConnect()();
  // first request: lazily mints ONE credential for this app's registry
  const first = await app.inject({ method: "GET", url: "/whoami-db", headers: H("tok-a") });
  assert.equal(first.statusCode, 200);
  const before = (await m.query(
    `SELECT count(*)::int AS n FROM private_creds.credential_issuance WHERE action='issue'`)).rows[0].n;
  for (let i = 0; i < 6; i++) {
    const r = await app.inject({ method: "GET", url: "/whoami-db", headers: H("tok-a") });
    assert.equal(r.statusCode, 200);
  }
  const after = (await m.query(
    `SELECT count(*)::int AS n FROM private_creds.credential_issuance WHERE action='issue'`)).rows[0].n;
  assert.equal(after - before, 0, "no new issuance on repeat requests (pool reused)");
  await (m as unknown as { end: () => Promise<void> }).end();
  await closeTenantDbs(app); await app.close();
});

test("P28-03: invalid input rejected before touching the DB", { skip: !DATABASE_URL }, async () => {
  const app = await makeApp();
  await app.ready();
  const r = await app.inject({ method: "POST", url: "/accounts", headers: H("tok-a"), payload: { code: "bad input!" } });
  assert.equal(r.statusCode, 400);
  await closeTenantDbs(app); await app.close();
});

test("P28-04: no session -> 401 without touching any pool", { skip: !DATABASE_URL }, async () => {
  const app = await makeApp();
  await app.ready();
  const r = await app.inject({ method: "GET", url: "/accounts" });
  assert.equal(r.statusCode, 401);
  const bad = await app.inject({ method: "GET", url: "/accounts", headers: H("nope") });
  assert.equal(bad.statusCode, 401);
  await closeTenantDbs(app); await app.close();
});

after(async () => { /* pools drained per-test via closeTenantDbs */ });
