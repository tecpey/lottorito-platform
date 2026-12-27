import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { Pool, type PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import { PayoutService, type QueryClient } from "../src/payout/service.js";
import { PayoutBatchV11Service } from "../src/payout/batch-v11.js";
import { PayoutSweeper } from "../src/payout/sweeper.js";
import { BatchLeaseLost, type BatchLeaseContext } from "../src/payout/lease.js";
import { runWithTenant, type TenantContext } from "../src/tenants/context.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const DATABASE_URL = process.env.PAYOUT_TEST_DATABASE_URL;
const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TENANT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TENANT_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const TENANT_D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const TENANT_E = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const CASH_E = "11111111-1111-4111-8111-111111111201";
const PAYABLE_E = "11111111-1111-4111-8111-111111111202";
const CLEARING_E = "11111111-1111-4111-8111-111111111203";
const PRODUCT = "affiliate_agent";
const KIND = "daily_batch";
const LEGACY_BATCH = "10000000-0000-4000-8000-000000000003";
const RECON_RUN = "20000000-0000-4000-8000-000000000001";
const PRE_INTEGRATION = [
  "V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
  "V3__outbox_delivery_baseline.sql",
  "V4__tenant_credential_broker.sql", "V5__withdrawal_sufficiency_gate.sql",
  "V6__payout_domain_baseline.sql", "V7__payout_events_and_sweeper.sql",
  "V8__payout_reconciliation.sql", "V9__payout_break_resolution.sql",
  "V10__payout_batch_runs.sql",
  "V12__destination_fingerprint_rehash.sql",
  "V13__recon_control_information.sql",
  "V14__batch_lease_takeover.sql",
  "V15__resolution_reject_and_note.sql",
  "V16__outbox_observability_and_requeue.sql",
];

let pool: Pool | undefined;

async function withExecutor<T>(
  tenantId: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (!pool) throw new Error("PostgreSQL test pool is not initialized");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT set_config($1,$2,true), set_config($3,$4,true)",
      ["app.tenant_id", tenantId, "app.product_id", PRODUCT],
    );
    await client.query("SET LOCAL ROLE ledger_executor");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function runtimeRunner(tenantId: string) {
  const context: TenantContext = {
    tenantId,
    subject: "trusted-payout-batch-worker",
    productScope: PRODUCT,
  };
  return async <T>(fn: (client: QueryClient) => Promise<T>): Promise<T> =>
    runWithTenant(context, async () => {
      if (!pool) throw new Error("PostgreSQL test pool is not initialized");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          "SELECT set_config($1,$2,true), set_config($3,$4,true)",
          ["app.tenant_id", tenantId, "app.product_id", PRODUCT],
        );
        await client.query("SET LOCAL ROLE ledger_executor");
        const result = await fn(client as unknown as QueryClient);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    });
}

async function claim(client: PoolClient, date: string, worker: string) {
  const r = await client.query(
    "SELECT private.claim_payout_batch_v11($1::date,$2,$3) AS result",
    [date, KIND, worker],
  );
  return r.rows[0].result as Record<string, unknown>;
}

async function heartbeat(
  client: PoolClient,
  cap: { batchId: string; attemptId: string; workerId: string; fencingToken: string },
): Promise<Record<string, unknown>> {
  const r = await client.query(
    "SELECT private.heartbeat_payout_batch_v11($1,$2::uuid,$3::uuid,$4,$5::bigint) AS result",
    [KIND, cap.batchId, cap.attemptId, cap.workerId, cap.fencingToken],
  );
  return r.rows[0].result as Record<string, unknown>;
}

async function assertFence(
  client: PoolClient,
  cap: { batchId: string; attemptId: string; workerId: string; fencingToken: string },
): Promise<void> {
  await client.query(
    "SELECT private.assert_payout_batch_fence_v11($1,$2::uuid,$3::uuid,$4,$5::bigint)",
    [KIND, cap.batchId, cap.attemptId, cap.workerId, cap.fencingToken],
  );
}

async function runRecon(
  client: PoolClient,
  cap: { batchId: string; attemptId: string; workerId: string; fencingToken: string },
  runId: string,
): Promise<void> {
  await client.query(
    "SELECT private.run_payout_reconciliation_v11($1::uuid,1,$2,$3::uuid,$4::uuid,$5,$6::bigint)",
    [runId, KIND, cap.batchId, cap.attemptId, cap.workerId, cap.fencingToken],
  );
}

async function finish(
  client: PoolClient,
  cap: { batchId: string; attemptId: string; workerId: string; fencingToken: string },
  status: "succeeded" | "failed",
  reconRunId: string | null = null,
): Promise<void> {
  const stages = status === "succeeded" && reconRunId
    ? { recon: { ok: true, detail: { runId: reconRunId } } }
    : { recon: { ok: false, detail: { error: "test failure" } } };
  await client.query(
    "SELECT private.finish_payout_batch_v11($1,$2::uuid,$3::uuid,$4,$5::bigint,$6,$7::jsonb,$8::jsonb,$9::jsonb,$10::uuid)",
    [KIND, cap.batchId, cap.attemptId, cap.workerId, cap.fencingToken, status,
      JSON.stringify(stages), JSON.stringify({}), JSON.stringify([]), reconRunId],
  );
}

