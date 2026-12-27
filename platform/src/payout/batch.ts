/**
 * Daily batch coordinator — LOT-PAYOUT-001-BATCH / V11.
 *
 * A logical batch is stable by (tenant, product, run_date, kind). An
 * execution lane serializes the pipeline across run dates. A valid lease
 * returns busy; an expired lease recovers the SAME logical batch with a
 * strictly higher fencing token. An unresolved prior batch blocks later
 * dates. Every batch-owned side effect asserts the lease in its own
 * transaction; LeaseLost is a hard stop, not an ordinary stage failure.
 *
 * Stage isolation remains intentional for ordinary operational failures:
 * required stage failures produce a failed batch, while alerts do not.
 * Failed batches remain lane-blocking until an authorized resolution
 * policy is implemented; this module deliberately provides no waiver path.
 */
import type { PayoutService, QueryClient } from "./service.js";
import { PayoutReconService, type ReconRunResult } from "./recon.js";
import { PayoutSweeper, type SweepResult, type OldestStuckRow } from "./sweeper.js";
import { requireTenant } from "../tenants/context.js";
import { assertBatchLease, heartbeatBatchLease, isBatchLeaseLost, type BatchLeaseContext, type BatchLeaseRuntimeOptions } from "./lease.js";

export type BatchRunner = PayoutService["runTx"];

export interface BatchAlertThresholds {
  /** alert when the oldest stuck payout in a transient state exceeds this */
  submittedSeconds: number;
  inTransitSeconds: number;
}

export const DEFAULT_THRESHOLDS: BatchAlertThresholds = {
  submittedSeconds: 10 * 60,
  inTransitSeconds: 30 * 60,
};

export interface BatchStageOutcome {
  stage: string;
  ok: boolean;
  detail: Record<string, unknown>;
}

export interface BatchRunResult {
  batchId: string;
  status: "running" | "blocked" | "succeeded" | "failed";
  existing: boolean;
  attemptId: string | null;
  attemptNo: number | null;
  fencingToken: string | null;
  stages: BatchStageOutcome[];
  alerts: Array<{ state: string; oldestSeconds: number; thresholdSeconds: number }>;
}

export class PayoutBatchService {
  private readonly recon: PayoutReconService;
  private readonly sweeper: PayoutSweeper;

  constructor(private readonly service: PayoutService,
              private readonly runner: BatchRunner,
              private readonly leaseOptions: BatchLeaseRuntimeOptions,
              private readonly thresholds: BatchAlertThresholds = DEFAULT_THRESHOLDS) {
    if (!leaseOptions.workerId.trim() || leaseOptions.workerId.length > 128) {
      throw new Error("batch workerId must contain 1..128 characters");
    }
    if (!Number.isSafeInteger(leaseOptions.leaseTtlMs) || leaseOptions.leaseTtlMs <= 0
        || leaseOptions.leaseTtlMs > 2_147_483_647) {
      throw new Error("batch leaseTtlMs must be a positive safe integer");
    }
    this.recon = new PayoutReconService(runner);
    this.sweeper = new PayoutSweeper(service, runner);
  }

