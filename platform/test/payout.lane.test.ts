import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TENANT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PRODUCT = "affiliate_agent";
const KIND = "daily_batch";
const PRE_V11 = [
  "V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
  "V4__tenant_credential_broker.sql", "V5__withdrawal_sufficiency_gate.sql",
  "V6__payout_domain_baseline.sql", "V7__payout_events_and_sweeper.sql",
  "V8__payout_reconciliation.sql", "V9__payout_break_resolution.sql",
  "V10__payout_batch_runs.sql",
];

async function makeDb(includeV11 = true): Promise<PGlite> {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  for (const f of PRE_V11) await db.exec(MIG(f));
  if (includeV11) await db.exec(MIG("V11__payout_execution_lanes.sql"));
  return db;
}

type Tx = Parameters<Parameters<PGlite["transaction"]>[0]>[0];

async function asExecutor<T>(db: PGlite, tenantId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx: Tx) => {
    await tx.query(
      "SELECT set_config($1,$2,true), set_config($3,$4,true)",
      ["app.tenant_id", tenantId, "app.product_id", PRODUCT],
    );
    await tx.query("SET LOCAL ROLE ledger_executor");
    return fn(tx);
  });
}

async function configure(db: PGlite, tenantId: string): Promise<void> {
  await db.query(
    "INSERT INTO public.payout_execution_lane_config (tenant_id,product_id,kind,lease_duration_ms,heartbeat_interval_ms) VALUES ($1,$2,$3,60000,10000)",
    [tenantId, PRODUCT, KIND],
  );
}

async function claim(tx: Tx, date: string, worker: string): Promise<Record<string, unknown>> {
  const r = await tx.query<{ result: Record<string, unknown> }>(
    "SELECT private.claim_payout_batch_v11($1::date,$2,$3) AS result",
    [date, KIND, worker],
  );
  return r.rows[0]!.result;
}

async function heartbeat(tx: Tx, cap: { batchId: string; attemptId: string; workerId: string; fencingToken: string }): Promise<Record<string, unknown>> {
  const r = await tx.query<{ result: Record<string, unknown> }>(
    "SELECT private.heartbeat_payout_batch_v11($1,$2::uuid,$3::uuid,$4,$5::bigint) AS result",
    [KIND, cap.batchId, cap.attemptId, cap.workerId, cap.fencingToken],
  );
  return r.rows[0]!.result;
}

async function assertFence(tx: Tx, cap: { batchId: string; attemptId: string; workerId: string; fencingToken: string }): Promise<void> {
  await tx.query(
    "SELECT private.assert_payout_batch_fence_v11($1,$2::uuid,$3::uuid,$4,$5::bigint)",
    [KIND, cap.batchId, cap.attemptId, cap.workerId, cap.fencingToken],
  );
}

async function runRecon(
  tx: Tx,
  cap: { batchId: string; attemptId: string; workerId: string; fencingToken: string },
  runId: string,
): Promise<void> {
  await tx.query(
    "SELECT private.run_payout_reconciliation_v11($1::uuid,1,$2,$3::uuid,$4::uuid,$5,$6::bigint)",
    [runId, KIND, cap.batchId, cap.attemptId, cap.workerId, cap.fencingToken],
  );
}

async function finish(
  tx: Tx,
  cap: { batchId: string; attemptId: string; workerId: string; fencingToken: string },
  status: "succeeded" | "failed",
  reconRunId: string | null = null,
): Promise<void> {
  const stages = status === "succeeded" && reconRunId
    ? { recon: { ok: true, detail: { runId: reconRunId } } }
    : { recon: { ok: false, detail: { error: "test failure" } } };
  await tx.query(
    "SELECT private.finish_payout_batch_v11($1,$2::uuid,$3::uuid,$4,$5::bigint,$6,$7::jsonb,$8::jsonb,$9::jsonb,$10::uuid)",
    [KIND, cap.batchId, cap.attemptId, cap.workerId, cap.fencingToken, status,
      JSON.stringify(stages), JSON.stringify({}), JSON.stringify([]), reconRunId],
  );
}

test("V11 revokes legacy V10 batch entry points from the executor", async () => {
  const db = await makeDb();
  const result = await db.query<{
    legacy_start: boolean;
    legacy_finish: boolean;
    legacy_recon_link: boolean;
    v11_claim: boolean;
    v11_finish: boolean;
  }>(`SELECT
      has_function_privilege('ledger_executor', 'private.start_payout_batch(date,text,text)', 'EXECUTE') AS legacy_start,
      has_function_privilege('ledger_executor', 'private.finish_payout_batch(uuid,text,jsonb,jsonb,jsonb)', 'EXECUTE') AS legacy_finish,
      has_function_privilege('ledger_executor', 'private.record_payout_recon_run(uuid,uuid,integer,integer,integer,integer,integer)', 'EXECUTE') AS legacy_recon_link,
      has_function_privilege('ledger_executor', 'private.claim_payout_batch_v11(date,text,text)', 'EXECUTE') AS v11_claim,
      has_function_privilege('ledger_executor', 'private.finish_payout_batch_v11(text,uuid,uuid,text,bigint,text,jsonb,jsonb,jsonb,uuid)', 'EXECUTE') AS v11_finish`);
  assert.equal(result.rows[0]!.legacy_start, false);
  assert.equal(result.rows[0]!.legacy_finish, false);
  assert.equal(result.rows[0]!.legacy_recon_link, false);
  assert.equal(result.rows[0]!.v11_claim, true);
  assert.equal(result.rows[0]!.v11_finish, true);
  await db.close();
});

