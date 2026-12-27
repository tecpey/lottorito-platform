import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client, type PoolClient } from "pg";
import { readFileSync, readdirSync } from "node:fs";
import { randomUUID, createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parse } from "pg-connection-string";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import { makeTenantDbPlugin, closeTenantDbs } from "../src/tenants/tenant-db-plugin.js";
import { commissionRoutes, CommissionService } from "../src/commission/index.js";

// g10 slice 4 e2e — commission->payout bridge + velocity auto-hold.
// Real SCRAM cluster, full migration set in numeric order (V1..V36).
const HERE = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROD = "affiliate_agent";
const PW = "probe-v36-pw-0123456789-0123456789-0123456789-01";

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

async function seedRuleAccountsAndDestination(t: string) {
  const m = await mgmtConnect()();
  await m.query(`INSERT INTO public.attribution_rules (tenant_id, product_id, version, definition, active, created_by)
    VALUES ($1,$2,1,'{"model":"last_reliable_touch"}',true,'seed') ON CONFLICT DO NOTHING`, [t, PROD]);
  await m.query(`INSERT INTO public.ledger_accounts
    (tenant_id, product_id, account_id, account_code, currency_code, account_type,
     allow_negative_balance, balance_sign)
    VALUES ($1,$2,$3,'COMM-EXP','USD','expense',false,1),
           ($1,$2,$4,'PARTNER-PAY','USD','liability',false,-1)
    ON CONFLICT DO NOTHING`, [t, PROD, CASH_A, PAY_A]);
  // approved payout destination for partner-1 (holderRef = payee ref) —
  // through the REAL lifecycle: insert must start pending_verification
  // (V6 immutable-state trigger), then verify -> approve domain transitions
  const destId = randomUUID();
  // fingerprint per the canonical V4/V12 identity (domain-separated sha256)
  const fp = createHash("sha256").update([
    "lottorito.payout.dest.v2", t, PROD, "partner-1", "bank", "sepa", "USD",
    '{"iban":"DE89"}'].join("|")).digest("hex");
  // idempotent seed: fingerprint is UNIQUE — reuse the existing destination
  // when a previous run already seeded this tenant
  await m.query(`INSERT INTO public.payout_destinations
    (destination_id, tenant_id, product_id, holder_ref, kind, network, currency_code,
     details, fingerprint)
    VALUES ($3,$1,$2,'partner-1','bank','sepa','USD','{"iban":"DE89"}',$4)
    ON CONFLICT (tenant_id, product_id, fingerprint) DO NOTHING`,
    [t, PROD, destId, fp]);
  await m.query("SELECT set_config('app.tenant_id',$1,false), set_config('app.product_id',$2,false)", [t, PROD]);
  // second destination for a clean payee (run-recon test) — same lifecycle
  const destId2 = randomUUID();
  const fp2 = createHash("sha256").update([
    "lottorito.payout.dest.v2", t, PROD, "partner-2", "bank", "sepa", "USD",
    '{"iban":"DE90"}'].join("|")).digest("hex");
  await m.query(`INSERT INTO public.payout_destinations
    (destination_id, tenant_id, product_id, holder_ref, kind, network, currency_code,
     details, fingerprint)
    VALUES ($3,$1,$2,'partner-2','bank','sepa','USD','{"iban":"DE90"}',$4)
    ON CONFLICT (tenant_id, product_id, fingerprint) DO NOTHING`,
    [t, PROD, destId2, fp2]);
  for (const did of [destId, destId2]) {
    const st = await m.query("SELECT status FROM public.payout_destinations WHERE destination_id = $1", [did]);
    if (st.rows[0]?.status === 'pending_verification') {
      await m.query("SELECT set_config('app.tenant_id',$1,false), set_config('app.product_id',$2,false)", [t, PROD]);
      await m.query("SELECT private.apply_destination_transition($1, 'verify', 'seed-ops', '{}'::jsonb)", [did]);
      await m.query("SELECT private.apply_destination_transition($1, 'approve', 'seed-checker', '{}'::jsonb)", [did]);
      await m.query("SELECT set_config('app.tenant_id','',false), set_config('app.product_id','',false)");
    }
  }
  await m.query("SELECT set_config('app.tenant_id','',false), set_config('app.product_id','',false)");
  await (m as unknown as { end: () => Promise<void> }).end();
}

