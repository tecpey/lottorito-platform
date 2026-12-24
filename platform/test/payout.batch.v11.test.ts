import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { PayoutService } from "../src/payout/service.js";
import { PayoutBatchV11Service } from "../src/payout/batch-v11.js";
import { PayoutReconService } from "../src/payout/recon.js";
import { PayoutSweeper } from "../src/payout/sweeper.js";
import { BatchLeaseLost, type BatchLeaseContext } from "../src/payout/lease.js";
import { runWithTenant, type TenantContext } from "../src/tenants/context.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (file: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", file), "utf8");
const TENANT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PRODUCT = "affiliate_agent";
const KIND = "daily_batch";
const CASH = "11111111-1111-4111-8111-111111111101";
const PAYABLE = "11111111-1111-4111-8111-111111111102";
const CLEARING = "11111111-1111-4111-8111-111111111103";
const MIGRATIONS = [
  "V1__tenant_rls_baseline.sql",
  "V2__ledger_baseline.sql",
  "V3__outbox_delivery_baseline.sql",
  "V4__tenant_credential_broker.sql",
  "V5__withdrawal_sufficiency_gate.sql",
  "V6__payout_domain_baseline.sql",
  "V7__payout_events_and_sweeper.sql",
  "V8__payout_reconciliation.sql",
  "V9__payout_break_resolution.sql",
  "V10__payout_batch_runs.sql",
  "V12__destination_fingerprint_rehash.sql",
  "V13__recon_control_information.sql",
  "V14__batch_lease_takeover.sql",
  "V15__resolution_reject_and_note.sql",
  "V16__outbox_observability_and_requeue.sql",
  "V17__payout_execution_lane_integration.sql",
];

type Tx = Parameters<Parameters<PGlite["transaction"]>[0]>[0];

