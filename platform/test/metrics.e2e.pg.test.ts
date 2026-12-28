/**
 * Metrics endpoint suite (G26) — Prometheus exposition contract, runtime
 * collection wiring, HTTP RED instrumentation on a REAL Fastify server
 * (buildProductionServer path), cardinality + security discipline.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client } from "pg";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { buildProductionServer, type ProductionWiringResult } from "../src/production.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL as string;
const T_A = "aaaa6666-6666-4666-8666-666666666666";
const MIGS_DIR = join(HERE, "..", "..", "db", "migrations");
const MIG_FILE = (f: string) => readFileSync(join(MIGS_DIR, f), "utf8");
const MIGS = readdirSync(MIGS_DIR).filter((f) => f.endsWith(".sql"))
  .sort((a, b) => Number(a.slice(1, a.indexOf("__"))) - Number(b.slice(1, b.indexOf("__"))));

let wired: ProductionWiringResult | undefined;
let admin: Client;

async function mgmt(): Promise<Client> {
  const c = new Client({ connectionString: DATABASE_URL });
  await c.connect();
  return c;
}

before(async () => {
  if (!DATABASE_URL) return;
  admin = await mgmt();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_g26 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_g26 WHERE id = 1");
  if (!applied.rowCount) {
    for (const m of MIGS) await admin.query(MIG_FILE(m));
    await admin.query("INSERT INTO public.mig_marker_g26 (id) VALUES (1)");
  }
  await admin.query("INSERT INTO platform.tenants (id, legal_name) VALUES ($1,'A') ON CONFLICT DO NOTHING", [T_A]);
  const uid = randomUUID();
  await admin.query("INSERT INTO platform.users (id, email) VALUES ($1,$2) ON CONFLICT DO NOTHING", [uid, "g26@example.test"]);
  await admin.query("INSERT INTO platform.user_subjects (subject, user_id) VALUES ('g26-subject',$1) ON CONFLICT DO NOTHING", [uid]);
});

after(async () => {
  if (!DATABASE_URL) return;
  if (wired) await wired.shutdown();
  await admin.end();
  setTimeout(() => process.exit(0), 1500).unref();
});

const AUTH = { authorization: "Bearer g26-tok" };

function wire() {
  return buildProductionServer({
    databaseUrl: DATABASE_URL,
    verifySession: async (token) => (token === "g26-tok" ? { orgId: T_A, sub: "g26-subject", scope: "lottery" } : null),
    outboxPublisher: async () => {},
    metrics: true,
    railDisabled: true, outboxDisabled: true, log: () => {},
  });
}

test("G26-01: /metrics renders Prometheus text format with HELP/TYPE", { skip: !DATABASE_URL }, async () => {
  wired = await wire();
  const r = await wired.app.inject({ method: "GET", url: "/metrics" });
  assert.equal(r.statusCode, 200, r.body);
  assert.match(r.headers["content-type"] as string, /text\/plain/);
  assert.match(r.body, /# HELP lottorito_build_info/);
  assert.match(r.body, /# TYPE lottorito_http_requests_total counter/);
  assert.match(r.body, /lottorito_build_info\{version="[^"]+"\} 1/);
});

test("G26-02: HTTP RED counters/histogram recorded on REAL requests", { skip: !DATABASE_URL }, async () => {
  await wired!.app.inject({ method: "GET", url: "/whoami", headers: AUTH });
  await wired!.app.inject({ method: "GET", url: "/whoami", headers: { authorization: "Bearer nope" } });
  const r = await wired!.app.inject({ method: "GET", url: "/metrics" });
  assert.match(r.body, /lottorito_http_requests_total\{method="GET",route="\/whoami",code="200"\} 1/);
  assert.match(r.body, /route="\/whoami",code="401"\} 1/);
  assert.match(r.body, /lottorito_http_request_duration_seconds_count\{method="GET",route="\/whoami"\} 2/);
});

test("G26-03: runtime gauges collected (outbox/rail/identity/pools/schedulers)", { skip: !DATABASE_URL }, async () => {
  // LDR-148: DB-backed gauges come from the background loop (its first
  // tick fires immediately at loop start); in-memory gauges stay on the
  // scrape path. Allow one loop tick to land.
  await new Promise((r) => setTimeout(r, 150));
  const r = await wired!.app.inject({ method: "GET", url: "/metrics" });
  assert.match(r.body, /lottorito_outbox_pending \d/);
  assert.match(r.body, /lottorito_outbox_oldest_pending_seconds \d/);
  assert.match(r.body, /lottorito_rail_in_transit_stale \d/);
  assert.match(r.body, /lottorito_identity_cache_size \d/);
  assert.match(r.body, /lottorito_tenant_pools_open \d/);
  assert.match(r.body, /lottorito_relay_scheduler_up\{loop="outbox",state="down"\} 0/);
  assert.match(r.body, /lottorito_relay_scheduler_up\{loop="rail",state="down"\} 0/);
});

test("G26-04: cardinality discipline — raw paths never leak as labels", { skip: !DATABASE_URL }, async () => {
  await wired!.app.inject({ method: "GET", url: "/webhook-endpoints/definitely-not-a-uuid" });
  const r = await wired!.app.inject({ method: "GET", url: "/metrics" });
  assert.equal(r.body.includes("definitely-not-a-uuid"), false, "raw path must never become a label");
});

test("G26-05: no tenant ids/secrets in the scrape; /metrics outside the auth scope", { skip: !DATABASE_URL }, async () => {
  const r = await wired!.app.inject({ method: "GET", url: "/metrics" });
  assert.equal(r.body.includes(T_A), false, "no tenant uuid in metrics output");
  assert.equal(r.body.includes("whsec_"), false);
  const anon = await wired!.app.inject({ method: "GET", url: "/metrics" });
  assert.equal(anon.statusCode, 200);
});
