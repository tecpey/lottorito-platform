/**
 * Payout sweeper — LOT-PAYOUT-001-SWEEP.
 *
 * ONE job with per-state policies (feezankhattak 2026-09): every transient
 * state has a written-down age threshold and a defined resolution; batched
 * and bounded queries; the transition functions ARE the re-read (they take
 * FOR UPDATE locks and re-validate every guard); never guess in the catch
 * path; ALERT ON THE AGE of the oldest stuck item.
 *
 * Policies (asiackbone 2026-11 delayed-payout case study):
 *   - submitted-stale: safely cancellable BEFORE rail release — funds return
 *     via the atomic fail path; the service's payoutEvent composes it;
 *   - in_transit-stale: UNKNOWN — the rail may have paid — the sweeper must
 *     NEVER guess: it only flags an escalation (visible queue for review);
 *     only reconciliation (a later slice) may resolve unknowns.
 *
 * The sweeper only calls lifecycle events through PayoutService — it never
 * writes payout state directly, and never posts journals itself.
 */
import type { PayoutService, QueryClient } from "./service.js";
import { requireTenant } from "../tenants/context.js";
import {
  assertBatchLease,
  heartbeatBatchLease,
  isBatchLeaseControlError,
  type BatchLeaseContext,
} from "./lease.js";

export type SweepRunner = PayoutService["runTx"];

export interface SweepPolicy {
  /** transient state this policy applies to */
  state: "submitted" | "in_transit";
  /** age threshold (ms) past which the state counts as stuck */
  stuckAfterMs: number;
  /** max candidates per sweep pass (bounded query) */
  batchSize: number;
}

export const DEFAULT_POLICIES: SweepPolicy[] = [
  { state: "submitted", stuckAfterMs: 10 * 60_000, batchSize: 50 },   // pre-rail release
  { state: "in_transit", stuckAfterMs: 30 * 60_000, batchSize: 50 },  // rail may have paid
];

export interface SweepResult {
  canceled: string[];
  escalated: string[];
  skipped: string[];
}

export interface OldestStuckRow {
  state: string;
  oldestSeconds: number;
}

export class PayoutSweeper {
  constructor(private readonly service: PayoutService,
              private readonly runner: SweepRunner,
              private readonly policies: SweepPolicy[] = DEFAULT_POLICIES) {}

  /**
   * One sweep pass: per-state policy, batched and bounded, catch per item.
   * - submitted stale -> cancel (reversible, pre-rail-release); the domain
   *   refuses if the state moved concurrently -> escalate, never guess;
   * - in_transit stale -> escalation ONLY (never a guess);
   * - one open escalation per payout (unique open index) — repeats no-op.
   */
  async sweep(now: Date = new Date()): Promise<SweepResult> {
    void now;
    return this.sweepInternal();
  }

  /** Fenced batch sweep. Heartbeat failures are control-plane failures, not item skips. */
  async sweepWithLease(
    lease: BatchLeaseContext,
    heartbeat: () => Promise<void>,
  ): Promise<SweepResult> {
    return this.sweepInternal(lease, heartbeat);
  }

