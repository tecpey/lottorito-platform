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
                   "V10__payout_batch_runs.sql", "V11__payout_batch_execution_lanes.sql"]) {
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
  const batch = new PayoutBatchService(svc, runner(db), { workerId: "test-worker", leaseTtlMs: 60_000 });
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
  const batch = new PayoutBatchService(svc, runner(db), { workerId: "test-worker", leaseTtlMs: 60_000 });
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
  const events = await raw(db,
    `SELECT event_type, detail FROM public.payout_batch_attempt_events
      WHERE batch_id = $1 ORDER BY occurred_at, event_id`, [r.batchId]);
  assert.ok(events.some(e => e.event_type === "stage_started"));
  assert.ok(events.some(e => e.event_type === "stage_succeeded"));
  assert.ok(events.some(e => e.event_type === "succeeded"));
  const counters = row.counters as Record<string, number>;
  assert.equal(counters.alerts_fired, 0);
  await db.close();
});

test("3. fault isolation: a failing stage does not abort the others", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const batch = new PayoutBatchService(svc, runner(db), { workerId: "test-worker", leaseTtlMs: 60_000 });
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
  const batch = new PayoutBatchService(svc, runner(db), { workerId: "test-worker", leaseTtlMs: 60_000 }); // default thresholds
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
  const batch = new PayoutBatchService(svc, runner(db), { workerId: "test-worker", leaseTtlMs: 60_000 });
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
    `SELECT stages FROM public.payout_batch_runs WHERE run_date = '2026-12-27'`))[0]!;
  const stages = row.stages as Record<string, { detail?: Record<string, unknown> }>;
  const reconRunId = stages.recon?.detail?.runId;
  assert.equal(typeof reconRunId, "string", "recon stage must retain its run ID");
  const batchId = (await raw(db,
    `SELECT batch_id FROM public.payout_batch_runs WHERE run_date = '2026-12-27'`))[0]!.batch_id as string;
  const attempt = (await raw(db,
    `SELECT recon_run_id FROM public.payout_batch_attempts
      WHERE batch_id = $1 AND attempt_no = 1`, [batchId]))[0]!;
  assert.equal(attempt.recon_run_id, reconRunId, "attempt must carry a typed FK to its exact recon run");
  await db.close();
});

test("6. recentRuns: bounded read view", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const batch = new PayoutBatchService(svc, runner(db), { workerId: "test-worker", leaseTtlMs: 60_000 });
  await batch.runDailyBatch("2026-12-28");
  await batch.runDailyBatch("2026-12-29");
  const runs = await batch.recentRuns(1);
  assert.equal(runs.length, 1);
  await db.close();
});

test("7. execution lane serializes dates, recovers expired attempts, and fences stale tokens", async () => {
  const db = await makeDb();
  const claim = async (date: string, worker: string) => runner(db)(async (client) => {
    await client.query("SELECT set_config($1,$2,true)", ["app.product_id", PROD]);
    const r = await client.query<{ claim_payout_batch: Record<string, unknown> }>(
      "SELECT private.claim_payout_batch($1::date,'daily_batch',$2,60000) AS claim_payout_batch",
      [date, worker]);
    return r.rows[0]!.claim_payout_batch;
  });
  const a = await claim("2026-12-30", "worker-A");
  assert.equal(a.state, "claimed");
  assert.equal(a.fencingToken, "1");
  for (const table of ["payout_execution_lanes", "payout_batch_attempts", "payout_batch_attempt_events"]) {
    await assert.rejects(runner(db)(async (client) => {
      await client.query("SELECT set_config($1,$2,true)", ["app.product_id", PROD]);
      await client.query("SELECT * FROM public." + table);
    }), /permission denied/);
  }
  const busy = await claim("2026-12-30", "worker-B");
  assert.equal(busy.state, "busy");
  const nextDate = await claim("2026-12-31", "worker-B");
  assert.equal(nextDate.state, "blocked");
  assert.equal(nextDate.reason, "prior_batch_unresolved");

  await db.exec(`UPDATE public.payout_execution_lanes
    SET lease_expires_at = clock_timestamp() - interval '1 second'
    WHERE tenant_id = '${TENANT_A}' AND product_id = '${PROD}' AND kind = 'daily_batch'`);
  const b = await claim("2026-12-30", "worker-B");
  assert.equal(b.state, "claimed");
  assert.equal(b.attemptNo, 2);
  assert.equal(b.fencingToken, "2");
  assert.notEqual(b.attemptId, a.attemptId);

  const staleLease = {
    batchId: a.batchId as string, attemptId: a.attemptId as string,
    workerId: "worker-A", fencingToken: "1",
  };
  await assert.rejects(runner(db)(async (client) => {
    await client.query("SELECT set_config($1,$2,true)", ["app.product_id", PROD]);
    await client.query(
      "SELECT private.assert_payout_batch_lease($1::uuid,$2::uuid,$3,$4::bigint)",
      [staleLease.batchId, staleLease.attemptId, staleLease.workerId, staleLease.fencingToken]);
  }), /LOT_BATCH_LEASE_LOST/);

  const oldAttempt = (await raw(db,
    `SELECT status FROM public.payout_batch_attempts WHERE attempt_id = $1`, [a.attemptId]))[0]!;
  assert.equal(oldAttempt.status, "lease_expired");

  await runner(db)(async (client) => {
    await client.query("SELECT set_config($1,$2,true)", ["app.product_id", PROD]);
    await client.query(
      `SELECT private.finish_payout_batch_v11(
        $1::uuid,$2::uuid,$3,$4::bigint,'succeeded',
        '{}'::jsonb,'{}'::jsonb,'[]'::jsonb,
        NULL,NULL,NULL,NULL,NULL,NULL
      )`,
      [b.batchId, b.attemptId, "worker-B", b.fencingToken]);
  });
  const following = await claim("2026-12-31", "worker-C");
  assert.equal(following.state, "claimed", "successful finish must release the lane");
  await db.close();
});

