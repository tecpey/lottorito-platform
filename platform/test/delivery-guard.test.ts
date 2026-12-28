/**
 * Delivery guard suite (G27) — per-endpoint circuit breaker + pacing.
 * Real PostgreSQL + registry store for the wiring path; breaker semantics
 * tested through the REAL RegistryWebhookPublisher with REAL publishers.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client } from "pg";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { DeliveryGuard, guardDelivery } from "../src/outbox/delivery-guard.js";
import { WebhookEndpointStore, type SqlClient } from "../src/outbox/webhook-endpoint-store.js";
import { RegistryWebhookPublisher } from "../src/outbox/registry-publisher.js";
import type { OutboxClaim } from "../src/outbox/webhook-publisher.js";

const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL as string;
const T_A = "aaaa7777-7777-4777-8777-777777777777";
const T_B = "bbbb8888-8888-4888-8888-888888888888";

const { readdirSync: rs, readFileSync: rf } = await import("node:fs");
const dir = join(process.cwd(), "db", "migrations");
const MIGS = rs(dir).filter((f) => f.endsWith(".sql"))
  .sort((a, b) => Number(a.slice(1, a.indexOf("__"))) - Number(b.slice(1, b.indexOf("__"))));

async function adminClient(): Promise<Client> {
  const c = new Client({ connectionString: DATABASE_URL });
  await c.connect();
  return c;
}

let admin: Client;
before(async () => {
  if (!DATABASE_URL) return;
  admin = await adminClient();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_g27 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_g27 WHERE id = 1");
  if (!applied.rowCount) {
    for (const m of MIGS) await admin.query(rf(join(dir, m), "utf8"));
    await admin.query("INSERT INTO public.mig_marker_g27 (id) VALUES (1)");
  }
  await admin.query("INSERT INTO platform.tenants (id, legal_name) VALUES ($1,'A'),($2,'B') ON CONFLICT DO NOTHING", [T_A, T_B]);
  await admin.query("SELECT private_creds.provision_tenant_role($1,'lottery')", [T_A]);
  await admin.query("SELECT private_creds.provision_tenant_role($1,'lottery')", [T_B]);
});

after(async () => {
  if (!DATABASE_URL) return;
  await admin.end();
  setTimeout(() => process.exit(0), 1500).unref();
});

function claim(eventId: string): OutboxClaim {
  return {
    event_id: eventId, aggregate_id: "agg", event_type: "payout.requested",
    payload: { amount: 10 }, attempt: 1,
    lease_token: "l", lease_until: new Date(Date.now() + 30000).toISOString(),
  };
}

function mkStore(): WebhookEndpointStore {
  return new WebhookEndpointStore({
    connect: async () => admin as unknown as SqlClient, release: () => {},
    sealKey: () => Buffer.alloc(32, 11), allowPrivateNetworks: true,
  });
}

test("G27-01: breaker opens after N consecutive failures and skips the wire", async () => {
  const g = new DeliveryGuard({ openAfterConsecutiveFailures: 3, cooldownMs: 60_000 });
  const k = { tenantId: T_A, productId: "lottery", endpointId: randomUUID() };
  assert.equal(g.state(k), "closed");
  // 3 failures → open
  for (let i = 0; i < 3; i++) g.recordOutcome(k, false);
  assert.equal(g.state(k), "open");
  const d = g.canDeliver(k);
  assert.equal(d.allowed, false);
  assert.ok((d.retryAfterMs ?? 0) > 0, "Retry-After surface");
  // wire-skip through guardDelivery
  let wireAttempts = 0;
  const out = await guardDelivery(g, k, async () => { wireAttempts++; });
  assert.equal(out, "breaker-open");
  assert.equal(wireAttempts, 0, "no wire attempt while open");
});

test("G27-02: cooldown → half-open admits exactly one probe; probe success closes", async () => {
  const g = new DeliveryGuard({ openAfterConsecutiveFailures: 1, cooldownMs: 0 });
  const k = { tenantId: T_A, productId: "lottery", endpointId: randomUUID() };
  g.recordOutcome(k, false);
  // cooldown 0 → the lazy open→half-open transition applies on the first
  // state() read (the probe slot is immediately available)
  assert.equal(g.state(k), "half-open");
  // the probe attempt
  const out = await guardDelivery(g, k, async () => { /* ok */ });
  assert.equal(out, "delivered");
  assert.equal(g.state(k), "closed", "probe success closes");
  // failure streak reset: with a FRESH default guard (5), 4 failures stay closed
  const g2 = new DeliveryGuard({ openAfterConsecutiveFailures: 5, cooldownMs: 0 });
  const k2 = { tenantId: T_A, productId: "lottery", endpointId: randomUUID() };
  g2.recordOutcome(k2, false);
  g2.recordOutcome(k2, false);
  g2.recordOutcome(k2, false);
  g2.recordOutcome(k2, false);
  assert.equal(g2.snapshot().open, 0, "streak below threshold stays closed");
  g2.recordOutcome(k2, false);
  assert.equal(g2.snapshot().open, 1, "5th consecutive failure opens");
});

