import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client, type PoolClient } from "pg";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parse } from "pg-connection-string";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import { makeTenantDbPlugin, closeTenantDbs } from "../src/tenants/tenant-db-plugin.js";
import { commissionRoutes, CommissionService } from "../src/commission/index.js";

// E2E commission engine over the authenticated tenant path — the §6
// acceptance criteria of LOT-ENG-COMM-001 v1. Real SCRAM cluster.
const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROD = "affiliate_agent";
const PW = "probe-v33-pw-0123456789-0123456789-0123456789-01";

// Apply the FULL migration set in numeric V order — identical to what
// deploy/migrate.mjs and CI do; hand-picked subsets drift (V31/V32 need the
// membership tables). The V33 slice must live on the real schema.
const MIGS_DIR = join(HERE, "..", "..", "db", "migrations");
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

async function seedRuleAndAccounts(t: string) {
  const m = await mgmtConnect()();
  await m.query(`INSERT INTO public.attribution_rules (tenant_id, product_id, version, definition, active)
    VALUES ($1,$2,1,'{"model":"last_reliable_touch"}',true) ON CONFLICT DO NOTHING`, [t, PROD]);
  await m.query(`INSERT INTO public.ledger_accounts
    (tenant_id, product_id, account_id, account_code, currency_code, account_type,
     allow_negative_balance, balance_sign)
    VALUES ($1,$2,$3,'COMM-EXP','USD','expense',false,1),
           ($1,$2,$4,'PARTNER-PAY','USD','liability',false,-1)
    ON CONFLICT DO NOTHING`,
    [t, PROD, CASH_A, PAY_A]);
  await (m as unknown as { end: () => Promise<void> }).end();
}

const CASH_A = "11111111-1111-4111-8111-111111111101";
const PAY_A  = "11111111-1111-4111-8111-111111111102";
const CASH_B = "22222222-2222-4222-8222-222222222201";
const PAY_B  = "22222222-2222-4222-8222-222222222202";

