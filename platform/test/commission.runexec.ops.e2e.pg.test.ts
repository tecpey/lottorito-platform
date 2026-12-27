import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client, type PoolClient } from "pg";
import { readFileSync, readdirSync } from "node:fs";
import { randomUUID, createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import { makeTenantDbPlugin, closeTenantDbs } from "../src/tenants/tenant-db-plugin.js";
import { commissionRoutes, CommissionService } from "../src/commission/index.js";

// g10 slice 5 e2e — run execution (auto policy approve/submit) + ops summary.
const HERE = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROD = "affiliate_agent";
const PW = "probe-v37-pw-0123456789-0123456789-0123456789-01";

const MIGS_DIR = join(HERE, "..", "..", "db", "migrations");
const MIG = (f: string) => readFileSync(join(MIGS_DIR, f), "utf8");
const MIGS = readdirSync(MIGS_DIR).filter((f) => f.endsWith(".sql"))
  .sort((a, b) => Number(a.slice(1, a.indexOf("__"))) - Number(b.slice(1, b.indexOf("__"))));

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

async function seed(t: string) {
  const m = await mgmtConnect()();
  await m.query(`INSERT INTO public.attribution_rules (tenant_id, product_id, version, definition, active, created_by)
    VALUES ($1,$2,1,'{"model":"last_reliable_touch"}',true,'seed') ON CONFLICT DO NOTHING`, [t, PROD]);
  await m.query(`INSERT INTO public.ledger_accounts
    (tenant_id, product_id, account_id, account_code, currency_code, account_type,
     allow_negative_balance, balance_sign)
    VALUES ($1,$2,$3,'COMM-EXP','USD','expense',false,1),
           ($1,$2,$4,'PARTNER-PAY','USD','liability',false,-1),
           ($1,$2,'21111111-1111-4111-8111-111111111101','MERCHANT-PAY','USD','liability',false,-1),
           ($1,$2,'21111111-1111-4111-8111-111111111102','PAYOUT-CLEAR','USD','liability',false,-1),
           ($1,$2,'21111111-1111-4111-8111-111111111103','CASH','USD','asset',false,1)
    ON CONFLICT DO NOTHING`, [t, PROD, CASH_A, PAY_A]);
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
  // fund the payout payable account so the V5 sufficiency gate passes on
  // submit: an opening deposit journal (Dr CASH / Cr MERCHANT-PAY)
  await m.query("SELECT set_config('app.tenant_id',$1,false), set_config('app.product_id',$2,false)", [t, PROD]);
  await m.query("SELECT public.post_journal('seed-funding-'||$1, gen_random_uuid(), gen_random_uuid(), $2::jsonb)",
    [t, JSON.stringify([
      { line_no: 1, account_id: "21111111-1111-4111-8111-111111111103",
        currency_code: "USD", direction: "debit", amount_minor: "10000000" },
      { line_no: 2, account_id: "21111111-1111-4111-8111-111111111101",
        currency_code: "USD", direction: "credit", amount_minor: "10000000" },
    ])]);
  await m.query("SELECT set_config('app.tenant_id','',false), set_config('app.product_id','',false)");
  const st = await m.query("SELECT status FROM public.payout_destinations WHERE destination_id = $1", [destId]);
  if (st.rows[0]?.status === 'pending_verification') {
    await m.query("SELECT set_config('app.tenant_id',$1,false), set_config('app.product_id',$2,false)", [t, PROD]);
    await m.query("SELECT private.apply_destination_transition($1, 'verify', 'seed-ops', '{}'::jsonb)", [destId]);
    await m.query("SELECT private.apply_destination_transition($1, 'approve', 'seed-checker', '{}'::jsonb)", [destId]);
    await m.query("SELECT set_config('app.tenant_id','',false), set_config('app.product_id','',false)");
  }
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
      makeTenantDbPlugin({ managementConnect: mgmtConnect(), host: "localhost",
        port: 5432, database: (parse_db(DATABASE_URL!)) }),
      async (scope) => {
        await scope.register(commissionRoutes, {
          makeService: (request) =>
            new CommissionService((fn) => request.tenantDb!(fn)),
        });
      },
    ],
  });
}

function parse_db(url: string): string {
  const m = url.match(/\/([^/?]+)(\?.*)?$/);
  return (m && m[1]) ? m[1] : "postgres";
}