before(async () => {
  if (!DATABASE_URL) return;
  pool = new Pool({ connectionString: DATABASE_URL, max: 8 });
  const admin = await pool.connect();
  try {
    await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
    for (const migration of PRE_INTEGRATION) await admin.query(MIG(migration));
    await admin.query(
      "INSERT INTO public.payout_batch_runs (tenant_id,product_id,batch_id,run_date,kind,status,started_by,stages,attempt) VALUES ($1,$2,$3::uuid,'2026-12-22',$4,'running','legacy-worker',$5::jsonb,7)",
      [TENANT_A, PRODUCT, LEGACY_BATCH, KIND, JSON.stringify({ recon_run_id: "legacy-recon-identity", recon_rule_version: 7, reconciliation_counters: { matched: 4, pending: 2 } })],
    );
    await admin.query(MIG("V17__payout_execution_lane_integration.sql"));
    await admin.query(
      "INSERT INTO public.payout_execution_lane_config (tenant_id,product_id,kind,lease_duration_ms,heartbeat_interval_ms) VALUES ($1,$2,$3,60000,10000),($4,$2,$3,60000,10000),($5,$2,$3,60000,10000),($6,$2,$3,60000,10000),($7,$2,$3,60000,10000)",
      [TENANT_A, PRODUCT, KIND, TENANT_B, TENANT_C, TENANT_D, TENANT_E],
    );
    await admin.query(
      `INSERT INTO public.ledger_accounts
        (tenant_id,product_id,account_id,account_code,currency_code,account_type,allow_negative_balance,balance_sign)
       VALUES
        ($1,$2,$3,'CASH','USD','asset',false,1),
        ($1,$2,$4,'MERCHANT-PAY','USD','liability',false,-1),
        ($1,$2,$5,'PAYOUT-CLEAR','USD','clearing',false,-1)`,
      [TENANT_E, PRODUCT, CASH_E, PAYABLE_E, CLEARING_E],
    );
  } finally {
    admin.release();
  }
});

after(async () => {
  await pool?.end();
});

test("real PostgreSQL recovers legacy batch and fences stale attempt on same worker id", { skip: !DATABASE_URL }, async () => {
  const recovered = await withExecutor(TENANT_A, client => claim(client, "2026-12-22", "same-worker"));
  assert.equal(recovered.status, "claimed");
  assert.equal(recovered.batchId, LEGACY_BATCH);
  assert.equal(recovered.runDate, "2026-12-22");
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.fencingToken, '1');
  assert.equal(recovered.attemptNo, 2, "V11 Attempt numbering remains independent of the pre-existing V14 batch epoch");
  assert.equal(Number((await pool!.query("SELECT attempt FROM public.payout_batch_runs WHERE batch_id=$1::uuid", [LEGACY_BATCH])).rows[0].attempt), 8,
    "V11 legacy recovery must advance the independent V14/V17 batch epoch from its pre-existing value");

  const first = {
    batchId: String(recovered.batchId),
    attemptId: String(recovered.attemptId),
    workerId: "same-worker",
    fencingToken: String(recovered.fencingToken),
  };
  await withExecutor(TENANT_A, async client => {
    const hb = await heartbeat(client, first);
    assert.equal(hb.status, 'running');
    assert.equal(hb.fencingToken, '1');
    await assertFence(client, first);
  });
  await assert.rejects(
    pool!.query('UPDATE public.payout_execution_lane_config SET lease_duration_ms=120000 WHERE tenant_id=$1 AND product_id=$2 AND kind=$3', [TENANT_A, PRODUCT, KIND]),
    /cannot change while the lane is unresolved/,
  );

  await pool!.query(
    "UPDATE public.payout_execution_lanes SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE tenant_id=$1 AND product_id=$2 AND kind=$3",
    [TENANT_A, PRODUCT, KIND],
  );
  const next = await withExecutor(TENANT_A, client => claim(client, "2026-12-23", "same-worker"));
  assert.equal(next.status, "claimed");
  assert.equal(next.batchId, LEGACY_BATCH);
  assert.equal(next.fencingToken, '2');
  assert.equal(next.attemptNo, 3, "the V11 Attempt sequence advances independently");
  assert.notEqual(next.attemptId, recovered.attemptId);
  assert.equal(Number((await pool!.query("SELECT attempt FROM public.payout_batch_runs WHERE batch_id=$1::uuid", [LEGACY_BATCH])).rows[0].attempt), 9,
    "each V11 recovery must advance the V14/V17 batch epoch exactly once");

  await assert.rejects(
    withExecutor(TENANT_A, client => assertFence(client, first)),
    (error: unknown) => error instanceof Error && error.message.includes("PAYOUT_LEASE_LOST"),
  );
  await assert.rejects(
    withExecutor(TENANT_A, client => runRecon(client, first, "20000000-0000-4000-8000-000000000002")),
    (error: unknown) => error instanceof Error && error.message.includes("PAYOUT_LEASE_LOST"),
  );
  await assert.rejects(
    withExecutor(TENANT_A, client => finish(client, first, "failed")),
    (error: unknown) => error instanceof Error && error.message.includes("PAYOUT_LEASE_LOST"),
  );
  const ownerProbe = await pool!.connect();
  try {
    await ownerProbe.query("BEGIN");
    await ownerProbe.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
      ["app.tenant_id", TENANT_A, "app.product_id", PRODUCT]);
    await ownerProbe.query("SET LOCAL ROLE ledger_owner");
    await ownerProbe.query("SAVEPOINT stale_batch_epoch_probe");
    await assert.rejects(
      ownerProbe.query(
        "SELECT private.finish_payout_batch($1::uuid,'failed','{}'::jsonb,'{}'::jsonb,'[]'::jsonb,8)",
        [LEGACY_BATCH],
      ),
      (error: unknown) => (error as { code?: string }).code === "40001",
      "V17 must reject the stale independent batch epoch",
    );
    await ownerProbe.query("ROLLBACK TO SAVEPOINT stale_batch_epoch_probe");
    await ownerProbe.query("SAVEPOINT null_batch_epoch_probe");
    await assert.rejects(
      ownerProbe.query(
        "SELECT private.finish_payout_batch($1::uuid,'failed','{}'::jsonb,'{}'::jsonb,'[]'::jsonb,NULL::integer)",
        [LEGACY_BATCH],
      ),
      (error: unknown) => (error as { code?: string }).code === "22023",
      "V17 must reject a NULL batch epoch instead of bypassing fencing",
    );
    await ownerProbe.query("ROLLBACK TO SAVEPOINT null_batch_epoch_probe");
  } finally {
    await ownerProbe.query("ROLLBACK").catch(() => undefined);
    ownerProbe.release();
  }

  const current = {
    batchId: String(next.batchId),
    attemptId: String(next.attemptId),
    workerId: "same-worker",
    fencingToken: String(next.fencingToken),
  };
  await withExecutor(TENANT_A, client => assertFence(client, current));
  await withExecutor(TENANT_A, client => runRecon(client, current, RECON_RUN));
  await withExecutor(TENANT_A, client => finish(client, current, "succeeded", RECON_RUN));

  const finalBatch = (await pool!.query(
    "SELECT attempt, stages FROM public.payout_batch_runs WHERE batch_id=$1::uuid",
    [LEGACY_BATCH],
  )).rows[0];
  assert.equal(Number(finalBatch.attempt), 9);
  assert.equal(finalBatch.stages.recon_run_id, "legacy-recon-identity");
  assert.equal(finalBatch.stages.recon_rule_version, 7);
  assert.deepEqual(finalBatch.stages.reconciliation_counters, { matched: 4, pending: 2 });
  assert.ok(finalBatch.stages.recon);
});