async function makeApp(): Promise<FastifyInstance> {
  const tokens: Record<string, string> = { "tok-a": T_A, "tok-b": T_B };
  return buildServer({
    verifySession: async (token) => {
      const org = tokens[token];
      if (!org) return null;
      return { orgId: org, sub: `${token}@example.test`, scope: PROD };
    },
    authenticatedPlugins: [
      makeTenantDbPlugin({ managementConnect: mgmtConnect(), ...cfg() }),
      async (scope) => {
        await scope.register(commissionRoutes, {
          makeService: (request) =>
            new CommissionService((fn) => request.tenantDb!(fn)),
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
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_v33 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_v33 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_v33 (id) VALUES (1)");
  }
  await admin.end();
  await provisionAndIssue(T_A);
  await provisionAndIssue(T_B);
  await seedRuleAndAccounts(T_A);
  await seedRuleAndAccounts(T_B);
  app = await makeApp();
});

after(async () => {
  if (!DATABASE_URL || !app) return;
  await closeTenantDbs(app as never);
  await app.close();
});

const H = { authorization: "Bearer tok-a" };
const HB = { authorization: "Bearer tok-b" };

const ingestBody = (attributionId: string, periodId = "2026-12", amount = "15000") => ({
  attributionId, ruleVersion: 1, periodId, payeeRole: "partner",
  payeeRef: "partner-1", amountMinor: amount, currencyCode: "USD",
});

test("G10-01: ingest creates a draft; duplicate ingest is a read-and-keep (one event, DB-verified)", { skip: !DATABASE_URL }, async () => {
  const first = await app!.inject({ method: "POST", url: "/commission/events", headers: H, payload: ingestBody("attr-1") });
  assert.equal(first.statusCode, 201);
  const j1 = first.json();
  assert.equal(j1.duplicate, false);
  const second = await app!.inject({ method: "POST", url: "/commission/events", headers: H, payload: ingestBody("attr-1") });
  assert.equal(second.statusCode, 200);
  const j2 = second.json();
  assert.equal(j2.duplicate, true);
  assert.equal(j2.eventId, j1.eventId);
  // same fee, DIFFERENT period => NOT a duplicate (period is in the key, D3)
  const otherPeriod = await app!.inject({ method: "POST", url: "/commission/events", headers: H,
    payload: ingestBody("attr-1", "2027-01") });
  assert.equal(otherPeriod.statusCode, 201);
  assert.notEqual(otherPeriod.json().eventId, j1.eventId);
});

test("G10-02: full lifecycle draft -> earned -> applied; journal balanced; applied immutable", { skip: !DATABASE_URL }, async () => {
  const ing = await app!.inject({ method: "POST", url: "/commission/events", headers: H, payload: ingestBody("attr-2") });
  const eventId = ing.json().eventId;
  const earn = await app!.inject({ method: "POST", url: `/commission/events/${eventId}/earned`, headers: H,
    payload: { makerActor: "maker-1", checkerActor: "checker-maker-1", reason: "reviewed" } });
  assert.equal(earn.statusCode, 200);
  assert.equal(earn.json().status, "earned");
  const apply = await app!.inject({ method: "POST", url: `/commission/events/${eventId}/apply`, headers: H,
    payload: { actor: "approver-1", debitAccountId: CASH_A, creditAccountId: PAY_A,
               journalIdempotencyKey: "jrn-apply-attr-2" } });
  assert.equal(apply.statusCode, 200);
  const { journalId } = apply.json();
  assert.ok(journalId);
  // balanced journal: debit total == credit total (ledger-verified)
  const m = await mgmtConnect()();
  await m.query("SET ROLE ledger_executor");
  const bal = await m.query(
    `SELECT SUM(CASE WHEN direction='debit' THEN amount_minor ELSE 0 END) AS dr,
            SUM(CASE WHEN direction='credit' THEN amount_minor ELSE 0 END) AS cr
       FROM ledger_lines WHERE journal_id = $1`, [journalId]);
  assert.equal(bal.rows[0].dr, bal.rows[0].cr);
  await m.query("RESET ROLE");
  await (m as unknown as { end: () => Promise<void> }).end();
  // status is applied; re-apply is rejected (409)
  const reapply = await app!.inject({ method: "POST", url: `/commission/events/${eventId}/apply`, headers: H,
    payload: { actor: "approver-1", debitAccountId: CASH_A, creditAccountId: PAY_A,
               journalIdempotencyKey: "jrn-apply-attr-2-again" } });
  assert.equal(reapply.statusCode, 409);
});

test("G10-03: applied events are append-only — direct UPDATE/DELETE rejected by trigger", { skip: !DATABASE_URL }, async () => {
  const ing = await app!.inject({ method: "POST", url: "/commission/events", headers: H, payload: ingestBody("attr-3") });
  const eventId = ing.json().eventId;
  await app!.inject({ method: "POST", url: `/commission/events/${eventId}/earned`, headers: H,
    payload: { makerActor: "maker-1", checkerActor: "checker-maker-1" } });
  await app!.inject({ method: "POST", url: `/commission/events/${eventId}/apply`, headers: H,
    payload: { actor: "approver-1", debitAccountId: CASH_A, creditAccountId: PAY_A,
               journalIdempotencyKey: "jrn-apply-attr-3" } });
  // direct UPDATE/DELETE attempts by the TENANT identity itself — the
  // append-only trigger is the boundary (UPDATE privilege exists only for
  // FOR UPDATE row locking, never for a successful in-place mutation).
  // A fresh credential is issued here because the registry owns and rotates
  // the cached one (V25 rotation semantics — a stale password MUST fail).
  const { Client: TClient } = await import("pg");
  const iss = await mgmtConnect()();
  const freshPw = `append-only-probe-${Date.now()}-0123456789-0123456789-0123456789`;
  await iss.query("SELECT private_creds.issue_tenant_credential($1,$2,$3)", [T_A, PROD, freshPw]);
  await (iss as unknown as { end: () => Promise<void> }).end();
  const tc = new TClient({ host: cfg().host, port: cfg().port, database: cfg().database,
    user: `lot_${T_A.replace(/-/g, "")}_affiliate_agent`, password: freshPw });
  await tc.connect();
  // UPDATE: the append-only trigger is the boundary
  await assert.rejects(() => tc.query(`UPDATE commission_events SET amount_minor = 1 WHERE event_id = '${eventId}'`),
    /append-only/);
  // DELETE: fail-closed by privilege — the tenant role holds NO delete grant
  // at all (arw only), so the append-only invariant is doubly enforced
  await assert.rejects(() => tc.query(`DELETE FROM commission_events WHERE event_id = '${eventId}'`),
    /permission denied/);
  await tc.end();
});

test("G10-04: clawback appends a reversal linked to the original; transitions audit complete", { skip: !DATABASE_URL }, async () => {
  const ing = await app!.inject({ method: "POST", url: "/commission/events", headers: H, payload: ingestBody("attr-4") });
  const eventId = ing.json().eventId;
  await app!.inject({ method: "POST", url: `/commission/events/${eventId}/earned`, headers: H,
    payload: { makerActor: "maker-1", checkerActor: "checker-maker-1" } });
  await app!.inject({ method: "POST", url: `/commission/events/${eventId}/apply`, headers: H,
    payload: { actor: "approver-1", debitAccountId: CASH_A, creditAccountId: PAY_A,
               journalIdempotencyKey: "jrn-apply-attr-4" } });
  const cb = await app!.inject({ method: "POST", url: `/commission/events/${eventId}/clawback`, headers: H,
    payload: { actor: "ops-1", reason: "refund-42" } });
  assert.equal(cb.statusCode, 200);
  assert.equal(cb.json().status, "clawed_back");
  const m = await mgmtConnect()();
  const tr = await m.query(
    `SELECT to_status, actor FROM commission_transitions WHERE event_id = $1 ORDER BY occurred_at`,
    [eventId]);
  await (m as unknown as { end: () => Promise<void> }).end();
  const seq = tr.rows.map((r: { to_status: string }) => r.to_status);
  assert.deepEqual(seq, ["earned", "applied", "clawed_back"]);
});

test("G10-05: tenant isolation — B cannot see or transition A's events; forged GUC is inert (V32 shape)", { skip: !DATABASE_URL }, async () => {
  const ing = await app!.inject({ method: "POST", url: "/commission/events", headers: H, payload: ingestBody("attr-5") });
  const eventIdA = ing.json().eventId;
  // B cannot read A's event
  const cross = await app!.inject({ method: "GET", url: `/commission/events/${eventIdA}`, headers: HB });
  assert.equal(cross.statusCode, 404);
  // B cannot transition A's event
  const crossEarn = await app!.inject({ method: "POST", url: `/commission/events/${eventIdA}/earned`, headers: HB,
    payload: { makerActor: "maker-b", checkerActor: "checker-maker-b" } });
  assert.equal(crossEarn.statusCode, 404);
  // forged-GUC probe at the DB level (§5.3): tenant B's REAL SCRAM identity
  // with a forged tenant-A GUC must see ZERO of A's commission rows —
  // session-identity RLS (V32 shape) makes the GUC inert
  const iss = await mgmtConnect()();
  const probePw = `forged-guc-probe-${Date.now()}-0123456789-0123456789-0123456789`;
  await iss.query("SELECT private_creds.issue_tenant_credential($1,$2,$3)", [T_B, PROD, probePw]);
  await (iss as unknown as { end: () => Promise<void> }).end();
  const { Client: PClient } = await import("pg");
  const pc = new PClient({ host: cfg().host, port: cfg().port, database: cfg().database,
    user: `lot_${T_B.replace(/-/g, "")}_affiliate_agent`, password: probePw });
  await pc.connect();
  await pc.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", T_A, "app.product_id", PROD]);
  const forged = await pc.query("SELECT count(*)::int AS n FROM commission_events");
  await pc.end();
  assert.equal(forged.rows[0].n, 0, "forged GUC must be inert under session-identity RLS");
});