  private async sweepInternal(
    lease?: BatchLeaseContext,
    heartbeat?: () => Promise<void>,
  ): Promise<SweepResult> {
    const result: SweepResult = { canceled: [], escalated: [], skipped: [] };
    for (const policy of this.policies) {
      const candidates = await this.runner(async (client) => {
        await setProductScope(client);
        const r = await client.query<{ payout_id: string; age_seconds: string }>(
          `SELECT payout_id,
                  FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - updated_at)))::text AS age_seconds
             FROM public.payout_instructions
            WHERE state = $1
              AND updated_at < clock_timestamp() - make_interval(secs => $2)
            ORDER BY updated_at
            LIMIT $3`,
          [policy.state, Math.floor(policy.stuckAfterMs / 1000), policy.batchSize]);
        return r.rows.map(row => ({ payoutId: row.payout_id, ageSeconds: Number(row.age_seconds) }));
      });
      for (const cand of candidates) {
        // Keep lease-control failures outside the per-item catch: they must
        // stop the whole worker, never become a skipped payout.
        if (heartbeat) await heartbeat();
        try {
          if (heartbeat) await heartbeat();
          if (policy.state === "submitted") {
            try {
              if (lease) {
                await this.service.payoutEventWithLease(
                  lease, cand.payoutId, "cancel", "system:sweeper",
                  { reason: "submitted_stale", age_seconds: cand.ageSeconds },
                );
              } else {
                await this.service.payoutEvent(cand.payoutId, "cancel", "system:sweeper", {
                  reason: "submitted_stale",
                  age_seconds: cand.ageSeconds,
                });
              }
              result.canceled.push(cand.payoutId);
            } catch (err) {
              if (isBatchLeaseControlError(err)) throw err;
              // the domain refused (state moved concurrently) — record, do
              // NOT guess further; escalate for review
              result.skipped.push(cand.payoutId);
              await this.escalate(cand.payoutId, policy.state, cand.ageSeconds,
                { sweep_decision: "cancel_refused", error: (err as Error).message }, lease);
              result.escalated.push(cand.payoutId);
            }
          } else {
            // in_transit stale: UNKNOWN — the rail may have paid. NEVER
            // guess; only escalation (visible queue). Only reconciliation
            // (a later slice) resolves unknowns.
            await this.escalate(cand.payoutId, policy.state, cand.ageSeconds,
              { sweep_decision: "in_transit_unknown" }, lease);
            result.escalated.push(cand.payoutId);
          }
        } catch (err) {
          if (isBatchLeaseControlError(err)) throw err;
          result.skipped.push(cand.payoutId);
          console.error(`sweep item failed: ${cand.payoutId}`, (err as Error).message);
        }
      }
    }
    return result;
  }

  /** ALERT ON AGE, NOT COUNT: the oldest stuck item per transient state. */
  async oldestStuck(): Promise<OldestStuckRow[]> {
    const rows = await this.runner(async (client) => {
      await setProductScope(client);
      const r = await client.query<{ state: string; oldest_seconds: string }>(
        `SELECT state,
                COALESCE(FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - MIN(updated_at))))::text, '0')
                  AS oldest_seconds
           FROM public.payout_instructions
          WHERE state IN ('requested', 'approved', 'submitted', 'in_transit')
          GROUP BY state`);
      return r.rows;
    });
    return rows.map(row => ({ state: row.state, oldestSeconds: Number(row.oldest_seconds) }));
  }

  /** Insert an escalation (one open row per payout — repeats are no-ops). */
  private async escalate(payoutId: string, observedState: string, ageSeconds: number,
                         detail: Record<string, unknown>,
                         lease?: BatchLeaseContext): Promise<void> {
    await this.runner(async (client) => {
      await setProductScope(client);
      if (lease) await assertBatchLease(client, lease);
      // the executor has SELECT-only access to the queue; flagging goes
      // through the GUC-tenant-confined definer function (one open row per
      // payout — repeats are no-ops on the partial unique index)
      await client.query(
        `SELECT private.flag_payout_escalation($1, 'in_transit_stale', $2, $3, $4::jsonb)`,
        [payoutId, observedState, ageSeconds, JSON.stringify(detail)]);
      if (lease) await heartbeatBatchLease(client, lease);
    });
  }
}

async function setProductScope(client: QueryClient): Promise<void> {
  const ctx = requireTenant();
  if (ctx.productScope !== "affiliate_agent" && ctx.productScope !== "lottery") {
    // product scope is fail-closed (mirrors the service rule)
    throw new Error("product scope does not permit payout operations");
  }
  await client.query("SELECT set_config($1, $2, true)", ["app.product_id", ctx.productScope]);
}