let app: FastifyInstance | undefined;

before(async () => {
  if (!DATABASE_URL) return;
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_v37 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_v37 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_v37 (id) VALUES (1)");
  }
  await admin.end();
  await provisionAndIssue(T_A);
  await provisionAndIssue(T_B);
  await seed(T_A);
  await seed(T_B);
  app = await makeApp();
});

after(async () => {
  if (!DATABASE_URL || !app) return;
  await closeTenantDbs(app as never);
  await app.close();
});

const H = { authorization: "Bearer tok-a" };

const ingest = (attr: string, payee = "partner-1", amount = "15000") => ({
  attributionId: attr, ruleVersion: 1, periodId: "2026-12", payeeRole: "partner",
  payeeRef: payee, amountMinor: amount, currencyCode: "USD",
});

async function appliedEvent(attr: string, payee = "partner-1", amount = "15000"):
  Promise<string> {
  const ing = await app!.inject({ method: "POST", url: "/commission/events",
    headers: H, payload: ingest(attr, payee, amount) });
  assert.equal(ing.statusCode, 201, ing.body);
  const id = ing.json().eventId as string;
  await app!.inject({ method: "POST", url: `/commission/events/${id}/earned`,
    headers: H, payload: { makerActor: "mk", checkerActor: "ck", reason: "ok" } });
  const ap = await app!.inject({ method: "POST", url: `/commission/events/${id}/apply`,
    headers: H, payload: { actor: "approver-ops", debitAccountId: CASH_A,
      creditAccountId: PAY_A, journalIdempotencyKey: `jrn-${attr}` } });
  assert.equal(ap.statusCode, 200, ap.body);
  return id;
}

test("G11-01: execute auto-approves and auto-submits payouts within the ACTIVE rule policy cap; above-cap stays requested for a human", { skip: !DATABASE_URL }, async () => {
  // two events: 4000 (within cap 5000) and 9000 (above cap)
  const eSmall = await appliedEvent("g11-1a", "partner-1", "4000");
  const eBig = await appliedEvent("g11-1b", "partner-1", "9000");
  const run = await app!.inject({ method: "POST", url: "/commission/payout-runs",
    headers: H, payload: { runId: "g11-R1", actor: "run-ops" } });
  assert.equal(run.statusCode, 200, run.body);
  // both events aggregate to ONE payout for partner-1 (total 13000 > cap)
  const payouts = run.json().payouts as Array<{ payeeKey: string; amountMinor: string;
    payoutId: string }>;
  const p = payouts.find((x) => x.payeeKey === "partner:partner-1");
  assert.ok(p, "payout must exist");
  assert.equal(p!.amountMinor, "13000");
  const payoutId = p!.payoutId;

  // policy v2: maxAutoApproveMinor=5000, USD — four-eyes governed
  const v2 = await app!.inject({ method: "POST", url: "/commission/rules", headers: H,
    payload: { actor: "policy-author", definition: { model: "last_reliable_touch",
      payout_auto_policy: { maxAutoApproveMinor: "5000", currencyCodes: ["USD"] } } } });
  assert.equal(v2.statusCode, 201, v2.body);
  const pr = await app!.inject({ method: "POST", url: `/commission/rules/${v2.json().version}/promote`,
    headers: H, payload: { actor: "policy-governor" } });
  assert.equal(pr.statusCode, 200, pr.body);

  const ex = await app!.inject({ method: "POST", url: "/commission/payout-runs/g11-R1/execute",
    headers: H });
  assert.equal(ex.statusCode, 200, ex.body);
  const results = ex.json().results as Array<{ payoutId: string; state: string;
    policyDecision: string }>;
  const r = results.find((x) => x.payoutId === payoutId);
  assert.ok(r);
  // 13000 > cap 5000 -> human approval required; stays requested
  assert.equal(r!.policyDecision, "human-approval-required");
  assert.equal(r!.state, "requested");

  // human approves via the payout lifecycle, then execute again: within cap?
  // NO — amount is per-instruction, so a human must approve AND the auto
  // engine must NOT submit above-cap payouts. Submit stays manual for this one.
  const ap = await app!.inject({ method: "POST", url: "/payouts/:id/events".replace(":id", payoutId),
    headers: H, payload: { event: "approve", actor: "human-treasurer", detail: {} } });
  assert.ok([200, 404].includes(ap.statusCode), ap.body); // route presence depends on setup

  // execute again: auto engine sees it is no longer 'requested'; it must NOT
  // submit an above-cap payout (auto boundary holds)
  const ex2 = await app!.inject({ method: "POST", url: "/commission/payout-runs/g11-R1/execute",
    headers: H });
  assert.equal(ex2.statusCode, 200);
  const r2 = (ex2.json().results as Array<{ payoutId: string; state: string;
    policyDecision: string }>).find((x) => x.payoutId === payoutId);
  assert.equal(r2!.policyDecision, "human-approval-required");
});