test("8. failed batch remains unresolved and blocks a later date", async () => {
  const db = await makeDb();
  const claim = await runner(db)(async (client) => {
    await client.query("SELECT set_config($1,$2,true)", ["app.product_id", PROD]);
    const r = await client.query<{ claim_payout_batch: Record<string, unknown> }>(
      "SELECT private.claim_payout_batch('2026-12-30'::date,'daily_batch','worker-A',60000) AS claim_payout_batch");
    return r.rows[0]!.claim_payout_batch;
  });
  await runner(db)(async (client) => {
    await client.query("SELECT set_config($1,$2,true)", ["app.product_id", PROD]);
    await client.query(
      `SELECT private.finish_payout_batch_v11(
        $1::uuid,$2::uuid,$3,$4::bigint,'failed',
        '{}'::jsonb,'{}'::jsonb,'[]'::jsonb,
        NULL,NULL,NULL,NULL,NULL,NULL
      )`,
      [claim.batchId, claim.attemptId, "worker-A", claim.fencingToken]);
  });
  const blocked = await runner(db)(async (client) => {
    await client.query("SELECT set_config($1,$2,true)", ["app.product_id", PROD]);
    const r = await client.query<{ claim_payout_batch: Record<string, unknown> }>(
      "SELECT private.claim_payout_batch('2026-12-31'::date,'daily_batch','worker-B',60000) AS claim_payout_batch");
    return r.rows[0]!.claim_payout_batch;
  });
  assert.equal(blocked.state, "blocked");
  assert.equal(blocked.reason, "prior_batch_unresolved");
  assert.equal(blocked.batchId, claim.batchId);
  await db.close();
});

