import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client, Pool, type PoolClient } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parse } from "pg-connection-string";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import { makeTenantDbPlugin, closeTenantDbs } from "../src/tenants/tenant-db-plugin.js";
import { membershipRoutes, MembershipAdminService } from "../src/payout/membership-admin.js";
import { membershipProbe } from "../src/payout/membership.js";

// E2E membership routes over the authenticated tenant path — HTTP -> session
// -> admin gate -> tenantDb -> tenant SCRAM role -> SECURITY DEFINER domain
// functions + RLS. Real SCRAM cluster; skip-guarded via
// TENANT_CRED_TEST_DATABASE_URL.
const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROD = "affiliate_agent";
const PW = "probe-v31-pw-0123456789-0123456789-0123456789-01"; // >=43 chars

const MIGS = ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
  "V3__outbox_delivery_baseline.sql", "V4__tenant_credential_broker.sql",
  "V5__withdrawal_sufficiency_gate.sql", "V6__payout_domain_baseline.sql",
  "V7__payout_events_and_sweeper.sql", "V8__payout_reconciliation.sql",
  "V9__payout_break_resolution.sql", "V10__payout_batch_runs.sql",
  "V11__payout_execution_lanes.sql", "V12__destination_fingerprint_rehash.sql",
  "V13__recon_control_information.sql", "V14__batch_lease_takeover.sql",
  "V15__resolution_reject_and_note.sql", "V16__outbox_observability_and_requeue.sql",
  "V17__payout_break_rbac.sql", "V18__membership_admin.sql",
  "V19__tenant_role_revocation.sql", "V20__payout_batch_atomic_fencing.sql",
  "V21__preserve_payout_recon_audit_link.sql",
  "V23__membership_security_hardening.sql", "V24__membership_cancel_contract.sql",
  "V25__tenant_credential_issuance.sql", "V30__tenant_role_payout_access.sql",
  "V31__tenant_role_membership_access.sql"];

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

/** Seed an ACTIVE admin membership so the HTTP admin gate lets the subject in. */
async function seedAdmin(t: string, subject: string) {
  const m = await mgmtConnect()();
  await m.query(`INSERT INTO public.tenant_member_roles
    (tenant_id, product_id, subject, role, status, granted_by)
    VALUES ($1, $2, $3, 'admin', 'active', 'seed')
    ON CONFLICT DO NOTHING`, [t, PROD, subject]);
  await (m as unknown as { end: () => Promise<void> }).end();
}

async function makeApp(): Promise<FastifyInstance> {
  const tokens: Record<string, string> = { "tok-a": T_A, "tok-a2": T_A, "tok-b": T_B };
  const probe = membershipProbe(new Pool({ connectionString: DATABASE_URL, max: 2 }));
  return buildServer({
    verifySession: async (token) => {
      const org = tokens[token];
      if (!org) return null;
      return { orgId: org, sub: `${token}@example.test`, scope: PROD };
    },
    authenticatedPlugins: [
      makeTenantDbPlugin({ managementConnect: mgmtConnect(), ...cfg() }),
      async (scope) => {
        await scope.register(membershipRoutes, {
          // V31 path: the service is built per request on THIS request's
          // authenticated tenant pool — membership ops run under the
          // tenant's own SCRAM identity with dual GUCs and RLS.
          makeService: (request) =>
            new MembershipAdminService((fn) => request.tenantDb!(fn)),
          membership: probe,
        });
      },
    ],
  });
}

let app: FastifyInstance | undefined;

before(async () => {
  if (!DATABASE_URL) return;
  // 1) migrations (strictly before anything else)
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_v31 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_v31 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_v31 (id) VALUES (1)");
  }
  await admin.end();
  // 2) provision + issue credentials + seed admin memberships, then boot
  await provisionAndIssue(T_A);
  await provisionAndIssue(T_B);
  await seedAdmin(T_A, "tok-a@example.test");
  await seedAdmin(T_A, "tok-a2@example.test");
  app = await makeApp();
});

after(async () => {
  if (!DATABASE_URL || !app) return;
  await closeTenantDbs(app as never);
  await app.close();
});

const H = { authorization: "Bearer tok-a" };
const H2 = { authorization: "Bearer tok-a2" };
const HB = { authorization: "Bearer tok-b" };