test("V11 claim fails closed without an explicit lease configuration", async () => {
  const db = await makeDb();
  await assert.rejects(
    asExecutor(db, TENANT_A, tx => claim(tx, "2026-12-23", "worker-a")),
    /PAYOUT_LANE_CONFIG_MISSING/,
  );
  const lanes = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM public.payout_execution_lanes WHERE tenant_id=$1 AND product_id=$2 AND kind=$3",
    [TENANT_A, PRODUCT, KIND],
  );
  assert.equal(lanes.rows[0]!.n, 0, "missing configuration must not create a partially claimed lane");
  await db.close();
});

test("V11 migration rejects multiple unresolved V10 batches per lane", async () => {
  const db = await makeDb(false);
  await db.query(
    "INSERT INTO public.payout_batch_runs (tenant_id,product_id,batch_id,run_date,kind,status,started_by) VALUES ($1,$2,'10000000-0000-4000-8000-000000000001','2026-12-20',$3,'running','legacy-a'),($1,$2,'10000000-0000-4000-8000-000000000002','2026-12-21',$3,'failed','legacy-b')",
    [TENANT_A, PRODUCT, KIND],
  );
  await assert.rejects(db.exec(MIG("V11__payout_execution_lanes.sql")), /multiple unresolved payout batches exist/);
  await db.exec("ROLLBACK").catch(() => undefined);
  const tables = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public' AND table_name='payout_execution_lanes'",
  );
  assert.equal(tables.rows[0]!.n, 0, "failed migration must roll back V11 DDL");
  await db.close();
});

test("V11 backfills a drained V10 running batch and recovers the same logical batch", async () => {
  const db = await makeDb(false);
  const legacyBatchId = "10000000-0000-4000-8000-000000000003";
  await db.query(
    "INSERT INTO public.payout_batch_runs (tenant_id,product_id,batch_id,run_date,kind,status,started_by) VALUES ($1,$2,$3::uuid,'2026-12-22',$4,'running','legacy-worker')",
    [TENANT_A, PRODUCT, legacyBatchId, KIND],
  );
  await db.exec(MIG("V11__payout_execution_lanes.sql"));
  await configure(db, TENANT_A);
  const result = await asExecutor(db, TENANT_A, tx => claim(tx, "2026-12-22", "worker-a"));
  assert.equal(result.status, "claimed");
  assert.equal(result.batchId, legacyBatchId);
  assert.equal(result.runDate, "2026-12-22");
  assert.equal(result.existing, true);
  assert.equal(result.recovered, true);
  assert.equal(result.fencingToken, '1');
  assert.equal(result.attemptNo, 2);
  const attempts = await db.query<{ status: string; fencing_token: string }>(
    "SELECT status,fencing_token::text FROM public.payout_batch_attempts WHERE tenant_id=$1 AND product_id=$2 AND batch_id=$3::uuid ORDER BY attempt_no",
    [TENANT_A, PRODUCT, legacyBatchId],
  );
  assert.deepEqual(attempts.rows.map(x => x.status), ["lease_expired", "running"]);
  assert.deepEqual(attempts.rows.map(x => x.fencing_token), ["0", "1"]);
  await db.close();
});