async function makeDb(): Promise<PGlite> {
  const db = new PGlite();
  try {
    await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
    for (const migration of MIGRATIONS) await db.exec(MIG(migration));
    await db.query(
      "INSERT INTO public.payout_execution_lane_config (tenant_id,product_id,kind,lease_duration_ms,heartbeat_interval_ms) VALUES ($1,$2,$3,60000,10000)",
      [TENANT, PRODUCT, KIND],
    );
    await db.query(
      `INSERT INTO public.ledger_accounts
        (tenant_id,product_id,account_id,account_code,currency_code,account_type,allow_negative_balance,balance_sign)
       VALUES
        ($1,$2,$3,'CASH','USD','asset',false,1),
        ($1,$2,$4,'MERCHANT-PAY','USD','liability',false,-1),
        ($1,$2,$5,'PAYOUT-CLEAR','USD','clearing',false,-1)`,
      [TENANT, PRODUCT, CASH, PAYABLE, CLEARING],
    );
    return db;
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
}

function makeRunner(db: PGlite, tenantId = TENANT) {
  const context: TenantContext = {
    tenantId,
    subject: "batch-worker-test",
    productScope: PRODUCT,
  };
  return async <T>(fn: (client: Tx) => Promise<T>): Promise<T> =>
    runWithTenant(context, () => db.transaction(async (tx: Tx) => {
      await tx.query(
        "SELECT set_config($1,$2,true), set_config($3,$4,true)",
        ["app.tenant_id", tenantId, "app.product_id", PRODUCT],
      );
      await tx.query("SET LOCAL ROLE ledger_executor");
      return fn(tx);
    }));
}

async function seedPayable(db: PGlite, amount: string): Promise<void> {
  await db.transaction(async (tx: Tx) => {
    await tx.query(
      "SELECT set_config($1,$2,true), set_config($3,$4,true)",
      ["app.tenant_id", TENANT, "app.product_id", PRODUCT],
    );
    await tx.query("SET LOCAL ROLE ledger_executor");
    await tx.query("SELECT * FROM post_journal($1,$2,$3,$4::jsonb)", [
      `seed-${amount}-${crypto.randomUUID()}`,
      crypto.randomUUID(),
      crypto.randomUUID(),
      JSON.stringify([
        { line_no: 1, account_id: CASH, currency_code: "USD", direction: "debit", amount_minor: amount },
        { line_no: 2, account_id: PAYABLE, currency_code: "USD", direction: "credit", amount_minor: amount },
      ]),
    ]);
  });
}

async function makeStuckPayout(db: PGlite, service: PayoutService, trace: string): Promise<string> {
  await seedPayable(db, "10000");
  const destination = await service.createDestination({
    holderRef: `holder-${trace}`, kind: "bank", network: "ACH",
    currencyCode: "USD", details: { iban: trace },
  });
  await service.destinationEvent(destination.destinationId, "verify", "operator-1");
  await service.destinationEvent(destination.destinationId, "approve", "operator-2");
  const payout = await service.createPayout({
    destinationId: destination.destinationId,
    amountMinor: "1000",
    currencyCode: "USD",
    idempotencyKey: `payout-${trace}`,
  });
  await service.payoutEvent(payout.payoutId, "approve", "checker");
  await service.payoutEvent(payout.payoutId, "submit", "system");
  await service.payoutEvent(payout.payoutId, "ack", "rail", { trace_ref: trace });
  return payout.payoutId;
}

async function claimDirect(db: PGlite, runDate: string, workerId: string) {
  return db.transaction(async (tx: Tx) => {
    await tx.query(
      "SELECT set_config($1,$2,true), set_config($3,$4,true)",
      ["app.tenant_id", TENANT, "app.product_id", PRODUCT],
    );
    await tx.query("SET LOCAL ROLE ledger_executor");
    const result = await tx.query<{ result: Record<string, unknown> }>(
      "SELECT private.claim_payout_batch_v11($1::date,$2,$3) AS result",
      [runDate, KIND, workerId],
    );
    return result.rows[0]!.result;
  });
}

test("V11 runtime executes and links a complete batch, then treats the same date as idempotent", async (t) => {
  const db = await makeDb();
  t.after(() => db.close());
  const runner = makeRunner(db);
  const service = new PayoutBatchV11Service(new PayoutService(runner), runner, "runtime-worker-A");

  const first = await service.runDailyBatch("2026-12-23");
  assert.equal(first.status, "succeeded");
  assert.equal(first.runDate, "2026-12-23");
  assert.equal(first.attemptNo, 1);
  assert.deepEqual(first.stages.map(stage => stage.stage), ["sweep", "recon", "alerts"]);

  const attempt = (await db.query<{
    status: string;
    attempt_id: string;
    recon_run_id: string;
    stage_summary: Record<string, unknown>;
  }>(
    "SELECT status,attempt_id,recon_run_id,stage_summary FROM public.payout_batch_attempts WHERE tenant_id=$1 AND product_id=$2 AND kind=$3 AND batch_id=$4::uuid",
    [TENANT, PRODUCT, KIND, first.batchId],
  )).rows[0]!;
  assert.equal(attempt.status, "succeeded");
  assert.ok(attempt.recon_run_id);
  assert.equal(
    (attempt.stage_summary.recon as { detail: { runId: string } }).detail.runId,
    attempt.recon_run_id,
  );

  const recon = (await db.query<{ batch_id: string; attempt_id: string }>(
    "SELECT batch_id,attempt_id FROM public.payout_recon_runs WHERE run_id=$1::uuid",
    [attempt.recon_run_id],
  )).rows[0]!;
  assert.equal(recon.batch_id, first.batchId);
  assert.equal(recon.attempt_id, attempt.attempt_id);

  const repeated = await service.runDailyBatch("2026-12-23");
  assert.equal(repeated.status, "succeeded");
  assert.equal(repeated.existing, true);
  assert.equal(repeated.runDate, "2026-12-23");
  assert.equal("attemptId" in repeated, false);
  assert.equal("fencingToken" in repeated, false);

  const count = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM public.payout_batch_attempts WHERE tenant_id=$1 AND product_id=$2 AND kind=$3",
    [TENANT, PRODUCT, KIND],
  );
  assert.equal(count.rows[0]!.n, 1, "same-date terminal replay must not create another attempt");
});

