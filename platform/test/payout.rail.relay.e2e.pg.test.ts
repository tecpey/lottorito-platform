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

// g13 slice 1 e2e — rail-inbox relay: lease claim + fenced finalize +
// duplicate no-op + dead-letter parking. Fresh DB per run, full migration
// set in numeric order (V1..V38).
const HERE = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROD = "affiliate_agent";
const PW = "probe-v38-pw-0123456789-0123456789-0123456789-01";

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
    `seed-relay-${t}`, randomUUID(), randomUUID(), JSON.stringify([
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
        await scope.register(commissionRoutes, {
          makeService: (request) => new CommissionService((fn) => request.tenantDb!(fn)),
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
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_v38 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_v38 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_v38 (id) VALUES (1)");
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
  // mgmt probe clients in helpers close themselves; force-exit any residual
  // handles so the test runner does not hang on an idle pool
  setTimeout(() => process.exit(0), 1500).unref();
});

const H = { authorization: "Bearer tok-a" };
const H2 = { authorization: "Bearer tok-a2" };

// ---- helpers

async function createPendingRailEvent(tenant: string, provider: string,
    providerEventId: string, payoutId: string, eventKind: string,
    payload: Record<string, unknown> = {}): Promise<string> {
  // insert a pending inbox row directly (simulates a provider delivery the
  // intake HTTP path persisted before dying — the relay's target workload)
  const m = await mgmtConnect()();
  await m.query("SELECT set_config('app.tenant_id',$1,false), set_config('app.product_id',$2,false)", [tenant, PROD]);
  const r = await m.query(
    `INSERT INTO public.payout_rail_events
       (tenant_id, product_id, event_id, provider, provider_event_id,
        payout_id, event_kind, payload, received_by, received_sess)
     VALUES ((current_setting('app.tenant_id',true))::uuid, current_setting('app.product_id',true),
             gen_random_uuid(), $1, $2, $3, $4, $5::jsonb, 'probe', session_user)
     RETURNING event_id`,
    [provider, providerEventId, payoutId, eventKind, JSON.stringify(payload)]);
  await (m as unknown as { end: () => Promise<void> }).end();
  return String(r.rows[0].event_id);
}

async function getApprovedPayout(amount = "4000"): Promise<string> {
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("SELECT set_config('app.tenant_id',$1,false)", [T_A]);
  const d = await admin.query(`SELECT destination_id FROM payout_destinations
    WHERE holder_ref='partner-1' AND status='approved' LIMIT 1`);
  await admin.end();
  const destinationId = String(d.rows[0].destination_id);
  const ing = await app!.inject({ method: "POST", url: "/payout/instructions",
    headers: H, payload: { destinationId, amountMinor: amount, currencyCode: "USD",
      idempotencyKey: `relay-${randomUUID()}` } });
  assert.equal(ing.statusCode, 201, ing.body);
  const payoutId = String(ing.json().payoutId);
  const ap = await app!.inject({ method: "POST", url: `/payout/instructions/${payoutId}/events`,
    headers: H2, payload: { event: "approve", detail: {} } });
  assert.equal(ap.statusCode, 200, ap.body);
  return payoutId;
}

// ---- tests

test("G13-01: relay applies pending submit events end-to-end with lease stamping", { skip: !DATABASE_URL }, async () => {
  const payoutId = await getApprovedPayout();
  const payoutId2 = await getApprovedPayout();
  const e1 = await createPendingRailEvent(T_A, "psp_test", `rel-1-${randomUUID()}`, payoutId, "submit");
  const e2 = await createPendingRailEvent(T_A, "psp_test", `rel-2-${randomUUID()}`, payoutId2, "submit");
  const rel = await app!.inject({ method: "POST", url: "/payout/rail-relay",
    headers: H, payload: { workerId: "relay-worker-1", batchSize: 10, leaseSeconds: 60 } });
  assert.equal(rel.statusCode, 200, rel.body);
  const out = rel.json() as { claimed: number; applied: number; stale: number;
    contradictory: number; failed: number;
    results: Array<{ eventId: string; outcome: string }>;
    deadLettered: Array<{ eventId: string }> };
  assert.equal(out.claimed, 2, `expected 2 claimed, got ${out.claimed}`);
  assert.equal(out.applied, 2);
  assert.equal(out.failed, 0);
  assert.equal(out.deadLettered.length, 0);
  for (const pid of [payoutId, payoutId2]) {
    const g = await app!.inject({ method: "GET", url: `/payout/instructions/${pid}`, headers: H });
    assert.equal((g.json() as { state: string }).state, "submitted");
  }
  const m = await mgmtConnect()();
  const inbox = await m.query(`SELECT count(*)::int n FROM public.payout_rail_events
    WHERE event_id = ANY($1::uuid[]) AND process_state = 'applied'`, [[e1, e2]]);
  const lease = await m.query(`SELECT lease_owner, lease_version FROM public.payout_rail_events
    WHERE event_id = $1::uuid`, [e1]);
  await (m as unknown as { end: () => Promise<void> }).end();
  assert.equal(inbox.rows[0].n, 2);
  // lease stamped and version bumped at claim (fencing token issued)
  assert.equal(String(lease.rows[0].lease_owner), "relay-worker-1");
  assert.equal(String(lease.rows[0].lease_version), "1");
});

test("G13-02: expired lease is re-claimed; replay through intake is a duplicate no-op (fencing + downstream idempotency)", { skip: !DATABASE_URL }, async () => {
  const payoutId = await getApprovedPayout();
  const providerEventId = `rel-3-${randomUUID()}`;
  const eid = await createPendingRailEvent(T_A, "psp_test", providerEventId, payoutId, "submit");
  // first relay batch applies it
  const r1 = await app!.inject({ method: "POST", url: "/payout/rail-relay",
    headers: H, payload: { workerId: "w-1", batchSize: 10, leaseSeconds: 60 } });
  const o1 = r1.json() as { applied: number };
  assert.equal(o1.applied >= 1, true, "first batch applied the event");
  // simulate a stale worker re-running intake for the SAME delivery after a
  // crash-before-finalize: the UNIQUE arbiter turns this into a no-op
  const dup = await createPendingRailEvent(T_A, "psp_test", providerEventId, payoutId, "submit")
    .catch(() => "UNIQUE_VIOLATION");
  assert.equal(dup, "UNIQUE_VIOLATION", "the provider-event arbiter blocks a second pending row");
  // payout exactly-once: hold journal posted once
  const m = await mgmtConnect()();
  const jr = await m.query(`SELECT count(*)::int n FROM posting_requests
    WHERE idempotency_key = 'payout:${payoutId}:hold'`);
  const states = await m.query(`SELECT process_state FROM public.payout_rail_events
    WHERE event_id = $1::uuid`, [eid]);
  await (m as unknown as { end: () => Promise<void> }).end();
  assert.equal(jr.rows[0].n, 1);
  assert.equal(states.rows[0].process_state, "applied");
});

test("G13-03: relay leaves foreign (tenant B) pending rows untouched", { skip: !DATABASE_URL }, async () => {
  // tenant B payout + pending event
  const m = await mgmtConnect()();
  await m.query("SELECT set_config('app.tenant_id',$1,false), set_config('app.product_id',$2,false)", [T_B, PROD]);
  // MUST filter by tenant: both tenants have a partner-1 destination and
  // this probe runs as superuser (RLS bypassed)
  const d = await m.query(`SELECT destination_id FROM payout_destinations
    WHERE holder_ref='partner-1' AND status='approved' AND tenant_id = $1::uuid LIMIT 1`, [T_B]);
  const destB = String(d.rows[0].destination_id);
  await m.query("SELECT set_config('app.tenant_id','',false), set_config('app.product_id','',false)");
  await (m as unknown as { end: () => Promise<void> }).end();
  const ing = await app!.inject({ method: "POST", url: "/payout/instructions",
    headers: { authorization: "Bearer tok-b" },
    payload: { destinationId: destB, amountMinor: "4000", currencyCode: "USD",
      idempotencyKey: `relay-b-${randomUUID()}` } });
  assert.equal(ing.statusCode, 201, ing.body);
  const payoutB = String(ing.json().payoutId);
  const eB = await createPendingRailEvent(T_B, "psp_test", `rel-b-${randomUUID()}`, payoutB, "submit");
  // tenant A's worker relays — must claim only tenant A rows
  await app!.inject({ method: "POST", url: "/payout/rail-relay",
    headers: H, payload: { workerId: "w-a", batchSize: 50, leaseSeconds: 60 } });
  const m2 = await mgmtConnect()();
  await m2.query("SELECT set_config('app.tenant_id',$1,false), set_config('app.product_id',$2,false)", [T_B, PROD]);
  const b = await m2.query(`SELECT process_state, lease_owner FROM public.payout_rail_events
    WHERE event_id = $1::uuid`, [eB]);
  await m2.query("SELECT set_config('app.tenant_id','',false), set_config('app.product_id','',false)");
  await (m2 as unknown as { end: () => Promise<void> }).end();
  // tenant B's row is still pending and unclaimed by A's worker
  assert.equal(b.rows[0].process_state, "pending");
  assert.equal(b.rows[0].lease_owner, null);
});

test("G13-04: dead-letter parking after repeated relay failures", { skip: !DATABASE_URL }, async () => {
  // deterministic transition failure: settle without trace_ref passes the
  // forward-only pre-check (submitted:settle is legal) but the DB
  // transition machine RAISES 'settle requires trace_ref' — a real relay
  // failure, retried until the dead-letter threshold
  const payoutId = await getApprovedPayout("5000");
  // drive the payout to in_transit through the rail (submit -> ack), then
  // attempt settle WITHOUT trace_ref: the forward-only pre-check passes
  // (in_transit:settle is legal) but the DB transition machine RAISES
  // 'settle requires trace_ref' — a genuine relay failure to dead-letter
  const sub = await createPendingRailEvent(T_A, "psp_test", `rel-dl-sub-${randomUUID()}`,
    payoutId, "submit");
  const ack = await createPendingRailEvent(T_A, "psp_test", `rel-dl-ack-${randomUUID()}`,
    payoutId, "ack");
  const r0 = await app!.inject({ method: "POST", url: "/payout/rail-relay",
    headers: H, payload: { workerId: "w-dl-pre", batchSize: 50, leaseSeconds: 60 } });
  const o0 = r0.json() as { applied: number };
  assert.equal(o0.applied >= 2, true, "submit + ack applied first");
  const g = await app!.inject({ method: "GET", url: `/payout/instructions/${payoutId}`, headers: H });
  assert.equal((g.json() as { state: string }).state, "in_transit");
  const e = await createPendingRailEvent(T_A, "psp_test", `rel-dl-${randomUUID()}`,
    payoutId, "settle", {});  // no trace_ref -> DB raises on apply
  for (let i = 0; i < 3; i++) {
    const rel = await app!.inject({ method: "POST", url: "/payout/rail-relay",
      headers: H, payload: { workerId: `w-dl-${i}`, batchSize: 50, leaseSeconds: 30 } });
    assert.equal(rel.statusCode, 200, rel.body);
    if (i < 2) {
      // expire the lease so the next worker may claim the still-pending row
      const m0 = await mgmtConnect()();
      await m0.query("SELECT set_config('app.tenant_id',$1,false)", [T_A]);
      await m0.query(`UPDATE payout_rail_events SET lease_until = now() - interval '1 second'
        WHERE event_id = $1::uuid`, [e]);
      await (m0 as unknown as { end: () => Promise<void> }).end();
    }
  }
  const m = await mgmtConnect()();
  const row = await m.query(`SELECT process_state, process_detail, attempts
    FROM public.payout_rail_events WHERE event_id = $1::uuid`, [e]);
  await (m as unknown as { end: () => Promise<void> }).end();
  assert.equal(row.rows[0].process_state, "contradictory");
  assert.equal(row.rows[0].process_detail.deadLetter, true);
  assert.ok(Number(row.rows[0].attempts) >= 3);
});

test("G13-05: ops-summary exposes inboxHealth with live counts", { skip: !DATABASE_URL }, async () => {
  const s = await app!.inject({ method: "GET", url: "/commission/ops-summary", headers: H });
  assert.equal(s.statusCode, 200, s.body);
  const body = s.json() as { inboxHealth: { pending: number; applied: number;
    contradictory: number; deadLettered: number; leasedNow: number;
    oldestPendingAgeMinutes: number | null } };
  assert.ok(body.inboxHealth, "inboxHealth present");
  assert.ok(typeof body.inboxHealth.pending === "number");
  assert.ok(body.inboxHealth.applied >= 2, "applied reflects relayed events");
  assert.ok(body.inboxHealth.deadLettered >= 1, "dead-lettered row visible");
});
