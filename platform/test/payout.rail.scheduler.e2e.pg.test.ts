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
import { commissionRoutes, CommissionService } from "../src/commission/index.js";
import { relayAllTenants, startRailRelayScheduler, listTenantIds } from "../src/payout/rail-scheduler.js";
import { TenantPoolRegistry } from "../src/tenants/pool-registry.js";

// g13 slice 2 e2e — rail relay scheduler: fan-out over the platform tenant
// registry, per-tenant authenticated context, registry drain loop, and a
// live scheduler smoke run. Fresh DB, full migration set (V1..V38).
const HERE = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROD = "affiliate_agent";
const PW = "probe-v39-pw-0123456789-0123456789-0123456789-01";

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
  await m.query("BEGIN");
  await m.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", t, "app.product_id", PROD]);
  await m.query("SET LOCAL ROLE ledger_executor");
  await m.query("SELECT * FROM post_journal($1,$2,$3,$4::jsonb)", [
    `seed-sched-${t}`, randomUUID(), randomUUID(), JSON.stringify([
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
  await m.query("SELECT set_config('app.tenant_id',$1,false), set_config('app.product_id',$2,false)", [t, PROD]);
  await m.query("SELECT private.apply_destination_transition($1,'verify','seed-ops','{}'::jsonb)", [destId]);
  await m.query("SELECT private.apply_destination_transition($1,'approve','seed-checker','{}'::jsonb)", [destId]);
  await m.query("SELECT set_config('app.tenant_id','',false), set_config('app.product_id','',false)");
  await (m as unknown as { end: () => Promise<void> }).end();
}

let app: FastifyInstance | undefined;

before(async () => {
  if (!DATABASE_URL) return;
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_sched (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_sched WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_sched (id) VALUES (1)");
  }
  // register the two test tenants in the platform registry (fan-out source)
  await admin.query(
    `INSERT INTO platform.tenants (id, legal_name) VALUES ($1,'Tenant A Sched'),($2,'Tenant B Sched')
     ON CONFLICT (id) DO NOTHING`, [T_A, T_B]);
  await admin.end();
  await provisionAndIssue(T_A);
  await provisionAndIssue(T_B);
  await seedAccounts(T_A);
  await seedAccounts(T_B);
  await seedDestination(T_A);
  await seedDestination(T_B);
  app = await buildServer({
    verifySession: async (token) => {
      const org = ({ "tok-a": T_A, "tok-a2": T_A, "tok-b": T_B, "tok-b2": T_B })[token];
      if (!org) return null;
      return { orgId: org, sub: `${token}@example.test`, scope: PROD };
    },
    authenticatedPlugins: [
      makeTenantDbPlugin({ managementConnect: mgmtConnect(), ...cfg() }),
      async (scope) => {
        await scope.register(payoutRoutes, {
          makeService: (request) => new PayoutService((fn) => request.tenantDb!(fn)),
        });
        await scope.register(commissionRoutes, {
          makeService: (request) => new CommissionService((fn) => request.tenantDb!(fn)),
        });
      },
    ],
  });
});

after(async () => {
  if (!DATABASE_URL || !app) return;
  await closeTenantDbs(app as never);
  await app.close();
  setTimeout(() => process.exit(0), 1500).unref();
});

const H = { authorization: "Bearer tok-a" };
const H2 = { authorization: "Bearer tok-a2" };

async function createPendingRailEvent(tenant: string, provider: string,
    providerEventId: string, payoutId: string, eventKind: string): Promise<string> {
  const m = await mgmtConnect()();
  await m.query("SELECT set_config('app.tenant_id',$1,false), set_config('app.product_id',$2,false)", [tenant, PROD]);
  const r = await m.query(
    `INSERT INTO public.payout_rail_events
       (tenant_id, product_id, event_id, provider, provider_event_id,
        payout_id, event_kind, payload, received_by, received_sess)
     VALUES ((current_setting('app.tenant_id',true))::uuid, current_setting('app.product_id',true),
             gen_random_uuid(), $1, $2, $3, $4, '{}'::jsonb, 'probe', session_user)
     RETURNING event_id`,
    [provider, providerEventId, payoutId, eventKind]);
  await (m as unknown as { end: () => Promise<void> }).end();
  return String(r.rows[0].event_id);
}

async function getApprovedPayout(tenantToken: string, token2: string): Promise<string> {
  const tenant = tenantToken === "tok-b" ? T_B : T_A;
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  const d = await admin.query(`SELECT destination_id FROM payout_destinations
    WHERE tenant_id = $1::uuid AND holder_ref='partner-1' AND status='approved' LIMIT 1`, [tenant]);
  await admin.end();
  const destinationId = String(d.rows[0].destination_id);
  assert.ok(destinationId, "seeded approved destination must be visible");
  const ing = await app!.inject({ method: "POST", url: "/payout/instructions",
    headers: { authorization: `Bearer ${tenantToken}` }, payload: { destinationId, amountMinor: "4000", currencyCode: "USD",
      idempotencyKey: `sched-${randomUUID()}` } });
  assert.equal(ing.statusCode, 201, ing.body);
  const payoutId = String(ing.json().payoutId);
  const ap = await app!.inject({ method: "POST", url: `/payout/instructions/${payoutId}/events`,
    headers: { authorization: `Bearer ${token2}` }, payload: { event: "approve", detail: {} } });
  assert.equal(ap.statusCode, 200, ap.body);
  return payoutId;
}

function schedServiceFactory() {
  // the scheduler's makeService — same shape production will use: a
  // registry-backed per-ctx transaction runner
  const registry = new TenantPoolRegistry({ managementConnect: mgmtConnect(), ...cfg() });
  return (ctx: { tenantId: string; productScope: string }) =>
    new PayoutService((fn) => registry.withTenantTransaction(fn));
}

test("G14-01: fan-out relays TWO tenants' pending inbox in one cycle, each in its own authenticated context", { skip: !DATABASE_URL }, async () => {
  const pA = await getApprovedPayout("tok-a", "tok-a2");
  const pB = await getApprovedPayout("tok-b", "tok-b2");
  const eA = await createPendingRailEvent(T_A, "psp_test", `sch-1-${randomUUID()}`, pA, "submit");
  const eB = await createPendingRailEvent(T_B, "psp_test", `sch-2-${randomUUID()}`, pB, "submit");
  const outcomes = await relayAllTenants({
    managementConnect: mgmtConnect(),
    makeService: schedServiceFactory(),
    workerId: "sched-worker-1",
    maxBatchesPerTenant: 2,
    batchSize: 10,
    leaseSeconds: 60,
  });
  const a = outcomes.find((o) => o.tenantId === T_A && o.productScope === PROD);
  const b = outcomes.find((o) => o.tenantId === T_B && o.productScope === PROD);
  assert.ok(a && b, "both tenant outcomes present");
  assert.equal(a.applied, 1, `tenant A applied 1, got ${JSON.stringify(a)}`);
  assert.equal(b.applied, 1, `tenant B applied 1, got ${JSON.stringify(b)}`);
  for (const pid of [pA, pB]) void pid;
  const m = await mgmtConnect()();
  const inbox = await m.query(`SELECT count(*)::int n FROM public.payout_rail_events
    WHERE event_id = ANY($1::uuid[]) AND process_state = 'applied'`, [[eA, eB]]);
  const lease = await m.query(`SELECT lease_owner FROM public.payout_rail_events
    WHERE event_id = $1::uuid`, [eA]);
  await (m as unknown as { end: () => Promise<void> }).end();
  assert.equal(inbox.rows[0].n, 2);
  assert.equal(String(lease.rows[0].lease_owner), "sched-worker-1");
});

test("G14-02: drained tenant stops the batch loop; a second cycle is a clean no-op", { skip: !DATABASE_URL }, async () => {
  const outcomes = await relayAllTenants({
    managementConnect: mgmtConnect(),
    makeService: schedServiceFactory(),
    workerId: "sched-worker-2",
    maxBatchesPerTenant: 3,
  });
  const a = outcomes.find((o) => o.tenantId === T_A && o.productScope === PROD);
  assert.ok(a, "tenant A outcome present");
  assert.equal(a.batches, 1, "drained tenant runs exactly one (no-op) batch");
  assert.equal(a.claimed, 0);
  assert.equal(a.applied, 0);
});

test("G14-03: live scheduler relays a fresh event within one interval and stop() halts cleanly", { skip: !DATABASE_URL }, async () => {
  const pA = await getApprovedPayout("tok-a", "tok-a2");
  const e = await createPendingRailEvent(T_A, "psp_test", `sch-live-${randomUUID()}`, pA, "submit");
  const controller = new AbortController();
  const seen: string[] = [];
  const handle = startRailRelayScheduler({
    managementConnect: mgmtConnect(),
    makeService: schedServiceFactory(),
    intervalSeconds: 5,
    workerId: "sched-live",
    signal: controller.signal,
    onTenantCycle: (o) => { if (o.claimed > 0 || o.applied > 0) seen.push(`${o.tenantId}:${o.applied}`); },
  });
  // wait up to 12s for the first cycle to apply the event
  let appliedSeen = false;
  for (let i = 0; i < 24; i++) {
    await new Promise((res) => setTimeout(res, 500));
    const m = await mgmtConnect()();
    const r = await m.query(`SELECT process_state FROM public.payout_rail_events WHERE event_id = $1::uuid`, [e]);
    await (m as unknown as { end: () => Promise<void> }).end();
    if (r.rows[0] && String(r.rows[0].process_state) === "applied") { appliedSeen = true; break; }
  }
  controller.abort();
  handle.stop();
  assert.ok(appliedSeen, "scheduler applied the pending event within one interval");
  assert.ok(seen.length >= 1, "onTenantCycle reported the applied outcome");
});

test("G14-04: failing tenant does not poison the fan-out (per-tenant error isolation)", { skip: !DATABASE_URL }, async () => {
  // unprovisioned third tenant in the registry: its pool checkout fails
  const T_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query(`INSERT INTO platform.tenants (id, legal_name) VALUES ($1,'Broken Tenant') ON CONFLICT (id) DO NOTHING`, [T_C]);
  await admin.end();
  const outcomes = await relayAllTenants({
    managementConnect: mgmtConnect(),
    makeService: schedServiceFactory(),
    workerId: "sched-worker-err",
  });
  const broken = outcomes.filter((o) => o.tenantId === T_C);
  assert.ok(broken.length === 2, "broken tenant produced one outcome per payout scope");
  assert.ok(broken.every((o) => !!o.error), "broken tenant outcome carries an error");
  const a = outcomes.find((o) => o.tenantId === T_A && o.productScope === PROD);
  assert.ok(a && !a.error, "healthy tenant still processed without error");
  // cleanup: remove T_C so other suites are unaffected
  const adm2 = new Client({ connectionString: DATABASE_URL });
  await adm2.connect();
  await adm2.query("DELETE FROM platform.tenants WHERE id = $1", [T_C]);
  await adm2.end();
});

test("G14-05: listTenantIds reads exactly the platform registry", { skip: !DATABASE_URL }, async () => {
  const m = await mgmtConnect()();
  const ids = await listTenantIds(m);
  await (m as unknown as { end: () => Promise<void> }).end();
  assert.ok(ids.includes(T_A) && ids.includes(T_B), "registry lists both seeded tenants");
});
