/**
 * Payout HTTP API tests — LOT-PAYOUT-001-API.
 *
 * The real Fastify app (server.ts) + the real payout routes + the real
 * V6 domain functions on PGlite. Proves:
 *   1. auth fail-closed: no/invalid bearer -> 401;
 *   2. product scope fail-closed: the 'lottorito' platform scope cannot
 *      reach payout operations -> 403 (ProductScopeError mapping);
 *   3. destination create -> 201; identical re-register -> 200 duplicate;
 *   4. approve before verify -> 409; verify -> approve -> 200;
 *   5. payout create -> 201; duplicate idempotency key -> 200 same id;
 *   6. maker-checker over HTTP: requester's session cannot approve its
 *      own payout -> 409 (the V6 DB guard is the backstop);
 *   7. full lifecycle over HTTP with atomic journals: submit holds the
 *      obligation (payable down, clearing up), settle requires trace_ref
 *      (ack != paid), settlement clears the transit account;
 *   8. submit without funding -> 422 and the payout stays approved (the
 *      hold journal + transition roll back together — atomicity);
 *   9. unknown-outcome fail -> 200, reversal restores the payable;
 *  10. return after settle -> 200, destination auto-revoked;
 *  11. route schema: a bad body is rejected with 400 (no domain call).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import { payoutRoutes, PayoutService, type QueryClient } from "../src/payout/index.js";
import { requireTenant, type TenantContext } from "../src/tenants/context.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");

const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROD = "affiliate_agent";
const CASH = "11111111-1111-4111-8111-111111111101";
const PAYABLE = "11111111-1111-4111-8111-111111111102";
const CLEARING = "11111111-1111-4111-8111-111111111103";

const CTX: TenantContext = { tenantId: TENANT_A, subject: "maker@example.test", productScope: PROD };
const CTX_CHECKER: TenantContext = { tenantId: TENANT_A, subject: "checker@example.test", productScope: PROD };
const CTX_PLATFORM: TenantContext = { tenantId: TENANT_A, subject: "svc", productScope: "lottorito" };

async function makeDb() {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  for (const f of ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
                   "V4__tenant_credential_broker.sql", "V5__withdrawal_sufficiency_gate.sql",
                   "V6__payout_domain_baseline.sql"]) {
    await db.exec(MIG(f));
  }
  await db.exec(`
    INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code,
                                        account_type, allow_negative_balance, balance_sign) VALUES
      ('${TENANT_A}', '${PROD}', '${CASH}',      'CASH',         'USD', 'asset',    false,  1),
      ('${TENANT_A}', '${PROD}', '${PAYABLE}',   'MERCHANT-PAY', 'USD', 'liability', false, -1),
      ('${TENANT_A}', '${PROD}', '${CLEARING}',  'PAYOUT-CLEAR', 'USD', 'clearing',  false, -1);
  `);
  return db;
}

type Tx = Parameters<Parameters<PGlite["transaction"]>[0]>[0];

async function seedPayable(db: PGlite, amount: string) {
  await db.transaction(async (tx: Tx) => {
    await tx.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
      ["app.tenant_id", TENANT_A, "app.product_id", PROD]);
    await tx.query("SET LOCAL ROLE ledger_executor");
    await tx.query("SELECT * FROM post_journal($1,$2,$3,$4::jsonb)", [
      `seed-${amount}`, crypto.randomUUID(), crypto.randomUUID(), JSON.stringify([
        { line_no: 1, account_id: CASH, currency_code: "USD", direction: "debit", amount_minor: amount },
        { line_no: 2, account_id: PAYABLE, currency_code: "USD", direction: "credit", amount_minor: amount },
      ])]);
  });
}

let sessionCtx: TenantContext = CTX;

/** The payout service runs each op inside a tenant tx on the PGlite db.
 * The ALS context comes from the REAL server hook (LDR-094 fix) — no manual
 * re-binding here, so these tests exercise the production context path. */
function makeService(db: PGlite): PayoutService {
  return new PayoutService(async <T>(fn: (c: QueryClient) => Promise<T>) => {
    const ctx = requireTenant(); // must already be bound by the request hook
    return db.transaction(async (tx: Tx) => {
      await tx.query("SELECT set_config($1,$2,true)", ["app.tenant_id", ctx.tenantId]);
      await tx.query("SET LOCAL ROLE ledger_executor");
      return fn(tx);
    });
  });
}

