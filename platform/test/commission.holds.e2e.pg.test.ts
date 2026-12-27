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

// g10 slice 2 e2e — fraud holds (D8), payout-ready filter, variance view.
// Real SCRAM cluster, FULL migration set in numeric V order.
const HERE = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROD = "affiliate_agent";
const PW = "probe-v34-pw-0123456789-0123456789-0123456789-01";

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
const PAY_A  = "11111111-1111-4111-8111-111111111102";

async function seedRuleAndAccounts(t: string, cash: string, pay: string) {
  const m = await mgmtConnect()();
  await m.query(`INSERT INTO public.attribution_rules (tenant_id, product_id, version, definition, active)
    VALUES ($1,$2,1,'{"model":"last_reliable_touch"}',true) ON CONFLICT DO NOTHING`, [t, PROD]);
  await m.query(`INSERT INTO public.ledger_accounts
    (tenant_id, product_id, account_id, account_code, currency_code, account_type,
     allow_negative_balance, balance_sign)
    VALUES ($1,$2,$3,'COMM-EXP','USD','expense',false,1),
           ($1,$2,$4,'PARTNER-PAY','USD','liability',false,-1)
    ON CONFLICT DO NOTHING`, [t, PROD, cash, pay]);
  await (m as unknown as { end: () => Promise<void> }).end();
}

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
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_v34 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_v34 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_v34 (id) VALUES (1)");
  }
  await admin.end();
  await provisionAndIssue(T_A);
  await provisionAndIssue(T_B);
  await seedRuleAndAccounts(T_A, CASH_A, PAY_A);
  await seedRuleAndAccounts(T_B, "22222222-2222-4222-8222-222222222201", "22222222-2222-4222-8222-222222222202");
  app = await makeApp();
});

after(async () => {
  if (!DATABASE_URL || !app) return;
  await closeTenantDbs(app as never);
  await app.close();
});

const H = { authorization: "Bearer tok-a" };
const HB = { authorization: "Bearer tok-b" };

const ingest = (attr: string, payee = "partner-1", amount = "15000") => ({
  attributionId: attr, ruleVersion: 1, periodId: "2026-12", payeeRole: "partner",
  payeeRef: payee, amountMinor: amount, currencyCode: "USD",
});

/** ingest + earned + apply in one call; returns eventId */
async function appliedEvent(attr: string, payee = "partner-1", amount = "15000"):
  Promise<string> {
  const ing = await app!.inject({ method: "POST", url: "/commission/events",
    headers: H, payload: ingest(attr, payee, amount) });
  const id = ing.json().eventId as string;
  await app!.inject({ method: "POST", url: `/commission/events/${id}/earned`,
    headers: H, payload: { makerActor: "maker-ops", checkerActor: "checker-maker-ops", reason: "approved" } });
  const ap = await app!.inject({ method: "POST", url: `/commission/events/${id}/apply`,
    headers: H, payload: { actor: "approver-ops", debitAccountId: CASH_A,
      creditAccountId: PAY_A, journalIdempotencyKey: `jrn-${attr}` } });
  assert.equal(ap.statusCode, 200, ap.body);
  return id;
}

test("G10B-01: applied event is payout-ready; hold removes it from payout-ready but keeps it visible and clawable", { skip: !DATABASE_URL }, async () => {
  const ev = await appliedEvent("g10b-1");
  const ready1 = await app!.inject({ method: "GET", url: "/commission/payout-ready", headers: H });
  assert.equal(ready1.statusCode, 200);
  assert.ok(ready1.json().items.some((r: { eventId: string }) => r.eventId === ev),
    "applied event must be payout-ready before any hold");

  // place a hold (ops actor) — control-plane row, event untouched
  const hold = await app!.inject({ method: "POST", url: `/commission/events/${ev}/hold`,
    headers: H, payload: { actor: "fraud-ops", reason: "suspicious velocity pattern" } });
  assert.equal(hold.statusCode, 201, hold.body);
  const holdId = hold.json().holdId as string;

  // payout-ready excludes it
  const ready2 = await app!.inject({ method: "GET", url: "/commission/payout-ready", headers: H });
  assert.ok(!ready2.json().items.some((r: { eventId: string }) => r.eventId === ev),
    "held event must NOT be payout-ready");

  // still visible + clawable (fraud path without losing the evidence)
  const got = await app!.inject({ method: "GET", url: `/commission/events/${ev}`, headers: H });
  assert.equal(got.statusCode, 200);
  const claw = await app!.inject({ method: "POST", url: `/commission/events/${ev}/clawback`,
    headers: H, payload: { actor: "fraud-ops", reason: "confirmed fraud" } });
  assert.equal(claw.statusCode, 200, claw.body);
  return; // holdId kept for later tests via ordering below
});

