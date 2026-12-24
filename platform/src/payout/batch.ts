/**
 * Daily batch coordinator — LOT-PAYOUT-001-BATCH.
 *
 * Research basis (2026 deep search):
 *   - Idempotent batch: running the same job twice produces the same end
 *     state (narcismiclaus 2026-01) — the (run_date, kind) unique key makes
 *     a re-run a no-op that reports the existing batch.
 *   - Record each run with inputs, outcomes and counters (oneuptime
 *     2026-01); ALERT ON DATA, NOT ONLY JOB STATUS (aicassindra 2026-10):
 *     oldest_stuck seconds are recorded per run and evaluated against
 *     thresholds — a successful batch with stale data still alerts.
 *   - Fault isolation per stage: one stage failing must not abort the
 *     others (spring batch skipLimit pattern); the batch still finishes
 *     with status='failed' when a required stage failed.
 */
import type { PayoutService, QueryClient } from "./service.js";
import { PayoutReconService, type ReconRunResult } from "./recon.js";
import { PayoutSweeper, type SweepResult, type OldestStuckRow } from "./sweeper.js";
import { requireTenant } from "../tenants/context.js";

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
  /** SB-1 (LDR-098): 'running' is reported verbatim for an existing live run */
  status: "succeeded" | "failed" | "running";
  existing: boolean;
  stages: BatchStageOutcome[];
  alerts: Array<{ state: string; oldestSeconds: number; thresholdSeconds: number }>;
}

export class PayoutBatchService {
  private readonly recon: PayoutReconService;
  private readonly sweeper: PayoutSweeper;

  constructor(private readonly service: PayoutService,
              private readonly runner: BatchRunner,
              private readonly thresholds: BatchAlertThresholds = DEFAULT_THRESHOLDS) {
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
  async runDailyBatch(runDate: string, operator = "system:batch"):
    Promise<BatchRunResult> {
    // idempotent start: a re-run of the same (date, kind) reports the
    // existing batch and does no work (narcismiclaus 2026-01)
    const start = await this.runner(async (client) => {
      await setProductScope(client);
      const r = await client.query<{ start_payout_batch: { batchId: string; status: string; existing: boolean; attempt: number } }>(
        `SELECT private.start_payout_batch($1, 'daily_batch', $2) AS start_payout_batch`,
        [runDate, operator]);
      return r.rows[0]!.start_payout_batch;
    });
    if (start.existing) {
      // SB-1 (LDR-098): report the ACTUAL status — a still-running batch is
      // 'running', not a failure; only terminal statuses map to themselves.
      const status: BatchRunResult["status"] =
        start.status === "succeeded" ? "succeeded"
        : start.status === "failed" ? "failed"
        : "running";
      return { batchId: start.batchId, status, existing: true, stages: [], alerts: [] };
    }
    if (!Number.isSafeInteger(start.attempt) || start.attempt < 1) {
      throw new Error("batch start did not return a valid attempt fencing token");
    }
    const batchId = start.batchId;


    const stages: BatchStageOutcome[] = [];
    let reconResult: ReconRunResult | null = null;
    let sweepResult: SweepResult | null = null;
    let requiredFailure = false;

    // stage 1: sweep (bounded, per-state policies, never guesses)
    try {
      sweepResult = await this.sweeper.sweep();
      stages.push({ stage: "sweep", ok: true, detail: {
        canceled: sweepResult.canceled.length,
        escalated: sweepResult.escalated.length,
        skipped: sweepResult.skipped.length } });
    } catch (err) {
      requiredFailure = true;
      stages.push({ stage: "sweep", ok: false, detail: { error: (err as Error).message } });
    }

    // stage 2: reconciliation (compares; it does not decide)
    try {
      reconResult = await this.recon.runReconciliation();
      stages.push({ stage: "recon", ok: true, detail: {
        runId: reconResult.runId, ruleVersion: reconResult.ruleVersion,
        scoped: reconResult.scoped, matched: reconResult.matched,
        pending: reconResult.pending, breaks: reconResult.breaks } });
    } catch (err) {
      requiredFailure = true;
      stages.push({ stage: "recon", ok: false, detail: { error: (err as Error).message } });
    }

    // stage 3: alert on AGE of the oldest stuck item (aicassindra 2026-10:
    // alert on data freshness, not only job status) — never fails the batch
    let alerts: BatchRunResult["alerts"] = [];
    let oldest: OldestStuckRow[] = [];
    try {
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
      stages.push({ stage: "alerts", ok: false, detail: { error: (err as Error).message } });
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
    await this.runner(async (client) => {
      await setProductScope(client);
      // link the recon run for audit FIRST (the link is an operational
      // append while the batch is still running); finish commits the
      // terminal status in the SAME transaction — all-or-nothing
      if (reconResult) {
        await client.query(
          `SELECT private.record_payout_recon_run($1, $2, $3, $4, $5, $6, $7)`,
          [batchId, reconResult.runId, reconResult.ruleVersion, reconResult.scoped,
           reconResult.matched, reconResult.pending, reconResult.breaks]);
      }
      await client.query(
        `SELECT private.finish_payout_batch($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::integer)`,
        [batchId, status, JSON.stringify(Object.fromEntries(stages.map(s => [s.stage, s]))),
         JSON.stringify(counters), JSON.stringify(oldest), start.attempt]);
    });

    return { batchId, status, existing: false, stages, alerts };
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