test("9. stale batch worker cannot mutate payout state or append a journal/outbox event", async () => {
  const db = await makeDb();
  const svc = new PayoutService(runner(db));
  const payoutId = await makeStuckPayout(db, svc, "stale-fence");
  const claim = async (worker: string) => runner(db)(async (client) => {
    await client.query("SELECT set_config($1,$2,true)", ["app.product_id", PROD]);
    const r = await client.query<{ claim_payout_batch: Record<string, unknown> }>(
      "SELECT private.claim_payout_batch('2026-12-30'::date,'daily_batch',$1,60000) AS claim_payout_batch",
      [worker]);
    return r.rows[0]!.claim_payout_batch;
  });
  const a = await claim("worker-A");
  await db.exec("UPDATE public.payout_execution_lanes SET lease_expires_at = clock_timestamp() - interval '1 second' WHERE tenant_id = '" + TENANT_A + "' AND product_id = '" + PROD + "' AND kind = 'daily_batch'");
  const b = await claim("worker-B");
  assert.equal(b.state, "claimed");
  const oldLease = {
    batchId: a.batchId as string, attemptId: a.attemptId as string,
    workerId: "worker-A", fencingToken: a.fencingToken as string,
  };
  const before = (await raw(db,
    "SELECT state, (SELECT count(*)::int FROM public.ledger_journals WHERE tenant_id = $1 AND product_id = $2) AS journals, (SELECT count(*)::int FROM public.ledger_outbox WHERE tenant_id = $1 AND product_id = $2) AS outbox FROM public.payout_instructions WHERE payout_id = $3",
    [TENANT_A, PROD, payoutId]))[0]!;
  await assert.rejects(svc.payoutEvent(payoutId, "fail", "system:stale-worker", {}, oldLease), /lease lost/);
  await assert.rejects(new PayoutReconService(runner(db)).runReconciliation(oldLease), /lease lost/);
  const after = (await raw(db,
    "SELECT state, (SELECT count(*)::int FROM public.ledger_journals WHERE tenant_id = $1 AND product_id = $2) AS journals, (SELECT count(*)::int FROM public.ledger_outbox WHERE tenant_id = $1 AND product_id = $2) AS outbox FROM public.payout_instructions WHERE payout_id = $3",
    [TENANT_A, PROD, payoutId]))[0]!;
  assert.deepEqual(after, before, "stale worker must have zero payout/ledger/outbox effect");
  await db.close();
});

test("10. V10 running batch backfills as unattributed history and recovers the same logical batch", async () => {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  for (const f of ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
                   "V4__tenant_credential_broker.sql", "V5__withdrawal_sufficiency_gate.sql",
                   "V6__payout_domain_baseline.sql", "V7__payout_events_and_sweeper.sql",
                   "V8__payout_reconciliation.sql", "V9__payout_break_resolution.sql",
                   "V10__payout_batch_runs.sql"]) await db.exec(MIG(f));
  const legacyBatch = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  await db.exec("INSERT INTO public.payout_batch_runs (tenant_id,product_id,batch_id,run_date,kind,status,started_by) VALUES ('" + TENANT_A + "','" + PROD + "','" + legacyBatch + "','2026-12-30','daily_batch','running','legacy-worker-unknown')");
  await db.exec(MIG("V11__payout_batch_execution_lanes.sql"));
  const imported = (await raw(db, "SELECT status,attempt_no,worker_id,fencing_token FROM public.payout_batch_attempts WHERE batch_id = $1", [legacyBatch]))[0]!;
  assert.equal(imported.status, "legacy_unfenced");
  assert.equal(imported.attempt_no, 0);
  assert.equal(imported.worker_id, null);
  assert.equal(Number(imported.fencing_token), 0);
  const recovered = await runner(db)(async (client) => {
    await client.query("SELECT set_config($1,$2,true)", ["app.product_id", PROD]);
    const r = await client.query<{ claim_payout_batch: Record<string, unknown> }>(
      "SELECT private.claim_payout_batch('2026-12-30'::date,'daily_batch','worker-recovery',60000) AS claim_payout_batch");
    return r.rows[0]!.claim_payout_batch;
  });
  assert.equal(recovered.state, "claimed");
  assert.equal(recovered.batchId, legacyBatch);
  assert.equal(recovered.attemptNo, 1);
  assert.equal(recovered.fencingToken, "1");
  await db.close();
});

test("11. V11 migration refuses ambiguous multiple unresolved V10 batches", async () => {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  for (const f of ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
                   "V4__tenant_credential_broker.sql", "V5__withdrawal_sufficiency_gate.sql",
                   "V6__payout_domain_baseline.sql", "V7__payout_events_and_sweeper.sql",
                   "V8__payout_reconciliation.sql", "V9__payout_break_resolution.sql",
                   "V10__payout_batch_runs.sql"]) await db.exec(MIG(f));
  await db.exec("INSERT INTO public.payout_batch_runs (tenant_id,product_id,batch_id,run_date,kind,status,started_by) VALUES ('" + TENANT_A + "','" + PROD + "','dddddddd-dddd-4ddd-8ddd-dddddddddddd','2026-12-30','daily_batch','running','legacy-A'),('" + TENANT_A + "','" + PROD + "','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','2026-12-31','daily_batch','running','legacy-B')");
  await assert.rejects(db.exec(MIG("V11__payout_batch_execution_lanes.sql")), /V11 backfill blocked: multiple unresolved batches/);
  await db.close();
});
