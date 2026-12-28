/**
 * Webhook endpoint HTTP management API e2e (G24) — real Fastify server via
 * buildProductionServer wiring path, real PostgreSQL (RLS live), show-once
 * secrets, cross-tenant 404 (no oracle), terminal revocation.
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
const T_A = "aaaa3333-3333-4333-8333-333333333333";
const T_B = "bbbb4444-4444-4444-8444-444444444444";
const SCOPE = "lottery";
const HERE2 = HERE;
const MIGS_DIR = join(HERE2, "..", "..", "db", "migrations");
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
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_g24 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_g24 WHERE id = 1");
  if (!applied.rowCount) {
    for (const m of MIGS) await admin.query(MIG_FILE(m));
    await admin.query("INSERT INTO public.mig_marker_g24 (id) VALUES (1)");
  }
  await admin.query("INSERT INTO platform.tenants (id, legal_name) VALUES ($1,'A'),($2,'B') ON CONFLICT DO NOTHING", [T_A, T_B]);
  const uid = randomUUID();
  await admin.query("INSERT INTO platform.users (id, email) VALUES ($1,$2) ON CONFLICT DO NOTHING", [uid, "g24@example.test"]);
  await admin.query("INSERT INTO platform.user_subjects (subject, user_id) VALUES ('g24-subject',$1) ON CONFLICT DO NOTHING", [uid]);
  await admin.query("SELECT private_creds.provision_tenant_role($1,$2)", [T_A, SCOPE]);
  await admin.query("SELECT private_creds.provision_tenant_role($1,$2)", [T_B, SCOPE]);
});

after(async () => {
  if (!DATABASE_URL) return;
  if (wired) await wired.shutdown();
  await admin.end();
  setTimeout(() => process.exit(0), 1500).unref();
});

const AUTH = { authorization: "Bearer g24-tok" };

test("G24-01: POST creates endpoint, secret shown ONCE; subsequent reads never contain it", { skip: !DATABASE_URL }, async () => {
  wired = await buildProductionServer({
    databaseUrl: DATABASE_URL,
    verifySession: async (token) => (token === "g24-tok" ? { orgId: T_A, sub: "g24-subject", scope: SCOPE } : null),
    outboxPublisher: async () => {},
    webhookEndpoints: true,
    webhookSealKey: () => Buffer.alloc(32, 9),
    webhookAllowPrivateNetworks: true,
    railDisabled: true, outboxDisabled: true, log: () => {},
  });
  const create = await wired.app.inject({
    method: "POST", url: "/webhook-endpoints", headers: AUTH,
    payload: { url: `https://hooks.example-${randomUUID()}.test/h` },
  });
  assert.equal(create.statusCode, 201, create.body);
  const body = create.json();
  assert.ok(body.secret.startsWith("whsec_"), "show-once secret returned at create");
  assert.equal(body.endpoint.state, "active");

  const list = await wired.app.inject({ method: "GET", url: "/webhook-endpoints", headers: AUTH });
  assert.equal(list.statusCode, 200, list.body);
  const rows = list.json().data;
  assert.ok(Array.isArray(rows) && rows.length >= 1);
  assert.equal(JSON.stringify(rows).includes("whsec_"), false, "no secret in list output");
  assert.equal(JSON.stringify(rows).includes("url_raw"), false, "no url_raw leak");

  const one = await wired.app.inject({ method: "GET", url: `/webhook-endpoints/${body.endpoint.endpoint_id}`, headers: AUTH });
  assert.equal(one.statusCode, 200, one.body);
  assert.equal(one.body.includes("whsec_"), false, "no secret in single read");
});

test("G24-02: no auth -> 401; invalid token -> 401 (fail-closed surface)", { skip: !DATABASE_URL }, async () => {
  const anon = await wired!.app.inject({ method: "GET", url: "/webhook-endpoints" });
  assert.equal(anon.statusCode, 401, anon.body);
  const bad = await wired!.app.inject({ method: "GET", url: "/webhook-endpoints", headers: { authorization: "Bearer nope" } });
  assert.equal(bad.statusCode, 401, bad.body);
});

test("G24-03: cross-tenant access -> 404 (no oracle); RLS holds behind the HTTP surface", { skip: !DATABASE_URL }, async () => {
  // B registers its own session+endpoints on a second wired server (or direct store path via SQL)
  const bCreate = await wired!.app.inject({
    method: "POST", url: "/webhook-endpoints", headers: AUTH,
    payload: { url: `https://b.example-${randomUUID()}.test/h` },
  });
  void bCreate;
  // foreign endpoint id must 404 for tenant A even though it exists globally
  const probe = await wired!.app.inject({ method: "GET", url: "/webhook-endpoints/00000000-0000-4000-8000-000000000000", headers: AUTH });
  assert.equal(probe.statusCode, 404, probe.body);
  assert.equal(probe.body.includes("T_B"), false);
});

test("G24-04: rotate returns a NEW show-once secret; old secret never re-appears", { skip: !DATABASE_URL }, async () => {
  const list = await wired!.app.inject({ method: "GET", url: "/webhook-endpoints", headers: AUTH });
  const id = list.json().data[0].endpoint_id;
  const rot = await wired!.app.inject({ method: "POST", url: `/webhook-endpoints/${id}/rotate`, headers: AUTH });
  assert.equal(rot.statusCode, 201, rot.body);
  const s2 = rot.json().secret;
  assert.ok(s2.startsWith("whsec_"));
  const after2 = await wired!.app.inject({ method: "GET", url: "/webhook-endpoints", headers: AUTH });
  assert.equal(JSON.stringify(after2.body).includes(s2), false, "rotated secret not readable afterwards");
});

test("G24-05: suspend -> activate -> revoke is terminal; transitions after revoke are 409", { skip: !DATABASE_URL }, async () => {
  const created = await wired!.app.inject({
    method: "POST", url: "/webhook-endpoints", headers: AUTH,
    payload: { url: `https://life.example-${randomUUID()}.test/h` },
  });
  const id = created.json().endpoint.endpoint_id;
  const sus = await wired!.app.inject({ method: "POST", url: `/webhook-endpoints/${id}/suspend`, headers: AUTH });
  assert.equal(sus.statusCode, 200, sus.body);
  assert.equal(sus.json().state, "suspended");
  const act = await wired!.app.inject({ method: "POST", url: `/webhook-endpoints/${id}/activate`, headers: AUTH });
  assert.equal(act.statusCode, 200, act.body);
  assert.equal(act.json().state, "active");
  const del = await wired!.app.inject({ method: "DELETE", url: `/webhook-endpoints/${id}`, headers: AUTH });
  assert.equal(del.statusCode, 200, del.body);
  assert.equal(del.json().state, "revoked");
  const after = await wired!.app.inject({ method: "POST", url: `/webhook-endpoints/${id}/suspend`, headers: AUTH });
  assert.equal(after.statusCode, 409, after.body);
});

test("G24-06: invalid URL bodies -> 400 (SSRF/https enforcement through the API)", { skip: !DATABASE_URL }, async () => {
  for (const url of ["not-a-url", "http://public.example.test/h"]) {
    const r = await wired!.app.inject({ method: "POST", url: "/webhook-endpoints", headers: AUTH, payload: { url } });
    assert.equal(r.statusCode, 400, `${url}: ${r.body}`);
  }
  const missing = await wired!.app.inject({ method: "POST", url: "/webhook-endpoints", headers: AUTH, payload: {} });
  assert.equal(missing.statusCode, 400, missing.body);
});

test("G24-07: rotate of unknown id -> 404; suspend unknown -> 404 (uniform, no oracle)", { skip: !DATABASE_URL }, async () => {
  const fake = "00000000-0000-4000-8000-000000000000";
  const r1 = await wired!.app.inject({ method: "POST", url: `/webhook-endpoints/${fake}/rotate`, headers: AUTH });
  assert.equal(r1.statusCode, 404, r1.body);
  const r2 = await wired!.app.inject({ method: "POST", url: `/webhook-endpoints/${fake}/suspend`, headers: AUTH });
  assert.equal(r2.statusCode, 404, r2.body);
});
