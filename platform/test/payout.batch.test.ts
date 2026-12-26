/**
 * Daily batch coordinator tests — LOT-PAYOUT-001-BATCH.
 *
 * Research-backed matrix (2026 idempotent-batch + operations literature):
 *  1. idempotent re-run: the same (run_date, kind) reports the existing
 *     batch and does no work (narcismiclaus 2026-01);
 *  2. a fresh batch runs sweep + recon + alerts and finishes 'succeeded'
 *     on an empty portfolio; the run record carries stages/counters/
 *     oldest_stuck (oneuptime 2026-01);
 *  3. fault isolation: a failing stage does not abort the others — the
 *     batch finishes 'failed' but every stage still ran;
 *  4. alert on AGE, not count (aicassindra 2026-10): a successful batch
 *     with an old stuck payout still fires the alert and records the age;
 *  5. the recon run is linked to the batch for audit;
 *  6. the alert evaluation never fails the batch — it alerts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PayoutBatchService, DEFAULT_THRESHOLDS } from "../src/payout/batch.js";
import { PayoutService, type QueryClient } from "../src/payout/service.js";
import { PayoutReconService } from "../src/payout/recon.js";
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

const CTX: TenantContext = { tenantId: TENANT_A, subject: "maker@example.test", productScope: PROD };

async function makeDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  for (const f of ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
                   "V4__tenant_credential_broker.sql", "V5__withdrawal_sufficiency_gate.sql",
                   "V6__payout_domain_baseline.sql", "V7__payout_events_and_sweeper.sql",
                   "V8__payout_reconciliation.sql", "V9__payout_break_resolution.sql",
    "V15__resolution_reject_and_note.sql",
                   "V10__payout_batch_runs.sql", "V13__recon_control_information.sql",
<<<<<<< HEAD
                    "V14__batch_lease_takeover.sql", "V20__payout_batch_atomic_fencing.sql"]) {
=======
                    "V14__batch_lease_takeover.sql", "V17__payout_batch_atomic_fencing.sql",
                    "V21__preserve_payout_recon_audit_link.sql"]) {
>>>>>>> pr157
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

function runner(db: PGlite) {
  return async <T>(fn: (c: QueryClient) => Promise<T>): Promise<T> => {
    return db.transaction(async (tx: Tx) => {
      await tx.query("SELECT set_config($1,$2,true)", ["app.tenant_id", CTX.tenantId]);
      await tx.query("SET LOCAL ROLE ledger_executor");
      return runWithTenant(CTX, () => fn(tx as unknown as QueryClient));
    });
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

/** Seed the payable obligation (Dr cash / Cr payable). */
async function seedPayable(db: PGlite, amount: string): Promise<void> {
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

/** Produce an in_transit payout (stuck) so oldestStuck has a row. */
async function makeStuckPayout(db: PGlite, svc: PayoutService, trace: string): Promise<string> {
  await seedPayable(db, "10000");
  const d = await svc.createDestination({ holderRef: `h-${trace}`, kind: "bank",
    network: "ACH", currencyCode: "USD", details: { iban: trace } });
  await svc.destinationEvent(d.destinationId, "verify", "op1");
  await svc.destinationEvent(d.destinationId, "approve", "op2");
  const p = await svc.createPayout({ destinationId: d.destinationId,
    amountMinor: "1000", currencyCode: "USD", idempotencyKey: `po-${trace}` });
  await svc.payoutEvent(p.payoutId, "approve", "checker");
  await svc.payoutEvent(p.payoutId, "submit", "system");
  await svc.payoutEvent(p.payoutId, "ack", "rail", { trace_ref: trace });
  return p.payoutId;
}

test("1. idempotent re-run reports the existing batch, no work", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const batch = new PayoutBatchService(svc, runner(db));
  const r1 = await batch.runDailyBatch("2026-12-23");
  assert.equal(r1.existing, false);
  assert.equal(r1.status, "succeeded");
  const r2 = await batch.runDailyBatch("2026-12-23");
  assert.equal(r2.existing, true);
  assert.equal(r2.batchId, r1.batchId);
  assert.deepEqual(r2.stages, []);
  // exactly one run row for the (date, kind)
  const rows = await raw(db, `SELECT count(*)::int AS n FROM public.payout_batch_runs`);
  assert.equal(rows[0]!.n, 1);
  await db.close();
});