test("real PostgreSQL preserves bigint fencing tokens as exact decimal strings", { skip: !DATABASE_URL }, async () => {
  await pool!.query(
    "UPDATE public.payout_execution_lanes SET fencing_token=$1::bigint WHERE tenant_id=$2 AND product_id=$3 AND kind=$4",
    ["9007199254740993", TENANT_C, PRODUCT, KIND],
  );
  const claimed = await withExecutor(TENANT_C, client => claim(client, "2026-12-23", "worker-large-token"));
  assert.equal(claimed.fencingToken, "9007199254740994");
  const cap = {
    batchId: String(claimed.batchId),
    attemptId: String(claimed.attemptId),
    workerId: "worker-large-token",
    fencingToken: String(claimed.fencingToken),
  };
  const hb = await withExecutor(TENANT_C, client => heartbeat(client, cap));
  assert.equal(hb.fencingToken, "9007199254740994");
  await withExecutor(TENANT_C, client => finish(client, cap, "failed"));
});

test("real PostgreSQL serializes simultaneous first claims on two independent sessions", { skip: !DATABASE_URL }, async () => {
  const first = await pool!.connect();
  const second = await pool!.connect();
  try {
    await first.query("BEGIN");
    await first.query(
      "SELECT set_config($1,$2,true), set_config($3,$4,true)",
      ["app.tenant_id", TENANT_B, "app.product_id", PRODUCT],
    );
    await first.query("SET LOCAL ROLE ledger_executor");
    const firstResult = await claim(first, "2026-12-23", "worker-a");
    assert.equal(firstResult.status, "claimed");
    assert.equal(firstResult.runDate, "2026-12-23");

    await second.query("BEGIN");
    await second.query(
      "SELECT set_config($1,$2,true), set_config($3,$4,true)",
      ["app.tenant_id", TENANT_B, "app.product_id", PRODUCT],
    );
    await second.query("SET LOCAL ROLE ledger_executor");
    const secondPromise = claim(second, "2026-12-23", "worker-b");
    await new Promise(resolve => setTimeout(resolve, 100));
    await first.query("COMMIT");
    const secondResult = await secondPromise;
    await second.query("COMMIT");

    assert.equal(secondResult.status, "busy");
    assert.equal(secondResult.batchId, firstResult.batchId);
    assert.equal(secondResult.runDate, "2026-12-23");
    assert.equal(secondResult.attemptId, undefined, 'busy callers must not receive the active attempt capability');
    assert.equal(secondResult.fencingToken, undefined, 'busy callers must not receive the active fencing token');
  } catch (error) {
    await first.query("ROLLBACK").catch(() => undefined);
    await second.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    first.release();
    second.release();
  }
});