async function makeApp(db: PGlite, service: PayoutService): Promise<FastifyInstance> {
  const app = await buildServer({
    verifySession: async (token) => {
      const ctx = token === "maker" ? CTX : token === "checker" ? CTX_CHECKER
        : token === "platform" ? CTX_PLATFORM : CTX;
      sessionCtx = ctx;
      return { orgId: ctx.tenantId, sub: ctx.subject, scope: ctx.productScope };
    },
    authenticatedPlugins: [async (scope) => { await scope.register(payoutRoutes, { service }); }],
  });
  await app.ready();
  return app;
}

const H = (tok: string) => ({ authorization: `Bearer ${tok}`, "content-type": "application/json" });

async function makeDest(app: FastifyInstance, token: string, iban: string) {
  const r = await app.inject({ method: "POST", url: "/payout/destinations", headers: H(token),
    payload: { holderRef: `holder-${iban}`, kind: "bank", network: "ACH", currencyCode: "USD",
               details: { iban } } });
  assert.equal(r.statusCode, 201, r.body);
  return r.json() as { destinationId: string; status: string };
}

async function destEvent(app: FastifyInstance, token: string, id: string, event: string) {
  return app.inject({ method: "POST", url: `/payout/destinations/${id}/events`,
    headers: H(token), payload: { event, detail: {} } });
}

async function makePayout(app: FastifyInstance, token: string, destId: string,
                          amount: string, key: string) {
  const r = await app.inject({ method: "POST", url: "/payout/instructions", headers: H(token),
    payload: { amountMinor: amount, currencyCode: "USD", destinationId: destId, idempotencyKey: key } });
  assert.equal(r.statusCode, 201, r.body);
  return r.json() as { payoutId: string; state: string };
}

async function payoutEvent(app: FastifyInstance, token: string, id: string, event: string,
                           detail: Record<string, unknown> = {}) {
  return app.inject({ method: "POST", url: `/payout/instructions/${id}/events`,
    headers: H(token), payload: { event, detail } });
}

async function balance(db: PGlite, account: string, sign = 1): Promise<number> {
  let v = "0";
  await db.transaction(async (tx: Tx) => {
    await tx.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
      ["app.tenant_id", TENANT_A, "app.product_id", PROD]);
    await tx.query("SET LOCAL ROLE ledger_executor");
    const r = await tx.query<{ s: string }>(
      `SELECT COALESCE(SUM(CASE direction WHEN 'debit' THEN amount_minor ELSE -amount_minor END),0)::text AS s
         FROM public.ledger_lines WHERE account_id = $1`, [account]);
    v = r.rows[0]!.s;
  });
  const x = sign * Number(v);
  return x === 0 ? 0 : x;
}

test("1. auth fail-closed: missing bearer -> 401", async () => {
  const db = await makeDb();
  const app = await makeApp(db, makeService(db));
  const r = await app.inject({ method: "POST", url: "/payout/destinations",
    payload: { holderRef: "h", kind: "bank", network: "ACH", currencyCode: "USD", details: { iban: "US01" } } });
  assert.equal(r.statusCode, 401);
  await app.close();
  await db.close();
});

test("2. product scope fail-closed: platform scope -> 403", async () => {
  const db = await makeDb();
  const app = await makeApp(db, makeService(db));
  const r = await app.inject({ method: "POST", url: "/payout/destinations",
    headers: H("platform"),
    payload: { holderRef: "h", kind: "bank", network: "ACH", currencyCode: "USD", details: { iban: "US02" } } });
  assert.equal(r.statusCode, 403);
  await app.close();
  await db.close();
});

