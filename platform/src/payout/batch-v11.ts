/**
 * V11 daily payout batch coordinator.
 *
 * This service is deliberately separate from the V10 coordinator. It is not
 * wired to the scheduler or server routes in this slice. It claims the
 * configured database lane, passes a typed lease capability to every
 * batch-owned write, and stops immediately on any lease-control failure.
 */
import { performance } from "node:perf_hooks";
import type { PayoutService, QueryClient } from "./service.js";
import { PayoutReconService, type ReconRunResult } from "./recon.js";
import {
  PayoutSweeper,
  type SweepResult,
  type OldestStuckRow,
} from "./sweeper.js";
import {
  BatchLeaseControlError,
  BatchLeaseLost,
  heartbeatBatchLease,
  isBatchLeaseControlError,
  isBatchLeaseLost,
  type BatchLeaseContext,
} from "./lease.js";
import { DEFAULT_THRESHOLDS, type BatchAlertThresholds, type BatchStageOutcome } from "./batch.js";
import { requireTenant } from "../tenants/context.js";

export type PayoutBatchV11Runner = PayoutService["runTx"];

export interface PayoutBatchV11StageRunner {
  sweep(lease: BatchLeaseContext, heartbeat: () => Promise<void>): Promise<SweepResult>;
  reconcile(lease: BatchLeaseContext): Promise<ReconRunResult>;
  oldestStuck(): Promise<OldestStuckRow[]>;
}

export interface PayoutBatchV11RunResult {
  batchId: string;
  /** Actual logical date returned by the database; may be older than request on recovery. */
  runDate: string;
  status: "busy" | "blocked" | "succeeded" | "failed";
  existing: boolean;
  recovered: boolean;
  attemptId: string | null;
  attemptNo: number | null;
  fencingToken: string | null;
  leaseExpiresAt: string | null;
  stages: BatchStageOutcome[];
  alerts: Array<{ state: string; oldestSeconds: number; thresholdSeconds: number }>;
}

interface ClaimResult {
  status: "claimed" | "busy" | "blocked" | "succeeded";
  batchId: string;
  runDate: string;
  existing: boolean;
  recovered?: boolean;
  attemptId?: string;
  attemptNo?: number;
  fencingToken?: string;
  leaseExpiresAt?: string;
  heartbeatIntervalMs?: number;
}

