/**
 * Rail relay scheduler — g13 slice 2 (LOT-ENG-PAYOUT-022).
 *
 * Fan-out scheduler per the multi-tenant background-job pattern (Quartz
 * tenancy "one job over every tenant"; Nazar Boyko / Veira guidance:
 * "loop one tenant at a time with fresh context, never unscoped global
 * queries"). One self-scheduling loop reads the tenant registry on EVERY
 * tick and runs the relay body once per (tenant, payout-permitting scope)
 * inside a fresh AsyncLocalStorage tenant context.
 *
 * Loop contract (Node timers guidance — in-process timers are non-durable,
 * imprecise and can overlap):
 *   - self-scheduling loop: the next wait starts only after the previous
 *     cycle ENDS, so a slow cycle can never overlap the next tick;
 *   - every cycle is wrapped in try/catch — a failing tenant NEVER kills
 *     the loop (fail-open scheduling, fail-closed data access);
 *   - per-tenant body = relayInboxBatch inside runWithTenant(ctx, ...) —
 *     the SAME authenticated-tenant path as HTTP (credential broker +
 *     RLS); the scheduler holds no privileged data access of its own.
 *   - injection boundary: the caller supplies makeService(ctx) — in
 *     production the SAME registry-backed factory HTTP uses, so pools are
 *     shared, credentials are not re-minted and revoke stays fail-closed.
 *
 * The scheduler never writes to the inbox itself; it drives the same
 * relayInboxBatch the HTTP route exposes. Fan-out covers the two
 * payout-permitting scopes (affiliate_agent, lottery).
 *
 * Status: hypothesis (research slice) — wiring the call-site into server
 * startup is owner-gated; see docs + LDR entry for the decision trail.
 */
import { setTimeout as sleep } from "node:timers/promises";
import type { PoolClient } from "pg";
import { runWithTenant, type TenantContext } from "../tenants/context.js";
import { PayoutService } from "./service.js";

export interface RailRelaySchedulerOptions {
  /** Management connection factory (lottorito_app scope) — tenant registry reads. */
  managementConnect: () => Promise<PoolClient>;
  /** Service factory per (tenant, scope) — production: the HTTP factory. */
  makeService: (ctx: TenantContext) => PayoutService;
  /** Interval between fan-out cycles in seconds (default 30, min 5). */
  intervalSeconds?: number;
  /** Max batches relayed per tenant per cycle (default 3). */
  maxBatchesPerTenant?: number;
  /** Batch size passed to relayInboxBatch (default 10, cap 50). */
  batchSize?: number;
  /** Lease seconds passed to relayInboxBatch (default 120, clamp 30..600). */
  leaseSeconds?: number;
  /** Stable worker identity — lease_owner in the inbox (default "rail-relay-scheduler"). */
  workerId?: string;
  /** AbortSignal for clean shutdown. */
  signal?: AbortSignal;
  /** Per-cycle error sink (default: console.error). */
  onError?: (tenantId: string, err: unknown) => void;
  /** Called after each per-tenant cycle with its outcome. */
  onTenantCycle?: (outcome: TenantRelayOutcome) => void;
}

export interface TenantRelayOutcome {
  tenantId: string;
  productScope: string;
  claimed: number;
  applied: number;
  stale: number;
  contradictory: number;
  failed: number;
  deadLettered: number;
  batches: number;
  error?: string;
}

export const PAYOUT_SCOPES: Array<TenantContext["productScope"]> = ["affiliate_agent", "lottery"];

/** Read tenant ids from the platform registry (management scope). */
export async function listTenantIds(mgmt: PoolClient): Promise<string[]> {
  const r = await mgmt.query<{ id: string }>("SELECT id FROM platform.tenants ORDER BY id");
  return r.rows.map((row) => String(row.id));
}

/**
 * One fan-out cycle: enumerate tenants, relay each tenant's inbox in its
 * own authenticated context. Per-tenant isolation: a thrown error is
 * captured per tenant; remaining tenants still run. Per tenant, batches
 * repeat while work remains (claimed > 0), up to maxBatchesPerTenant.
 */
export async function relayAllTenants(
  opts: Pick<RailRelaySchedulerOptions,
    "managementConnect" | "makeService" | "maxBatchesPerTenant" | "batchSize" |
    "leaseSeconds" | "workerId" | "onError" | "onTenantCycle">,
): Promise<TenantRelayOutcome[]> {
  const workerId = opts.workerId ?? "rail-relay-scheduler";
  const mgmt = await opts.managementConnect();
  let tenants: string[];
  try {
    tenants = await listTenantIds(mgmt);
  } finally {
    (mgmt as unknown as { end: () => Promise<void> }).end();
  }
  const outcomes: TenantRelayOutcome[] = [];
  for (const tenantId of tenants) {
    for (const scope of PAYOUT_SCOPES) {
      const ctx: TenantContext = { tenantId, subject: `scheduler:${workerId}`, productScope: scope };
      const outcome: TenantRelayOutcome = {
        tenantId, productScope: scope,
        claimed: 0, applied: 0, stale: 0, contradictory: 0, failed: 0,
        deadLettered: 0, batches: 0,
      };
      try {
        const svc = opts.makeService(ctx);
        const maxBatches = opts.maxBatchesPerTenant ?? 3;
        for (let b = 0; b < maxBatches; b++) {
          const r = await runWithTenant(ctx, () => svc.relayInboxBatch({
            workerId,
            ...(opts.batchSize !== undefined ? { batchSize: opts.batchSize } : {}),
            ...(opts.leaseSeconds !== undefined ? { leaseSeconds: opts.leaseSeconds } : {}),
          }));
          outcome.batches++;
          outcome.claimed += r.claimed;
          outcome.applied += r.applied;
          outcome.stale += r.stale;
          outcome.contradictory += r.contradictory;
          outcome.failed += r.failed;
          outcome.deadLettered += r.deadLettered.length;
          if (r.claimed === 0) break; // tenant drained — do not spin
        }
      } catch (err) {
        outcome.error = (err as Error).message;
        opts.onError?.(tenantId, err);
      }
      opts.onTenantCycle?.(outcome);
      outcomes.push(outcome);
    }
  }
  return outcomes;
}

/**
 * The scheduler loop: self-scheduling, non-overlapping, abortable. The
 * next cycle starts `intervalSeconds` after the previous one ENDS (not
 * from a fixed grid) — overlap is structurally impossible; a slower cycle
 * simply delays the next one. Returns a stop() handle (the AbortSignal
 * also stops it).
 */
export function startRailRelayScheduler(opts: RailRelaySchedulerOptions): { stop: () => void } {
  const intervalMs = Math.max(opts.intervalSeconds ?? 30, 5) * 1000;
  const signal = opts.signal;
  let stopped = false;
  let current: Promise<void> | undefined;

  async function loop(): Promise<void> {
    while (!stopped && !signal?.aborted) {
      current = relayAllTenants(opts).catch((err) => {
        opts.onError?.("*", err);
      }).then(() => undefined);
      await current;
      if (stopped || signal?.aborted) break;
      await sleep(intervalMs, undefined, { signal } as never).catch(() => {});
    }
  }

  void loop();
  return {
    stop: () => {
      stopped = true;
    },
  };
}
