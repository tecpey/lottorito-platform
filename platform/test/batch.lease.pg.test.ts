import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { Pool, type PoolClient } from "pg";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (name: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", name), "utf8");
const DATABASE_URL = process.env.PAYOUT_TEST_DATABASE_URL;
const TENANT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PRODUCT = "affiliate_agent";
const KIND = "daily_batch";

let pool: Pool | undefined;

async function beginExecutor(client: PoolClient, applicationName: string): Promise<void> {
  await client.query("SELECT set_config('application_name',$1,false)", [applicationName]);
  await client.query("BEGIN");
  await client.query(
    "SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", TENANT, "app.product_id", PRODUCT],
  );
  await client.query("SET LOCAL ROLE ledger_executor");
}

async function start(client: PoolClient, runDate: string, worker: string): Promise<Record<string, unknown>> {
  const r = await client.query(
    "SELECT private.start_payout_batch($1::date,$2,$3) AS result",
    [runDate, KIND, worker],
  );
  return r.rows[0].result as Record<string, unknown>;
}

async function finish(client: PoolClient, batchId: string, attempt: number): Promise<void> {
  await client.query(
    "SELECT private.finish_payout_batch($1::uuid,'succeeded',$2::jsonb,$3::jsonb,$4::jsonb,$5::integer)",
    [batchId, JSON.stringify({ sweep: { ok: true } }), JSON.stringify({}), JSON.stringify([]), attempt],
  );
}