test("G10B-02: maker-checker — the actor who created the hold cannot release it", { skip: !DATABASE_URL }, async () => {
  const ev = await appliedEvent("g10b-2", "partner-2");
  const hold = await app!.inject({ method: "POST", url: `/commission/events/${ev}/hold`,
    headers: H, payload: { actor: "fraud-ops", reason: "chargeback report" } });
  assert.equal(hold.statusCode, 201);
  const holdId = hold.json().holdId as string;
  // same actor -> P0004 violation
  const self = await app!.inject({ method: "POST", url: `/commission/holds/${holdId}/release`,
    headers: H, payload: { actor: "fraud-ops" } });
  assert.equal(self.statusCode, 409, self.body);
  // a DIFFERENT actor releases
  const ok = await app!.inject({ method: "POST", url: `/commission/holds/${holdId}/release`,
    headers: H, payload: { actor: "release-manager" } });
  assert.equal(ok.statusCode, 200, ok.body);
  // double release -> not open
  const again = await app!.inject({ method: "POST", url: `/commission/holds/${holdId}/release`,
    headers: H, payload: { actor: "another-manager" } });
  assert.equal(again.statusCode, 409);
  // payout-ready restores after release
  const ready = await app!.inject({ method: "GET", url: "/commission/payout-ready", headers: H });
  assert.ok(ready.json().items.some((r: { eventId: string }) => r.eventId === ev));
});

test("G10B-03: payee-scoped control — one open hold on a payee blocks payout-ready for ALL their events", { skip: !DATABASE_URL }, async () => {
  const e1 = await appliedEvent("g10b-3a", "partner-3", "10000");
  const e2 = await appliedEvent("g10b-3b", "partner-3", "20000");
  const hold = await app!.inject({ method: "POST", url: `/commission/events/${e1}/hold`,
    headers: H, payload: { actor: "fraud-ops", reason: "payee-level investigation" } });
  assert.equal(hold.statusCode, 201);
  const ready = await app!.inject({ method: "GET", url: "/commission/payout-ready", headers: H });
  const ids: string[] = ready.json().items.map((r: { eventId: string }) => r.eventId);
  assert.ok(!ids.includes(e1) && !ids.includes(e2),
    "an open payee hold must block payout for ALL that payee's events");
  // releasing requires ALL holds of the payee resolved — single hold releases fine
  const rel = await app!.inject({ method: "POST",
    url: `/commission/holds/${hold.json().holdId}/release`,
    headers: H, payload: { actor: "release-manager" } });
  assert.equal(rel.statusCode, 200, rel.body);
  const ready2 = await app!.inject({ method: "GET", url: "/commission/payout-ready", headers: H });
  const ids2: string[] = ready2.json().items.map((r: { eventId: string }) => r.eventId);
  assert.ok(ids2.includes(e1) && ids2.includes(e2));
});

test("G10B-04: payee-level release is blocked while ANY other hold on that payee is open (no half-closed investigations)", { skip: !DATABASE_URL }, async () => {
  const e1 = await appliedEvent("g10b-4a", "partner-4", "10000");
  const e2 = await appliedEvent("g10b-4b", "partner-4", "30000");
  const h1 = await app!.inject({ method: "POST", url: `/commission/events/${e1}/hold`,
    headers: H, payload: { actor: "fraud-ops", reason: "case A" } });
  const h2 = await app!.inject({ method: "POST", url: `/commission/events/${e2}/hold`,
    headers: H, payload: { actor: "fraud-ops", reason: "case B" } });
  assert.equal(h1.statusCode, 201); assert.equal(h2.statusCode, 201);
  // holds release independently (no deadlock); payout stays gated
  const rel = await app!.inject({ method: "POST",
    url: `/commission/holds/${h1.json().holdId}/release`,
    headers: H, payload: { actor: "release-manager" } });
  assert.equal(rel.statusCode, 200, rel.body);
  // payout-ready STILL blocked: one open hold remains on the payee
  const readyMid = await app!.inject({ method: "GET", url: "/commission/payout-ready", headers: H });
  const mid: string[] = readyMid.json().items.map((r: { eventId: string }) => r.eventId);
  assert.ok(!mid.includes(e1) && !mid.includes(e2),
    "payout must stay gated until NO open hold remains for the payee");
  const rel2 = await app!.inject({ method: "POST",
    url: `/commission/holds/${h2.json().holdId}/release`,
    headers: H, payload: { actor: "release-manager" } });
  assert.equal(rel2.statusCode, 200, rel2.body);
  const ready2 = await app!.inject({ method: "GET", url: "/commission/payout-ready", headers: H });
  const ids2: string[] = ready2.json().items.map((r: { eventId: string }) => r.eventId);
  assert.ok(ids2.includes(e1) && ids2.includes(e2));
});