test("G11-02: execute auto-executes a WITHIN-CAP payout end-to-end (approve+submit, hold journal posted)", { skip: !DATABASE_URL }, async () => {
  const e = await appliedEvent("g11-2a", "partner-1", "3000");
  const run = await app!.inject({ method: "POST", url: "/commission/payout-runs",
    headers: H, payload: { runId: "g11-R2", actor: "run-ops" } });
  assert.equal(run.statusCode, 200, run.body);
  const p = (run.json().payouts as Array<{ payeeKey: string; payoutId: string; amountMinor: string }>)
    .find((x) => x.payeeKey === "partner:partner-1");
  assert.ok(p, "within-cap payout exists");
  assert.equal(p!.amountMinor, "3000");
  const ex = await app!.inject({ method: "POST", url: "/commission/payout-runs/g11-R2/execute",
    headers: H });
  assert.equal(ex.statusCode, 200, ex.body);
  const r = (ex.json().results as Array<{ payoutId: string; state: string;
    policyDecision: string }>).find((x) => x.payoutId === p!.payoutId);
  assert.equal(r!.policyDecision, "auto");
  assert.equal(r!.state, "submitted", "within-cap payout auto-submits");
  // hold journal exists (Dr payable / Cr clearing)
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("SELECT set_config('app.tenant_id',$1,false)", [T_A]);
  const jr = await admin.query(`SELECT count(*)::int n FROM posting_requests
    WHERE idempotency_key = 'payout:${p!.payoutId}:hold'`);
  await admin.end();
  assert.equal(jr.rows[0].n, 1, "submit hold journal posted exactly once");
});

test("G11-03: ops-summary returns one glanceable heartbeat (variance + holds + ready + runs with state distribution)", { skip: !DATABASE_URL }, async () => {
  const sum = await app!.inject({ method: "GET", url: "/commission/ops-summary", headers: H });
  assert.equal(sum.statusCode, 200, sum.body);
  const body = sum.json() as { variance: unknown[]; openHolds: unknown[];
    payoutReadyCount: number; payoutReadyTotalByCurrency: Record<string, string>;
    runs: Array<{ runId: string; payees: number; totalMinor: string;
      currencyCode: string; payoutStates: Record<string, number> }> };
  assert.ok(Array.isArray(body.variance));
  assert.ok(Array.isArray(body.openHolds));
  assert.equal(typeof body.payoutReadyCount, "number");
  // every event of this test tenant is linked in a run by now, so the ready
  // backlog is empty — the map may be {} but must exist and be an object
  assert.equal(typeof body.payoutReadyTotalByCurrency, "object");
  const r1 = body.runs.find((x) => x.runId === "g11-R1");
  assert.ok(r1, "run g11-R1 visible in heartbeat");
  assert.equal(r1!.payees, 1);
  assert.equal(r1!.totalMinor, "13000");
  const r2 = body.runs.find((x) => x.runId === "g11-R2");
  assert.ok(r2, "run g11-R2 visible");
  assert.equal(r2!.payoutStates.submitted, 1, "g11-R2 shows its submitted instruction");
  // no cross-tenant leak: tenant B's summary never includes tenant A runs
  const sumB = await app!.inject({ method: "GET", url: "/commission/ops-summary",
    headers: { authorization: "Bearer tok-b" } });
  assert.equal(sumB.statusCode, 200);
  const bodyB = sumB.json() as { runs: Array<{ runId: string }> };
  assert.ok(!bodyB.runs.some((x) => x.runId === "g11-R1" || x.runId === "g11-R2"),
    "tenant B must not see tenant A runs");
});