function isIsoCalendarDate(value: string): boolean {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function setProductScope(client: QueryClient): Promise<{ rows: unknown[] }> {
  const ctx = requireTenant();
  if (ctx.productScope !== "affiliate_agent" && ctx.productScope !== "lottery") {
    throw new Error("product scope does not permit payout operations");
  }
  return client.query("SELECT set_config($1, $2, true)", ["app.product_id", ctx.productScope]);
}

export class PayoutBatchV11Service {
  private readonly stages: PayoutBatchV11StageRunner;

  constructor(
    private readonly service: PayoutService,
    private readonly runner: PayoutBatchV11Runner,
    private readonly workerId: string,
    private readonly thresholds: BatchAlertThresholds = DEFAULT_THRESHOLDS,
    stageOverrides: Partial<PayoutBatchV11StageRunner> = {},
  ) {
    if (!workerId.trim() || workerId.length > 128) {
      throw new Error("batch workerId must contain 1..128 characters");
    }
    const sweeper = new PayoutSweeper(service, runner);
    const recon = new PayoutReconService(runner);
    this.stages = {
      sweep: stageOverrides.sweep ?? ((lease, heartbeat) => sweeper.sweepWithLease(lease, heartbeat)),
      reconcile: stageOverrides.reconcile ?? (lease => recon.runReconciliationWithLease(lease)),
      oldestStuck: stageOverrides.oldestStuck ?? (() => sweeper.oldestStuck()),
    };
  }

  async runDailyBatch(requestedRunDate: string): Promise<PayoutBatchV11RunResult> {
    if (!isIsoCalendarDate(requestedRunDate)) {
      throw new Error("runDate must be a real ISO calendar date (YYYY-MM-DD)");
    }

    const claim = await this.runner(async client => {
      await setProductScope(client);
      const r = await client.query<{ result: ClaimResult }>(
        "SELECT private.claim_payout_batch_v11($1::date,'daily_batch',$2) AS result",
        [requestedRunDate, this.workerId],
      );
      const result = r.rows[0]?.result;
      if (!result) throw new Error("V11 claim returned no result");
      return result;
    });

    if (claim.status !== "claimed") {
      if (!isIsoCalendarDate(claim.runDate) || !claim.batchId) {
        throw new Error("V11 claim returned an incomplete existing-batch result");
      }
      if (claim.status !== "busy" && claim.status !== "blocked" && claim.status !== "succeeded") {
        throw new Error("V11 claim returned an unsupported state");
      }
      return {
        batchId: claim.batchId,
        runDate: claim.runDate,
        status: claim.status,
        existing: claim.existing,
        recovered: false,
        attemptId: null,
        attemptNo: null,
        fencingToken: null,
        leaseExpiresAt: claim.leaseExpiresAt ?? null,
        stages: [],
        alerts: [],
      };
    }

    if (!claim.batchId || !claim.attemptId
        || !Number.isSafeInteger(claim.attemptNo) || (claim.attemptNo ?? 0) <= 0
        || typeof claim.fencingToken !== "string"
        || !/^(0|[1-9][0-9]*)$/.test(claim.fencingToken)
        || !isIsoCalendarDate(claim.runDate)
        || !Number.isSafeInteger(claim.heartbeatIntervalMs)
        || (claim.heartbeatIntervalMs ?? 0) <= 0
        || typeof claim.leaseExpiresAt !== "string") {
      throw new BatchLeaseControlError("V11 claim returned an incomplete lease capability");
    }

    const lease: BatchLeaseContext = {
      kind: "daily_batch",
      batchId: claim.batchId,
      attemptId: claim.attemptId!,
      workerId: this.workerId,
      fencingToken: claim.fencingToken,
      runDate: claim.runDate,
      heartbeatIntervalMs: claim.heartbeatIntervalMs!,
    };

    // Monotonic local time is used only to pace heartbeats. Lease expiry and
    // fencing decisions remain exclusively database-clock decisions.
    let lastHeartbeatAt = 0;
    const heartbeat = async (force = false): Promise<void> => {
      const now = performance.now();
      if (!force && now - lastHeartbeatAt < lease.heartbeatIntervalMs) return;
      await this.runner(async client => {
        await setProductScope(client);
        await heartbeatBatchLease(client, lease);
      });
      lastHeartbeatAt = performance.now();
    };

    const outcomes: BatchStageOutcome[] = [];
    let sweepResult: SweepResult | null = null;
    let reconResult: ReconRunResult | null = null;
    let requiredFailure = false;

    try {
      await heartbeat(true);
      sweepResult = await this.stages.sweep(lease, () => heartbeat(false));
      outcomes.push({
        stage: "sweep",
        ok: true,
        detail: {
          canceled: sweepResult.canceled.length,
          escalated: sweepResult.escalated.length,
          skipped: sweepResult.skipped.length,
        },
      });
    } catch (error) {
      if (isBatchLeaseControlError(error)) throw error;
      requiredFailure = true;
      outcomes.push({ stage: "sweep", ok: false, detail: { error: errorMessage(error) } });
    }

    try {
      await heartbeat(true);
      reconResult = await this.stages.reconcile(lease);
      outcomes.push({
        stage: "recon",
        ok: true,
        detail: {
          runId: reconResult.runId,
          scoped: reconResult.scoped,
          matched: reconResult.matched,
          pending: reconResult.pending,
          breaks: reconResult.breaks,
        },
      });
      // The V11 SQL wrapper renews the lease at the end of the reconciliation
      // transaction. Reset the local cadence to avoid an immediate duplicate.
      lastHeartbeatAt = performance.now();
    } catch (error) {
      if (isBatchLeaseControlError(error)) throw error;
      requiredFailure = true;
      outcomes.push({ stage: "recon", ok: false, detail: { error: errorMessage(error) } });
    }

    let alerts: PayoutBatchV11RunResult["alerts"] = [];
    let oldest: OldestStuckRow[] = [];
    try {
      await heartbeat(true);
      oldest = await this.stages.oldestStuck();
      alerts = oldest
        .filter(row => row.state === "submitted"
          ? row.oldestSeconds > this.thresholds.submittedSeconds
          : row.state === "in_transit"
            ? row.oldestSeconds > this.thresholds.inTransitSeconds
            : false)
        .map(row => ({
          state: row.state,
          oldestSeconds: row.oldestSeconds,
          thresholdSeconds: row.state === "submitted"
            ? this.thresholds.submittedSeconds
            : this.thresholds.inTransitSeconds,
        }));
      outcomes.push({ stage: "alerts", ok: true, detail: { fired: alerts.length } });
    } catch (error) {
      if (isBatchLeaseControlError(error)) throw error;
      outcomes.push({ stage: "alerts", ok: false, detail: { error: errorMessage(error) } });
    }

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

    await heartbeat(true);
    try {
      await this.runner(async client => {
        await setProductScope(client);
        await client.query(
          `SELECT private.finish_payout_batch_v11(
            $1, $2::uuid, $3::uuid, $4, $5::bigint, $6,
            $7::jsonb, $8::jsonb, $9::jsonb, $10::uuid
          )`,
          [
            lease.kind,
            lease.batchId,
            lease.attemptId,
            lease.workerId,
            lease.fencingToken,
            status,
            JSON.stringify(Object.fromEntries(outcomes.map(stage => [stage.stage, stage]))),
            JSON.stringify(counters),
            JSON.stringify(oldest),
            reconResult?.runId ?? null,
          ],
        );
      });
    } catch (error) {
      if (isBatchLeaseLost(error)) throw new BatchLeaseLost(error);
      throw error;
    }

    return {
      batchId: lease.batchId,
      runDate: lease.runDate,
      status,
      existing: claim.existing,
      recovered: claim.recovered ?? false,
      attemptId: lease.attemptId,
      attemptNo: claim.attemptNo!,
      fencingToken: lease.fencingToken,
      leaseExpiresAt: claim.leaseExpiresAt!,
      stages: outcomes,
      alerts,
    };
  }

  async recentRuns(limit = 10): Promise<Array<Record<string, unknown>>> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw new Error("recent run limit must be between 1 and 100");
    }
    return this.runner(async client => {
      await setProductScope(client);
      const r = await client.query<Record<string, unknown>>(
        `SELECT batch_id, run_date, kind, status, started_by, stages, counters,
                oldest_stuck, started_at, finished_at
           FROM public.payout_batch_runs
          ORDER BY started_at DESC LIMIT $1`,
        [limit],
      );
      return r.rows;
    });
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
