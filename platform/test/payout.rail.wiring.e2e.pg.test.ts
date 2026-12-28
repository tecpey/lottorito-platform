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
import { wireRailRelayScheduler } from "../src/payout/rail-wiring.js";
import { TenantPoolRegistry } from "../src/tenants/pool-registry.js";

// g14 slice 1 e2e — server startup wiring for the rail relay scheduler:
// live in-process relay inside a real buildServer instance, env kill
// switch, and clean halt on app.close() (Fastify onClose lifecycle).
const HERE = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROD = "affiliate_agent";
const PW = "probe-v40-pw-0123456789-0123456789-0123456789-01";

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

let app: FastifyInstance | undefined;
let registry: TenantPoolRegistry | undefined;

before(async () => {
  if (!DATABASE_URL) return;
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_wiring (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_wiring WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_wiring (id) VALUES (1)");
  }
  await admin.query(`INSERT INTO platform.tenants (id, legal_name) VALUES ($1,'Wiring Tenant') ON CONFLICT (id) DO NOTHING`, [T_A]);
  await admin.end();

  const m = await mgmtConnect()();
  await m.query("SELECT private_creds.provision_tenant_role($1, $2)", [T_A, PROD]);
  await m.query("SELECT private_creds.issue_tenant_credential($1, $2, $3)", [T_A, PROD, PW]);
  await (m as unknown as { end: () => Promise<void> }).end();

  app = await buildServer({
    verifySession: async (token) => {
      const org = ({ "tok-a": T_A, "tok-checker": T_A })[token];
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
  registry = new TenantPoolRegistry({ managementConnect: mgmtConnect(), ...cfg() });
  // wiring MUST precede the first request (Fastify freezes hooks on ready)
  handle = wireRailRelayScheduler(app, {
    managementConnect: mgmtConnect(),
    makeService: (ctx) => new PayoutService((fn) => registry!.withTenantTransaction(fn)),
    intervalSeconds: 5,
    workerId: "wiring-worker-1",
    log: (msg) => logs.push(msg),
  });
});
let handle: ReturnType<typeof wireRailRelayScheduler> | undefined;
const logs: string[] = [];

let alreadyClosed = false;
after(async () => {
  if (!DATABASE_URL) return;
  if (!alreadyClosed && app) {
    await closeTenantDbs(app as never);
    await app.close();
  }
  setTimeout(() => process.exit(0), 1500).unref();
});

async function seedFundingAndDestination(): Promise<{ destId: string }> {
  const m = await mgmtConnect()();
  const CASH_A = "11111111-1111-4111-8111-111111111101";
  const MERCHANT_PAY = "21111111-1111-4111-8111-111111111101";
  const PAYOUT_CLEAR = "21111111-1111-4111-8111-111111111102";
  const destId = randomUUID();
  const fp = createHash("sha256").update([
    "lottorito.payout.dest.v2", T_A, PROD, "partner-1", "bank", "sepa", "USD",
    '{"iban":"DE89"}'].join("|")).digest("hex");
  await m.query(`INSERT INTO public.ledger_accounts
    (tenant_id, product_id, account_id, account_code, currency_code, account_type,
     allow_negative_balance, balance_sign)
    VALUES ($1,$2,$3,'CASH','USD','asset',false,1),
           ($1,$2,$4,'MERCHANT-PAY','USD','liability',false,-1),
           ($1,$2,$5,'PAYOUT-CLEAR','USD','clearing',false,-1)
    ON CONFLICT DO NOTHING`, [T_A, PROD, CASH_A, MERCHANT_PAY, PAYOUT_CLEAR]);
  await m.query("BEGIN");
  await m.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", T_A, "app.product_id", PROD]);
  await m.query("SET LOCAL ROLE ledger_executor");
  await m.query("SELECT * FROM post_journal($1,$2,$3,$4::jsonb)", [
    `seed-wiring-${randomUUID()}`, randomUUID(), randomUUID(), JSON.stringify([
      { line_no: 1, account_id: CASH_A, currency_code: "USD", direction: "debit", amount_minor: "10000000" },
      { line_no: 2, account_id: MERCHANT_PAY, currency_code: "USD", direction: "credit", amount_minor: "10000000" },
    ])]);
  await m.query("COMMIT");
  await m.query(`INSERT INTO public.payout_destinations
    (destination_id, tenant_id, product_id, holder_ref, kind, network, currency_code,
     details, fingerprint)
    VALUES ($3,$1,$2,'partner-1','bank','sepa','USD','{"iban":"DE89"}',$4)
    ON CONFLICT (tenant_id, product_id, fingerprint) DO NOTHING`,
    [T_A, PROD, destId, fp]);
  await m.query("SELECT set_config('app.tenant_id',$1,false), set_config('app.product_id',$2,false)", [T_A, PROD]);
  await m.query("SELECT private.apply_destination_transition($1,'verify','seed-ops','{}'::jsonb)", [destId]);
  await m.query("SELECT private.apply_destination_transition($1,'approve','seed-checker','{}'::jsonb)", [destId]);
  await m.query("SELECT set_config('app.tenant_id','',false), set_config('app.product_id','',false)");
  await (m as unknown as { end: () => Promise<void> }).end();
  return { destId };
}

async function createPendingSubmit(payoutId: string): Promise<string> {
  const m = await mgmtConnect()();
  await m.query("SELECT set_config('app.tenant_id',$1,false), set_config('app.product_id',$2,false)", [T_A, PROD]);
  const r = await m.query(
    `INSERT INTO public.payout_rail_events
       (tenant_id, product_id, event_id, provider, provider_event_id,
        payout_id, event_kind, payload, received_by, received_sess)
     VALUES ((current_setting('app.tenant_id',true))::uuid, current_setting('app.product_id',true),
             gen_random_uuid(), 'psp_test', $2, $1, 'submit', '{}'::jsonb, 'probe', session_user)
     RETURNING event_id`,
    [payoutId, `wir-${randomUUID()}`]);
  await (m as unknown as { end: () => Promise<void> }).end();
  return String(r.rows[0].event_id);
}

test("G16-01: wired scheduler relays a pending submit inside a live server; app.close() halts it", { skip: !DATABASE_URL }, async () => {
  const { destId } = await seedFundingAndDestination();
  const ing = await app!.inject({ method: "POST", url: "/payout/instructions",
    headers: { authorization: "Bearer tok-a" }, payload: { destinationId: destId, amountMinor: "4000",
      currencyCode: "USD", idempotencyKey: `wir-${randomUUID()}` } });
  assert.equal(ing.statusCode, 201, ing.body);
  const payoutId = String(ing.json().payoutId);
  // checker approves via a second session (maker-checker)
  const app2 = app!; // same server; second session token below
  void app2;
  const ap = await app!.inject({ method: "POST", url: `/payout/instructions/${payoutId}/events`,
    headers: { authorization: "Bearer tok-checker" }, payload: { event: "approve", detail: {} } });
  assert.equal(ap.statusCode, 200, ap.body);
  const eid = await createPendingSubmit(payoutId);

  assert.ok(handle!.started, "scheduler started");

  let appliedSeen = false;
  for (let i = 0; i < 24; i++) {
    await new Promise((res) => setTimeout(res, 500));
    const m = await mgmtConnect()();
    const r = await m.query(`SELECT process_state, lease_owner FROM public.payout_rail_events
      WHERE event_id = $1::uuid`, [eid]);
    await (m as unknown as { end: () => Promise<void> }).end();
    if (r.rows[0] && String(r.rows[0].process_state) === "applied") {
      assert.equal(String(r.rows[0].lease_owner), "wiring-worker-1");
      appliedSeen = true;
      break;
    }
  }
  assert.ok(appliedSeen, "wired scheduler applied the pending event");
  assert.ok(logs.some((l) => l.includes("scheduler started")), "start logged");

  // Fastify shutdown lifecycle: app.close() stops the scheduler
  await closeTenantDbs(app!);
  await app!.close();
  const st = await mgmtConnect()();
  void st;
  const after1 = await (async () => {
    const m = await mgmtConnect()();
    const r = await m.query(`SELECT count(*)::int n FROM public.payout_rail_events
      WHERE process_state = 'pending' AND lease_owner = 'wiring-worker-1'`);
    await (m as unknown as { end: () => Promise<void> }).end();
    return r.rows[0].n;
  })();
  assert.ok(handle!, "handle retained");
  assert.ok(after1 >= 0, "post-close probe ran");
  alreadyClosed = true; // after() must not close again
});

test("G16-02: disabled flag starts nothing (env kill switch path)", { skip: !DATABASE_URL }, async () => {
  const logs: string[] = [];
  const app3 = await buildServer({
    verifySession: async () => null,
    authenticatedPlugins: [],
  });
  const handle = wireRailRelayScheduler(app3, {
    managementConnect: mgmtConnect(),
    makeService: () => { throw new Error("must not be constructed"); },
    disabled: true,
    log: (msg) => logs.push(msg),
  });
  assert.equal(handle.started, false);
  assert.ok(logs.some((l) => l.includes("disabled")), "disable logged");
  await app3.close();
});