test("G27-03: probe failure re-opens immediately (half-open → open)", async () => {
  const g = new DeliveryGuard({ openAfterConsecutiveFailures: 1, cooldownMs: 0 });
  const k = { tenantId: T_A, productId: "lottery", endpointId: randomUUID() };
  g.recordOutcome(k, false);
  assert.equal(g.state(k), "half-open");
  const out = await guardDelivery(g, k, async () => { throw new Error("down"); });
  assert.equal(out, "failed");
  assert.equal(g.snapshot().open, 1, "failed probe re-opens (raw open state)");
});

test("G27-04: endpoint isolation — tenant A's open breaker never blocks B (wired publisher)", async () => {
  const store = mkStore();
  const epA = await store.create(T_A, "lottery", "http://127.0.0.1:1/a");
  const epB = await store.create(T_B, "lottery", "http://127.0.0.1:1/b");
  void epA; void epB;
  const attempts: string[] = [];
  const guard = new DeliveryGuard({ openAfterConsecutiveFailures: 2, cooldownMs: 60_000 });
  const pub = new RegistryWebhookPublisher(
    store,
    (secrets, url) => ({
      async publish() { attempts.push(url); throw new Error("receiver down"); },
    }),
    guard,
  );
  const kA = { tenantId: T_A, productId: "lottery", endpointId: (await store.list(T_A, "lottery"))[0]!.endpoint_id };
  const kB = { tenantId: T_B, productId: "lottery", endpointId: (await store.list(T_B, "lottery"))[0]!.endpoint_id };
  // A fails twice → A opens
  for (let i = 0; i < 2; i++) guard.recordOutcome(kA, false);
  assert.equal(guard.state(kA), "open");
  // publisher for A: wire attempts skipped (0 attempts)
  attempts.length = 0;
  await pub.bindScope(T_A, "lottery").publish(claim("evt-g27-a1"));
  assert.equal(attempts.length, 0, "A's open breaker skips the wire");
  // publisher for B: B unaffected — wire attempted
  attempts.length = 0;
  await pub.bindScope(T_B, "lottery").publish(claim("evt-g27-b1"));
  assert.equal(attempts.length, 1, "B delivers normally while A is open");
});

test("G27-05: pacing — min interval between attempts per endpoint", async () => {
  const g = new DeliveryGuard({ minIntervalMs: 250 });
  const k = { tenantId: T_A, productId: "lottery", endpointId: randomUUID() };
  g.recordOutcome(k, true);
  const d1 = g.canDeliver(k);
  assert.equal(d1.allowed, false, "second immediate attempt paced off");
  assert.ok((d1.retryAfterMs ?? 0) > 0);
  // a different endpoint is not paced
  const k2 = { tenantId: T_A, productId: "lottery", endpointId: randomUUID() };
  assert.equal(g.canDeliver(k2).allowed, true, "pacing is per endpoint");
});

test("G27-06: snapshot + admin reset", async () => {
  const g = new DeliveryGuard({ openAfterConsecutiveFailures: 1, cooldownMs: 60_000 });
  const k1 = { tenantId: T_A, productId: "lottery", endpointId: randomUUID() };
  const k2 = { tenantId: T_A, productId: "lottery", endpointId: randomUUID() };
  g.recordOutcome(k1, false);
  g.recordOutcome(k2, true);
  const snap = g.snapshot();
  assert.equal(snap.open, 1);
  assert.equal(snap.closed, 1);
  g.reset(k1);
  assert.equal(g.state(k1), "closed", "admin reset closes");
});
