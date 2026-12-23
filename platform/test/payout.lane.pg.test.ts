import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { Pool, type PoolClient } from "pg";
import { PayoutService, type QueryClient } from "../src/payout/service.js";
import { PayoutBatchV11Service } from "../src/payout/batch-v11.js";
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
const PRODUCT = "affiliate_agent";
const KIND = "daily_batch";
const LEGACY_BATCH = "10000000-0000-4000-8000-000000000003";
const RECON_RUN = "20000000-0000-4000-8000-000000000001";
const PRE_V11 = [
  "V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
  "V4__tenant_credential_broker.sql", "V5__withdrawal_sufficiency_gate.sql",
  "V6__payout_domain_baseline.sql", "V7__payout_events_and_sweeper.sql",
  "V8__payout_reconciliation.sql", "V9__payout_break_resolution.sql",
  "V10__payout_batch_runs.sql",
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
    for (const migration of PRE_V11) await admin.query(MIG(migration));
    await admin.query(
      "INSERT INTO public.payout_batch_runs (tenant_id,product_id,batch_id,run_date,kind,status,started_by) VALUES ($1,$2,$3::uuid,'2026-12-22',$4,'running','legacy-worker')",
      [TENANT_A, PRODUCT, LEGACY_BATCH, KIND],
    );
    await admin.query(MIG("V11__payout_execution_lanes.sql"));
    await admin.query(
      "INSERT INTO public.payout_execution_lane_config (tenant_id,product_id,kind,lease_duration_ms,heartbeat_interval_ms) VALUES ($1,$2,$3,60000,10000),($4,$2,$3,60000,10000),($5,$2,$3,60000,10000),($6,$2,$3,60000,10000)",
      [TENANT_A, PRODUCT, KIND, TENANT_B, TENANT_C, TENANT_D],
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
  assert.notEqual(next.attemptId, recovered.attemptId);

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
  const current = {
    batchId: String(next.batchId),
    attemptId: String(next.attemptId),
    workerId: "same-worker",
    fencingToken: String(next.fencingToken),
  };
  await withExecutor(TENANT_A, client => assertFence(client, current));
  await withExecutor(TENANT_A, client => runRecon(client, current, RECON_RUN));
  await withExecutor(TENANT_A, client => finish(client, current, "succeeded", RECON_RUN));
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