test("P31-01 propose -> approve (maker-checker) -> apply over the authenticated path", { skip: !DATABASE_URL }, async () => {
  const target = "new-admin@example.test";
  const p = await app!.inject({ method: "POST", url: "/membership/changes", headers: H,
    payload: { targetSubject: target, action: "grant", role: "admin" } });
  assert.equal(p.statusCode, 201, p.body);
  const changeId = (p.json() as { changeId: string }).changeId;
  // maker cannot approve their own proposal
  const self = await app!.inject({ method: "POST",
    url: `/membership/changes/${changeId}/approve`, headers: H,
    payload: { ttlMinutes: 60 } });
  assert.ok([403, 409].includes(self.statusCode), self.body);
  // a second admin of the SAME tenant approves, then apply
  const appr = await app!.inject({ method: "POST",
    url: `/membership/changes/${changeId}/approve`, headers: H2,
    payload: { ttlMinutes: 60 } });
  assert.equal(appr.statusCode, 200, appr.body);
  const applied = await app!.inject({ method: "POST",
    url: `/membership/changes/${changeId}/apply`, headers: H });
  assert.equal(applied.statusCode, 200, applied.body);
});

test("P31-02 tenant isolation: B's list never contains A's changes", { skip: !DATABASE_URL }, async () => {
  const p = await app!.inject({ method: "POST", url: "/membership/changes", headers: H,
    payload: { targetSubject: "iso@example.test", action: "grant", role: "admin" } });
  const changeId = (p.json() as { changeId: string }).changeId;
  const listB = await app!.inject({ method: "GET", url: "/membership/changes", headers: HB });
  // B holds no admin membership on tenant A: the admin gate denies with 403
  // BEFORE any data is returned — HTTP-layer isolation. (With an admin
  // membership on B, RLS would still hide A's rows — V31 policies.)
  assert.equal(listB.statusCode, 403);
  // also seed a B admin and verify RLS keeps A's change invisible
  await seedAdmin(T_B, "tok-b@example.test");
  const listB2 = await app!.inject({ method: "GET", url: "/membership/changes", headers: HB });
  assert.equal(listB2.statusCode, 200);
  const body = listB2.json() as unknown;
  const ids = Array.isArray(body)
    ? (body as { changeId: string }[]).map(c => c.changeId)
    : (body as { changes?: { changeId: string }[] }).changes?.map(c => c.changeId) ?? [];
  assert.ok(!ids.includes(changeId));
});

test("P31-03 self-grant guard: an admin cannot propose for their own subject", { skip: !DATABASE_URL }, async () => {
  const p = await app!.inject({ method: "POST", url: "/membership/changes", headers: H,
    payload: { targetSubject: "tok-a@example.test", action: "grant", role: "admin" } });
  assert.ok([403, 409].includes(p.statusCode), p.body);
});

test("P31-04 schema validation -> 400 before any DB access", { skip: !DATABASE_URL }, async () => {
  const bad = await app!.inject({ method: "POST", url: "/membership/changes", headers: H,
    payload: { targetSubject: "x", action: "upgrade", role: "admin" } });
  assert.ok([400, 422].includes(bad.statusCode), bad.body);
});

test("P31-05 cancel contract: a cancelled change is no longer applicable", { skip: !DATABASE_URL }, async () => {
  const p = await app!.inject({ method: "POST", url: "/membership/changes", headers: H,
    payload: { targetSubject: "cancel@example.test", action: "grant", role: "admin" } });
  const changeId = (p.json() as { changeId: string }).changeId;
  // V24 contract: cancel applies to PENDING changes only
  const c = await app!.inject({ method: "POST",
    url: `/membership/changes/${changeId}/cancel`, headers: H,
    payload: { reason: "v31 e2e cancel" } });
  assert.equal(c.statusCode, 200, c.body);
  // a cancelled change can never be approved or applied
  const appr = await app!.inject({ method: "POST",
    url: `/membership/changes/${changeId}/approve`, headers: H2,
    payload: { ttlMinutes: 60 } });
  assert.ok([403, 409].includes(appr.statusCode), appr.body);
  const a = await app!.inject({ method: "POST",
    url: `/membership/changes/${changeId}/apply`, headers: H });
  assert.ok([403, 409].includes(a.statusCode), a.body);
});
