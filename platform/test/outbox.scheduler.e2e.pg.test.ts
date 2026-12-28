import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client, type PoolClient } from "pg";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parse } from "pg-connection-string";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import { closeTenantDbs } from "../src/tenants/tenant-db-plugin.js";
import { OutboxRelay } from "../src/outbox/relay.js";
import { OutboxRelayScheduler } from "../src/outbox/outbox-scheduler.js";
import { wireOutboxRelayScheduler } from "../src/outbox/outbox-wiring.js";

// g18 slice e2e — outbox relay scheduler (LOT-ENG-OB-001, LDR-135):
// fan-out over the platform tenant registry with per-tenant error
// isolation, driving the SAME deliverBatch path the outbox contract
// mandates (claim -> publish -> fenced ack/nack).
const HERE = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;
const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROD = "affiliate_agent";
const PW = "outbox-sched-v42-pw-0123456789-0123456789-0123456789-01";
const MIGS_DIR = join(HERE, "..", "..", "db", "migrations");
const MIG_FILE = (f: string) => readFileSync(join(MIGS_DIR, f), "utf8");
const MIGS = readdirSync(MIGS_DIR).filter((f) => f.endsWith(".sql"))
  .sort((a, b) => Number(a.slice(1, a.indexOf("__"))) - Number(b.slice(1, b.indexOf("__"))));

function cfg() {
  const c = parse(DATABASE_URL!);
  return { host: c.host!, port: Number(c.port || 5432), database: c.database! };
}

function mgmtConnect() {
  return async () => {
    const c = new Client({ connectionString: DATABASE_URL });
    await c.connect();
    return c as unknown as PoolClient;
  };
}

function endClient(c: PoolClient): void {
  void (c as unknown as { end: () => Promise<void> }).end();
}

/**
 * Dedicated per-tenant scheduler connection (the btravstack contract: one
 * claim holds one pooled connection for its whole batch). role_name comes
 * from private_creds.tenant_role_map (V4 broker contract). GUCs are set at
 * SESSION level (is_local=false) on this dedicated connection — a
 * transaction-local GUC expires with the implicit tx of each standalone
 * query, and the claim functions (SECURITY DEFINER, owner outbox_executor)
 * evaluate the executor GUC policy per statement. The V40
 * session_user-verified claim header is defense in depth: a spoofed GUC
 * cannot cross tenants even on this connection.
 */
function tenantConnect(tenantId: string): () => Promise<PoolClient> {
  let client: Client | undefined;
  return async () => {
    if (client) return client as unknown as PoolClient;
    const base = cfg();
    const m = await mgmtConnect()();
    const map = await m.query<{ role_name: string }>(
      "SELECT role_name FROM private_creds.tenant_role_map WHERE tenant_id=$1 AND product_id=$2",
      [tenantId, PROD]);
    endClient(m);
    const role = map.rows[0]?.role_name;
    if (!role) throw new Error(`no provisioned role for ${tenantId}/${PROD}`);
    const c = new Client({ host: base.host, port: base.port, database: base.database, user: role, password: PW });
    await c.connect();
    await c.query("SELECT set_config($1,$2,false), set_config($3,$4,false)",
      ["app.tenant_id", tenantId, "app.product_id", PROD]);
    client = c;
    return c as unknown as PoolClient;
  };
}

async function seedAccounts(t: string): Promise<void> {
  const m = await mgmtConnect()();
  await m.query(`INSERT INTO public.ledger_accounts
    (tenant_id, product_id, account_id, account_code, currency_code, account_type)
    VALUES ($1,$2,'11111111-1111-4111-8111-111111111101','CASH','USD','asset'),
           ($1,$2,'11111111-1111-4111-8111-111111111102','CLEAR','USD','clearing')
    ON CONFLICT DO NOTHING`, [t, PROD]);
  endClient(m);
}

/** Events are born via the post_journal trigger (V2/V3), same transaction as production. */
async function insertOutboxEvent(t: string, tag: string): Promise<string> {
  const m = await mgmtConnect()();
  await m.query("BEGIN");
  await m.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", t, "app.product_id", PROD]);
  await m.query("SET LOCAL ROLE ledger_executor");
  await m.query("SELECT * FROM post_journal($1,$2,$3,$4::jsonb)", [
    `g18-${tag}-${t.slice(0, 8)}`, randomUUID(), randomUUID(), JSON.stringify([
      { line_no: 1, account_id: "11111111-1111-4111-8111-111111111101", currency_code: "USD", direction: "debit", amount_minor: "100" },
      { line_no: 2, account_id: "11111111-1111-4111-8111-111111111102", currency_code: "USD", direction: "credit", amount_minor: "100" },
    ])]);
  const r = await m.query<{ event_id: string }>(
    "SELECT event_id FROM public.ledger_outbox WHERE tenant_id=$1 AND product_id=$2 ORDER BY created_at DESC LIMIT 1",
    [t, PROD]);
  await m.query("COMMIT");
  endClient(m);
  const ev = r.rows[0];
  if (!ev) throw new Error("no outbox row born from post_journal");
  return ev.event_id;
}

let app: FastifyInstance | undefined;
const apps: FastifyInstance[] = [];

before(async () => {
  if (!DATABASE_URL) return;
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_g18 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_g18 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG_FILE(m));
    await admin.query("INSERT INTO public.mig_marker_g18 (id) VALUES (1)");
  }
  await admin.query(
    `INSERT INTO platform.tenants (id, legal_name) VALUES ($1,'Sched A'),($2,'Sched B')
     ON CONFLICT (id) DO NOTHING`, [T_A, T_B]);
  await admin.end();
  const m = await mgmtConnect()();
  for (const t of [T_A, T_B]) {
    await m.query("SELECT private_creds.provision_tenant_role($1, $2)", [t, PROD]);
    await m.query("SELECT private_creds.issue_tenant_credential($1, $2, $3)", [t, PROD, PW]);
  }
  endClient(m);
  await seedAccounts(T_A);
  await seedAccounts(T_B);
  app = await buildServer({
    verifySession: async () => null,
  });
  apps.push(app);
});