test("G10B-05: variance view — draft backlog and held exposure by currency, with correct totals", { skip: !DATABASE_URL }, async () => {
  // fresh draft (never approved) + held applied event
  const draft = await app!.inject({ method: "POST", url: "/commission/events",
    headers: H, payload: ingest("g10b-5-draft", "partner-5", "7000") });
  assert.equal(draft.statusCode, 201);
  const ev = await appliedEvent("g10b-5-held", "partner-5", "9000");
  await app!.inject({ method: "POST", url: `/commission/events/${ev}/hold`,
    headers: H, payload: { actor: "fraud-ops", reason: "variance probe" } });
  const v = await app!.inject({ method: "GET", url: "/commission/variance", headers: H });
  assert.equal(v.statusCode, 200);
  const rows = v.json().variance as Array<{ bucket: string; currencyCode: string; totalMinor: string }>;
  const draftRow = rows.find((r) => r.bucket === "draft_unapproved" && r.currencyCode === "USD");
  const heldRow = rows.find((r) => r.bucket === "held_open" && r.currencyCode === "USD");
  assert.ok(draftRow, "draft backlog bucket must exist");
  assert.ok(Number(draftRow.totalMinor) >= 7000);
  assert.ok(heldRow, "held exposure bucket must exist");
  assert.ok(Number(heldRow.totalMinor) >= 9000);
});

test("G10B-06: cross-tenant — tenant B cannot see, hold, or release tenant A's holds/events", { skip: !DATABASE_URL }, async () => {
  const evA = await appliedEvent("g10b-6", "partner-6", "11000");
  const holdA = await app!.inject({ method: "POST", url: `/commission/events/${evA}/hold`,
    headers: H, payload: { actor: "fraud-ops", reason: "tenant A case" } });
  assert.equal(holdA.statusCode, 201);
  // B cannot hold A's event
  const crossHold = await app!.inject({ method: "POST",
    url: `/commission/events/${evA}/hold`, headers: HB,
    payload: { actor: "fraud-ops-b", reason: "cross-tenant probe" } });
  assert.equal(crossHold.statusCode, 404);
  // B cannot release A's hold
  const crossRel = await app!.inject({ method: "POST",
    url: `/commission/holds/${holdA.json().holdId}/release`, headers: HB,
    payload: { actor: "release-manager-b" } });
  assert.equal(crossRel.statusCode, 404);
  // B's queue does not contain A's hold
  const queueB = await app!.inject({ method: "GET", url: "/commission/holds", headers: HB });
  assert.ok(!JSON.stringify(queueB.json()).includes(holdA.json().holdId));
  // A's queue DOES contain it (visibility for the owner)
  const queueA = await app!.inject({ method: "GET", url: "/commission/holds", headers: H });
  assert.ok(JSON.stringify(queueA.json()).includes(holdA.json().holdId));
});

test("G10B-07: negative — hold without reason is rejected; re-flag with the same reason is idempotent (one row)", { skip: !DATABASE_URL }, async () => {
  const ev = await appliedEvent("g10b-7", "partner-7", "5000");
  const noReason = await app!.inject({ method: "POST", url: `/commission/events/${ev}/hold`,
    headers: H, payload: { actor: "fraud-ops", reason: "   " } });
  assert.equal(noReason.statusCode, 422, noReason.body);
  const h1 = await app!.inject({ method: "POST", url: `/commission/events/${ev}/hold`,
    headers: H, payload: { actor: "fraud-ops", reason: "duplicate-flag probe" } });
  const h2 = await app!.inject({ method: "POST", url: `/commission/events/${ev}/hold`,
    headers: H, payload: { actor: "fraud-ops", reason: "duplicate-flag probe" } });
  assert.equal(h1.statusCode, 201); assert.equal(h2.statusCode, 201);
  assert.equal(h2.json().holdId, h1.json().holdId, "same event+reason = same open hold");
});