test("V11 fences stale attempts, serializes dates, and blocks after failure", async () => {
  const db = await makeDb();
  await configure(db, TENANT_A);
  const first = await asExecutor(db, TENANT_A, tx => claim(tx, "2026-12-23", "same-worker"));
  assert.equal(first.status, "claimed");
  assert.equal(first.runDate, "2026-12-23");
  assert.equal(first.fencingToken, '1');

  const busy = await asExecutor(db, TENANT_A, tx => claim(tx, "2026-12-24", "worker-b"));
  assert.equal(busy.status, "busy");
  assert.equal(busy.batchId, first.batchId);
  assert.equal(busy.runDate, "2026-12-23", "busy response identifies the active logical batch date, not the requested next date");

  const firstCap = {
    batchId: String(first.batchId), attemptId: String(first.attemptId),
    workerId: "same-worker", fencingToken: String(first.fencingToken),
  };
  await asExecutor(db, TENANT_A, async tx => {
    const hb = await heartbeat(tx, firstCap);
    assert.equal(hb.status, 'running');
    assert.equal(hb.fencingToken, '1');
    await assertFence(tx, firstCap);
  });
  await assert.rejects(
    db.query('UPDATE public.payout_execution_lane_config SET lease_duration_ms=120000 WHERE tenant_id=$1 AND product_id=$2 AND kind=$3', [TENANT_A, PRODUCT, KIND]),
    /cannot change while the lane is unresolved/,
  );

  await db.query(
    "UPDATE public.payout_execution_lanes SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE tenant_id=$1 AND product_id=$2 AND kind=$3",
    [TENANT_A, PRODUCT, KIND],
  );
  const recovered = await asExecutor(db, TENANT_A, tx => claim(tx, "2026-12-24", "same-worker"));
  assert.equal(recovered.status, "claimed");
  assert.equal(recovered.batchId, first.batchId);
  assert.equal(recovered.runDate, "2026-12-23", "recovery must expose the original logical batch date");
  assert.notEqual(recovered.attemptId, first.attemptId);
  assert.equal(recovered.fencingToken, '2');

  await assert.rejects(
    asExecutor(db, TENANT_A, tx => assertFence(tx, firstCap)),
    /PAYOUT_LEASE_LOST/,
  );
  await assert.rejects(
    asExecutor(db, TENANT_A, tx => heartbeat(tx, firstCap)),
    /PAYOUT_LEASE_LOST/,
  );
  const staleReconRunId = "20000000-0000-4000-8000-000000000002";
  await assert.rejects(
    asExecutor(db, TENANT_A, tx => runRecon(tx, firstCap, staleReconRunId)),
    /PAYOUT_LEASE_LOST/,
  );
  await assert.rejects(
    asExecutor(db, TENANT_A, tx => finish(tx, firstCap, "failed")),
    /PAYOUT_LEASE_LOST/,
  );

  const reconRunId = "20000000-0000-4000-8000-000000000001";
  const recoveredCap = {
    batchId: String(recovered.batchId), attemptId: String(recovered.attemptId),
    workerId: "same-worker", fencingToken: String(recovered.fencingToken),
  };
  await asExecutor(db, TENANT_A, tx => runRecon(tx, recoveredCap, reconRunId));
  await asExecutor(db, TENANT_A, tx => finish(tx, recoveredCap, "succeeded", reconRunId));

  const linked = await db.query<{ recon_run_id: string; status: string }>(
    "SELECT recon_run_id::text,status FROM public.payout_batch_attempts WHERE tenant_id=$1 AND product_id=$2 AND attempt_id=$3::uuid",
    [TENANT_A, PRODUCT, recovered.attemptId],
  );
  assert.equal(linked.rows[0]!.recon_run_id, reconRunId);
  assert.equal(linked.rows[0]!.status, "succeeded");

  const next = await asExecutor(db, TENANT_A, tx => claim(tx, "2026-12-24", "worker-c"));
  assert.equal(next.status, "claimed");
  await asExecutor(db, TENANT_A, tx => finish(tx, {
    batchId: String(next.batchId), attemptId: String(next.attemptId),
    workerId: "worker-c", fencingToken: String(next.fencingToken),
  }, "failed"));
  const blocked = await asExecutor(db, TENANT_A, tx => claim(tx, "2026-12-25", "worker-d"));
  assert.equal(blocked.status, "blocked");
  assert.equal(blocked.batchId, next.batchId);
  assert.equal(blocked.runDate, "2026-12-24");
  await db.close();
});

test("V11 returns bigint fencing tokens as exact decimal strings", async () => {
  const db = await makeDb();
  await configure(db, TENANT_A);
  await db.query(
    "UPDATE public.payout_execution_lanes SET fencing_token=$1::bigint WHERE tenant_id=$2 AND product_id=$3 AND kind=$4",
    ["9007199254740993", TENANT_A, PRODUCT, KIND],
  );
  const claimed = await asExecutor(db, TENANT_A, tx => claim(tx, "2026-12-23", "worker-large-token"));
  assert.equal(claimed.fencingToken, "9007199254740994");
  const cap = {
    batchId: String(claimed.batchId), attemptId: String(claimed.attemptId),
    workerId: "worker-large-token", fencingToken: String(claimed.fencingToken),
  };
  const hb = await asExecutor(db, TENANT_A, tx => heartbeat(tx, cap));
  assert.equal(hb.fencingToken, "9007199254740994");
  await asExecutor(db, TENANT_A, tx => finish(tx, cap, "failed"));
  await db.close();
});

test("V11 lane identity is isolated by tenant", async () => {
  const db = await makeDb();
  await configure(db, TENANT_A);
  await configure(db, TENANT_B);
  const a = await asExecutor(db, TENANT_A, tx => claim(tx, "2026-12-23", "worker-a"));
  const b = await asExecutor(db, TENANT_B, tx => claim(tx, "2026-12-23", "worker-b"));
  assert.equal(a.status, "claimed");
  assert.equal(b.status, "claimed");
  assert.notEqual(a.batchId, b.batchId);
  assert.notEqual(a.attemptId, b.attemptId);
  await db.close();
});