test("real PostgreSQL V11 runtime completes a batch and links Recon to the exact attempt", { skip: !DATABASE_URL }, async () => {
  const runner = runtimeRunner(TENANT_D);
  const service = new PayoutBatchV11Service(
    new PayoutService(runner),
    runner,
    "runtime-pg-worker-D",
  );
  const result = await service.runDailyBatch("2026-12-25");
  assert.equal(result.status, "succeeded");
  assert.equal(result.runDate, "2026-12-25");
  assert.equal(result.attemptNo, 1);
  assert.equal("fencingToken" in result, false);

  const attempt = (await pool!.query(
    "SELECT attempt_id,status,recon_run_id FROM public.payout_batch_attempts WHERE tenant_id=$1 AND product_id=$2 AND kind=$3 AND batch_id=$4::uuid",
    [TENANT_D, PRODUCT, KIND, result.batchId],
  )).rows[0];
  assert.ok(attempt);
  assert.equal(attempt.status, "succeeded");
  assert.ok(attempt.recon_run_id);

  const recon = (await pool!.query(
    "SELECT batch_id,attempt_id FROM public.payout_recon_runs WHERE run_id=$1::uuid",
    [attempt.recon_run_id],
  )).rows[0];
  assert.equal(recon.batch_id, result.batchId);
  assert.equal(recon.attempt_id, attempt.attempt_id);

  const lane = (await pool!.query(
    "SELECT lane_state,active_batch_id,active_attempt_id FROM public.payout_execution_lanes WHERE tenant_id=$1 AND product_id=$2 AND kind=$3",
    [TENANT_D, PRODUCT, KIND],
  )).rows[0];
  assert.equal(lane.lane_state, "idle");
  assert.equal(lane.active_batch_id, null);
  assert.equal(lane.active_attempt_id, null);
});

test("real PostgreSQL stale V11 attempt cannot cancel a payout or create journals/outbox/escalations", { skip: !DATABASE_URL }, async () => {
  const runner = runtimeRunner(TENANT_E);
  const service = new PayoutService(runner);

  await runner(async client => {
    await client.query("SELECT * FROM post_journal($1,$2,$3,$4::jsonb)", [
      `seed-payout-${randomUUID()}`,
      randomUUID(),
      randomUUID(),
      JSON.stringify([
        { line_no: 1, account_id: CASH_E, currency_code: "USD", direction: "debit", amount_minor: "10000" },
        { line_no: 2, account_id: PAYABLE_E, currency_code: "USD", direction: "credit", amount_minor: "10000" },
      ]),
    ]);
  });

  const destination = await service.createDestination({
    holderRef: "holder-real-pg-v11-stale",
    kind: "bank",
    network: "ACH",
    currencyCode: "USD",
    details: { iban: "real-pg-v11-stale" },
  });
  await service.destinationEvent(destination.destinationId, "verify", "operator-1");
  await service.destinationEvent(destination.destinationId, "approve", "operator-2");
  const payout = await service.createPayout({
    destinationId: destination.destinationId,
    amountMinor: "1000",
    currencyCode: "USD",
    idempotencyKey: "real-pg-v11-stale-payout",
  });
  await service.payoutEvent(payout.payoutId, "approve", "checker");
  await service.payoutEvent(payout.payoutId, "submit", "system");

  await pool!.query(
    "UPDATE public.payout_instructions SET updated_at=clock_timestamp()-interval '40 minutes' WHERE tenant_id=$1 AND product_id=$2 AND payout_id=$3::uuid",
    [TENANT_E, PRODUCT, payout.payoutId],
  );

  const first = await withExecutor(TENANT_E, client => claim(client, "2026-12-26", "real-pg-worker-A"));
  assert.equal(first.status, "claimed");
  const staleLease: BatchLeaseContext = {
    kind: KIND,
    batchId: String(first.batchId),
    attemptId: String(first.attemptId),
    workerId: "real-pg-worker-A",
    fencingToken: String(first.fencingToken),
    runDate: String(first.runDate),
    heartbeatIntervalMs: Number(first.heartbeatIntervalMs),
  };

  await pool!.query(
    "UPDATE public.payout_execution_lanes SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE tenant_id=$1 AND product_id=$2 AND kind=$3",
    [TENANT_E, PRODUCT, KIND],
  );
  const recovered = await withExecutor(TENANT_E, client => claim(client, "2026-12-27", "real-pg-worker-B"));
  assert.equal(recovered.status, "claimed");
  assert.equal(recovered.batchId, first.batchId);
  assert.equal(recovered.runDate, "2026-12-26");
  assert.equal(recovered.fencingToken, "2");

  const snapshot = async () => (await pool!.query(
    `SELECT p.state,
       (SELECT count(*)::int FROM public.ledger_journals WHERE tenant_id=$1 AND product_id=$2) AS journals,
       (SELECT count(*)::int FROM public.ledger_outbox WHERE tenant_id=$1 AND product_id=$2) AS ledger_outbox,
       (SELECT count(*)::int FROM public.payout_outbox WHERE tenant_id=$1 AND product_id=$2) AS payout_outbox,
       (SELECT count(*)::int FROM public.payout_recon_runs WHERE tenant_id=$1 AND product_id=$2) AS recon_runs,
       (SELECT count(*)::int FROM public.payout_recon_breaks WHERE tenant_id=$1 AND product_id=$2) AS recon_breaks,
       (SELECT count(*)::int FROM public.payout_escalations WHERE tenant_id=$1 AND product_id=$2) AS escalations
       FROM public.payout_instructions p
      WHERE p.tenant_id=$1 AND p.product_id=$2 AND p.payout_id=$3::uuid`,
    [TENANT_E, PRODUCT, payout.payoutId],
  )).rows[0];

  const before = await snapshot();
  await assert.rejects(
    service.payoutEventWithLease(staleLease, payout.payoutId, "cancel", "system:stale-worker"),
    BatchLeaseLost,
  );
  await assert.rejects(
    new PayoutSweeper(service, runner).sweepWithLease(staleLease, async () => undefined),
    BatchLeaseLost,
  );
  const after = await snapshot();
  assert.deepEqual(after, before, "stale attempt must have zero payout, journal, outbox, Recon, or escalation effect");
});

