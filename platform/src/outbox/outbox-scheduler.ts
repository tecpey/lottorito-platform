/**
 * Outbox relay scheduler — g18 slice (LOT-ENG-OB-001, LDR-135).
 *
 * Fan-out scheduler per the multi-tenant background-job pattern (Quartz
 * tenancy "one job over every tenant"; go-bricks Relay.run fan-out:
 * "loop one tenant at a time with fresh context, per-tenant failures
 * collected so one unhealthy tenant does not block the others").
 * One self-scheduling loop reads the tenant registry on EVERY tick and
 * runs the outbox relay body once per tenant inside a fresh
 * AsyncLocalStorage tenant context.
 *
 * Loop contract (Node timers guidance — mirrors rail-scheduler):
 *   - self-scheduling loop: next wait starts only after the previous
 *     cycle ENDS, so a slow cycle can never overlap the next tick;
 *   - every per-tenant body is wrapped in try/catch — a failing tenant
 *     NEVER kills the loop (fail-open scheduling, fail-closed data access);
 *   - per-tenant body = OutboxRelay.deliverBatch inside runWithTenant
 *     (ctx, ...) — the SAME relay path the outbox contract mandates
 *     (claim → publish outside tx → fenced ack/nack); the scheduler
 *     holds no privileged data access of its own;
 *   - injection boundary: the caller supplies makeRelay(ctx) and
 *     makePublisher(ctx) — in production these are the SAME factories
 *     the HTTP layer uses, so pools are shared and credentials are not
 *     re-minted.
 *
 * The scheduler never writes to the outbox itself; it drives the same
 * deliverBatch cycle. Claims run under the tenant's DB identity via the
 * credential broker (RLS holds): a wrong-tenant claim cannot touch
 * another tenant's events (claim_outbox_events is RLS-scoped).
 *
 * Status: hypothesis (research slice) — production call-site wiring is
 * owner-gated; see docs + LDR-135 for the decision trail.
 */
import { setTimeout as sleep } from "node:timers/promises";
import type { PoolClient } from "pg";
import { runWithTenant, type TenantContext } from "../tenants/context.js";
import { OutboxRelay, type RelayOptions, type OutboxClaim, type RelayResult } from "./relay.js";
import { listTenantIds, PAYOUT_SCOPES } from "../payout/rail-scheduler.js";

export interface OutboxRelaySchedulerOptions {
  /** Management connection factory (lottorito_app scope) — tenant registry reads. */
  managementConnect: () => Promise<PoolClient>;
  /** Relay factory per tenant context — production: the HTTP factory. */
  makeRelay: (ctx: TenantContext) => OutboxRelay;
  /** Publisher per tenant context — the actual side-effectful delivery. */
  makePublisher: (ctx: TenantContext) => (event: OutboxClaim) => Promise<void>;
  /** Interval between fan-out cycles in seconds (default 15, min 5). */
  intervalSeconds?: number;
  /** Max batches relayed per tenant per cycle (default 3). */
  maxBatchesPerTenant?: number;
  /** Batch size per claim (default 10, cap 100 — SQL-side check holds). */
  batchSize?: number;
  /** Lease seconds per claim (default 60, clamp 10..300, must exceed publish p99). */
  leaseSeconds?: number;
  /** Stable worker identity — claim owner in delivery_state (default "outbox-relay-scheduler"). */
  workerId?: string;
  /** AbortSignal for clean shutdown. */
  signal?: AbortSignal;
  /** Per-cycle error sink (default: console.error). */
  onError?: (tenantId: string, err: unknown) => void;
  /** Called after each per-tenant batch with its outcome. */
  onTenantCycle?: (outcome: TenantOutboxOutcome) => void;
}

export interface TenantOutboxOutcome {
  tenantId: string;
  /** Delivery rows are keyed (tenant, product) — fan-out covers both payout scopes. */
  productScope: string;
  batches: number;
  published: number;
  publishedUnacknowledged: number;
  stale: number;
  pending: number;
  dead: number;
  error?: string;
}

function relayOptions(o: OutboxRelaySchedulerOptions): RelayOptions {
  return {
    batchSize: o.batchSize ?? 10,
    leaseSeconds: o.leaseSeconds ?? 60,
    workerId: o.workerId ?? "outbox-relay-scheduler",
    retrySeconds: 5,
  };
}

function countOutcomes(results: RelayResult[], outcome: RelayResult["outcome"]): number {
  return results.filter((r) => r.outcome === outcome).length;
}

export class OutboxRelayScheduler {
  constructor(private readonly o: OutboxRelaySchedulerOptions) {}

  /** Start the self-scheduling loop (idempotent; clean stop via signal). */
  start(): void {
    if (this.started || (this.o.signal?.aborted ?? false)) return;
    this.started = true;
    void this.loop();
  }

  private started = false;

  private async loop(): Promise<void> {
    const signal = this.o.signal;
    while (!(signal?.aborted ?? false)) {
      try {
        await this.cycle();
      } catch (err) {
        this.o.onError?.("__cycle__", err);
      }
      try {
        await sleep((this.o.intervalSeconds ?? 15) * 1000, undefined, { signal });
      } catch {
        return; // signal aborted during the wait
      }
    }
  }

  /** One fan-out cycle: read the registry, run per-tenant bodies. */
  async cycle(): Promise<{ tenants: number; published: number; failed: number; outcomes: TenantOutboxOutcome[] }> {
    const mgmt = await this.o.managementConnect();
    let tenantIds: string[];
    try {
      tenantIds = await listTenantIds(mgmt);
    } finally {
      (mgmt as unknown as { end: () => Promise<void> }).end();
    }
    let published = 0, failed = 0;
    const outcomes: TenantOutboxOutcome[] = [];
    for (const tenantId of tenantIds) {
      // outbox_delivery_state is keyed (tenant_id, product_id) and the
      // registry-backed relay needs the per-product tenant role — fan-out
      // covers BOTH payout scopes (mirrors rail-scheduler, LDR-130).
      for (const productScope of PAYOUT_SCOPES) {
        const ctx: TenantContext = { tenantId, subject: this.o.workerId ?? "outbox-relay-scheduler", productScope };
        const outcome: TenantOutboxOutcome = {
          tenantId, productScope, batches: 0, published: 0, publishedUnacknowledged: 0, stale: 0, pending: 0, dead: 0,
        };
        outcomes.push(outcome);
        try {
          const relay = this.o.makeRelay(ctx);
          const publisher = this.o.makePublisher(ctx);
          const opts = relayOptions(this.o);
          for (let b = 0; b < (this.o.maxBatchesPerTenant ?? 3); b++) {
            const results: RelayResult[] = await runWithTenant(ctx, () => relay.deliverBatch(publisher, opts));
            if (results.length === 0) break; // no more pending events for this tenant/scope
            outcome.batches = b + 1;
            outcome.published += countOutcomes(results, "published");
            outcome.publishedUnacknowledged += countOutcomes(results, "published_unacknowledged");
            outcome.stale += countOutcomes(results, "stale");
            outcome.pending += countOutcomes(results, "pending");
            outcome.dead += countOutcomes(results, "dead");
            published += outcome.published;
          }
          this.o.onTenantCycle?.(outcome);
        } catch (err) {
          failed++;
          outcome.error = err instanceof Error ? err.message.slice(0, 300) : String(err).slice(0, 300);
          this.o.onError?.(tenantId, err);
          this.o.onTenantCycle?.(outcome);
        }
      }
    }
    return { tenants: tenantIds.length, published, failed, outcomes };
  }
}