test("2. fresh batch: stages + counters + oldest_stuck recorded", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const batch = new PayoutBatchService(svc, runner(db));
  const r = await batch.runDailyBatch("2026-12-24");
  assert.equal(r.status, "succeeded");
  const names = r.stages.map(s => s.stage);
  assert.deepEqual(names, ["sweep", "recon", "alerts"]);
  assert.equal(r.alerts.length, 0);
  const row = (await raw(db,
    `SELECT status, stages, counters, oldest_stuck, finished_at
       FROM public.payout_batch_runs WHERE run_date = '2026-12-24'`))[0]!;
  assert.equal(row.status, "succeeded");
  assert.equal(row.finished_at !== null, true);
  const counters = row.counters as Record<string, number>;
  assert.equal(counters.alerts_fired, 0);
  await db.close();
});

test("3. fault isolation: a failing stage does not abort the others", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const batch = new PayoutBatchService(svc, runner(db));
  // force the recon stage to fail by dropping the recon table the runner uses
  await db.exec("ALTER TABLE public.payout_recon_runs RENAME TO payout_recon_runs_hidden");
  const r = await batch.runDailyBatch("2026-12-25");
  const recon = r.stages.find(s => s.stage === "recon");
  assert.equal(recon?.ok, false);
  // sweep and alerts still ran (fault isolation)
  assert.equal(r.stages.find(s => s.stage === "sweep")?.ok, true);
  assert.equal(r.stages.find(s => s.stage === "alerts")?.ok, true);
  assert.equal(r.status, "failed"); // a required stage failed
  await db.exec("ALTER TABLE public.payout_recon_runs_hidden RENAME TO payout_recon_runs");
  await db.close();
});

test("4. alert on AGE, not count: stuck payout fires the alert", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const recon = new PayoutReconService(runner(db));
  const batch = new PayoutBatchService(svc, runner(db)); // default thresholds
  const p = await makeStuckPayout(db, svc, "tr-b4");
  // backdate the stuck payout past the in_transit threshold (superuser
  // UPDATE — the executor has no UPDATE grant by design)
  await db.exec(`UPDATE public.payout_instructions
    SET updated_at = clock_timestamp() - interval '40 minutes'
    WHERE payout_id = '${p}'`);
  // reconcile once so the recon stage has scope (in_transit -> status_mismatch break)
  await recon.ingestStatement({ source: "bank", externalRef: `stmt-b4`,
    currencyCode: "USD", businessDate: "2026-12-23",
    control: { declaredRowCount: 1, declaredControlTotalMinor: "1000" },
    rows: [{ reference: "tr-b4", amountMinor: "1000", currencyCode: "USD",
             valueDate: "2026-12-23", entryType: "credit" as const }] });
  const r = await batch.runDailyBatch("2026-12-26");
  assert.equal(r.status, "succeeded"); // alerts never fail the batch
  const a = r.alerts.find(x => x.state === "in_transit");
  assert.ok(a, "in_transit alert expected");
  assert.ok(a.oldestSeconds >= 2400, `age too small: ${a.oldestSeconds}`);
  assert.equal(a.thresholdSeconds, DEFAULT_THRESHOLDS.inTransitSeconds);
  // the run record carries oldest_stuck for the alert path
  const row = (await raw(db,
    `SELECT oldest_stuck FROM public.payout_batch_runs WHERE run_date = '2026-12-26'`))[0]!;
  const oldest = row.oldest_stuck as Array<{ state: string; oldestSeconds: number }>;
  assert.ok(oldest.some(o => o.state === "in_transit"));
  await db.close();
});

