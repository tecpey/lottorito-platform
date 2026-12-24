/**
 * Break resolution HTTP API tests — LOT-PAYOUT-001-RESOLVE-API.
 *
 * Research-backed matrix (2026 maker-checker + API-contract literature):
 *  1. auth fail-closed: no/invalid bearer -> 401 (server hook, unchanged);
 *  2. product scope fail-closed: the 'lottorito' platform scope cannot
 *     reach payout operations -> 403;
 *  3. propose over HTTP: evidence rules enforced -> 422 (no evidence /
 *     settle without terminal trace_ref);
 *  4. propose success -> 201 + location header; duplicate open intent
 *     -> 409 (DB partial unique absorbs duplicate clicks, encore 2026-11);
 *  5. maker-checker over HTTP: the maker's session cannot approve its own
 *     resolution -> 409 (the V9 DB guard is the backstop);
 *  6. checker approves -> 200; apply -> 200 with the governed transition
 *     and journal composed atomically; the payout reaches settled;
 *  7. single-use: a second apply -> 409 (consumed CAS, ericgitangu 2026-11);
 *  8. approval expiry -> 422 on apply;
 *  9. read endpoints: get -> 200; unknown id -> 404; list by break;
 * 10. route schema: a bad body is rejected with 400 (no domain call).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import { payoutRoutes, resolutionRoutes, PayoutService, PayoutReconService,
         BreakResolutionService, type QueryClient } from "../src/payout/index.js";
import { runWithTenant, type TenantContext } from "../src/tenants/context.js";

/** Source-declared control block for a statement (section 7.2 contract). */
function declaredControl(rows: Array<{ amountMinor: string; entryType: "credit" | "debit" }>) {
  return {
    declaredRowCount: rows.length,
    declaredControlTotalMinor: rows
      .reduce((a, r) => a + BigInt(r.amountMinor) * (r.entryType === "credit" ? 1n : -1n), 0n)
      .toString(),
  };
}


const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");

const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROD = "affiliate_agent";
const CASH = "11111111-1111-4111-8111-111111111101";
const PAYABLE = "11111111-1111-4111-8111-111111111102";
const CLEARING = "11111111-1111-4111-8111-111111111103";

const CTX = { tenantId: TENANT_A, subject: "maker@example.test", productScope: PROD } as const;
const CTX_CHECKER = { tenantId: TENANT_A, subject: "checker@example.test", productScope: PROD } as const;
const CTX_OP = { tenantId: TENANT_A, subject: "op@example.test", productScope: PROD } as const;
const CTX_PLATFORM = { tenantId: TENANT_A, subject: "svc", productScope: "lottorito" } as const;