test("real PostgreSQL failed batch blocks a later date until explicit resolution exists", { skip: !DATABASE_URL }, async () => {
  const next = await withExecutor(TENANT_A, client => claim(client, "2026-12-23", "worker-after-success"));
  assert.equal(next.status, "claimed");
  const cap = {
    batchId: String(next.batchId),
    attemptId: String(next.attemptId),
    workerId: "worker-after-success",
    fencingToken: String(next.fencingToken),
  };
  await withExecutor(TENANT_A, client => finish(client, cap, "failed"));
  const blocked = await withExecutor(TENANT_A, client => claim(client, "2026-12-24", "worker-next-day"));
  assert.equal(blocked.status, "blocked");
  assert.equal(blocked.batchId, next.batchId);
  assert.equal(blocked.runDate, "2026-12-23");
});

test("real PostgreSQL V11 migration revokes legacy V10 executor entry points and grants only V11 capability functions", { skip: !DATABASE_URL }, async () => {
  const privileges = (await pool!.query(
    `SELECT
       has_function_privilege('ledger_executor', 'private.start_payout_batch(date,text,text)', 'EXECUTE') AS legacy_start,
       has_function_privilege('ledger_executor', 'private.finish_payout_batch(uuid,text,jsonb,jsonb,jsonb,integer)', 'EXECUTE') AS legacy_finish,
       has_function_privilege('ledger_executor', 'private.record_payout_recon_run(uuid,uuid,integer,integer,integer,integer,integer)', 'EXECUTE') AS legacy_recon,
       has_function_privilege('ledger_executor', 'private.claim_payout_batch_v11(date,text,text)', 'EXECUTE') AS v11_claim,
       has_function_privilege('ledger_executor', 'private.assert_payout_batch_fence_v11(text,uuid,uuid,text,bigint)', 'EXECUTE') AS v11_assert,
       has_function_privilege('ledger_executor', 'private.run_payout_reconciliation_v11(uuid,integer,text,uuid,uuid,text,bigint)', 'EXECUTE') AS v11_recon,
       has_function_privilege('ledger_executor', 'private.heartbeat_payout_batch_v11(text,uuid,uuid,text,bigint)', 'EXECUTE') AS v11_heartbeat,
       has_function_privilege('ledger_executor', 'private.finish_payout_batch_v11(text,uuid,uuid,text,bigint,text,jsonb,jsonb,jsonb,uuid)', 'EXECUTE') AS v11_finish`
  )).rows[0];

  assert.equal(privileges.legacy_start, false);
  assert.equal(privileges.legacy_finish, false);
  assert.equal(privileges.legacy_recon, false);
  assert.equal(privileges.v11_claim, true);
  assert.equal(privileges.v11_assert, true);
  assert.equal(privileges.v11_recon, true);
  assert.equal(privileges.v11_heartbeat, true);
  assert.equal(privileges.v11_finish, true);

  const outboxAccess = (await pool!.query(
    `SELECT p.proname, p.oid::regprocedure::text AS signature,
            pg_catalog.has_function_privilege('outbox_executor', p.oid, 'EXECUTE') AS allowed
       FROM pg_catalog.pg_proc p
       JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'private'
        AND p.proname = ANY (ARRAY[
          'start_payout_batch','finish_payout_batch',
          'apply_destination_transition','apply_payout_transition',
          'flag_payout_escalation','run_payout_reconciliation',
          'propose_break_resolution','approve_break_resolution',
          'apply_break_resolution','reject_break_resolution',
          'record_payout_recon_run',
          'claim_payout_batch_v11','assert_payout_batch_fence_v11',
          'run_payout_reconciliation_v11','heartbeat_payout_batch_v11',
          'finish_payout_batch_v11'
        ])
      ORDER BY p.proname, signature`
  )).rows;
  assert.equal(outboxAccess.length, 16);
  const outboxSchemaUsage = (await pool!.query(
    "SELECT pg_catalog.has_schema_privilege('outbox_executor','private','USAGE') AS allowed"
  )).rows[0].allowed;
  assert.equal(outboxSchemaUsage, true,
    "the negative function test must not pass merely because outbox_executor lacks schema USAGE");
  for (const access of outboxAccess) {
    assert.equal(access.allowed, false, `outbox_executor must not execute ${access.signature}`);
  }
  const appFunctionAccess = (await pool!.query(
    `SELECT p.oid::regprocedure::text AS signature,
            pg_catalog.has_function_privilege('lottorito_app', p.oid, 'EXECUTE') AS allowed
       FROM pg_catalog.pg_proc p
       JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'private'
        AND p.proname = ANY (ARRAY[
          'start_payout_batch','finish_payout_batch',
          'apply_destination_transition','apply_payout_transition',
          'flag_payout_escalation','run_payout_reconciliation',
          'propose_break_resolution','approve_break_resolution',
          'apply_break_resolution','reject_break_resolution',
          'record_payout_recon_run',
          'claim_payout_batch_v11','assert_payout_batch_fence_v11',
          'run_payout_reconciliation_v11','heartbeat_payout_batch_v11',
          'finish_payout_batch_v11'
        ])`
  )).rows;
  assert.equal(appFunctionAccess.length, 16);
  for (const access of appFunctionAccess) {
    assert.equal(access.allowed, false, `lottorito_app must not execute ${access.signature}`);
  }

  const domainGrants = (await pool!.query(
    `SELECT p.proname, pg_catalog.has_function_privilege('ledger_executor', p.oid, 'EXECUTE') AS allowed
       FROM pg_catalog.pg_proc p
       JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'private'
        AND p.proname = ANY (ARRAY[
          'apply_destination_transition','apply_payout_transition',
          'flag_payout_escalation','run_payout_reconciliation',
          'propose_break_resolution','approve_break_resolution',
          'apply_break_resolution','reject_break_resolution'
        ])
      ORDER BY p.proname`
  )).rows;
  assert.equal(domainGrants.length, 8);
  for (const grant of domainGrants) {
    assert.equal(grant.allowed, true, `ledger_executor must retain explicit domain capability ${grant.proname}`);
  }

  const laneGrants = (await pool!.query(
    `SELECT p.proname, pg_catalog.has_function_privilege('ledger_executor', p.oid, 'EXECUTE') AS allowed
       FROM pg_catalog.pg_proc p
       JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'private'
        AND p.proname = ANY (ARRAY[
          'claim_payout_batch_v11','assert_payout_batch_fence_v11',
          'run_payout_reconciliation_v11','heartbeat_payout_batch_v11',
          'finish_payout_batch_v11'
        ])
      ORDER BY p.proname`
  )).rows;
  assert.equal(laneGrants.length, 5);
  for (const grant of laneGrants) {
    assert.equal(grant.allowed, true, `ledger_executor must execute V11 capability ${grant.proname}`);
  }

  const publicExecute = (await pool!.query(
    `SELECT bool_or(
       p.proacl IS NULL OR EXISTS (
         SELECT 1
           FROM pg_catalog.aclexplode(p.proacl) aclrow
          WHERE aclrow.grantee = 0 AND aclrow.privilege_type = 'EXECUTE'
       )
     ) AS any_public_execute
       FROM pg_catalog.pg_proc p
       JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'private'
        AND p.proname = ANY (ARRAY[
          'start_payout_batch','finish_payout_batch',
          'apply_destination_transition','apply_payout_transition',
          'flag_payout_escalation','run_payout_reconciliation',
          'propose_break_resolution','approve_break_resolution',
          'apply_break_resolution','reject_break_resolution',
          'record_payout_recon_run',
          'claim_payout_batch_v11','assert_payout_batch_fence_v11',
          'run_payout_reconciliation_v11','heartbeat_payout_batch_v11',
          'finish_payout_batch_v11'
        ])`
  )).rows[0].any_public_execute;
  assert.equal(publicExecute, false, "PUBLIC must not execute any of the sixteen legacy or V11 Payout SECURITY DEFINER functions");

  const directTablePrivilege = (await pool!.query(
    `SELECT bool_or(has_table_privilege('ledger_executor', t.relation, p.privilege)) AS any_direct_privilege
       FROM (VALUES
         ('public.payout_execution_lane_config'::text),
         ('public.payout_batch_attempts'::text),
         ('public.payout_execution_lanes'::text),
         ('public.payout_execution_lane_events'::text)
       ) AS t(relation)
       CROSS JOIN (VALUES
         ('SELECT'::text), ('INSERT'::text), ('UPDATE'::text), ('DELETE'::text),
         ('TRUNCATE'::text), ('REFERENCES'::text), ('TRIGGER'::text)
       ) AS p(privilege)`
  )).rows[0].any_direct_privilege;
  assert.equal(directTablePrivilege, false, "executor must use narrow functions, not direct lane-table privileges");

  const roles = (await pool!.query(
    `SELECT rolname, rolcanlogin, rolsuper, rolbypassrls
       FROM pg_catalog.pg_roles
      WHERE rolname IN ('ledger_owner', 'ledger_executor')
      ORDER BY rolname`
  )).rows;
  assert.equal(roles.length, 2);
  for (const role of roles) {
    assert.equal(role.rolcanlogin, false, "role must remain NOLOGIN");
    assert.equal(role.rolsuper, false, "role must remain NOSUPERUSER");
    assert.equal(role.rolbypassrls, false, "role must remain NOBYPASSRLS");
  }

  // Verify the migration-created tenant/application/broker principals cannot
  // inherit or SET the shared executor/owner roles, including through a
  // transitive membership chain. This is a migration-state regression only;
  // production login/secret distribution must still be verified separately.
  const tenantRoleA = (await pool!.query<{ role_name: string }>(
    "SELECT private_creds.provision_tenant_role($1::uuid,$2) AS role_name",
    [TENANT_A, PRODUCT],
  )).rows[0]!.role_name;
  const tenantRoleB = (await pool!.query<{ role_name: string }>(
    "SELECT private_creds.provision_tenant_role($1::uuid,$2) AS role_name",
    [TENANT_B, PRODUCT],
  )).rows[0]!.role_name;
  const principals = [tenantRoleA, tenantRoleB, "lottorito_app", "creds_owner"];
  const roleBoundary = (await pool!.query(
    `SELECT rolname,
            pg_catalog.pg_has_role(oid, 'ledger_executor', 'SET') AS can_set_executor,
            pg_catalog.pg_has_role(oid, 'ledger_executor', 'USAGE') AS inherits_executor,
            pg_catalog.pg_has_role(oid, 'ledger_executor', 'MEMBER') AS is_executor_member,
            pg_catalog.pg_has_role(oid, 'ledger_owner', 'SET') AS can_set_owner,
            pg_catalog.pg_has_role(oid, 'ledger_owner', 'USAGE') AS inherits_owner,
            pg_catalog.pg_has_role(oid, 'ledger_owner', 'MEMBER') AS is_owner_member,
            pg_catalog.has_function_privilege(
              oid,
              'private.claim_payout_batch_v11(date,text,text)',
              'EXECUTE'
            ) AS can_execute_claim,
            pg_catalog.has_function_privilege(
              oid,
              'private.finish_payout_batch_v11(text,uuid,uuid,text,bigint,text,jsonb,jsonb,jsonb,uuid)',
              'EXECUTE'
            ) AS can_execute_finish
       FROM pg_catalog.pg_roles
      WHERE rolname = ANY($1::text[])
      ORDER BY rolname`,
    [principals],
  )).rows;
  assert.equal(roleBoundary.length, principals.length);
  for (const principal of roleBoundary) {
    assert.equal(principal.can_set_executor, false, `${principal.rolname} must not SET ledger_executor`);
    assert.equal(principal.inherits_executor, false, `${principal.rolname} must not inherit ledger_executor`);
    assert.equal(principal.is_executor_member, false, `${principal.rolname} must not be a member of ledger_executor`);
    assert.equal(principal.can_set_owner, false, `${principal.rolname} must not SET ledger_owner`);
    assert.equal(principal.inherits_owner, false, `${principal.rolname} must not inherit ledger_owner`);
    assert.equal(principal.is_owner_member, false, `${principal.rolname} must not be a member of ledger_owner`);
    assert.equal(principal.can_execute_claim, false, `${principal.rolname} must not execute V11 claim`);
    assert.equal(principal.can_execute_finish, false, `${principal.rolname} must not execute V11 finish`);
  }

  const privateSchemaUsage = (await pool!.query(
    `SELECT rolname, pg_catalog.has_schema_privilege(oid, 'private', 'USAGE') AS can_use_private
       FROM pg_catalog.pg_roles
      WHERE rolname = ANY($1::text[])`,
    [principals],
  )).rows;
  assert.equal(privateSchemaUsage.length, principals.length);
  for (const principal of privateSchemaUsage) {
    assert.equal(principal.can_use_private, false, `${principal.rolname} must not access the private function schema`);
  }

  // The tenant/broker/application principals must have no direct table path
  // around the V6-V11 SECURITY DEFINER capability boundary.
  const payoutTables = [
    'public.payout_destinations',
    'public.payout_destination_transitions',
    'public.payout_instructions',
    'public.payout_instruction_transitions',
    'public.payout_approvals',
    'public.payout_outbox',
    'public.payout_escalations',
    'public.payout_recon_statements',
    'public.payout_recon_entries',
    'public.payout_recon_runs',
    'public.payout_recon_breaks',
    'public.payout_break_resolutions',
    'public.payout_batch_runs',
    'public.payout_execution_lane_config',
    'public.payout_batch_attempts',
    'public.payout_execution_lanes',
    'public.payout_execution_lane_events',
  ];
  const directPayoutTableAccess = (await pool!.query(
    `SELECT r.rolname, t.relation, p.privilege,
            pg_catalog.has_table_privilege(r.oid, t.relation, p.privilege) AS allowed
       FROM pg_catalog.pg_roles r
       CROSS JOIN unnest($1::text[]) AS t(relation)
       CROSS JOIN unnest(ARRAY[
         'SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text,
         'TRUNCATE'::text, 'REFERENCES'::text, 'TRIGGER'::text
       ]) AS p(privilege)
      WHERE r.rolname = ANY($2::text[])`,
    [payoutTables, principals],
  )).rows;
  assert.equal(directPayoutTableAccess.length, principals.length * payoutTables.length * 7);
  for (const access of directPayoutTableAccess) {
    assert.equal(access.allowed, false, `${access.rolname} must not have ${access.privilege} on ${access.relation}`);
  }
});