test("V11 runtime reports busy without leaking attempt capability and returns the active logical date", async (t) => {
  const db = await makeDb();
  t.after(() => db.close());
  const active = await claimDirect(db, "2026-12-22", "runtime-worker-A");
  assert.equal(active.status, "claimed");

  const runner = makeRunner(db);
  const service = new PayoutBatchV11Service(new PayoutService(runner), runner, "runtime-worker-B");
  const result = await service.runDailyBatch("2026-12-23");
  assert.equal(result.status, "busy");
  assert.equal(result.runDate, "2026-12-22");
  assert.equal(result.batchId, active.batchId);
  assert.equal("attemptId" in result, false);
  assert.equal("fencingToken" in result, false);
});

test("V11 runtime recovers the same expired logical batch even when scheduler requests a newer date", async (t) => {
  const db = await makeDb();
  t.after(() => db.close());
  const active = await claimDirect(db, "2026-12-22", "runtime-worker-A");
  assert.equal(active.status, "claimed");
  await db.exec(
    "UPDATE public.payout_execution_lanes SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE tenant_id='" + TENANT + "' AND product_id='" + PRODUCT + "' AND kind='" + KIND + "'",
  );

  const runner = makeRunner(db);
  const service = new PayoutBatchV11Service(new PayoutService(runner), runner, "runtime-worker-B");
  const result = await service.runDailyBatch("2026-12-23");
  assert.equal(result.status, "succeeded");
  assert.equal(result.runDate, "2026-12-22");
  assert.equal(result.batchId, active.batchId);
  assert.equal(result.recovered, true);
  assert.equal(result.attemptNo, 2);
  const token = (await db.query<{ fencing_token: string }>(
    "SELECT fencing_token::text FROM public.payout_batch_attempts WHERE tenant_id=$1 AND product_id=$2 AND kind=$3 AND batch_id=$4::uuid AND attempt_no=2",
    [TENANT, PRODUCT, KIND, result.batchId],
  )).rows[0]!;
  assert.equal(token.fencing_token, "2");
});

test("stale V11 worker cannot mutate payout, journal, outbox, or escalation after recovery", async (t) => {
  const db = await makeDb();
  t.after(() => db.close());
  const runner = makeRunner(db);
  const service = new PayoutService(runner);
  const payoutId = await makeStuckPayout(db, service, "stale-v11");
  await db.query(
    "UPDATE public.payout_instructions SET updated_at=clock_timestamp()-interval '40 minutes' WHERE payout_id=$1::uuid",
    [payoutId],
  );

  const first = await claimDirect(db, "2026-12-22", "runtime-worker-A") as Record<string, unknown>;
  assert.equal(first.status, "claimed");
  const oldLease: BatchLeaseContext = {
    kind: "daily_batch",
    batchId: String(first.batchId),
    attemptId: String(first.attemptId),
    workerId: "runtime-worker-A",
    fencingToken: String(first.fencingToken),
    runDate: "2026-12-22",
    heartbeatIntervalMs: Number(first.heartbeatIntervalMs),
  };

  await db.query(
    "UPDATE public.payout_execution_lanes SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE tenant_id=$1 AND product_id=$2 AND kind=$3",
    [TENANT, PRODUCT, KIND],
  );
  const recovered = await claimDirect(db, "2026-12-23", "runtime-worker-B");
  assert.equal(recovered.status, "claimed");
  assert.equal(recovered.batchId, first.batchId);
  assert.equal(recovered.fencingToken, "2");

  const before = (await db.query(
    `SELECT state,
       (SELECT count(*)::int FROM public.ledger_journals WHERE tenant_id=$1 AND product_id=$2) AS journals,
       (SELECT count(*)::int FROM public.ledger_outbox WHERE tenant_id=$1 AND product_id=$2) AS ledger_outbox,
       (SELECT count(*)::int FROM public.payout_outbox WHERE tenant_id=$1 AND product_id=$2) AS payout_outbox,
       (SELECT count(*)::int FROM public.payout_recon_runs WHERE tenant_id=$1 AND product_id=$2) AS recon_runs,
       (SELECT count(*)::int FROM public.payout_recon_breaks WHERE tenant_id=$1 AND product_id=$2) AS recon_breaks,
       (SELECT count(*)::int FROM public.payout_escalations WHERE tenant_id=$1 AND product_id=$2) AS escalations
       FROM public.payout_instructions WHERE payout_id=$3::uuid`,
    [TENANT, PRODUCT, payoutId],
  )).rows[0];

  await assert.rejects(
    service.payoutEventWithLease(oldLease, payoutId, "fail", "system:stale-worker"),
    BatchLeaseLost,
  );
  await assert.rejects(
    new PayoutReconService(runner).runReconciliationWithLease(oldLease),
    /PAYOUT_LEASE_LOST/,
  );
  await assert.rejects(
    new PayoutSweeper(service, runner).sweepWithLease(oldLease, async () => undefined),
    BatchLeaseLost,
  );

  const after = (await db.query(
    `SELECT state,
       (SELECT count(*)::int FROM public.ledger_journals WHERE tenant_id=$1 AND product_id=$2) AS journals,
       (SELECT count(*)::int FROM public.ledger_outbox WHERE tenant_id=$1 AND product_id=$2) AS ledger_outbox,
       (SELECT count(*)::int FROM public.payout_outbox WHERE tenant_id=$1 AND product_id=$2) AS payout_outbox,
       (SELECT count(*)::int FROM public.payout_recon_runs WHERE tenant_id=$1 AND product_id=$2) AS recon_runs,
       (SELECT count(*)::int FROM public.payout_recon_breaks WHERE tenant_id=$1 AND product_id=$2) AS recon_breaks,
       (SELECT count(*)::int FROM public.payout_escalations WHERE tenant_id=$1 AND product_id=$2) AS escalations
       FROM public.payout_instructions WHERE payout_id=$3::uuid`,
    [TENANT, PRODUCT, payoutId],
  )).rows[0];
  assert.deepEqual(after, before, "stale attempt must have zero payout/ledger/outbox/escalation effect");
});

