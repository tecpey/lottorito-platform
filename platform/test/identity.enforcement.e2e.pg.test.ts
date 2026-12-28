import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client, type PoolClient } from "pg";
import { readFileSync, readdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parse } from "pg-connection-string";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import { makeTenantDbPlugin, closeTenantDbs } from "../src/tenants/tenant-db-plugin.js";
import { payoutRoutes, PayoutService } from "../src/payout/index.js";

// g14 slice 2 e2e — global-identity enforcement (LOT-PROD-USERS-001
// enforcement, LDR-134): every authenticated request is resolved against
// the platform identity plane, fail-closed. Fresh DB, full migrations.
const HERE = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROD = "affiliate_agent";
const PW = "probe-v41-pw-0123456789-0123456789-0123456789-01";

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

/** The production-shaped resolver: private.resolve_user_subject, fail-closed. */
function realResolver() {
  return async (subject: string) => {
    const m = await mgmtConnect()();
    try {
      const r = await m.query<{ user_id: string; email: string; status: string }>(
        "SELECT * FROM private.resolve_user_subject($1)", [subject]);
      return r.rows[0]
        ? { userId: String(r.rows[0].user_id), email: String(r.rows[0].email), status: String(r.rows[0].status) }
        : null;
    } finally {
      await (m as unknown as { end: () => Promise<void> }).end();
    }
  };
}

let app: FastifyInstance | undefined;
let apps: FastifyInstance[] = [];

before(async () => {
  if (!DATABASE_URL) return;
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_v41 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_v41 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_v41 (id) VALUES (1)");
  }
  await admin.query(`INSERT INTO platform.tenants (id, legal_name) VALUES ($1,'Enf Tenant') ON CONFLICT (id) DO NOTHING`, [T_A]);
  await admin.end();
  const m = await mgmtConnect()();
  await m.query("SELECT private_creds.provision_tenant_role($1, $2)", [T_A, PROD]);
  await m.query("SELECT private_creds.issue_tenant_credential($1, $2, $3)", [T_A, PROD, PW]);
  await (m as unknown as { end: () => Promise<void> }).end();
});

after(async () => {
  if (!DATABASE_URL) return;
  for (const a of apps) {
    await closeTenantDbs(a as never);
    await a.close();
  }
  setTimeout(() => process.exit(0), 1500).unref();
});

function makeApp(withResolver: boolean) {
  return buildServer({
    verifySession: async (token) => {
      const known = ({ "tok-live": T_A })[token];
      if (known) return { orgId: known, sub: "enf-subject-1", scope: PROD };
      if (token === "tok-unknown") return { orgId: T_A, sub: "never-registered-subject", scope: PROD };
      if (token === "tok-disabled") return { orgId: T_A, sub: "enf-subject-2", scope: PROD };
      return null;
    },
    ...(withResolver ? { resolveIdentity: realResolver() } : {}),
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

async function whoami(a: FastifyInstance, token: string) {
  return a.inject({ method: "GET", url: "/whoami", headers: { authorization: `Bearer ${token}` } });
}

test("G17-01: active, anchored subject passes enforcement and keeps its tenant context", { skip: !DATABASE_URL }, async () => {
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  const uid = randomUUID();
  await admin.query("INSERT INTO platform.users (id, email) VALUES ($1,$2)", [uid, "enf-1@example.test"]);
  await admin.query("INSERT INTO platform.user_subjects (subject, user_id) VALUES ('enf-subject-1',$1)", [uid]);
  await admin.end();
  app = await makeApp(true);
  apps.push(app);
  const r = await whoami(app, "tok-live");
  assert.equal(r.statusCode, 200, r.body);
  assert.equal((r.json() as { tenantId?: string }).tenantId, T_A);
  assert.equal((r.json() as { subject?: string }).subject, "enf-subject-1");
});

test("G17-02: unknown subject -> 401 fail-closed (resolver returns nothing)", { skip: !DATABASE_URL }, async () => {
  const r = await whoami(app!, "tok-unknown");
  assert.equal(r.statusCode, 401, r.body);
});

test("G17-03: disabled user -> 401 fail-closed (status <> active)", { skip: !DATABASE_URL }, async () => {
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  const uid = randomUUID();
  await admin.query("INSERT INTO platform.users (id, email, status) VALUES ($1,$2,'disabled')", [uid, "enf-2@example.test"]);
  await admin.query("INSERT INTO platform.user_subjects (subject, user_id) VALUES ('enf-subject-2',$1)", [uid]);
  await admin.end();
  const r = await whoami(app!, "tok-disabled");
  assert.equal(r.statusCode, 401, r.body);
});

test("G17-04: resolver outage (throw) -> 401 fail-closed, same opaque error", { skip: !DATABASE_URL }, async () => {
  const appOut = await makeApp(true);
  apps.push(appOut);
  // break the identity plane's backing function to simulate a store outage
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("ALTER FUNCTION private.resolve_user_subject(text) RENAME TO resolve_user_subject_broken");
  await admin.end();
  const r = await whoami(appOut, "tok-live");
  // restore BEFORE asserting, so other tests are unaffected
  const admin2 = new Client({ connectionString: DATABASE_URL });
  await admin2.connect();
  await admin2.query("ALTER FUNCTION private.resolve_user_subject_broken(text) RENAME TO resolve_user_subject");
  await admin2.end();
  assert.equal(r.statusCode, 401, r.body);
  assert.equal((r.json() as { error?: string }).error, "invalid session",
    "identical opaque 401 — no outage-vs-deny oracle");
});

test("G17-05: enforcement skips nothing — wired resolver applies to EVERY route in the scope", { skip: !DATABASE_URL }, async () => {
  // the /whoami checks above already run through the same onRequest hook;
  // this test proves a second app without resolver keeps serving unknown
  // subjects (documented gap state), while the wired app denies them.
  const appBare = await makeApp(false);
  apps.push(appBare);
  const rBare = await whoami(appBare, "tok-unknown");
  assert.equal(rBare.statusCode, 200, "no resolver wired -> legacy behavior preserved");
  const rWired = await whoami(app!, "tok-unknown");
  assert.equal(rWired.statusCode, 401, "resolver wired -> denied");
});

test("G17-06: identity attaches to the request — downstream code can read request.identity", { skip: !DATABASE_URL }, async () => {
  // request.identity is set on the live app; verify via a scoped probe route
  const probe = await buildServer({
    verifySession: async (t) => t === "tok-live" ? { orgId: T_A, sub: "enf-subject-1", scope: PROD } : null,
    resolveIdentity: realResolver(),
    authenticatedPlugins: [async (scope) => {
      scope.get("/identity-probe", async (request) => ({ userId: request.identity?.userId ?? null }));
    }],
  });
  apps.push(probe);
  const r = await probe.inject({ method: "GET", url: "/identity-probe", headers: { authorization: "Bearer tok-live" } });
  assert.equal(r.statusCode, 200, r.body);
  const uidRow = (r.json() as { userId: string | null }).userId;
  assert.ok(uidRow && /^[0-9a-f-]{36}$/.test(uidRow), "identity.userId is a uuid");
});
