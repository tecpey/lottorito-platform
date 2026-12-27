/**
 * Real PostgreSQL multi-session proof for LOT-PAYOUT-001-BATCH-V11.
 * This test is skipped unless DATABASE_URL is explicitly supplied.
 * PGlite tests remain useful, but do not replace this lock/race test.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { Pool, type PoolClient } from "pg";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.DATABASE_URL;
const ENABLED = Boolean(DATABASE_URL);
const TENANT = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PRODUCT = "affiliate_agent";
const MIGRATIONS = [
  "V1__tenant_rls_baseline.sql",
  "V2__ledger_baseline.sql",
  "V4__tenant_credential_broker.sql",
  "V5__withdrawal_sufficiency_gate.sql",
  "V6__payout_domain_baseline.sql",
  "V7__payout_events_and_sweeper.sql",
  "V8__payout_reconciliation.sql",
  "V9__payout_break_resolution.sql",
  "V10__payout_batch_runs.sql",
  "V11__payout_batch_execution_lanes.sql",
];

let pool: Pool | undefined;

before(async () => {
  if (!DATABASE_URL) return;
  pool = new Pool({ connectionString: DATABASE_URL, max: 8 });
  await pool.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  for (const migration of MIGRATIONS) {
    const sql = readFileSync(join(HERE, "..", "..", "db", "migrations", migration), "utf8");
    await pool.query(sql);
  }
  const version = await pool.query<{ server_version: string }>("SHOW server_version");
  const isolation = await pool.query<{ transaction_isolation: string }>(
    "SHOW transaction_isolation",
  );
  console.log("LOT-PAYOUT-001-BATCH-V11 PostgreSQL evidence:", {
    server_version: version.rows[0]?.server_version,
    default_transaction_isolation: isolation.rows[0]?.transaction_isolation,
    migrations: MIGRATIONS,
  });
});

after(async () => {
  await pool?.end();
});

async function beginWorker(client: PoolClient): Promise<void> {
  await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
  await client.query(
    "SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", TENANT, "app.product_id", PRODUCT],
  );
  await client.query("SET LOCAL ROLE ledger_executor");
}

async function workerTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  if (!pool) throw new Error("DATABASE_URL is required for PostgreSQL integration tests");
  const client = await pool.connect();
  try {
    await beginWorker(client);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* retain original failure */ }
    throw error;
  } finally {
    client.release();
  }
}

async function claim(date: string, workerId: string): Promise<Record<string, unknown>> {
  return workerTransaction(async (client) => {
    const result = await client.query<{ claim_payout_batch: Record<string, unknown> }>(
      "SELECT private.claim_payout_batch($1::date,'daily_batch',$2,60000) AS claim_payout_batch",
      [date, workerId],
    );
    return result.rows[0]!.claim_payout_batch;
  });
}

async function waitForLock(pid: number): Promise<boolean> {
  if (!pool) return false;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const result = await pool.query<{ wait_event_type: string | null }>(
      "SELECT wait_event_type FROM pg_stat_activity WHERE pid = $1",
      [pid],
    );
    if (result.rows[0]?.wait_event_type === "Lock") return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return false;
}

test("V11 serializes independent PostgreSQL sessions and rejects a stale fencing token", {
  skip: !ENABLED,
}, async () => {
  assert.ok(pool, "PostgreSQL pool should be initialized by the before hook");
  const clientA = await pool.connect();
  const clientB = await pool.connect();
  try {
    await beginWorker(clientA);
    const first = await clientA.query<{ claim_payout_batch: Record<string, unknown> }>(
      "SELECT private.claim_payout_batch('2026-12-30'::date,'daily_batch','pg-worker-A',60000) AS claim_payout_batch",
    );
    const leaseA = first.rows[0]!.claim_payout_batch;
    assert.equal(leaseA.state, "claimed");
    assert.equal(leaseA.fencingToken, "1");

    await beginWorker(clientB);
    const pid = (await clientB.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
    const competingClaim = clientB.query<{ claim_payout_batch: Record<string, unknown> }>(
      "SELECT private.claim_payout_batch('2026-12-31'::date,'daily_batch','pg-worker-B',60000) AS claim_payout_batch",
    );
    assert.equal(await waitForLock(pid), true, "second session must wait on the Lane row");
    await clientA.query("COMMIT");
    const competing = (await competingClaim).rows[0]!.claim_payout_batch;
    assert.equal(competing.state, "blocked");
    assert.equal(competing.reason, "prior_batch_unresolved");
    await clientB.query("COMMIT");
    const sameDateBusy = await claim("2026-12-30", "pg-worker-C");
    assert.equal(sameDateBusy.state, "busy");

    await pool.query(
      "UPDATE public.payout_execution_lanes SET lease_expires_at = clock_timestamp() - interval '1 second' WHERE tenant_id = $1 AND product_id = $2 AND kind = 'daily_batch'",
      [TENANT, PRODUCT],
    );
    const recovered = await claim("2026-12-30", "pg-worker-B");
    assert.equal(recovered.state, "claimed");
    assert.equal(recovered.attemptNo, 2);
    assert.equal(recovered.fencingToken, "2");
    assert.notEqual(recovered.attemptId, leaseA.attemptId);

    await assert.rejects(workerTransaction(async (client) => {
      await client.query(
        "SELECT private.assert_payout_batch_lease($1::uuid,$2::uuid,$3,$4::bigint)",
        [leaseA.batchId, leaseA.attemptId, "pg-worker-A", leaseA.fencingToken],
      );
    }), (error: unknown) => {
      const pgError = error as { code?: string; message?: string };
      return pgError.code === "55000" && pgError.message === "LOT_BATCH_LEASE_LOST";
    });

    await workerTransaction(async (client) => {
      await client.query(
        `SELECT private.finish_payout_batch_v11(
          $1::uuid,$2::uuid,$3,$4::bigint,'succeeded',
          '{}'::jsonb,'{}'::jsonb,'[]'::jsonb,
          NULL,NULL,NULL,NULL,NULL,NULL
        )`,
        [recovered.batchId, recovered.attemptId, "pg-worker-B", recovered.fencingToken],
      );
    });
    const next = await claim("2026-12-31", "pg-worker-C");
    assert.equal(next.state, "claimed", "successful finish must release the execution lane");
  } finally {
    try { await clientA.query("ROLLBACK"); } catch { /* already committed */ }
    try { await clientB.query("ROLLBACK"); } catch { /* already committed */ }
    clientA.release();
    clientB.release();
  }
});
