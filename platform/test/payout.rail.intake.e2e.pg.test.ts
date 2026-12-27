import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client, type PoolClient } from "pg";
import { readFileSync, readdirSync } from "node:fs";
import { randomUUID, createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parse } from "pg-connection-string";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import { makeTenantDbPlugin, closeTenantDbs } from "../src/tenants/tenant-db-plugin.js";
import { payoutRoutes, PayoutService } from "../src/payout/index.js";

// g12 slice 1 e2e — provider rail-event intake + stale sweep.
// Fresh DB per run, full migration set in numeric order (V1..V37).
const HERE = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROD = "affiliate_agent";
const PW = "probe-v37-pw-0123456789-0123456789-0123456789-01";

const MIGS_DIR = join(HERE, "..", "..", "db", "migrations");
const MIG = (f: string) => readFileSync(join(MIGS_DIR, f), "utf8");
const MIGS = readdirSync(MIGS_DIR).filter((f) => f.endsWith(".sql"))
  .sort((a, b) => Number(a.slice(1, a.indexOf("__"))) - Number(b.slice(1, b.indexOf("__"))));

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

const CASH_A = "11111111-1111-4111-8111-111111111101";
const MERCHANT_PAY = "21111111-1111-4111-8111-111111111101";
const PAYOUT_CLEAR = "21111111-1111-4111-8111-111111111102";

async function seedAccounts(t: string) {
  const m = await mgmtConnect()();
  await m.query(`INSERT INTO public.ledger_accounts
    (tenant_id, product_id, account_id, account_code, currency_code, account_type,
     allow_negative_balance, balance_sign)
    VALUES ($1,$2,$3,'CASH','USD','asset',false,1),
           ($1,$2,$4,'MERCHANT-PAY','USD','liability',false,-1),
           ($1,$2,$5,'PAYOUT-CLEAR','USD','clearing',false,-1)
    ON CONFLICT DO NOTHING`, [t, PROD, CASH_A, MERCHANT_PAY, PAYOUT_CLEAR]);
  // fund the payable so submit's hold journal passes the V5 gate
  await m.query("BEGIN");
  await m.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", t, "app.product_id", PROD]);
  await m.query("SET LOCAL ROLE ledger_executor");
  await m.query("SELECT * FROM post_journal($1,$2,$3,$4::jsonb)", [
    `seed-rail-${t}`, randomUUID(), randomUUID(), JSON.stringify([
      { line_no: 1, account_id: CASH_A, currency_code: "USD", direction: "debit", amount_minor: "10000000" },
      { line_no: 2, account_id: MERCHANT_PAY, currency_code: "USD", direction: "credit", amount_minor: "10000000" },
    ])]);
  await m.query("COMMIT");
  await (m as unknown as { end: () => Promise<void> }).end();
}

async function seedDestination(t: string) {
  const m = await mgmtConnect()();
  const destId = randomUUID();
  const fp = createHash("sha256").update([
    "lottorito.payout.dest.v2", t, PROD, "partner-1", "bank", "sepa", "USD",
    '{"iban":"DE89"}'].join("|")).digest("hex");
  await m.query(`INSERT INTO public.payout_destinations
    (destination_id, tenant_id, product_id, holder_ref, kind, network, currency_code,
     details, fingerprint)
    VALUES ($3,$1,$2,'partner-1','bank','sepa','USD','{"iban":"DE89"}',$4)
    ON CONFLICT (tenant_id, product_id, fingerprint) DO NOTHING`,
    [t, PROD, destId, fp]);
  const st = await m.query("SELECT status FROM public.payout_destinations WHERE destination_id = $1", [destId]);
  if (st.rows[0]?.status === "pending_verification") {
    await m.query("SELECT set_config($1,$2,false), set_config($3,$4,false)",
      ["app.tenant_id", t, "app.product_id", PROD]);
    await m.query("SELECT private.apply_destination_transition($1,'verify','seed-ops','{}'::jsonb)", [destId]);
    await m.query("SELECT private.apply_destination_transition($1,'approve','seed-checker','{}'::jsonb)", [destId]);
    await m.query("SELECT set_config('app.tenant_id','',false), set_config('app.product_id','',false)");
  }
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
          makeService: (request) => new PayoutService((fn) => request.tenantDb!(fn)),
        });
      },
    ],
  });
}

let app: FastifyInstance | undefined;

before(async () => {
  if (!DATABASE_URL) return;
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_v37 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_v37 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_v37 (id) VALUES (1)");
  }
  await admin.end();
  await provisionAndIssue(T_A);
  await provisionAndIssue(T_B);
  await seedAccounts(T_A);
  await seedAccounts(T_B);
  await seedDestination(T_A);
  await seedDestination(T_B);
  app = await makeApp();
});

after(async () => {
  if (!DATABASE_URL || !app) return;
  await closeTenantDbs(app as never);
  await app.close();
});

