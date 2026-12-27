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

// g10 slice 3 e2e — attribution rule governance (admin API) + full maker-checker
// on the earned path. Real SCRAM cluster, full migration set in numeric order.
const HERE = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROD = "affiliate_agent";
const PW = "probe-v35-pw-0123456789-0123456789-0123456789-01";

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

async function seedAccounts(t: string) {
  const m = await mgmtConnect()();
  await m.query(`INSERT INTO public.ledger_accounts
    (tenant_id, product_id, account_id, account_code, currency_code, account_type,
     allow_negative_balance, balance_sign)
    VALUES ($1,$2,$3,'COMM-EXP','USD','expense',false,1),
           ($1,$2,$4,'PARTNER-PAY','USD','liability',false,-1)
    ON CONFLICT DO NOTHING`, [t, PROD, CASH_A, PAY_A]);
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
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_v35 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_v35 WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_v35 (id) VALUES (1)");
  }
  await admin.end();
  await provisionAndIssue(T_A);
  await provisionAndIssue(T_B);
  await seedAccounts(T_A);
  await seedAccounts(T_B);
  app = await makeApp();
});

after(async () => {
  if (!DATABASE_URL || !app) return;
  await closeTenantDbs(app as never);
  await app.close();
});

const H = { authorization: "Bearer tok-a" };
const HB = { authorization: "Bearer tok-b" };

const ingest = (attr: string, amount = "15000") => ({
  attributionId: attr, ruleVersion: 2, periodId: "2026-12", payeeRole: "partner",
  payeeRef: "partner-1", amountMinor: amount, currencyCode: "USD",
});

test("G10C-01: rule lifecycle — create draft (inactive), four-eyes promote, exactly one active", { skip: !DATABASE_URL }, async () => {
  const v1 = await app!.inject({ method: "POST", url: "/commission/rules", headers: H,
    payload: { actor: "rule-author-1", definition: { model: "last_reliable_touch" } } });
  assert.equal(v1.statusCode, 201, v1.body);
  const ver1 = v1.json().version as number;
  const v2 = await app!.inject({ method: "POST", url: "/commission/rules", headers: H,
    payload: { actor: "rule-author-1", definition: { model: "first_reliable_touch" } } });
  assert.equal(v2.statusCode, 201);
  const ver2 = v2.json().version as number;
  assert.equal(ver2, ver1 + 1, "versions increment");

  // list: both drafts, none active
  const l0 = await app!.inject({ method: "GET", url: "/commission/rules", headers: H });
  assert.equal(l0.statusCode, 200);
  const r0 = l0.json().rules as Array<{ version: number; active: boolean }>;
  assert.ok(r0.find((r) => r.version === ver1 && !r.active));
  assert.ok(r0.find((r) => r.version === ver2 && !r.active));

  // four-eyes: creator cannot promote own version
  const self = await app!.inject({ method: "POST", url: `/commission/rules/${ver1}/promote`,
    headers: H, payload: { actor: "rule-author-1" } });
  assert.equal(self.statusCode, 409, self.body);
  assert.match(self.body, /four-eyes violation/);

  // different actor promotes -> active
  const ok = await app!.inject({ method: "POST", url: `/commission/rules/${ver1}/promote`,
    headers: H, payload: { actor: "rule-governor" } });
  assert.equal(ok.statusCode, 200, ok.body);

  // exactly one active
  const l1 = await app!.inject({ method: "GET", url: "/commission/rules", headers: H });
  const rules = l1.json().rules as Array<{ version: number; active: boolean; promotedBy: string | null }>;
  const actives = rules.filter((r) => r.active);
  assert.equal(actives.length, 1);
  assert.equal(actives[0]!.version, ver1);
  assert.equal(actives[0]!.promotedBy, "rule-governor");

  // promoting the OTHER version retires the first (still four-eyes: creator
  // of v2 was rule-author-1, so a different actor must promote)
  const ok2 = await app!.inject({ method: "POST", url: `/commission/rules/${ver2}/promote`,
    headers: H, payload: { actor: "rule-governor" } });
  assert.equal(ok2.statusCode, 200, ok2.body);
  const l2 = await app!.inject({ method: "GET", url: "/commission/rules", headers: H });
  const actives2 = (l2.json().rules as Array<{ version: number; active: boolean }>).filter((r) => r.active);
  assert.equal(actives2.length, 1);
  assert.equal(actives2[0]!.version, ver2);

  // re-promote an active version -> 409
  const again = await app!.inject({ method: "POST", url: `/commission/rules/${ver2}/promote`,
    headers: H, payload: { actor: "rule-governor" } });
  assert.equal(again.statusCode, 409);
});

