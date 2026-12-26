/**
 * Batch lease-takeover suite — stage-6 fixes SB-1/SB-2 (LDR-098), section
 * 8.1 of the governance directive: concurrent-run control, crash recovery,
 * lease/fencing, honest status reporting.
 * Runs on the REAL V6/V7/V10/V14 schema via PGlite.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runWithTenant, type TenantContext } from "../src/tenants/context.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROD = "affiliate_agent";

async function makeDb() {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  for (const m of ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
    "V4__tenant_credential_broker.sql", "V5__withdrawal_sufficiency_gate.sql",
    "V6__payout_domain_baseline.sql", "V7__payout_events_and_sweeper.sql",
    "V8__payout_reconciliation.sql", "V13__recon_control_information.sql",
<<<<<<< HEAD
    "V10__payout_batch_runs.sql", "V14__batch_lease_takeover.sql", "V20__payout_batch_atomic_fencing.sql"]) await db.exec(MIG(m));
=======
    "V10__payout_batch_runs.sql", "V14__batch_lease_takeover.sql", "V17__payout_batch_atomic_fencing.sql", "V21__preserve_payout_recon_audit_link.sql"]) await db.exec(MIG(m));
>>>>>>> pr157
  return db;
}

type Tx = Parameters<Parameters<PGlite["transaction"]>[0]>[0];

async function raw(db: PGlite, sql: string, params: unknown[] = []):
  Promise<Array<Record<string, unknown>>> {
  let out: Array<Record<string, unknown>> = [];
  await db.transaction(async (tx: Tx) => {
    await tx.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
      ["app.tenant_id", TENANT_A, "app.product_id", PROD]);
    await tx.query("SET LOCAL ROLE ledger_executor");
    const r = await tx.query(sql, params);
    out = r.rows as Array<Record<string, unknown>>;
  });
  return out;
}


/** Test-only superuser path (PGlite default role) — used ONLY to simulate
 *  crashed/backdated batch rows; production code never touches this. */
async function rawSuper(db: PGlite, sql: string, params: unknown[] = []):
  Promise<Array<Record<string, unknown>>> {
  let out: Array<Record<string, unknown>> = [];
  await db.transaction(async (tx: Tx) => {
    const r = await tx.query(sql, params);
    out = r.rows as Array<Record<string, unknown>>;
  });
  return out;
}

test("L1. idempotent re-run after terminal status: existing=true, same batchId", async () => {
  const db = await makeDb();
  const a = await raw(db, "SELECT private.start_payout_batch($1,'daily_batch','op1') AS j", ["2026-12-24"]);
  const first = (a[0] ?? {})!.j as { batchId: string; existing: boolean; attempt: number };
  assert.equal(first.existing, false);
  assert.equal(first.attempt, 1);
  await raw(db, "SELECT private.finish_payout_batch($1,'succeeded','{}','{}','[]',$2)", [first.batchId, first.attempt]);
  const b = await raw(db, "SELECT private.start_payout_batch($1,'daily_batch','op2') AS j", ["2026-12-24"]);
  const second = (b[0] ?? {})!.j as { batchId: string; existing: boolean; status: string };
  assert.equal(second.existing, true);
  assert.equal(second.batchId, first.batchId);
  assert.equal(second.status, "succeeded");
  await db.close();
});

test("L2. a FRESH running batch is never taken over (existing=true, no reset)", async () => {
  const db = await makeDb();
  const a = await raw(db, "SELECT private.start_payout_batch($1,'daily_batch','op1') AS j", ["2026-12-26"]);
  const first = (a[0] ?? {})!.j as { batchId: string; existing: boolean };
  const b = await raw(db, "SELECT private.start_payout_batch($1,'daily_batch','op2') AS j", ["2026-12-26"]);
  const second = (b[0] ?? {})!.j as { batchId: string; existing: boolean; status: string; takenOver?: boolean };
  assert.equal(second.existing, true);
  assert.equal(second.batchId, first.batchId);
  assert.equal(second.status, "running");
  assert.equal(second.takenOver, undefined);
  await db.close();
});

