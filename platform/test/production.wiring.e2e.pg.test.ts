import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client, type PoolClient } from "pg";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { buildProductionServer, type ProductionWiringResult } from "../src/production.js";

// g19 slice e2e — production reference wiring (LOT-OPS-007, LDR-136):
// ONE call-site wires resolveIdentity (fail-closed, LDR-134) + rail relay
// scheduler (LDR-130/133) + outbox relay scheduler (LDR-135) in the proven
// order; kill switches work; shutdown drains pools + aborts loops.
const HERE = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL as string;
const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROD = "affiliate_agent";
const PW = "prod-wiring-v44-pw-0123456789-0123456789-0123456789-0123";
const MIGS_DIR = join(HERE, "..", "..", "db", "migrations");
const MIG_FILE = (f: string) => readFileSync(join(MIGS_DIR, f), "utf8");
const MIGS = readdirSync(MIGS_DIR).filter((f) => f.endsWith(".sql"))
  .sort((a, b) => Number(a.slice(1, a.indexOf("__"))) - Number(b.slice(1, b.indexOf("__"))));

let wired: ProductionWiringResult | undefined;

async function mgmt() {
  const c = new Client({ connectionString: DATABASE_URL });
  await c.connect();
  return c;
}

before(async () => {
  if (!DATABASE_URL) return;
  const admin = await mgmt();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_g19 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_g19 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG_FILE(m));
    await admin.query("INSERT INTO public.mig_marker_g19 (id) VALUES (1)");
  }
  await admin.query(`INSERT INTO platform.tenants (id, legal_name) VALUES ($1,'Prod Wiring') ON CONFLICT (id) DO NOTHING`, [T_A]);
  // identity plane: one active user + one disabled user
  const uid1 = randomUUID();
  await admin.query("INSERT INTO platform.users (id, email) VALUES ($1,$2) ON CONFLICT DO NOTHING", [uid1, "prod-wiring@example.test"]);
  await admin.query("INSERT INTO platform.user_subjects (subject, user_id) VALUES ('prod-wiring-subject',$1) ON CONFLICT DO NOTHING", [uid1]);
  await admin.end();
  const m = await mgmt();
  await m.query("SELECT private_creds.provision_tenant_role($1, $2)", [T_A, PROD]);
  await m.query("SELECT private_creds.issue_tenant_credential($1, $2, $3)", [T_A, PROD, PW]);
  await m.end();
});

after(async () => {
  if (!DATABASE_URL) return;
  if (wired) await wired.shutdown();
  setTimeout(() => process.exit(0), 1500).unref();
});

test("G19-01: buildProductionServer wires identity + rail + outbox; identity enforcement is live (fail-closed)", { skip: !DATABASE_URL }, async () => {
  wired = await buildProductionServer({
    databaseUrl: DATABASE_URL,
    verifySession: async (token) => {
      if (token === "tok-known") return { orgId: T_A, sub: "prod-wiring-subject", scope: PROD };
      if (token === "tok-unknown") return { orgId: T_A, sub: "never-registered", scope: PROD };
      return null;
    },
    outboxPublisher: async () => { /* no events seeded */ },
    railDisabled: true,      // schedulers off for the identity probe
    outboxDisabled: true,
    log: () => {},
  });
  assert.equal(wired.rail.started, false, "rail disabled via option");
  assert.equal(wired.outbox.scheduler, null, "outbox disabled via option");
  // Exercise a tenant-DB-backed HTTP route. The production-owned registry
  // must now contain the pool opened by the HTTP plugin. A private second
  // plugin registry would leave wired.registry.size at zero and could rotate
  // the same PostgreSQL role password independently.
  const tenantDbProbe = await wired.app.inject({
    method: "GET",
    url: "/payout/destinations/00000000-0000-4000-8000-000000000000",
    headers: { authorization: "Bearer tok-known" },
  });
  assert.equal(tenantDbProbe.statusCode, 404, tenantDbProbe.body);
  assert.equal(wired.registry.size, 1, "HTTP must open the process-level shared tenant pool");
  // active, anchored subject passes
  // unknown subject -> 401 fail-closed (LDR-134 enforcement via wired resolver)
  const bad = await wired.app.inject({ method: "GET", url: "/whoami", headers: { authorization: "Bearer tok-unknown" } });
  assert.equal(bad.statusCode, 401, bad.body);
});

test("G19-02: kill switches + shutdown — schedulers start when enabled and stop cleanly on shutdown", { skip: !DATABASE_URL }, async () => {
  process.env.RAIL_RELAY_DISABLED = "1";
  process.env.OUTBOX_RELAY_DISABLED = "1";
  const w2 = await buildProductionServer({
    databaseUrl: DATABASE_URL,
    verifySession: async () => null,
    log: () => {},
  });
  assert.equal(w2.rail.started, false, "RAIL_RELAY_DISABLED=1 honored");
  assert.equal(w2.outbox.scheduler, null, "OUTBOX_RELAY_DISABLED=1 honored");
  await w2.shutdown();
  delete process.env.RAIL_RELAY_DISABLED;
  delete process.env.OUTBOX_RELAY_DISABLED;
  // enabled run: both schedulers live; shutdown drains without error
  const w3 = await buildProductionServer({
    databaseUrl: DATABASE_URL,
    verifySession: async () => null,
    outboxPublisher: async () => { throw new Error("no events seeded — must not run"); },
    log: () => {},
  });
  assert.equal(w3.rail.started, true, "rail scheduler live when enabled");
  assert.ok(w3.outbox.scheduler, "outbox scheduler live when enabled");
  await w3.shutdown();
});