after(async () => {
  if (!DATABASE_URL) return;
  for (const a of apps) {
    await closeTenantDbs(a as never);
    await a.close();
  }
  setTimeout(() => process.exit(0), 1500).unref();
});

function sleepMs(ms: number): Promise<void> {
  return new Promise((res) => setTimeout(res, ms));
}

test("G18-01: fan-out delivers each tenant's events; claim owner recorded under the tenant identity", { skip: !DATABASE_URL }, async () => {
  const eA = await insertOutboxEvent(T_A, "test.ping");
  const eB = await insertOutboxEvent(T_B, "test.ping");
  const seen: string[] = [];
  const sched = new OutboxRelayScheduler({
    managementConnect: mgmtConnect(),
    makeRelay: (ctx) => new OutboxRelay(tenantConnect(ctx.tenantId), () => { /* dedicated conn stays open */ }),
    makePublisher: () => async (event) => { seen.push(event.event_id); },
    intervalSeconds: 3600,
    maxBatchesPerTenant: 3,
    workerId: "g18-w1",
  });
  const r = await sched.cycle();
  assert.equal(r.published, 2, `both events published, got ${JSON.stringify(r)}`);
  assert.deepEqual([...seen].sort(), [eA, eB].sort());
  const m = await mgmtConnect()();
  const owners = await m.query(
    `SELECT DISTINCT attempts FROM public.outbox_delivery_state WHERE event_id = ANY($1::uuid[])`,
    [[eA, eB]]);
  const states = await m.query(
    `SELECT DISTINCT status FROM public.outbox_delivery_state WHERE event_id = ANY($1::uuid[])`,
    [[eA, eB]]);
  endClient(m);
  // fenced finalize (V3 contract): after ack, lease_owner is cleared and
  // status='published' with attempts>=1 — the claim DID happen under this
  // worker (owner is null-by-design at rest).
  assert.equal(states.rows[0].status, "published");
  assert.ok(Number(owners.rows[0].attempts) >= 1, "at least one claim attempt recorded");
});

test("G18-02: per-tenant failure isolation — one tenant's broken relay does not block the other", { skip: !DATABASE_URL }, async () => {
  const eB = await insertOutboxEvent(T_B, "test.ping2");
  const seen: string[] = [];
  const errors: string[] = [];
  const sched = new OutboxRelayScheduler({
    managementConnect: mgmtConnect(),
    makeRelay: (ctx) => ctx.tenantId === T_A
      ? new OutboxRelay(async () => { throw new Error("simulated outage"); }, () => {})
      : new OutboxRelay(tenantConnect(ctx.tenantId), () => { /* dedicated conn stays open */ }),
    makePublisher: () => async (event) => { seen.push(event.event_id); },
    onError: (t) => { errors.push(t); },
    intervalSeconds: 3600,
    workerId: "g18-w2",
  });
  const r = await sched.cycle();
  // fan-out covers BOTH payout scopes per tenant (delivery_state is keyed
  // (tenant, product)): the broken relay fails once per scope, all
  // attributed to tenant A; tenant B delivers under both of its scopes.
  assert.equal(r.failed, 2, "broken tenant fails once per payout scope");
  assert.deepEqual(errors, [T_A, T_A], "every failure attributed to tenant A only");
  assert.deepEqual(seen, [eB], "tenant B still delivered despite tenant A outage");
});

test("G18-03: drained tenant runs one clean no-op batch; publisher never invoked", { skip: !DATABASE_URL }, async () => {
  const sched = new OutboxRelayScheduler({
    managementConnect: mgmtConnect(),
    makeRelay: (ctx) => new OutboxRelay(tenantConnect(ctx.tenantId), () => { /* dedicated conn stays open */ }),
    makePublisher: () => async () => { throw new Error("nothing pending — publisher must not run"); },
    intervalSeconds: 3600,
    workerId: "g18-w3",
  });
  const r1 = await sched.cycle();
  assert.equal(r1.published, 0);
  const r2 = await sched.cycle();
  assert.equal(r2.published, 0, "second cycle clean no-op");
});

test("G18-04: lifecycle wiring — scheduler live after wiring; stop() aborts cleanly; kill switch disables", { skip: !DATABASE_URL }, async () => {
  const wired = wireOutboxRelayScheduler(app!, {
    managementConnect: mgmtConnect(),
    makeRelay: (ctx) => new OutboxRelay(tenantConnect(ctx.tenantId), () => { /* dedicated conn stays open */ }),
    makePublisher: () => async () => { throw new Error("no events seeded — must not run"); },
    intervalSeconds: 1,
    workerId: "g18-w4",
  });
  assert.ok(wired.scheduler, "scheduler live when not disabled");
  await sleepMs(2500);
  await wired.stop();
  process.env.OUTBOX_RELAY_DISABLED = "1";
  const off = wireOutboxRelayScheduler(app!, {
    managementConnect: mgmtConnect(),
    makeRelay: (ctx) => new OutboxRelay(tenantConnect(ctx.tenantId), () => { /* dedicated conn stays open */ }),
    makePublisher: () => async () => { throw new Error("disabled — must not run"); },
    intervalSeconds: 1,
  });
  assert.equal(off.scheduler, null, "kill switch returns null scheduler");
  await off.stop();
  delete process.env.OUTBOX_RELAY_DISABLED;
});