test("V11 runtime leaves a failed batch blocked and refuses to start the next date", async (t) => {
  const db = await makeDb();
  t.after(() => db.close());
  const runner = makeRunner(db);
  const service = new PayoutBatchV11Service(
    new PayoutService(runner),
    runner,
    "runtime-worker-A",
    undefined,
    {
      sweep: async () => ({ canceled: [], escalated: [], skipped: [] }),
      reconcile: async () => { throw new Error("synthetic reconciliation failure"); },
      oldestStuck: async () => [],
    },
  );

  const failed = await service.runDailyBatch("2026-12-23");
  assert.equal(failed.status, "failed");
  const blocked = await new PayoutBatchV11Service(
    new PayoutService(runner), runner, "runtime-worker-B",
  ).runDailyBatch("2026-12-24");
  assert.equal(blocked.status, "blocked");
  assert.equal(blocked.runDate, "2026-12-23");
  assert.equal(blocked.batchId, failed.batchId);
});

test("V11 runtime treats LeaseLost as a hard stop and does not finalize the attempt", async (t) => {
  const db = await makeDb();
  t.after(() => db.close());
  const runner = makeRunner(db);
  const service = new PayoutBatchV11Service(
    new PayoutService(runner),
    runner,
    "runtime-worker-A",
    undefined,
    {
      sweep: async () => { throw new BatchLeaseLost(); },
      reconcile: async () => { throw new Error("reconciliation must not run after LeaseLost"); },
      oldestStuck: async () => { throw new Error("alerts must not run after LeaseLost"); },
    },
  );

  await assert.rejects(service.runDailyBatch("2026-12-23"), BatchLeaseLost);
  const batch = (await db.query<{ status: string }>(
    "SELECT status FROM public.payout_batch_runs WHERE tenant_id=$1 AND product_id=$2 AND run_date='2026-12-23' AND kind=$3",
    [TENANT, PRODUCT, KIND],
  )).rows[0]!;
  const attempt = (await db.query<{ status: string }>(
    "SELECT status FROM public.payout_batch_attempts WHERE tenant_id=$1 AND product_id=$2 AND kind=$3",
    [TENANT, PRODUCT, KIND],
  )).rows[0]!;
  assert.equal(batch.status, "running");
  assert.equal(attempt.status, "running");
});