test("5. recon run is linked to the batch (audit)", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const recon = new PayoutReconService(runner(db));
  const batch = new PayoutBatchService(svc, runner(db));
  await recon.ingestStatement({ source: "bank", externalRef: "stmt-b5",
    currencyCode: "USD", control: { declaredRowCount: 0, declaredControlTotalMinor: "0" }, businessDate: "2026-12-23", rows: [] });
  const result = await batch.runDailyBatch("2026-12-27");
  const reconStage = result.stages.find(stage => stage.stage === "recon");
  assert.ok(reconStage?.ok, "reconciliation stage must complete for the audit-link test");
  const detail = reconStage.detail as {
    runId: string; ruleVersion: number; scoped: number;
    matched: number; pending: number; breaks: number;
  };
  const row = (await raw(db,
    `SELECT stages, counters FROM public.payout_batch_runs WHERE run_date = '2026-12-27'`))[0]!;
  const stages = row.stages as Record<string, unknown>;
  const counters = row.counters as Record<string, number>;

  // Exact persisted identity: this fails if finish replaces the earlier
  // record_payout_recon_run metadata with the caller's stage-only JSON.
  assert.equal(stages.recon_run_id, detail.runId);
  assert.equal(stages.recon_rule_version, detail.ruleVersion);
  assert.equal(stages.recon_scoped, detail.scoped);
  assert.equal(stages.recon_matched, detail.matched);
  assert.equal(stages.recon_pending, detail.pending);
  assert.equal(stages.recon_breaks_new, detail.breaks);
  assert.equal(counters.recon_scoped, detail.scoped);
  assert.equal(counters.recon_matched, detail.matched);
  assert.equal(counters.recon_pending, detail.pending);
  assert.equal(counters.recon_breaks, detail.breaks);
  assert.equal(typeof stages.recon_run_id, "string");
  assert.match(stages.recon_run_id as string,
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  await db.close();
});

test("5b. finalization preserves prior audit keys on collision and retains takeover provenance", async () => {
  const db = await makeDb();
  const auditRunId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const conflictingRunId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  const started = await raw(db,
    "SELECT private.start_payout_batch($1,'daily_batch','zombie') AS j", ["2026-12-27"]);
  const first = (started[0] ?? {}).j as { batchId: string; attempt: number };
  await raw(db,
    "UPDATE public.payout_batch_runs SET started_at = clock_timestamp() - interval '16 minutes' WHERE batch_id = $1",
    [first.batchId]);
  const takeoverRows = await raw(db,
    "SELECT private.start_payout_batch($1,'daily_batch','rescuer') AS j", ["2026-12-27"]);
  const takeover = (takeoverRows[0] ?? {}).j as { attempt: number; takenOver: boolean };
  assert.equal(takeover.takenOver, true);

  await raw(db,
    "SELECT private.record_payout_recon_run($1,$2,7,10,8,1,1)",
    [first.batchId, auditRunId]);
  await raw(db,
    "SELECT private.finish_payout_batch($1,'succeeded',$2::jsonb,$3::jsonb,$4::jsonb,$5::integer)",
    [first.batchId, JSON.stringify({
      recon_run_id: conflictingRunId,
      recon: { stage: "recon", ok: true },
      sweep: { stage: "sweep", ok: true },
    }), JSON.stringify({}), JSON.stringify([]), takeover.attempt]);

  const rows = await raw(db,
    "SELECT stages FROM public.payout_batch_runs WHERE batch_id = $1", [first.batchId]);
  const stages = (rows[0] ?? {}).stages as Record<string, any>;
  assert.equal(stages.recon_run_id, auditRunId,
    "persisted audit identity must win over a conflicting final-stage payload");
  assert.equal(stages.recon_rule_version, 7);
  assert.equal(stages.recon_scoped, 10);
  assert.equal(stages.recon_matched, 8);
  assert.equal(stages.recon_pending, 1);
  assert.equal(stages.recon_breaks_new, 1);
  assert.equal(stages.takeover?.detail?.taken_over_by, "rescuer",
    "the current attempt's takeover provenance must survive finalization");
  assert.equal(stages.recon?.ok, true);
  assert.equal(stages.sweep?.ok, true);
  await db.close();
});

test("6. recentRuns: bounded read view", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const batch = new PayoutBatchService(svc, runner(db));
  await batch.runDailyBatch("2026-12-28");
  await batch.runDailyBatch("2026-12-29");
  const runs = await batch.recentRuns(1);
  assert.equal(runs.length, 1);
  await db.close();
});
