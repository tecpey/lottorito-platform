import { test, before } from "node:test";
import assert from "node:assert/strict";
import { Client, type PoolClient } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parse } from "pg-connection-string";
import { buildServer } from "../src/server.js";
import { makeTenantDbPlugin, closeTenantDbs } from "../src/tenants/tenant-db-plugin.js";
import { ledgerRoutes } from "../src/ledger/routes.js";

// E2E ledger routes over the authenticated tenant path — HTTP -> session ->
// tenantDb -> RLS. Real SCRAM cluster; skip-guarded via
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
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_v29 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_v29 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_v29 (id) VALUES (1)");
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

async function provision(t: string) {
  const m = await mgmtConnect()();
  await m.query("SELECT private_creds.provision_tenant_role($1, $2)", [t, P]);
  await (m as unknown as { end: () => Promise<void> }).end();
}

async function seedAccounts(t: string) {
  const m = await mgmtConnect()();
  // tenant-scoped seed rows; RLS filters per identity
  await m.query(
    `INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code, account_type)
     VALUES ($1, $2, $3, 'CASH', 'USD', 'asset'), ($1, $2, $4, 'CLEAR', 'USD', 'clearing')
     ON CONFLICT DO NOTHING`,
    [t, P, crypto.randomUUID(), crypto.randomUUID()]);
  await (m as unknown as { end: () => Promise<void> }).end();
}

async function makeApp(): Promise<FastifyLike> {
  const tokens: Record<string, string> = { "tok-a": T_A, "tok-b": T_B };
  const app = await buildServer({
    verifySession: async (token) => {
      const org = tokens[token];
      if (!org) return null;
      return { orgId: org, sub: `${token}@example.test`, scope: P };
    },
    authenticatedPlugins: [
      makeTenantDbPlugin({ managementConnect: mgmtConnect(), ...cfg() }),
      ledgerRoutes,
    ],
  });
  await app.ready();
  return app as FastifyLike;
}

type FastifyLike = { inject(opts: any): Promise<any>; close(): Promise<void> };

const H = (t: string) => ({ authorization: `Bearer ${t}` });

test("P29-01: GET /ledger/accounts — RLS-isolated per tenant over HTTP", { skip: !DATABASE_URL }, async () => {
  await provision(T_A); await provision(T_B);
  await seedAccounts(T_A); await seedAccounts(T_B);
  const app = await makeApp();
  const a = await app.inject({ method: "GET", url: "/ledger/accounts", headers: H("tok-a") });
  assert.equal(a.statusCode, 200);
  const codesA = a.json().accounts.map((x: any) => x.account_code).sort();
  assert.deepEqual(codesA, ["CASH", "CLEAR"]);
  const b = await app.inject({ method: "GET", url: "/ledger/accounts", headers: H("tok-b") });
  assert.equal(b.statusCode, 200);
  const codesB = b.json().accounts.map((x: any) => x.account_code).sort();
  assert.deepEqual(codesB, ["CASH", "CLEAR"]); // each sees own rows only
  await closeTenantDbs(app as never); await app.close();
});

test("P29-02: POST /ledger/journals — balanced journal posts; duplicate idempotency -> 409", { skip: !DATABASE_URL }, async () => {
  const app = await makeApp();
  const acct = await app.inject({ method: "GET", url: "/ledger/accounts", headers: H("tok-a") });
  const accs = acct.json().accounts;
  const idem = `e2e-${crypto.randomUUID()}`;
  const body = {
    idempotencyKey: idem,
    effectId: crypto.randomUUID(),
    sourceEventId: crypto.randomUUID(),
    lines: [
      { line_no: 1, account_id: accs[0].account_id, currency_code: "USD", direction: "debit", amount_minor: "500" },
      { line_no: 2, account_id: accs[1].account_id, currency_code: "USD", direction: "credit", amount_minor: "500" },
    ],
  };
  const r = await app.inject({ method: "POST", url: "/ledger/journals", headers: H("tok-a"), payload: body });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(r.json().duplicate, false);
  // replay with the SAME idempotency key -> duplicate flag (or 409)
  const r2 = await app.inject({ method: "POST", url: "/ledger/journals", headers: H("tok-a"), payload: body });
  assert.ok([200, 409].includes(r2.statusCode), r2.body);
  if (r2.statusCode === 200) assert.equal(r2.json().duplicate, true);
  await closeTenantDbs(app as never); await app.close();
});

test("P29-03: unbalanced journal -> 422", { skip: !DATABASE_URL }, async () => {
  const app = await makeApp();
  const acct = await app.inject({ method: "GET", url: "/ledger/accounts", headers: H("tok-a") });
  const accs = acct.json().accounts;
  const r = await app.inject({ method: "POST", url: "/ledger/journals", headers: H("tok-a"), payload: {
    idempotencyKey: `e2e-${crypto.randomUUID()}`,
    effectId: crypto.randomUUID(),
    sourceEventId: crypto.randomUUID(),
    lines: [
      { line_no: 1, account_id: accs[0].account_id, currency_code: "USD", direction: "debit", amount_minor: "100" },
      { line_no: 2, account_id: accs[1].account_id, currency_code: "USD", direction: "credit", amount_minor: "90" },
    ],
  } });
  assert.equal(r.statusCode, 422);
  await closeTenantDbs(app as never); await app.close();
});

test("P29-04: schema validation — bad amount / bad idempotencyKey -> 400 before DB", { skip: !DATABASE_URL }, async () => {
  const app = await makeApp();
  const bad1 = await app.inject({ method: "POST", url: "/ledger/journals", headers: H("tok-a"), payload: {
    idempotencyKey: "bad key with spaces", effectId: crypto.randomUUID(), sourceEventId: crypto.randomUUID(),
    lines: [
      { line_no: 1, account_id: crypto.randomUUID(), currency_code: "USD", direction: "debit", amount_minor: "10" },
      { line_no: 2, account_id: crypto.randomUUID(), currency_code: "USD", direction: "credit", amount_minor: "10" },
    ] } });
  assert.equal(bad1.statusCode, 400);
  const bad2 = await app.inject({ method: "POST", url: "/ledger/journals", headers: H("tok-a"), payload: {
    idempotencyKey: `e2e-${crypto.randomUUID()}`, effectId: crypto.randomUUID(), sourceEventId: crypto.randomUUID(),
    lines: [
      { line_no: 1, account_id: crypto.randomUUID(), currency_code: "USD", direction: "debit", amount_minor: "10.5" },
      { line_no: 2, account_id: crypto.randomUUID(), currency_code: "USD", direction: "credit", amount_minor: "10.5" },
    ] } });
  assert.equal(bad2.statusCode, 400);
  await closeTenantDbs(app as never); await app.close();
});