async function makeApp(): Promise<FastifyInstance> {
  const tokens: Record<string, string> = { "tok-a": T_A, "tok-b": T_B };
  return buildServer({
    logger: true,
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
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_v36 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_v36 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_v36 (id) VALUES (1)");
  }
  await admin.end();
  await provisionAndIssue(T_A);
  await provisionAndIssue(T_B);
  await seedRuleAccountsAndDestination(T_A);
  await seedRuleAccountsAndDestination(T_B);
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

/** ingest + earned + apply via the four-eyes earned path */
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

test("G10D-01: payout run builds one instruction per payee with deterministic idempotency; rerun is a no-op", { skip: !DATABASE_URL }, async () => {
  const e1 = await appliedEvent("g10d-1a", "partner-1", "10000");
  const e2 = await appliedEvent("g10d-1b", "partner-1", "25000");
  const run1 = await app!.inject({ method: "POST", url: "/commission/payout-runs",
    headers: H, payload: { runId: "2026-12-R1", actor: "run-ops" } });
  assert.equal(run1.statusCode, 200, run1.body);
  const payouts = run1.json().payouts as Array<{ payeeKey: string; amountMinor: string;
    payoutId: string; duplicate: boolean; events: string[] }>;
  const p1 = payouts.find((p) => p.payeeKey === "partner:partner-1");
  assert.ok(p1, "partner-1 payout must exist");
  assert.equal(p1!.amountMinor, "35000", "aggregated amount must equal the sum");
  assert.equal(p1!.events.length, 2);
  assert.equal(p1!.duplicate, false);
  assert.ok(p1!.payoutId);

  // links written and traceable (event -> payout -> run, with audit amount)
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("SELECT set_config('app.tenant_id',$1,false)", [T_A]);
  const links = await admin.query(`SELECT event_id, payout_id, run_id, amount_minor
    FROM commission_payout_links WHERE run_id = '2026-12-R1' ORDER BY created_at`);
  await admin.end();
  assert.equal(links.rows.length, 2);
  assert.equal(String(links.rows[0].amount_minor), "10000");

  // rerun of the SAME run id: read-and-keep (no second instruction, no dup links)
  const run2 = await app!.inject({ method: "POST", url: "/commission/payout-runs",
    headers: H, payload: { runId: "2026-12-R1", actor: "run-ops" } });
  assert.equal(run2.statusCode, 200);
  const p2 = (run2.json().payouts as Array<{ payeeKey: string; duplicate: boolean }>)
    .find((p) => p.payeeKey === "partner:partner-1");
  assert.equal(p2!.duplicate, true, "same run rerun must be a read-and-keep");

  // linked events drop out of payout-ready
  const ready = await app!.inject({ method: "GET", url: "/commission/payout-ready", headers: H });
  const ids: string[] = ready.json().items.map((r: { eventId: string }) => r.eventId);
  assert.ok(!ids.includes(e1) && !ids.includes(e2), "linked events must not re-pay");
});

test("G10D-02: payee without a destination stays in the batch (not failed)", { skip: !DATABASE_URL }, async () => {
  const e = await appliedEvent("g10d-2", "partner-no-dest", "7000");
  const run = await app!.inject({ method: "POST", url: "/commission/payout-runs",
    headers: H, payload: { runId: "2026-12-R2", actor: "run-ops" } });
  assert.equal(run.statusCode, 200, run.body);
  const payouts = run.json().payouts as Array<{ payeeKey: string }>;
  assert.ok(!payouts.some((p) => p.payeeKey === "partner:partner-no-dest"),
    "no-destination payee must be skipped, not failed");
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("SELECT set_config('app.tenant_id',$1,false)", [T_A]);
  const links = await admin.query(`SELECT count(*)::int n FROM commission_payout_links
    WHERE payee_key = 'partner:partner-no-dest'`);
  await admin.end();
  assert.equal(links.rows[0].n, 0, "no links without an instruction");
  // event remains payout-ready for the next run
  const ready = await app!.inject({ method: "GET", url: "/commission/payout-ready", headers: H });
  assert.ok((ready.json().items as Array<{ eventId: string }>).some((r) => r.eventId === e));
});

test("G10D-03: clawback of a linked event is rejected — corrections use the payout lifecycle", { skip: !DATABASE_URL }, async () => {
  await appliedEvent("g10d-3", "partner-1", "5000");
  const run = await app!.inject({ method: "POST", url: "/commission/payout-runs",
    headers: H, payload: { runId: "2026-12-R3", actor: "run-ops" } });
  assert.equal(run.statusCode, 200);
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("SELECT set_config('app.tenant_id',$1,false)", [T_A]);
  const ev = await admin.query(`SELECT event_id FROM commission_payout_links WHERE run_id='2026-12-R3' LIMIT 1`);
  await admin.end();
  const evId = String(ev.rows[0].event_id);
  const cb = await app!.inject({ method: "POST", url: `/commission/events/${evId}/clawback`,
    headers: H, payload: { actor: "ops", reason: "probe" } });
  assert.equal(cb.statusCode, 409, cb.body);
  assert.match(cb.body, /linked to a payout run/);
});

test("G10D-04: velocity auto-hold fires via proper governance (create_rule v2 + four-eyes promote); hold commits WITH the ingest", { skip: !DATABASE_URL }, async () => {
  const v2 = await app!.inject({ method: "POST", url: "/commission/rules", headers: H,
    payload: { actor: "rule-author-v", definition: { model: "last_reliable_touch",
      fraud_velocity: [{ id: "ev24", metric: "events_per_payee", windowHours: 24, threshold: 2 }] } } });
  assert.equal(v2.statusCode, 201, v2.body);
  const ver = v2.json().version as number;
  // four-eyes: creator cannot promote
  const self = await app!.inject({ method: "POST", url: `/commission/rules/${ver}/promote`,
    headers: H, payload: { actor: "rule-author-v" } });
  assert.equal(self.statusCode, 409);
  const pr = await app!.inject({ method: "POST", url: `/commission/rules/${ver}/promote`,
    headers: H, payload: { actor: "rule-governor-v" } });
  assert.equal(pr.statusCode, 200, pr.body);

  // three fast ingests for one payee cross the threshold (>2 in 24h)
  const i1 = await app!.inject({ method: "POST", url: "/commission/events", headers: H,
    payload: ingest("g10d-4a", "partner-vel", "1000") });
  assert.equal(i1.statusCode, 201);
  const i2 = await app!.inject({ method: "POST", url: "/commission/events", headers: H,
    payload: ingest("g10d-4b", "partner-vel", "1000") });
  assert.equal(i2.statusCode, 201);
  const i3 = await app!.inject({ method: "POST", url: "/commission/events", headers: H,
    payload: ingest("g10d-4c", "partner-vel", "1000") });
  assert.equal(i3.statusCode, 201);
  // the 3rd ingest counts 3 events in the window (>2) -> auto-held, evidence-first
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("SELECT set_config('app.tenant_id',$1,false)", [T_A]);
  const holds = await admin.query(`SELECT reason, event_id FROM commission_holds
    WHERE payee_scope = 'partner:partner-vel' AND status='open'`);
  await admin.end();
  assert.equal(holds.rows.length, 1, "exactly one velocity hold");
  assert.match(String(holds.rows[0].reason), /velocity:ev24:24h:3>2/);
  assert.equal(String(holds.rows[0].event_id), i3.json().eventId,
    "only the NEW event is held, never the whole balance");

  // idempotent re-delivery of an already-ingested event does NOT re-hold
  const re = await app!.inject({ method: "POST", url: "/commission/events", headers: H,
    payload: ingest("g10d-4a", "partner-vel", "1000") });
  assert.equal(re.statusCode, 200);
  assert.equal(re.json().duplicate, true);

  // velocity-held payee events never reach payout-ready even after earned+apply
  const ev3 = String(i3.json().eventId);
  await app!.inject({ method: "POST", url: `/commission/events/${ev3}/earned`,
    headers: H, payload: { makerActor: "mk2", checkerActor: "ck2" } });
  const ready = await app!.inject({ method: "GET", url: "/commission/payout-ready", headers: H });
  const items = ready.json().items as Array<{ payeeRef: string }>;
  assert.ok(!items.some((r) => r.payeeRef === "partner-vel"),
    "velocity-held payee must be payout-gated");

  // release by a different actor restores the payout path
  const admin2 = new Client({ connectionString: DATABASE_URL });
  await admin2.connect();
  await admin2.query("SELECT set_config('app.tenant_id',$1,false)", [T_A]);
  const hold = await admin2.query(`SELECT hold_id FROM commission_holds
    WHERE payee_scope='partner:partner-vel' AND status='open' LIMIT 1`);
  await admin2.end();
  const rel = await app!.inject({ method: "POST", url: `/commission/holds/${hold.rows[0].hold_id}/release`,
    headers: H, payload: { actor: "release-manager-v" } });
  assert.equal(rel.statusCode, 200, rel.body);
});

test("G10D-07: run recon control totals — membership + totals verified; tampered instruction is a break", { skip: !DATABASE_URL }, async () => {
  // a clean run must verify
  const e = await appliedEvent("g10d-7a", "partner-2", "12000");
  const run = await app!.inject({ method: "POST", url: "/commission/payout-runs",
    headers: H, payload: { runId: "2026-12-R7", actor: "run-ops" } });
  assert.equal(run.statusCode, 200, run.body);
  const rec = await app!.inject({ method: "GET", url: "/commission/payout-runs/2026-12-R7/recon", headers: H });
  assert.equal(rec.statusCode, 200, rec.body);
  const body = rec.json() as { membershipOk: boolean; totalsOk: boolean; equationOk: boolean;
    breaks: Array<{ kind: string }>; senderSide: { totalMinor: string };
    receiverSide: { totalMinor: string } };
  assert.equal(body.membershipOk, true);
  assert.equal(body.totalsOk, true);
  assert.equal(body.equationOk, true);
  assert.equal(body.breaks.length, 0);
  assert.equal(body.senderSide.totalMinor, body.receiverSide.totalMinor, "both sides agree");
  // simulate drift: an instruction amount edited outside the bridge must be
  // detected as an amount_mismatch break (membership-before-totals rule)
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("SELECT set_config('app.tenant_id',$1,false)", [T_A]);
  const pid = await admin.query(`SELECT DISTINCT payout_id FROM commission_payout_links WHERE run_id='2026-12-R7'`);
  await admin.query(`UPDATE payout_instructions SET amount_minor = amount_minor + 100
      WHERE payout_id = $1`, [pid.rows[0].payout_id]);
  await admin.end();
  const rec2 = await app!.inject({ method: "GET", url: "/commission/payout-runs/2026-12-R7/recon", headers: H });
  const b2 = rec2.json() as { membershipOk: boolean; totalsOk: boolean;
    breaks: Array<{ kind: string }> };
  assert.equal(b2.membershipOk, false, "tampered amount detected");
  assert.ok(b2.breaks.some((b) => b.kind === "amount_mismatch"));
});