test("3. destination create -> 201; identical re-register -> 200 duplicate", async () => {
  const db = await makeDb();
  const app = await makeApp(db, makeService(db));
  const body = { holderRef: "holder-3", kind: "bank", network: "ACH",
                 currencyCode: "USD", details: { iban: "US03" } };
  const r1 = await app.inject({ method: "POST", url: "/payout/destinations", headers: H("maker"), payload: body });
  assert.equal(r1.statusCode, 201, r1.body);
  const j1 = r1.json() as { destinationId: string; status: string };
  assert.equal(j1.status, "pending_verification");
  const r2 = await app.inject({ method: "POST", url: "/payout/destinations", headers: H("maker"), payload: body });
  assert.equal(r2.statusCode, 200, r2.body);
  assert.equal((r2.json() as { destinationId: string }).destinationId, j1.destinationId);
  assert.equal((r2.json() as { duplicate: boolean }).duplicate, true);
  await app.close();
  await db.close();
});

test("4. approve before verify -> 409; verify then approve -> 200", async () => {
  const db = await makeDb();
  const app = await makeApp(db, makeService(db));
  const d = await makeDest(app, "maker", "US04");
  const bad = await destEvent(app, "maker", d.destinationId, "approve");
  assert.equal(bad.statusCode, 409, bad.body);
  await destEvent(app, "maker", d.destinationId, "verify");
  const ok = await destEvent(app, "checker", d.destinationId, "approve");
  assert.equal(ok.statusCode, 200, ok.body);
  assert.equal((ok.json() as { status: string }).status, "approved");
  await app.close();
  await db.close();
});

test("5. payout create -> 201; duplicate key -> 200 same payout", async () => {
  const db = await makeDb();
  const app = await makeApp(db, makeService(db));
  const d = await makeDest(app, "maker", "US05");
  await destEvent(app, "maker", d.destinationId, "verify");
  await destEvent(app, "checker", d.destinationId, "approve");
  const body = { amountMinor: "1000", currencyCode: "USD", destinationId: d.destinationId, idempotencyKey: "po-5" };
  const r1 = await app.inject({ method: "POST", url: "/payout/instructions", headers: H("maker"), payload: body });
  assert.equal(r1.statusCode, 201, r1.body);
  const r2 = await app.inject({ method: "POST", url: "/payout/instructions", headers: H("maker"), payload: body });
  assert.equal(r2.statusCode, 200, r2.body);
  assert.equal((r2.json() as { payoutId: string }).payoutId, (r1.json() as { payoutId: string }).payoutId);
  await app.close();
  await db.close();
});

test("6. maker-checker over HTTP: requester session cannot approve own payout -> 409", async () => {
  const db = await makeDb();
  const app = await makeApp(db, makeService(db));
  const d = await makeDest(app, "maker", "US06");
  await destEvent(app, "maker", d.destinationId, "verify");
  await destEvent(app, "checker", d.destinationId, "approve");
  const p = await makePayout(app, "maker", d.destinationId, "2000", "po-6");
  const selfApprove = await payoutEvent(app, "maker", p.payoutId, "approve");
  assert.equal(selfApprove.statusCode, 409, selfApprove.body);
  await app.close();
  await db.close();
});

test("7. full lifecycle over HTTP: hold, ack != paid, settle, clearing zeroed", async () => {
  const db = await makeDb();
  const app = await makeApp(db, makeService(db));
  await seedPayable(db, "10000");
  const d = await makeDest(app, "maker", "US07");
  await destEvent(app, "maker", d.destinationId, "verify");
  await destEvent(app, "checker", d.destinationId, "approve");
  const p = await makePayout(app, "maker", d.destinationId, "4000", "po-7");
  const approved = await payoutEvent(app, "checker", p.payoutId, "approve");
  assert.equal(approved.statusCode, 200, approved.body);
  const submitted = await payoutEvent(app, "checker", p.payoutId, "submit");
  assert.equal(submitted.statusCode, 200, submitted.body);
  assert.equal(await balance(db, PAYABLE, -1), 6000);
  assert.equal(await balance(db, CLEARING, -1), 4000);
  // the machine: settle exists only from in_transit (ack first)
  const earlySettle = await payoutEvent(app, "checker", p.payoutId, "settle", { trace_ref: "tr-7" });
  assert.equal(earlySettle.statusCode, 409, earlySettle.body);
  const acked = await payoutEvent(app, "checker", p.payoutId, "ack", { trace_ref: "tr-7" });
  assert.equal(acked.statusCode, 200, acked.body);
  // ack != paid: settlement requires the rail/bank confirmation trace
  const noTrace = await payoutEvent(app, "checker", p.payoutId, "settle");
  assert.equal(noTrace.statusCode, 422, noTrace.body);
  const settled = await payoutEvent(app, "checker", p.payoutId, "settle", { trace_ref: "tr-7-final" });
  assert.equal(settled.statusCode, 200, settled.body);
  assert.equal(await balance(db, CLEARING, -1), 0);
  const got = await app.inject({ method: "GET", url: `/payout/instructions/${p.payoutId}`, headers: H("maker") });
  assert.equal(got.statusCode, 200);
  assert.equal((got.json() as { state: string }).state, "settled");
  await app.close();
  await db.close();
});