// Exercise the tenant-facing database principals as their actual session_user,
// not merely through catalog privilege predicates. A forged custom GUC must
// not create a path into the shared V6-V11 payout SECURITY DEFINER boundary.
test("real PostgreSQL tenant and broker sessions cannot forge GUC context into payout capabilities", { skip: !DATABASE_URL }, async () => {
  const tenantRoleA = (await pool!.query<{ role_name: string }>(
    "SELECT private_creds.provision_tenant_role($1::uuid,$2) AS role_name",
    [TENANT_A, PRODUCT],
  )).rows[0]!.role_name;
  const tenantRoleB = (await pool!.query<{ role_name: string }>(
    "SELECT private_creds.provision_tenant_role($1::uuid,$2) AS role_name",
    [TENANT_B, PRODUCT],
  )).rows[0]!.role_name;
  const principals = [tenantRoleA, tenantRoleB, "lottorito_app", "creds_owner"];

  const client = await pool!.connect();
  try {
    for (const principal of principals) {
      await client.query("BEGIN");
      try {
        // This is a superuser-only test-harness operation that emulates the
        // authenticated session identity; it is not an application capability.
        const quotedPrincipal = '"' + principal.replace(/"/g, '""') + '"';
        await client.query(`SET LOCAL SESSION AUTHORIZATION ${quotedPrincipal}`);
        await client.query(
          "SELECT set_config($1,$2,true), set_config($3,$4,true)",
          ["app.tenant_id", TENANT_B, "app.product_id", PRODUCT],
        );
        const identity = (await client.query(
          "SELECT session_user, current_user, current_setting('app.tenant_id') AS tenant_guc, current_setting('app.product_id') AS product_guc",
        )).rows[0];
        assert.equal(identity.session_user, principal);
        assert.equal(identity.current_user, principal);
        assert.equal(identity.tenant_guc, TENANT_B, "attacker-controlled GUC should be present for the negative probe");
        assert.equal(identity.product_guc, PRODUCT);

        const expectDenied = async (sql: string, label: string) => {
          await client.query("SAVEPOINT payout_boundary_probe");
          let caught: unknown;
          try {
            await client.query(sql);
          } catch (error) {
            caught = error;
          }
          if (!caught) {
            await client.query("ROLLBACK TO SAVEPOINT payout_boundary_probe");
            await client.query("RELEASE SAVEPOINT payout_boundary_probe");
            assert.fail(`${principal} unexpectedly crossed payout boundary: ${label}`);
          }
          assert.equal(
            (caught as { code?: string }).code,
            "42501",
            `${principal} should receive insufficient_privilege for ${label}`,
          );
          await client.query("ROLLBACK TO SAVEPOINT payout_boundary_probe");
          await client.query("RELEASE SAVEPOINT payout_boundary_probe");
        };

        await expectDenied("SET LOCAL ROLE ledger_executor", "SET ROLE ledger_executor");
        await expectDenied(
          "SELECT private.apply_payout_transition('00000000-0000-4000-8000-000000000001'::uuid,'fail','forged-guc-probe','{}'::jsonb)",
          "V6/V7 payout transition capability",
        );
        await expectDenied(
          "SELECT private.run_payout_reconciliation('00000000-0000-4000-8000-000000000002'::uuid,1)",
          "V8 reconciliation capability",
        );
        await expectDenied(
          "SELECT private.propose_break_resolution('00000000-0000-4000-8000-000000000003'::uuid,'fail','probe','{}'::jsonb,'probe',1)",
          "V9 break-resolution capability",
        );
        await expectDenied(
          "SELECT private.start_payout_batch('2026-12-24'::date,'daily_batch','forged-guc-probe')",
          "V10 legacy batch capability",
        );
        await expectDenied(
          "SELECT private.claim_payout_batch_v11('2026-12-24'::date,'daily_batch','forged-guc-probe')",
          "V11 lane claim capability",
        );
        await expectDenied(
          "SELECT * FROM public.payout_instructions LIMIT 1",
          "direct V6 payout table read",
        );
      } finally {
        await client.query("ROLLBACK").catch(() => undefined);
      }
    }
  } finally {
    client.release();
  }
});
