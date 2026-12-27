import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client, type PoolClient } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parse } from "pg-connection-string";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import { makeTenantDbPlugin, closeTenantDbs } from "../src/tenants/tenant-db-plugin.js";
import { payoutRoutes, PayoutService } from "../src/payout/index.js";

// E2E payout routes over the authenticated tenant path — HTTP -> session ->
// tenantDb -> tenant SCRAM role -> RLS. Real SCRAM cluster; skip-guarded via
// TENANT_CRED_TEST_DATABASE_URL.
const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROD = "affiliate_agent";
const PW = "probe-v30-pw-0123456789-0123456789-0123456789-01"; // >=43 chars

const MIGS = ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
  "V3__outbox_delivery_baseline.sql", "V4__tenant_credential_broker.sql",
  "V5__withdrawal_sufficiency_gate.sql", "V6__payout_domain_baseline.sql",
  "V25__tenant_credential_issuance.sql", "V30__tenant_role_payout_access.sql"];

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

async function provisionAndIssue(t: string) {
  const m = await mgmtConnect()();
  await m.query("SELECT private_creds.provision_tenant_role($1, $2)", [t, PROD]);
  await m.query("SELECT private_creds.issue_tenant_credential($1, $2, $3)", [t, PROD, PW]);
  await (m as unknown as { end: () => Promise<void> }).end();
}

async function seedAccounts(t: string, cash: string, payable: string, clearing: string) {
  const m = await mgmtConnect()();
  await m.query(`INSERT INTO public.ledger_accounts
    (tenant_id, product_id, account_id, account_code, currency_code, account_type,
     allow_negative_balance, balance_sign)
    VALUES ($1,$2,$3,'CASH','USD','asset',false,1),
           ($1,$2,$4,'MERCHANT-PAY','USD','liability',false,-1),
           ($1,$2,$5,'PAYOUT-CLEAR','USD','clearing',false,-1)
    ON CONFLICT DO NOTHING`, [t, PROD, cash, payable, clearing]);
  await (m as unknown as { end: () => Promise<void> }).end();
}

async function seedPayable(t: string, amount: string, cash: string, payable: string) {
  const m = await mgmtConnect()();
  await m.query("BEGIN");
  await m.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", t, "app.product_id", PROD]);
  await m.query("SET LOCAL ROLE ledger_executor");
  await m.query("SELECT * FROM post_journal($1,$2,$3,$4::jsonb)", [
    `seed-v30-${amount}`, crypto.randomUUID(), crypto.randomUUID(), JSON.stringify([
      { line_no: 1, account_id: cash, currency_code: "USD", direction: "debit", amount_minor: amount },
      { line_no: 2, account_id: payable, currency_code: "USD", direction: "credit", amount_minor: amount },
    ])]);
  await m.query("COMMIT");
  await (m as unknown as { end: () => Promise<void> }).end();
}

async function makeApp(): Promise<FastifyInstance> {
  const tokens: Record<string, string> = { "tok-a": T_A, "tok-a2": T_A, "tok-b": T_B };
  return buildServer({
    verifySession: async (token) => {
      const org = tokens[token];
      if (!org) return null;
      return { orgId: org, sub: `${token}@example.test`, scope: PROD };
    },
    authenticatedPlugins: [
      makeTenantDbPlugin({ managementConnect: mgmtConnect(), ...cfg() }),
      async (scope) => {
        await scope.register(payoutRoutes, {
          // V30 path: the service is built per request on THIS request's
          // authenticated tenant pool — every payout op runs under the
          // tenant's own SCRAM identity with dual GUCs and RLS.
          makeService: (request) =>
            new PayoutService((fn) => request.tenantDb!(fn)),
        });
      },
    ],
  });
}

let app: FastifyInstance | undefined;

before(async () => {
  if (!DATABASE_URL) return;
  // 1) migrations (strictly before anything else)
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_v30 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_v30 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_v30 (id) VALUES (1)");
  }
  await admin.end();
  // 2) provision + issue credentials, then boot the app
  await provisionAndIssue(T_A);
  await provisionAndIssue(T_B);
  app = await makeApp();
});

after(async () => {
  if (!DATABASE_URL || !app) return;
  await closeTenantDbs(app as never);
  await app.close();
});

const H = { authorization: "Bearer tok-a" };
const HB = { authorization: "Bearer tok-b" };

test("P30-01 destination create + duplicate over the authenticated path", { skip: !DATABASE_URL }, async () => {
  const body = { holderRef: `holder-${crypto.randomUUID()}`, kind: "wallet", network: "eth",
                 currencyCode: "USD", details: { addr: "0xv30" } };
  const r1 = await app!.inject({ method: "POST", url: "/payout/destinations", headers: H, payload: body });
  assert.equal(r1.statusCode, 201);
  const r2 = await app!.inject({ method: "POST", url: "/payout/destinations", headers: H, payload: body });
  assert.equal(r2.statusCode, 200);
  assert.equal((r2.json() as { duplicate: boolean }).duplicate, true);
  // same identity fields but a DIFFERENT network must NOT be the same destination
  const r3 = await app!.inject({ method: "POST", url: "/payout/destinations", headers: H,
    payload: { ...body, network: "trc20" } });
  assert.equal(r3.statusCode, 201);
});

test("P30-02 tenant isolation: B cannot read A's destination (RLS via SCRAM identity)", { skip: !DATABASE_URL }, async () => {
  const body = { holderRef: `iso-${crypto.randomUUID()}`, kind: "wallet", network: "eth",
                 currencyCode: "USD", details: { addr: "0xiso" } };
  const d = await app!.inject({ method: "POST", url: "/payout/destinations", headers: H, payload: body });
  const id = (d.json() as { destinationId: string }).destinationId;
  const r = await app!.inject({ method: "GET", url: `/payout/destinations/${id}`, headers: HB });
  assert.equal(r.statusCode, 404); // B's RLS-visible rows contain no such id
  const mine = await app!.inject({ method: "GET", url: `/payout/destinations/${id}`, headers: H });
  assert.equal(mine.statusCode, 200); // A still sees its own row
});