test("G10C-02: rules are immutable — direct UPDATE/DELETE on a rule version is rejected", { skip: !DATABASE_URL }, async () => {
  const create = await app!.inject({ method: "POST", url: "/commission/rules", headers: H,
    payload: { actor: "rule-author-imm", definition: { model: "probe" } } });
  const ver = create.json().version as number;
  assert.ok(ver);
  // a normal ingest still works (the immutability guard is rule-specific)
  const upd = await app!.inject({ method: "POST", url: "/commission/events", headers: H,
    payload: ingest("g10c-imm") });
  assert.equal(upd.statusCode, 201, upd.body);
  // admin-level probe: direct UPDATE must fail with the immutability message
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  // run AS the tenant role via SET ROLE to exercise the invoker-rights trigger
  const roleRow = await admin.query("SELECT role_name FROM private_creds.tenant_role_map WHERE tenant_id=$1 AND product_id=$2", [T_A, PROD]);
  const role = roleRow.rows[0].role_name;
  await admin.query("SELECT set_config('app.tenant_id',$1,false), set_config('app.product_id',$2,false)", [T_A, PROD]);
  await admin.query(`SET ROLE ${role}`);
  await assert.rejects(
    () => admin.query(`UPDATE public.attribution_rules SET definition='{"evil":true}' WHERE version=${ver}`),
    /immutable/,
  );
  // DELETE is rejected twice over: the immutability trigger AND the
  // fail-closed privilege model (tenant roles hold no DELETE grant — V33)
  await assert.rejects(
    () => admin.query(`DELETE FROM public.attribution_rules WHERE version=${ver}`),
    /immutable|permission denied/,
  );
  await admin.query("RESET ROLE");
  await admin.end();
});

test("G10C-03: earned — full maker-checker (proposer cannot approve; same-actor 409; different actor flips to earned)", { skip: !DATABASE_URL }, async () => {
  const ing = await app!.inject({ method: "POST", url: "/commission/events", headers: H,
    payload: ingest("g10c-3") });
  assert.equal(ing.statusCode, 201);
  const ev = ing.json().eventId as string;
  // same actor for maker and checker -> rejected at the route/service boundary
  const self = await app!.inject({ method: "POST", url: `/commission/events/${ev}/earned`,
    headers: H, payload: { makerActor: "ops-a", checkerActor: "ops-a" } });
  assert.equal(self.statusCode, 409, self.body);
  // different actors -> earned
  const ok = await app!.inject({ method: "POST", url: `/commission/events/${ev}/earned`,
    headers: H, payload: { makerActor: "ops-a", checkerActor: "ops-b", reason: "reviewed" } });
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal(ok.json().status, "earned");
  // proposal recorded with both sides + decided_by
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("SELECT set_config('app.tenant_id',$1,false)", [T_A]);
  const p = await admin.query(`SELECT proposed_by, decided_by, status FROM commission_earned_proposals
    WHERE event_id = $1`, [ev]);
  await admin.end();
  assert.equal(p.rows.length, 1);
  assert.equal(p.rows[0].proposed_by, "ops-a");
  assert.equal(p.rows[0].decided_by, "ops-b");
  assert.equal(p.rows[0].status, "approved");
});

test("G10C-04: double-earned is rejected (event no longer a draft)", { skip: !DATABASE_URL }, async () => {
  const ing = await app!.inject({ method: "POST", url: "/commission/events", headers: H,
    payload: ingest("g10c-4") });
  const ev = ing.json().eventId as string;
  const ok = await app!.inject({ method: "POST", url: `/commission/events/${ev}/earned`,
    headers: H, payload: { makerActor: "ops-a", checkerActor: "ops-b" } });
  assert.equal(ok.statusCode, 200);
  const again = await app!.inject({ method: "POST", url: `/commission/events/${ev}/earned`,
    headers: H, payload: { makerActor: "ops-c", checkerActor: "ops-d" } });
  assert.equal(again.statusCode, 409);
});

test("G10C-05: cross-tenant — tenant B cannot promote, propose, or approve tenant A's rules/events", { skip: !DATABASE_URL }, async () => {
  // A creates a rule
  const cr = await app!.inject({ method: "POST", url: "/commission/rules", headers: H,
    payload: { actor: "rule-author-a", definition: { model: "A" } } });
  const verA = cr.json().version as number;
  // B cannot promote A's rule
  const cross = await app!.inject({ method: "POST", url: `/commission/rules/${verA}/promote`,
    headers: HB, payload: { actor: "rule-governor-b" } });
  assert.equal(cross.statusCode, 404, cross.body);
  // B cannot see A's rules
  const listB = await app!.inject({ method: "GET", url: "/commission/rules", headers: HB });
  assert.ok(!JSON.stringify(listB.json()).includes('"model":"A"'));
  // A ingests an event; B cannot earn it
  const ing = await app!.inject({ method: "POST", url: "/commission/events", headers: H,
    payload: ingest("g10c-5") });
  const evA = ing.json().eventId as string;
  const crossEarn = await app!.inject({ method: "POST", url: `/commission/events/${evA}/earned`,
    headers: HB, payload: { makerActor: "b-maker", checkerActor: "b-checker" } });
  assert.equal(crossEarn.statusCode, 404);
});