async function runExecutor<T>(worker: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  if (!pool) throw new Error("PostgreSQL test pool is not initialized");
  const client = await pool.connect();
  try {
    await beginExecutor(client, worker);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function waitUntilBlocked(applicationName: string): Promise<void> {
  if (!pool) throw new Error("PostgreSQL test pool is not initialized");
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    const r = await pool.query(
      "SELECT wait_event_type FROM pg_stat_activity WHERE application_name=$1 AND state='active'",
      [applicationName],
    );
    if (r.rows.some(row => row.wait_event_type === "Lock")) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error(`session ${applicationName} did not reach a PostgreSQL lock wait`);
}

async function backdate(batchId: string): Promise<void> {
  if (!pool) throw new Error("PostgreSQL test pool is not initialized");
  await pool.query(
    "UPDATE public.payout_batch_runs SET started_at=clock_timestamp()-interval '16 minutes' WHERE batch_id=$1",
    [batchId],
  );
}

async function readBatch(batchId: string): Promise<{ status: string; attempt: number }> {
  if (!pool) throw new Error("PostgreSQL test pool is not initialized");
  const r = await pool.query(
    "SELECT status, attempt FROM public.payout_batch_runs WHERE batch_id=$1",
    [batchId],
  );
  return r.rows[0];
}

before(async () => {
  if (!DATABASE_URL) return;
  pool = new Pool({ connectionString: DATABASE_URL, max: 8 });
  const admin = await pool.connect();
  try {
    await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
    for (const migration of [
      "V1__tenant_rls_baseline.sql",
      "V2__ledger_baseline.sql",
      "V4__tenant_credential_broker.sql",
      "V5__withdrawal_sufficiency_gate.sql",
      "V6__payout_domain_baseline.sql",
      "V7__payout_events_and_sweeper.sql",
      "V8__payout_reconciliation.sql",
      "V9__payout_break_resolution.sql",
      "V10__payout_batch_runs.sql",
      "V13__recon_control_information.sql",
      "V14__batch_lease_takeover.sql",
<<<<<<< HEAD
      "V20__payout_batch_atomic_fencing.sql",
=======
      "V17__payout_batch_atomic_fencing.sql",
      "V21__preserve_payout_recon_audit_link.sql",
>>>>>>> pr157
    ]) {
      await admin.query(MIG(migration));
    }
  } finally {
    admin.release();
  }
});

after(async () => {
  await pool?.end();
});

test("PG1. two concurrent expired takeovers admit exactly one rescuer", { skip: !DATABASE_URL }, async () => {
  const initial = await runExecutor("v14-initial-claim", client => start(client, "2099-01-01", "initial"));
  const batchId = String(initial.batchId);
  assert.equal(initial.attempt, 1);
  await backdate(batchId);

  if (!pool) throw new Error("PostgreSQL test pool is not initialized");
  const a = await pool.connect();
  const b = await pool.connect();
  try {
    const [left, right] = await Promise.all([
      runExecutorWithClient(a, "v14-rescuer-a", client => start(client, "2099-01-01", "rescuer-a")),
      runExecutorWithClient(b, "v14-rescuer-b", client => start(client, "2099-01-01", "rescuer-b")),
    ]);
    const results = [left, right];
    assert.equal(results.filter(x => x.takenOver === true && x.existing === false).length, 1);
    assert.equal(results.filter(x => x.existing === true).length, 1);
    assert.deepEqual(results.map(x => Number(x.attempt)), [2, 2]);
    assert.deepEqual(await readBatch(batchId), { status: "running", attempt: 2 });
  } finally {
    a.release();
    b.release();
  }
});

async function runExecutorWithClient<T>(
  client: PoolClient,
  applicationName: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  try {
    await beginExecutor(client, applicationName);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  }
}

test("PG2. stale finisher waits for takeover and is rejected against the new epoch", { skip: !DATABASE_URL }, async () => {
  const initial = await runExecutor("v14-stale-initial", client => start(client, "2099-01-02", "initial"));
  const batchId = String(initial.batchId);
  await backdate(batchId);

  if (!pool) throw new Error("PostgreSQL test pool is not initialized");
  const takeoverClient = await pool.connect();
  const finisherClient = await pool.connect();
  try {
    await beginExecutor(takeoverClient, "v14-takeover-holder");
    const takeover = await start(takeoverClient, "2099-01-02", "rescuer");
    assert.equal(takeover.takenOver, true);
    assert.equal(takeover.attempt, 2);

    await beginExecutor(finisherClient, "v14-stale-finisher");
    const staleFinish = finish(finisherClient, batchId, 1);
    await waitUntilBlocked("v14-stale-finisher");
    await takeoverClient.query("COMMIT");

    await assert.rejects(staleFinish, /stale finish/i);
    await finisherClient.query("ROLLBACK").catch(() => undefined);
    assert.deepEqual(await readBatch(batchId), { status: "running", attempt: 2 });

    await runExecutor("v14-current-finisher", client => finish(client, batchId, 2));
    assert.deepEqual(await readBatch(batchId), { status: "succeeded", attempt: 2 });
  } finally {
    await takeoverClient.query("ROLLBACK").catch(() => undefined);
    await finisherClient.query("ROLLBACK").catch(() => undefined);
    takeoverClient.release();
    finisherClient.release();
  }
});

test("PG3. a takeover waiting behind a current finisher cannot reopen a terminal batch", { skip: !DATABASE_URL }, async () => {
  const initial = await runExecutor("v14-terminal-initial", client => start(client, "2099-01-03", "initial"));
  const batchId = String(initial.batchId);
  await backdate(batchId);

  if (!pool) throw new Error("PostgreSQL test pool is not initialized");
  const finisherClient = await pool.connect();
  const takeoverClient = await pool.connect();
  try {
    await beginExecutor(finisherClient, "v14-current-finisher-holder");
    await finish(finisherClient, batchId, 1);

    await beginExecutor(takeoverClient, "v14-late-takeover");
    const lateTakeover = start(takeoverClient, "2099-01-03", "late-rescuer");
    await waitUntilBlocked("v14-late-takeover");

    await finisherClient.query("COMMIT");
    const result = await lateTakeover;
    assert.equal(result.status, "succeeded");
    assert.equal(result.existing, true);
    assert.equal(result.attempt, 1);
    await takeoverClient.query("COMMIT");
    assert.deepEqual(await readBatch(batchId), { status: "succeeded", attempt: 1 });
  } finally {
    await finisherClient.query("ROLLBACK").catch(() => undefined);
    await takeoverClient.query("ROLLBACK").catch(() => undefined);
    finisherClient.release();
    takeoverClient.release();
  }
});

test("PG4. V18 preserves pre-recorded reconciliation audit metadata over conflicting final payload", { skip: !DATABASE_URL }, async () => {
  const initial = await runExecutor("v18-audit-start", client => start(client, "2099-01-04", "v18-worker"));
  const batchId = String(initial.batchId);
  const attempt = Number(initial.attempt);
  const auditRunId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const conflictingRunId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  await runExecutor("v18-audit-record", async client => {
    await client.query(
      "SELECT private.record_payout_recon_run($1::uuid,$2::uuid,7,10,8,1,1)",
      [batchId, auditRunId],
    );
  });

  await runExecutor("v18-audit-finish", async client => {
    await client.query(
      "SELECT private.finish_payout_batch($1::uuid,'succeeded',$2::jsonb,$3::jsonb,$4::jsonb,$5::integer)",
      [batchId, JSON.stringify({
        recon_run_id: conflictingRunId,
        recon: { stage: "recon", ok: true },
        sweep: { stage: "sweep", ok: true },
      }), JSON.stringify({
        recon_scoped: 10, recon_matched: 8, recon_pending: 1, recon_breaks: 1,
      }), JSON.stringify([]), attempt],
    );
  });

  if (!pool) throw new Error("PostgreSQL test pool is not initialized");
  const persisted = await pool.query(
    "SELECT status, stages, counters FROM public.payout_batch_runs WHERE tenant_id=$1 AND product_id=$2 AND batch_id=$3",
    [TENANT, PRODUCT, batchId],
  );
  assert.equal(persisted.rowCount, 1);
  assert.equal(persisted.rows[0].status, "succeeded");
  const stages = persisted.rows[0].stages as Record<string, unknown>;
  const counters = persisted.rows[0].counters as Record<string, number>;
  assert.equal(stages.recon_run_id, auditRunId);
  assert.equal(stages.recon_rule_version, 7);
  assert.equal(stages.recon_scoped, 10);
  assert.equal(stages.recon_matched, 8);
  assert.equal(stages.recon_pending, 1);
  assert.equal(stages.recon_breaks_new, 1);
  assert.equal((stages.recon as { ok?: boolean }).ok, true);
  assert.equal((stages.sweep as { ok?: boolean }).ok, true);
  assert.equal(counters.recon_pending, 1);
});