const H = { authorization: "Bearer tok-a" };
const H2 = { authorization: "Bearer tok-a2" };  // same tenant, different subject (maker-checker)

/** direct instruction creation through the payout module */
async function newPayout(amount = "5000"): Promise<string> {
  const dest = await app!.inject({ method: "GET", url: "/payout/destinations/x", headers: H })
    .catch(() => null);
  // find the seeded destination id from DB
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("SELECT set_config('app.tenant_id',$1,false)", [T_A]);
  const d = await admin.query(`SELECT destination_id FROM payout_destinations
    WHERE holder_ref='partner-1' AND status='approved' LIMIT 1`);
  await admin.end();
  const destinationId = String(d.rows[0].destination_id);
  const ing = await app!.inject({ method: "POST", url: "/payout/instructions",
    headers: H, payload: { destinationId, amountMinor: amount, currencyCode: "USD",
      idempotencyKey: `rail-${randomUUID()}` } });
  assert.equal(ing.statusCode, 201, ing.body);
  return String(ing.json().payoutId);
}

test("G12-01: rail intake applies a valid forward transition with the guarded state machine", { skip: !DATABASE_URL }, async () => {
  const payoutId = await newPayout("5000");
  // approve manually first
  const ap = await app!.inject({ method: "POST", url: `/payout/instructions/${payoutId}/events`,
    headers: H2, payload: { event: "approve", detail: {} } });
  assert.equal(ap.statusCode, 200, ap.body);
  // rail delivers SUBMIT — approved -> submitted, hold journal posts
  const rail = await app!.inject({ method: "POST", url: "/payout/rail-events",
    headers: H, payload: { provider: "psp_test", providerEventId: "evt-001", payoutId,
      eventKind: "submit", receivedBy: "rail-worker-1", payload: { raw: "evidence" } } });
  assert.equal(rail.statusCode, 200, rail.body);
  const out = rail.json() as { eventId: string; duplicate: boolean; outcome: string; payoutState: string };
  assert.equal(out.duplicate, false);
  assert.equal(out.outcome, "applied");
  assert.equal(out.payoutState, "submitted");
  // inbox shows applied + journal posted exactly once
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("SELECT set_config('app.tenant_id',$1,false)", [T_A]);
  const inbox = await admin.query(`SELECT process_state FROM payout_rail_events
    WHERE provider='psp_test' AND provider_event_id='evt-001'`);
  const jr = await admin.query(`SELECT count(*)::int n FROM posting_requests
    WHERE idempotency_key = 'payout:${payoutId}:hold'`);
  await admin.end();
  assert.equal(inbox.rows[0].process_state, "applied");
  assert.equal(jr.rows[0].n, 1);
});

test("G12-02: duplicate delivery ACKs 200 and changes nothing", { skip: !DATABASE_URL }, async () => {
  const payoutId = await newPayout("6000");
  const ap = await app!.inject({ method: "POST", url: `/payout/instructions/${payoutId}/events`,
    headers: H2, payload: { event: "approve", detail: {} } });
  assert.equal(ap.statusCode, 200);
  const first = await app!.inject({ method: "POST", url: "/payout/rail-events",
    headers: H, payload: { provider: "psp_test", providerEventId: "evt-002", payoutId,
      eventKind: "submit", receivedBy: "w" } });
  assert.equal(first.statusCode, 200);
  assert.equal((first.json() as { outcome: string }).outcome, "applied");
  // resend the SAME provider event id with a DIFFERENT (bogus) payout id:
  // dedupe must key on the provider event, so this is a no-op
  const replay = await app!.inject({ method: "POST", url: "/payout/rail-events",
    headers: H, payload: { provider: "psp_test", providerEventId: "evt-002",
      payoutId: randomUUID(), eventKind: "settle", receivedBy: "w" } });
  assert.equal(replay.statusCode, 200);
  const o = replay.json() as { duplicate: boolean; outcome: string };
  assert.equal(o.duplicate, true);
  assert.equal(o.outcome, "duplicate");
  // exactly one inbox row, still applied (not re-processed)
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("SELECT set_config('app.tenant_id',$1,false)", [T_A]);
  const n = await admin.query(`SELECT count(*)::int n FROM payout_rail_events
    WHERE provider='psp_test' AND provider_event_id='evt-002'`);
  await admin.end();
  assert.equal(n.rows[0].n, 1);
});