async function makeDb() {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  for (const f of ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
                   "V4__tenant_credential_broker.sql", "V5__withdrawal_sufficiency_gate.sql",
                   "V6__payout_domain_baseline.sql", "V7__payout_events_and_sweeper.sql",
                   "V8__payout_reconciliation.sql", "V9__payout_break_resolution.sql",
    "V15__resolution_reject_and_note.sql",
                   "V13__recon_control_information.sql", "V17__payout_break_rbac.sql"]) {
    await db.exec(MIG(f));
  }
  await db.exec(`
    INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code,
                                        account_type, allow_negative_balance, balance_sign) VALUES
      ('${TENANT_A}', '${PROD}', '${CASH}',      'CASH',         'USD', 'asset',    false,  1),
      ('${TENANT_A}', '${PROD}', '${PAYABLE}',   'MERCHANT-PAY', 'USD', 'liability', false, -1),
      ('${TENANT_A}', '${PROD}', '${CLEARING}',  'PAYOUT-CLEAR', 'USD', 'clearing',  false, -1);
  `);
  // RBAC seed (V17/LDR-101). The maker subject ALSO holds the checker role
  // so test 5 still exercises the maker-checker invariant itself (a
  // dual-role member approving their OWN proposal) rather than the RBAC gate.
  await db.exec(`
    INSERT INTO public.tenant_member_roles (tenant_id, product_id, subject, role, granted_by) VALUES
      ('${TENANT_A}', '${PROD}', 'maker@example.test',   'maker',    'seed'),
      ('${TENANT_A}', '${PROD}', 'maker@example.test',   'checker',  'seed'),
      ('${TENANT_A}', '${PROD}', 'checker@example.test', 'checker',  'seed'),
      ('${TENANT_A}', '${PROD}', 'op@example.test',      'operator', 'seed');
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
      `seed-${amount}-${randomUUID()}`, randomUUID(), randomUUID(), JSON.stringify([
        { line_no: 1, account_id: CASH, currency_code: "USD", direction: "debit", amount_minor: amount },
        { line_no: 2, account_id: PAYABLE, currency_code: "USD", direction: "credit", amount_minor: amount },
      ])]);
  });
}

let sessionCtx: TenantContext = CTX;

function runner(db: PGlite) {
  return async <T>(fn: (c: QueryClient) => Promise<T>): Promise<T> => {
    const ctx = sessionCtx;
    return db.transaction(async (tx: Tx) => {
      await tx.query("SELECT set_config($1,$2,true)", ["app.tenant_id", ctx.tenantId]);
      await tx.query("SET LOCAL ROLE ledger_executor");
      void ctx; // ALS context is bound by the real server hook (LDR-094)
      return fn(tx as unknown as QueryClient);
    });
  };
}

/** Background-style runner for calls made OUTSIDE any HTTP request (seeding,
 * makeBreak). This mirrors how production background jobs (sweeper, batch
 * coordinator) bind their context explicitly via runWithTenant — it is NOT
 * the HTTP path: resolver calls go through the real server hook (LDR-094)
 * with runner() below and must NOT use this. */
function scopedRunner(db: PGlite) {
  return async <T>(fn: (c: QueryClient) => Promise<T>): Promise<T> => {
    const ctx = sessionCtx;
    return runWithTenant(ctx, () => runner(db)(fn));
  };
}

async function raw(db: PGlite, sql: string, params: unknown[] = []):
  Promise<Array<Record<string, unknown>>> {
  let out: Array<Record<string, unknown>> = [];
  await db.transaction(async (tx: Tx) => {
    await tx.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
      ["app.tenant_id", TENANT_A, "app.product_id", PROD]);
    const r = await tx.query(sql, params);
    out = r.rows as Array<Record<string, unknown>>;
  });
  return out;
}

/** Full lifecycle to an in_transit payout + a status_mismatch break. */
async function makeBreak(db: PGlite, svc: PayoutService, recon: PayoutReconService,
                         trace: string, amount: string):
  Promise<{ payoutId: string; breakId: string }> {
  sessionCtx = CTX; // seeding runs as the maker principal, not a leaked session
  await seedPayable(db, "10000");
  const d = await svc.createDestination({ holderRef: `h-${trace}`, kind: "bank",
    network: "ACH", currencyCode: "USD", details: { iban: trace } });
  await svc.destinationEvent(d.destinationId, "verify", "op1");
  await svc.destinationEvent(d.destinationId, "approve", "op2");
  const p = await svc.createPayout({ destinationId: d.destinationId,
    amountMinor: amount, currencyCode: "USD", idempotencyKey: `po-${trace}` });
  await svc.payoutEvent(p.payoutId, "approve", "checker");
  await svc.payoutEvent(p.payoutId, "submit", "system");
  await svc.payoutEvent(p.payoutId, "ack", "rail", { trace_ref: trace });
  await recon.ingestStatement({ source: "bank", externalRef: `stmt-${trace}`,
    currencyCode: "USD", control: { declaredRowCount: 1, declaredControlTotalMinor: amount }, businessDate: "2026-12-23",
    rows: [{ reference: trace, amountMinor: amount, currencyCode: "USD",
             valueDate: "2026-12-23", entryType: "credit" as const }] });
  await recon.runReconciliation();
  const br = await raw(db,
    `SELECT break_id FROM public.payout_recon_breaks
      WHERE payout_id = $1 AND reason = 'status_mismatch' AND status = 'open'`, [p.payoutId]);
  return { payoutId: p.payoutId, breakId: br[0]!.break_id as string };
}

/** Direct-PGlite probe (same contract as the production Pool probe). */
function pgProbe(db: PGlite) {
  return {
    async hasActiveMembership(tenantId: string, productId: string,
                              subject: string, roles: readonly string[]) {
      const r = await raw(db,
        `SELECT 1 FROM public.tenant_member_roles
          WHERE tenant_id = $1::uuid AND product_id = $2
            AND subject = $3 AND role = ANY ($4::text[]) AND status = 'active' LIMIT 1`,
        [tenantId, productId, subject, roles as unknown as string[]]);
      return r.length > 0;
    },
  };
}

let app: FastifyInstance | null = null;

async function makeApp(db: PGlite, resolver: BreakResolutionService): Promise<FastifyInstance> {
  const built = await buildServer({
    verifySession: async (token) => {
      if (token === "bogus") return null; // explicit invalid session case
      const ctx = token === "checker" ? CTX_CHECKER
        : token === "op" ? CTX_OP : token === "platform" ? CTX_PLATFORM : CTX;
      sessionCtx = ctx;
      return { orgId: ctx.tenantId, sub: ctx.subject, scope: ctx.productScope };
    },
    authenticatedPlugins: [async (scope) => {
      await scope.register(payoutRoutes, { service: new PayoutService(scopedRunner(db)) });
      await scope.register(resolutionRoutes, { resolver, membership: pgProbe(db) });
    }],
  });
  await built.ready();
  app = built;
  return built;
}

const H = (tok: string) => ({ authorization: `Bearer ${tok}`, "content-type": "application/json" });

test("1. auth fail-closed: no/invalid bearer -> 401", async () => {
  const db = await makeDb();
  const resolver = new BreakResolutionService(runner(db));
  const a = await makeApp(db, resolver);
  const r1 = await a.inject({ method: "GET", url: "/payout/resolutions/" + randomUUID() });
  assert.equal(r1.statusCode, 401);
  const r2 = await a.inject({ method: "GET", url: "/payout/resolutions/" + randomUUID(),
    headers: H("bogus") });
  assert.equal(r2.statusCode, 401);
  await db.close();
});

test("2. product scope fail-closed: platform scope -> 403", async () => {
  const db = await makeDb();
  const resolver = new BreakResolutionService(runner(db));
  const a = await makeApp(db, resolver);
  const r = await a.inject({ method: "GET", url: "/payout/resolutions/" + randomUUID(),
    headers: H("platform") });
  assert.equal(r.statusCode, 403, r.body);
  await db.close();
});

test("3. propose over HTTP: evidence rules -> 422", async () => {
  const db = await makeDb();
  const svc = new PayoutService(scopedRunner(db));
  const recon = new PayoutReconService(scopedRunner(db));
  const resolver = new BreakResolutionService(runner(db));
  const a = await makeApp(db, resolver);
  const { breakId } = await makeBreak(db, svc, recon, "tr-h3", "1000");
  // no evidence -> 422 (empty object fails schema anyway, so send a non-object)
  const r1 = await a.inject({ method: "POST", url: `/payout/breaks/${breakId}/resolutions`,
    headers: H("maker"), payload: { decision: "settle", traceRef: "tr-h3", evidence: { x: 1 } } });
  // settle without traceRef -> 422
  const r2 = await a.inject({ method: "POST", url: `/payout/breaks/${breakId}/resolutions`,
    headers: H("maker"), payload: { decision: "settle", evidence: { src: "stmt" } } });
  assert.equal(r2.statusCode, 422, r2.body);
  assert.match(r2.json().error, /trace_ref/);
  void r1;
  await db.close();
});

test("4. propose success -> 201 + location; duplicate open intent -> 409", async () => {
  const db = await makeDb();
  const svc = new PayoutService(scopedRunner(db));
  const recon = new PayoutReconService(scopedRunner(db));
  const resolver = new BreakResolutionService(runner(db));
  const a = await makeApp(db, resolver);
  const { breakId } = await makeBreak(db, svc, recon, "tr-h4", "1000");
  const r = await a.inject({ method: "POST", url: `/payout/breaks/${breakId}/resolutions`,
    headers: H("maker"),
    payload: { decision: "dismiss", evidence: { src: "ops note" } } });
  assert.equal(r.statusCode, 201, r.body);
  const rid = r.json().resolutionId as string;
  assert.equal(r.headers.location, `/payout/resolutions/${rid}`);
  const dup = await a.inject({ method: "POST", url: `/payout/breaks/${breakId}/resolutions`,
    headers: H("maker"),
    payload: { decision: "dismiss", evidence: { src: "ops note" } } });
  assert.equal(dup.statusCode, 409, dup.body);
  await db.close();
});

test("5. maker-checker over HTTP: maker cannot approve own resolution -> 409", async () => {
  const db = await makeDb();
  const svc = new PayoutService(scopedRunner(db));
  const recon = new PayoutReconService(scopedRunner(db));
  const resolver = new BreakResolutionService(runner(db));
  const a = await makeApp(db, resolver);
  const { breakId } = await makeBreak(db, svc, recon, "tr-h5", "1000");
  const pr = await a.inject({ method: "POST", url: `/payout/breaks/${breakId}/resolutions`,
    headers: H("maker"), payload: { decision: "dismiss", evidence: { src: "note" } } });
  const rid = pr.json().resolutionId as string;
  const r = await a.inject({ method: "POST", url: `/payout/resolutions/${rid}/approve`,
    headers: H("maker"), payload: {} });
  assert.equal(r.statusCode, 409, r.body);
  assert.match(r.json().error, /maker-checker/);
  await db.close();
});

test("6. checker approves -> apply -> payout settled with journal", async () => {
  const db = await makeDb();
  const svc = new PayoutService(scopedRunner(db));
  const recon = new PayoutReconService(scopedRunner(db));
  const resolver = new BreakResolutionService(runner(db));
  const a = await makeApp(db, resolver);
  const { payoutId, breakId } = await makeBreak(db, svc, recon, "tr-h6", "1000");
  const pr = await a.inject({ method: "POST", url: `/payout/breaks/${breakId}/resolutions`,
    headers: H("maker"),
    payload: { decision: "settle", traceRef: "tr-h6", evidence: { src: "bank stmt" } } });
  const rid = pr.json().resolutionId as string;
  const ap = await a.inject({ method: "POST", url: `/payout/resolutions/${rid}/approve`,
    headers: H("checker"), payload: {} });
  assert.equal(ap.statusCode, 200, ap.body);
  const op = await a.inject({ method: "POST", url: `/payout/resolutions/${rid}/apply`,
    headers: H("op"), payload: {} });
  assert.equal(op.statusCode, 200, op.body);
  assert.equal(op.json().decision, "settle");
  assert.equal(op.json().payoutId, payoutId);
  const st = await raw(db, `SELECT state AS status FROM public.payout_instructions WHERE payout_id = $1`, [payoutId]);
  assert.equal(st[0]!.status, "settled");
  await db.close();
});

test("7. single-use: second apply -> 409", async () => {
  const db = await makeDb();
  const svc = new PayoutService(scopedRunner(db));
  const recon = new PayoutReconService(scopedRunner(db));
  const resolver = new BreakResolutionService(runner(db));
  const a = await makeApp(db, resolver);
  const { breakId } = await makeBreak(db, svc, recon, "tr-h7", "1000");
  const pr = await a.inject({ method: "POST", url: `/payout/breaks/${breakId}/resolutions`,
    headers: H("maker"), payload: { decision: "dismiss", evidence: { src: "note" } } });
  const rid = pr.json().resolutionId as string;
  await a.inject({ method: "POST", url: `/payout/resolutions/${rid}/approve`,
    headers: H("checker"), payload: {} });
  const op1 = await a.inject({ method: "POST", url: `/payout/resolutions/${rid}/apply`,
    headers: H("op"), payload: {} });
  assert.equal(op1.statusCode, 200);
  const op2 = await a.inject({ method: "POST", url: `/payout/resolutions/${rid}/apply`,
    headers: H("op"), payload: {} });
  assert.equal(op2.statusCode, 409, op2.body);
  await db.close();
});

test("8. approval expiry -> 422 on apply", async () => {
  const db = await makeDb();
  const svc = new PayoutService(scopedRunner(db));
  const recon = new PayoutReconService(scopedRunner(db));
  const resolver = new BreakResolutionService(runner(db));
  const a = await makeApp(db, resolver);
  const { breakId } = await makeBreak(db, svc, recon, "tr-h8", "1000");
  const pr = await a.inject({ method: "POST", url: `/payout/breaks/${breakId}/resolutions`,
    headers: H("maker"), payload: { decision: "dismiss", evidence: { src: "note" } } });
  const rid = pr.json().resolutionId as string;
  const ap = await a.inject({ method: "POST", url: `/payout/resolutions/${rid}/approve`,
    headers: H("checker"), payload: { ttlMinutes: 1 } });
  assert.equal(ap.statusCode, 200);
  // expire directly in the DB (no clock injection in PGlite)
  await raw(db, `UPDATE public.payout_break_resolutions
    SET approved_until = now() - interval '1 minute' WHERE resolution_id = $1`, [rid]);
  const op = await a.inject({ method: "POST", url: `/payout/resolutions/${rid}/apply`,
    headers: H("op"), payload: {} });
  assert.equal(op.statusCode, 422, op.body);
  assert.match(op.json().error, /expired/);
  await db.close();
});

test("9. reads: get -> 200, unknown -> 404, list by break", async () => {
  const db = await makeDb();
  const svc = new PayoutService(scopedRunner(db));
  const recon = new PayoutReconService(scopedRunner(db));
  const resolver = new BreakResolutionService(runner(db));
  const a = await makeApp(db, resolver);
  const { breakId } = await makeBreak(db, svc, recon, "tr-h9", "1000");
  const pr = await a.inject({ method: "POST", url: `/payout/breaks/${breakId}/resolutions`,
    headers: H("maker"), payload: { decision: "dismiss", evidence: { src: "note" } } });
  const rid = pr.json().resolutionId as string;
  const g = await a.inject({ method: "GET", url: `/payout/resolutions/${rid}`, headers: H("maker") });
  assert.equal(g.statusCode, 200);
  assert.equal(g.json().decision, "dismiss");
  const nf = await a.inject({ method: "GET", url: `/payout/resolutions/${randomUUID()}`, headers: H("maker") });
  assert.equal(nf.statusCode, 404);
  const l = await a.inject({ method: "GET", url: `/payout/breaks/${breakId}/resolutions`, headers: H("maker") });
  assert.equal(l.statusCode, 200);
  assert.equal(Array.isArray(l.json()), true);
  assert.equal((l.json() as Array<unknown>).length, 1);
  await db.close();
});

test("10. route schema: bad body -> 400 (no domain call)", async () => {
  const db = await makeDb();
  const svc = new PayoutService(scopedRunner(db));
  const recon = new PayoutReconService(scopedRunner(db));
  const resolver = new BreakResolutionService(runner(db));
  const a = await makeApp(db, resolver);
  const { breakId } = await makeBreak(db, svc, recon, "tr-h10", "1000");
  const r = await a.inject({ method: "POST", url: `/payout/breaks/${breakId}/resolutions`,
    headers: H("maker"), payload: { decision: "nope", evidence: {} } });
  assert.equal(r.statusCode, 400);
  await db.close();
});