test("L3. SB-2: an EXPIRED lease (crashed process) is taken over — same row, new attempt", async () => {
  const db = await makeDb();
  const a = await raw(db, "SELECT private.start_payout_batch($1,'daily_batch','zombie') AS j", ["2026-12-27"]);
  const first = (a[0] ?? {})!.j as { batchId: string };
  // simulate a crash: backdate started_at beyond the 15-minute lease window
  await rawSuper(db, "UPDATE public.payout_batch_runs SET started_at = clock_timestamp() - interval '16 minutes' WHERE batch_id = $1",
    [first.batchId]);
  const b = await raw(db, "SELECT private.start_payout_batch($1,'daily_batch','rescuer') AS j", ["2026-12-27"]);
  const t = (b[0] ?? {})!.j as { batchId: string; existing: boolean; status: string; takenOver: boolean };
  assert.equal(t.takenOver, true);
  assert.equal(t.existing, false);
  assert.equal(t.batchId, first.batchId); // same row taken over, not duplicated
  const n = await raw(db, "SELECT count(*)::int AS n FROM public.payout_batch_runs");
  assert.equal((n[0] ?? {}).n, 1); // exactly one row for the (date, kind)
  const row = await raw(db, "SELECT started_by, started_at, counters, stages FROM public.payout_batch_runs WHERE batch_id = $1", [first.batchId]);
  const r0 = row[0] ?? {};
  // started_by is audit-immutable (guard); the rescuer is recorded in the
  // takeover stage and the attempt epoch moved forward
  assert.equal(r0.started_by, "zombie");
  // takeover recorded for auditability
  const stages = (typeof r0.stages === "string" ? JSON.parse(String(r0.stages))
    : r0.stages ?? {}) as Record<string, { detail?: Record<string, unknown> }>;
  assert.equal(stages.takeover?.detail?.reason, "lease_expired");
  assert.equal(stages.takeover?.detail?.taken_over_by, "rescuer");
  // epoch advanced for fencing
  const att = await raw(db, "SELECT attempt FROM public.payout_batch_runs WHERE batch_id = $1", [first.batchId]);
  assert.equal((att[0] ?? {}).attempt, 2);
  await db.close();
});

test("L4. SB-2 fencing: a zombie finish AFTER the takeover loses cleanly", async () => {
  const db = await makeDb();
  const a = await raw(db, "SELECT private.start_payout_batch($1,'daily_batch','zombie') AS j", ["2026-12-28"]);
  const first = (a[0] ?? {})!.j as { batchId: string };
  await rawSuper(db, "UPDATE public.payout_batch_runs SET started_at = clock_timestamp() - interval '16 minutes' WHERE batch_id = $1",
    [first.batchId]);
  const b = await raw(db, "SELECT private.start_payout_batch($1,'daily_batch','rescuer') AS j", ["2026-12-28"]);
  const t = (b[0] ?? {})!.j as { takenOver: boolean };
  assert.equal(t.takenOver, true);
  // the zombie process tries to finish the batch with its STALE attempt token
  await assert.rejects(() => raw(db, "SELECT private.finish_payout_batch($1,'succeeded','{}','{}','[]', 1)", [first.batchId]),
    /stale finish/);
  // the rescuer finishes with the CURRENT token and wins
  const t2 = (b[0] ?? {})!.j as { attempt: number };
  const fin = await raw(db, "SELECT private.finish_payout_batch($1,'succeeded','{}','{}','[]', $2) AS j",
    [first.batchId, t2.attempt]);
  assert.equal(((fin[0] ?? {})!.j as { status: string }).status, "succeeded");
  await db.close();
});