test("G12-03: stale/regressive event is STORED but NOT applied", { skip: !DATABASE_URL }, async () => {
  const payoutId = await newPayout("7000");
  await app!.inject({ method: "POST", url: `/payout/instructions/${payoutId}/events`,
    headers: H2, payload: { event: "approve", detail: {} } });
  const s1 = await app!.inject({ method: "POST", url: "/payout/rail-events",
    headers: H, payload: { provider: "psp_test", providerEventId: "evt-030", payoutId,
      eventKind: "submit", receivedBy: "w" } });
  assert.equal((s1.json() as { outcome: string }).outcome, "applied");
  // a LATE second submit for the same payout — regressive from submitted
  const s2 = await app!.inject({ method: "POST", url: "/payout/rail-events",
    headers: H, payload: { provider: "psp_test", providerEventId: "evt-031", payoutId,
      eventKind: "submit", receivedBy: "w" } });
  assert.equal(s2.statusCode, 200);
  assert.equal((s2.json() as { outcome: string }).outcome, "stale");
  // payout remains submitted — never regressed
  const g = await app!.inject({ method: "GET", url: `/payout/instructions/${payoutId}`, headers: H });
  assert.equal((g.json() as { state: string }).state, "submitted");
  // stale evidence is kept in the inbox
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("SELECT set_config('app.tenant_id',$1,false)", [T_A]);
  const stale = await admin.query(`SELECT process_state FROM payout_rail_events
    WHERE provider='psp_test' AND provider_event_id='evt-031'`);
  await admin.end();
  assert.equal(stale.rows[0].process_state, "stale");
});

test("G12-04: contradictory event parks for review (409), payout untouched", { skip: !DATABASE_URL }, async () => {
  const payoutId = await newPayout("8000");
  const ap = await app!.inject({ method: "POST", url: `/payout/instructions/${payoutId}/events`,
    headers: H2, payload: { event: "approve", detail: {} } });
  assert.equal(ap.statusCode, 200);
  // approved -> settle is contradictory (settle needs submitted/in_transit)
  const bad = await app!.inject({ method: "POST", url: "/payout/rail-events",
    headers: H, payload: { provider: "psp_test", providerEventId: "evt-040", payoutId,
      eventKind: "settle", receivedBy: "w" } });
  assert.equal(bad.statusCode, 409);
  assert.equal((bad.json() as { outcome: string }).outcome, "contradictory");
  const g = await app!.inject({ method: "GET", url: `/payout/instructions/${payoutId}`, headers: H });
  assert.equal((g.json() as { state: string }).state, "approved");
  // parked in the inbox for human review
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("SELECT set_config('app.tenant_id',$1,false)", [T_A]);
  const pc = await admin.query(`SELECT process_state FROM payout_rail_events
    WHERE provider='psp_test' AND provider_event_id='evt-040'`);
  await admin.end();
  assert.equal(pc.rows[0].process_state, "contradictory");
});

test("G12-05: sweep lists in-transit silence past the window; read-only", { skip: !DATABASE_URL }, async () => {
  // simulate aging: backdate the submitted payouts past the 5-minute window
  const admin0 = new Client({ connectionString: DATABASE_URL });
  await admin0.connect();
  await admin0.query("SELECT set_config('app.tenant_id',$1,false)", [T_A]);
  await admin0.query(`UPDATE payout_instructions
      SET updated_at = now() - interval '30 minutes'
     WHERE state IN ('submitted','in_transit')`);
  await admin0.end();
  const sw = await app!.inject({ method: "GET",
    url: "/payout/sweep/stale-in-transit?windowMinutes=5", headers: H });
  assert.equal(sw.statusCode, 200);
  const items = sw.json() as Array<{ payoutId: string; state: string; ageMinutes: number }>;
  assert.ok(Array.isArray(items) && items.length >= 1, "sweep lists stale payouts");
  assert.ok(items.every((i) => ["submitted", "in_transit"].includes(i.state)));
});

test("G12-06: full settle path through the rail — submitted -> ack -> settle with journals", { skip: !DATABASE_URL }, async () => {
  const payoutId = await newPayout("9000");
  await app!.inject({ method: "POST", url: `/payout/instructions/${payoutId}/events`,
    headers: H2, payload: { event: "approve", detail: {} } });
  const s = await app!.inject({ method: "POST", url: "/payout/rail-events",
    headers: H, payload: { provider: "psp_test", providerEventId: "evt-060", payoutId,
      eventKind: "submit", receivedBy: "w" } });
  assert.equal((s.json() as { outcome: string }).outcome, "applied");
  const a = await app!.inject({ method: "POST", url: "/payout/rail-events",
    headers: H, payload: { provider: "psp_test", providerEventId: "evt-061", payoutId,
      eventKind: "ack", receivedBy: "w" } });
  assert.equal((a.json() as { payoutState: string }).payoutState, "in_transit");
  const st = await app!.inject({ method: "POST", url: "/payout/rail-events",
    headers: H, payload: { provider: "psp_test", providerEventId: "evt-062", payoutId,
      eventKind: "settle", receivedBy: "w",
      payload: { trace_ref: "TRX-123" } } });
  assert.equal((st.json() as { payoutState: string }).payoutState, "settled");
  // settlement journal posted (Dr clearing / Cr cash)
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("SELECT set_config('app.tenant_id',$1,false)", [T_A]);
  const jr = await admin.query(`SELECT count(*)::int n FROM posting_requests
    WHERE idempotency_key = 'payout:${payoutId}:settle'`);
  await admin.end();
  assert.equal(jr.rows[0].n, 1);
});