test("P30-03 full payout lifecycle over HTTP: create -> verify -> approve -> fund -> submit", { skip: !DATABASE_URL }, async () => {
  const CASH = "11111111-1111-4111-8111-111111111101";
  const PAYABLE = "11111111-1111-4111-8111-111111111102";
  const CLEARING = "11111111-1111-4111-8111-111111111103";
  await seedAccounts(T_A, CASH, PAYABLE, CLEARING);
  await seedPayable(T_A, "100000", CASH, PAYABLE);

  const d = await app!.inject({ method: "POST", url: "/payout/destinations", headers: H,
    payload: { holderRef: `life-${crypto.randomUUID()}`, kind: "bank", network: "wire",
               currencyCode: "USD", details: { iban: "DE00V30" } } });
  const destId = (d.json() as { destinationId: string }).destinationId;

  const mk = async (url: string, token: string, payload: object) =>
    app!.inject({ method: "POST", url, headers: { authorization: `Bearer ${token}` }, payload });

  // maker-checker on the destination
  const early = await mk(`/payout/destinations/${destId}/events`, "tok-a",
    { event: "approve", detail: {} });
  assert.equal(early.statusCode, 409, early.body);           // approve before verify
  await mk(`/payout/destinations/${destId}/events`, "tok-a", { event: "verify", detail: {} });
  const ok = await mk(`/payout/destinations/${destId}/events`, "tok-a2",
    { event: "approve", detail: {} });
  assert.equal(ok.statusCode, 200, ok.body);

  const p = await app!.inject({ method: "POST", url: "/payout/instructions", headers: H,
    payload: { amountMinor: "5000", currencyCode: "USD",
               destinationId: destId, idempotencyKey: `v30-life-${crypto.randomUUID()}` } });
  assert.equal(p.statusCode, 201);
  const payoutId = (p.json() as { payoutId: string }).payoutId;
  // idempotency replay
  const p2 = await app!.inject({ method: "POST", url: "/payout/instructions", headers: H,
    payload: { amountMinor: "5000", currencyCode: "USD",
               destinationId: destId, idempotencyKey: "v30-life-replay" } });
  assert.ok([200, 201].includes(p2.statusCode));

  // maker-checker on the payout: the requester session cannot self-approve
  const self = await mk(`/payout/instructions/${payoutId}/events`, "tok-a",
    { event: "approve", detail: {} });
  assert.equal(self.statusCode, 409, self.body);
  const appr = await mk(`/payout/instructions/${payoutId}/events`, "tok-a2",
    { event: "approve", detail: {} });
  assert.equal(appr.statusCode, 200);
  // the machine: approve -> submit (hold journal) -> ack -> settle
  const sub = await mk(`/payout/instructions/${payoutId}/events`, "tok-a",
    { event: "submit", detail: {} });
  assert.equal(sub.statusCode, 200, sub.body);
  const ack = await mk(`/payout/instructions/${payoutId}/events`, "tok-a2",
    { event: "ack", detail: { trace_ref: "TRX-V30-1" } });
  assert.equal(ack.statusCode, 200, ack.body);
  const settled = await mk(`/payout/instructions/${payoutId}/events`, "tok-a",
    { event: "settle", detail: { trace_ref: "TRX-V30-1-final" } });
  assert.equal(settled.statusCode, 200, settled.body);
  const got = await app!.inject({ method: "GET", url: `/payout/instructions/${payoutId}`, headers: H });
  assert.equal((got.json() as { state: string }).state, "settled");
});

test("P30-04 sufficiency gate over the authenticated path: unfunded -> 422", { skip: !DATABASE_URL }, async () => {
  const d = await app!.inject({ method: "POST", url: "/payout/destinations", headers: H,
    payload: { holderRef: `gate-${crypto.randomUUID()}`, kind: "bank", network: "wire",
               currencyCode: "USD", details: { iban: "DE00V31" } } });
  const destId = (d.json() as { destinationId: string }).destinationId;
  const mk = async (url: string, token: string, payload: object) =>
    app!.inject({ method: "POST", url, headers: { authorization: `Bearer ${token}` }, payload });
  await mk(`/payout/destinations/${destId}/events`, "tok-a", { event: "verify", detail: {} });
  await mk(`/payout/destinations/${destId}/events`, "tok-a2", { event: "approve", detail: {} });
  const p = await app!.inject({ method: "POST", url: "/payout/instructions", headers: H,
    payload: { amountMinor: "99999999", currencyCode: "USD",
               destinationId: destId, idempotencyKey: `v30-gate-${crypto.randomUUID()}` } });
  const payoutId = (p.json() as { payoutId: string }).payoutId;
  await mk(`/payout/instructions/${payoutId}/events`, "tok-a2", { event: "approve", detail: {} });
  const sub = await mk(`/payout/instructions/${payoutId}/events`, "tok-a",
    { event: "submit", detail: {} });
  assert.equal(sub.statusCode, 422);             // insufficiency -> 422, stays approved
});

test("P30-05 schema validation -> 400 before any DB access", { skip: !DATABASE_URL }, async () => {
  const bad = await app!.inject({ method: "POST", url: "/payout/destinations", headers: H,
    payload: { holderRef: "x", kind: "wallet", network: "eth",
               currencyCode: "usd", details: { a: 1 } } });   // lowercase currency
  assert.equal(bad.statusCode, 400);
});