test("L5. SB-1: the runtime reports a live existing run as 'running', not 'failed'", async () => {
  const db = await makeDb();
  const recon = await import("../src/payout/recon.js");
  const sweeper = await import("../src/payout/sweeper.js");
  const { PayoutBatchService } = await import("../src/payout/batch.js");
  // a stub service/runner is fine here: we only exercise the existing-run
  // mapping path, which touches no stages (idempotent short-circuit)
  const runner = (fn: (c: unknown) => Promise<unknown>) =>
    db.transaction(async (tx: Tx) => {
      await tx.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
        ["app.tenant_id", TENANT_A, "app.product_id", PROD]);
      await tx.query("SET LOCAL ROLE ledger_executor");
      return runWithTenant(CTX, () => fn(tx));
    });
  const CTX: TenantContext = { tenantId: TENANT_A, subject: "lease@test", productScope: PROD };
  const batch = new PayoutBatchService(
    { runTx: ((fn: (c: unknown) => Promise<unknown>) => runner(fn)) } as unknown as ConstructorParameters<typeof PayoutBatchService>[0],
    ((fn: (c: unknown) => Promise<unknown>) => runner(fn)) as ConstructorParameters<typeof PayoutBatchService>[1]);
  // start a live run out-of-band
  const a = await raw(db, "SELECT private.start_payout_batch($1,'daily_batch','op1') AS j", ["2026-12-29"]);
  const first = (a[0] ?? {})!.j as { batchId: string };
  const res = await batch.runDailyBatch("2026-12-29");
  assert.equal(res.existing, true);
  assert.equal(res.batchId, first.batchId);
  assert.equal(res.status, "running"); // NOT 'failed' (SB-1)
  await db.close();
});

test("L6. terminal rows are NEVER taken over, whatever their age", async () => {
  const db = await makeDb();
  const a = await raw(db, "SELECT private.start_payout_batch($1,'daily_batch','op1') AS j", ["2026-12-30"]);
  const first = (a[0] ?? {})!.j as { batchId: string; attempt: number };
  await raw(db, "SELECT private.finish_payout_batch($1,'succeeded','{}','{}','[]',$2)", [first.batchId, first.attempt]);
  const b = await raw(db, "SELECT private.start_payout_batch($1,'daily_batch','op2') AS j", ["2026-12-30"]);
  const second = (b[0] ?? {})!.j as { existing: boolean; status: string; takenOver?: boolean };
  assert.equal(second.existing, true);
  assert.equal(second.takenOver, undefined);
  assert.equal(second.status, "succeeded");
  await db.close();
});


test("L7. runtime forwards the exact attempt returned by the database to finish", async () => {
  const db = await makeDb();
  const { PayoutService } = await import("../src/payout/service.js");
  const { PayoutBatchService } = await import("../src/payout/batch.js");
  const CTX: TenantContext = { tenantId: TENANT_A, subject: "runtime@test", productScope: PROD };
  const finishCalls: Array<{ sql: string; params: unknown[] }> = [];

  const runner = async (fn: (client: any) => Promise<unknown>) =>
    db.transaction(async (tx: Tx) => {
      await tx.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
        ["app.tenant_id", TENANT_A, "app.product_id", PROD]);
      await tx.query("SET LOCAL ROLE ledger_executor");
      const client = {
        query: async (sql: string, params: unknown[] = []) => {
          if (sql.includes("finish_payout_batch")) finishCalls.push({ sql, params });
          return tx.query(sql, params);
        },
      };
      return runWithTenant(CTX, () => fn(client));
    });

  const service = new PayoutService(runner as any);
  const batch = new PayoutBatchService(service, runner as any);
  const result = await batch.runDailyBatch("2026-12-31", "runtime-worker");

  assert.equal(result.status, "succeeded");
  assert.equal(finishCalls.length, 1);
  assert.match(finishCalls[0]!.sql, /finish_payout_batch\(\$1, \$2, \$3::jsonb, \$4::jsonb, \$5::jsonb, \$6::integer\)/);
  assert.equal(finishCalls[0]!.params.length, 6);
  assert.equal(finishCalls[0]!.params[5], 1);
  await db.close();
});

test("L8. the nullable five-argument finish call is no longer resolvable", async () => {
  const db = await makeDb();
  const a = await raw(db, "SELECT private.start_payout_batch($1,'daily_batch','op1') AS j", ["2026-12-31"]);
  const first = (a[0] ?? {})!.j as { batchId: string };
  await assert.rejects(
    () => raw(db, "SELECT private.finish_payout_batch($1,'succeeded','{}','{}','[]')", [first.batchId]),
    /function .*finish_payout_batch.* does not exist/i,
  );
  await db.close();
});
