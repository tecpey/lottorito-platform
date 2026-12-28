/**
 * railRelayWiring — g14 slice 1: server startup wiring for the rail relay
 * scheduler (LOT-ENG-PAYOUT-023, closes LDR-130's owner-gated gap).
 *
 * Lifecycle per the Fastify v5 shutdown lifecycle (deep research Dec
 * 2026): fastify.close() stops listening → drains in-flight requests →
 * runs onClose hooks — so onClose is the safe place to stop the
 * scheduler; the AbortSignal is the scheduler's own stop path.
 *
 * Design decisions:
 *  - IN-PROCESS by default (single server process today); a RAIL_RELAY_
 *    DISABLED=1 env switch provides the kill path without a deploy-time
 *    code change — the operator-level "one runner" guarantee: operators
 *    must ensure only one server process per staging cell runs with the
 *    scheduler enabled (multi-replica deployments need the external
 *    runner pattern, documented as a follow-up).
 *  - The scheduler uses the SAME tenant pool registry HTTP uses (via the
 *    authenticated-scope factory), so pools are shared, credentials are
 *    not re-minted and revoke stays fail-closed.
 *  - Interval/batch sizes default to the scheduler module's conservative
 *    values; RAIL_RELAY_INTERVAL_SECONDS overrides for ops.
 *  - Observability: every per-tenant outcome is logged; failures never
 *    kill the loop (fail-open scheduling, fail-closed data access).
 */
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import { TenantContext } from "../tenants/context.js";
import { PayoutService } from "./service.js";
import { startRailRelayScheduler } from "./rail-scheduler.js";

export interface RailRelayWiringOptions {
  /** Management connection factory (lottorito_app scope) — registry reads. */
  managementConnect: () => Promise<PoolClient>;
  /** Service factory per ctx — production: registry-backed, same as HTTP. */
  makeService: (ctx: TenantContext) => PayoutService;
  /** Interval override (seconds). Default: scheduler module default (30). */
  intervalSeconds?: number;
  /** Stable worker id (default rail-relay-scheduler). */
  workerId?: string;
  /** Env switch / flag to disable (default: RAIL_RELAY_DISABLED env). */
  disabled?: boolean;
  /** Log sink (default console). */
  log?: (msg: string) => void;
}

export interface RailRelayWiringHandle {
  /** Whether the scheduler actually started. */
  started: boolean;
  /** Stop the scheduler (idempotent). */
  stop: () => void;
}

/**
 * Wire the scheduler into a Fastify server lifecycle. MUST be called
 * BEFORE the first request / app.ready() — Fastify freezes hooks once
 * the instance has started (FST_ERR_INSTANCE_ALREADY_LISTENING). The
 * natural call-site is right after buildServer() returns, before
 * listen(). Returns the handle; `app.close()` also stops the scheduler
 * via the onClose hook.
 */
export function wireRailRelayScheduler(app: FastifyInstance,
                                      opts: RailRelayWiringOptions): RailRelayWiringHandle {
  const log = opts.log ?? ((m: string) => console.log(`[rail-relay] ${m}`));
  const disabled = opts.disabled ??
    (process.env.RAIL_RELAY_DISABLED === "1" || process.env.RAIL_RELAY_DISABLED === "true");
  const intervalSeconds = opts.intervalSeconds ??
    (process.env.RAIL_RELAY_INTERVAL_SECONDS ? Number(process.env.RAIL_RELAY_INTERVAL_SECONDS) : undefined);
  const controller = new AbortController();
  let handle: { stop: () => void } | undefined;
  let started = false;

  if (!disabled) {
    handle = startRailRelayScheduler({
      managementConnect: opts.managementConnect,
      makeService: opts.makeService,
      ...(intervalSeconds !== undefined ? { intervalSeconds } : {}),
      ...(opts.workerId !== undefined ? { workerId: opts.workerId } : {}),
      signal: controller.signal,
      onError: (tenantId, err) => log(`tenant ${tenantId} cycle error: ${(err as Error).message}`),
      onTenantCycle: (o) => {
        if (o.claimed > 0 || o.error) {
          log(`tenant ${o.tenantId}/${o.productScope}: claimed=${o.claimed} applied=${o.applied}` +
              (o.error ? ` error=${o.error}` : ""));
        }
      },
    });
    started = true;
    log(`scheduler started (interval=${intervalSeconds ?? 30}s, worker=${opts.workerId ?? "rail-relay-scheduler"})`);
  } else {
    log("scheduler disabled by flag/env");
  }

  // Fastify shutdown lifecycle: onClose runs after listening stops and
  // in-flight requests drain — the safe place to stop the loop.
  app.addHook("onClose", async () => {
    controller.abort();
    handle?.stop();
  });

  return { started, stop: () => { controller.abort(); handle?.stop(); } };
}