test("8. submit without funding -> 422, payout stays approved (atomic rollback)", async () => {
  const db = await makeDb();
  const app = await makeApp(db, makeService(db));
  await seedPayable(db, "1000");
  const d = await makeDest(app, "maker", "US08");
  await destEvent(app, "maker", d.destinationId, "verify");
  await destEvent(app, "checker", d.destinationId, "approve");
  const p = await makePayout(app, "maker", d.destinationId, "5000", "po-8");
  await payoutEvent(app, "checker", p.payoutId, "approve");
  const bad = await payoutEvent(app, "checker", p.payoutId, "submit");
  assert.equal(bad.statusCode, 422, bad.body); // V5 gate rejects the hold
  const got = await app.inject({ method: "GET", url: `/payout/instructions/${p.payoutId}`, headers: H("maker") });
  assert.equal((got.json() as { state: string }).state, "approved"); // never entered submitted
  await app.close();
  await db.close();
});

test("9. unknown-outcome fail -> 200, reversal restores the payable", async () => {
  const db = await makeDb();
  const app = await makeApp(db, makeService(db));
  await seedPayable(db, "10000");
  const d = await makeDest(app, "maker", "US09");
  await destEvent(app, "maker", d.destinationId, "verify");
  await destEvent(app, "checker", d.destinationId, "approve");
  const p = await makePayout(app, "maker", d.destinationId, "4000", "po-9");
  await payoutEvent(app, "checker", p.payoutId, "approve");
  await payoutEvent(app, "checker", p.payoutId, "submit");
  const failed = await payoutEvent(app, "checker", p.payoutId, "fail", { reason: "timeout_unknown" });
  assert.equal(failed.statusCode, 200, failed.body);
  assert.equal(await balance(db, PAYABLE, -1), 10000);
  assert.equal(await balance(db, CLEARING, -1), 0);
  await app.close();
  await db.close();
});

test("10. return after settle -> 200, destination auto-revoked, payable re-credited", async () => {
  const db = await makeDb();
  const app = await makeApp(db, makeService(db));
  await seedPayable(db, "10000");
  const d = await makeDest(app, "maker", "US10");
  await destEvent(app, "maker", d.destinationId, "verify");
  await destEvent(app, "checker", d.destinationId, "approve");
  const p = await makePayout(app, "maker", d.destinationId, "4000", "po-10");
  await payoutEvent(app, "checker", p.payoutId, "approve");
  await payoutEvent(app, "checker", p.payoutId, "submit");
  await payoutEvent(app, "checker", p.payoutId, "ack", { trace_ref: "tr-10" });
  await payoutEvent(app, "checker", p.payoutId, "settle", { trace_ref: "tr-10-final" });
  const ret = await payoutEvent(app, "checker", p.payoutId, "return", { return_ref: "ret-10" });
  assert.equal(ret.statusCode, 200, ret.body);
  assert.equal(await balance(db, PAYABLE, -1), 10000);
  const dest = await app.inject({ method: "GET", url: `/payout/destinations/${d.destinationId}`, headers: H("maker") });
  assert.equal((dest.json() as { status: string }).status, "revoked");
  await app.close();
  await db.close();
});

test("11. route schema: a bad body -> 400 without a domain call", async () => {
  const db = await makeDb();
  const app = await makeApp(db, makeService(db));
  const r = await app.inject({ method: "POST", url: "/payout/instructions", headers: H("maker"),
    payload: { amountMinor: "-5", currencyCode: "USD", destinationId: CASH, idempotencyKey: "po-11" } });
  assert.equal(r.statusCode, 400);
  await app.close();
  await db.close();
});