  /**
   * One daily batch pass: sweep -> reconcile -> evaluate alerts -> record.
   * Each stage is fault-isolated: a failure is recorded and the next stage
   * still runs; the batch finishes 'failed' only if a REQUIRED stage failed
   * (sweep and recon are both required; the alert evaluation never fails
   * the batch — it alerts).
   */
  async runDailyBatch(runDate: string): Promise<BatchRunResult> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(runDate)) {
      throw new Error("runDate must be an ISO calendar date (YYYY-MM-DD)");
    }
    const claim = await this.runner(async (client) => {
      await setProductScope(client);
      const r = await client.query<{ claim_payout_batch: {
        state: "claimed" | "busy" | "blocked" | "terminal";
        batchId: string;
        status: string;
        existing: boolean;
        attemptId?: string;
        attemptNo?: number;
        fencingToken?: string;
      } }>(
        `SELECT private.claim_payout_batch($1::date, 'daily_batch', $2, $3) AS claim_payout_batch`,
        [runDate, this.leaseOptions.workerId, this.leaseOptions.leaseTtlMs]);
      return r.rows[0]!.claim_payout_batch;
    });

    if (claim.state !== "claimed") {
      const status: BatchRunResult["status"] =
        claim.state === "busy" ? "running" :
        claim.state === "blocked" ? "blocked" :
        claim.status === "succeeded" ? "succeeded" : "failed";
      return {
        batchId: claim.batchId, status, existing: claim.existing,
        attemptId: null, attemptNo: null, fencingToken: null,
        stages: [], alerts: [],
      };
    }

    if (!claim.attemptId || claim.attemptNo === undefined || !claim.fencingToken) {
      throw new Error("claim returned an incomplete lease context");
    }
    const batchId = claim.batchId;
    const lease: BatchLeaseContext = {
      batchId, attemptId: claim.attemptId,
      workerId: this.leaseOptions.workerId, fencingToken: claim.fencingToken,
    };
    const heartbeat = async (): Promise<void> => this.runner(async (client) => {
      await setProductScope(client);
      await heartbeatBatchLease(client, lease, this.leaseOptions.leaseTtlMs);
    });


    const stages: BatchStageOutcome[] = [];
    let reconResult: ReconRunResult | null = null;
    let sweepResult: SweepResult | null = null;
    let requiredFailure = false;

    // stage 1: sweep (bounded, per-state policies, never guesses)
    try {
      await heartbeat();
      await this.recordStageEvent(lease, "sweep", "started", {});
      sweepResult = await this.sweeper.sweep(lease, heartbeat);
      stages.push({ stage: "sweep", ok: true, detail: {
        canceled: sweepResult.canceled.length,
        escalated: sweepResult.escalated.length,
        skipped: sweepResult.skipped.length } });
    } catch (err) {
      if (isBatchLeaseLost(err)) throw err;
      requiredFailure = true;
      stages.push({ stage: "sweep", ok: false, detail: { error: (err as Error).message } });
    }
    const sweepStage = stages[stages.length - 1]!;
    await this.recordStageEvent(lease, "sweep", sweepStage.ok ? "succeeded" : "failed", sweepStage.detail);

    // stage 2: reconciliation (compares; it does not decide)
    try {
      await heartbeat();
      await this.recordStageEvent(lease, "recon", "started", {});
      reconResult = await this.recon.runReconciliation(lease);
      stages.push({ stage: "recon", ok: true, detail: {
        runId: reconResult.runId, ruleVersion: reconResult.ruleVersion,
        scoped: reconResult.scoped, matched: reconResult.matched,
        pending: reconResult.pending, breaks: reconResult.breaks } });
    } catch (err) {
      if (isBatchLeaseLost(err)) throw err;
      requiredFailure = true;
      stages.push({ stage: "recon", ok: false, detail: { error: (err as Error).message } });
    }
    const reconStage = stages[stages.length - 1]!;
    await this.recordStageEvent(lease, "recon", reconStage.ok ? "succeeded" : "failed", reconStage.detail);

    // stage 3: alert on AGE of the oldest stuck item (aicassindra 2026-10:
    // alert on data freshness, not only job status) — never fails the batch
    let alerts: BatchRunResult["alerts"] = [];
    let oldest: OldestStuckRow[] = [];
    try {
      await heartbeat();
      await this.recordStageEvent(lease, "alerts", "started", {});
      oldest = await this.sweeper.oldestStuck();
      alerts = oldest
        .filter(row => (row.state === "submitted" ? row.oldestSeconds > this.thresholds.submittedSeconds
                        : row.state === "in_transit" ? row.oldestSeconds > this.thresholds.inTransitSeconds
                        : false))
        .map(row => ({ state: row.state, oldestSeconds: row.oldestSeconds,
                       thresholdSeconds: row.state === "submitted"
                         ? this.thresholds.submittedSeconds : this.thresholds.inTransitSeconds }));
      stages.push({ stage: "alerts", ok: true, detail: { fired: alerts.length } });
    } catch (err) {
      if (isBatchLeaseLost(err)) throw err;
      stages.push({ stage: "alerts", ok: false, detail: { error: (err as Error).message } });
    }
    const alertsStage = stages[stages.length - 1]!;
    await this.recordStageEvent(lease, "alerts", alertsStage.ok ? "succeeded" : "failed", alertsStage.detail);

    const status: "succeeded" | "failed" = requiredFailure ? "failed" : "succeeded";
    const counters = {
      sweep_canceled: sweepResult?.canceled.length ?? 0,
      sweep_escalated: sweepResult?.escalated.length ?? 0,
      sweep_skipped: sweepResult?.skipped.length ?? 0,
      recon_scoped: reconResult?.scoped ?? 0,
      recon_matched: reconResult?.matched ?? 0,
      recon_pending: reconResult?.pending ?? 0,
      recon_breaks: reconResult?.breaks ?? 0,
      alerts_fired: alerts.length,
    };
    await this.runner(async (client) => {
      await setProductScope(client);
      await client.query(
        `SELECT private.finish_payout_batch_v11(
          $1::uuid, $2::uuid, $3, $4::bigint, $5,
          $6::jsonb, $7::jsonb, $8::jsonb,
          $9::uuid, $10::integer, $11::integer, $12::integer, $13::integer, $14::integer
        )`,
        [batchId, lease.attemptId, lease.workerId, lease.fencingToken, status,
         JSON.stringify(Object.fromEntries(stages.map(s => [s.stage, s]))),
         JSON.stringify(counters), JSON.stringify(oldest),
         reconResult?.runId ?? null, reconResult?.ruleVersion ?? null,
         reconResult?.scoped ?? null, reconResult?.matched ?? null,
         reconResult?.pending ?? null, reconResult?.breaks ?? null]);
    });

    return {
      batchId, status, existing: claim.existing,
      attemptId: lease.attemptId, attemptNo: claim.attemptNo!,
      fencingToken: lease.fencingToken, stages, alerts,
    };
  }

  private async recordStageEvent(
    lease: BatchLeaseContext,
    stage: "sweep" | "recon" | "alerts",
    phase: "started" | "succeeded" | "failed",
    detail: Record<string, unknown>,
  ): Promise<void> {
    await this.runner(async (client) => {
      await setProductScope(client);
      // The assertion and append happen in one transaction. The SQL function
      // repeats the assertion at its own boundary for defense in depth.
      await assertBatchLease(client, lease);
      await client.query(
        "SELECT private.record_payout_batch_stage($1::uuid,$2::uuid,$3,$4::bigint,$5,$6,$7::jsonb)",
        [lease.batchId, lease.attemptId, lease.workerId, lease.fencingToken,
         stage, phase, JSON.stringify(detail)],
      );
    });
  }

  /** Read-only: the latest batch runs (bounded). */
  async recentRuns(limit = 10): Promise<Array<Record<string, unknown>>> {
    return this.runner(async (client) => {
      await setProductScope(client);
      const r = await client.query<Record<string, unknown>>(
        `SELECT batch_id, run_date, kind, status, started_by, stages, counters,
                oldest_stuck, started_at, finished_at
           FROM public.payout_batch_runs
          ORDER BY started_at DESC LIMIT $1`, [limit]);
      return r.rows;
    });
  }
}

async function setProductScope(client: QueryClient): Promise<void> {
  const ctx = requireTenant();
  if (ctx.productScope !== "affiliate_agent" && ctx.productScope !== "lottery") {
    throw new Error("product scope does not permit payout operations");
  }
  await client.query("SELECT set_config($1, $2, true)", ["app.product_id", ctx.productScope]);
}
