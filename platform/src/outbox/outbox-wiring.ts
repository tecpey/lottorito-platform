/**
 * Outbox relay wiring — g18 slice (LOT-ENG-OB-001, LDR-135).
 *
 * Lifecycle wiring for the outbox relay scheduler, mirroring the
 * rail-relay wiring contract (LDR-133): the call-site contract is
 * PROVEN — Fastify freezes hooks at first request, so the scheduler
 * must be wired BETWEEN buildServer() and the FIRST request.
 *
 * Shutdown: onClose hook aborts the scheduler's AbortSignal. The loop's
 * next wait aborts; in-flight deliverBatch completes (its own bounded
 * lease protects it), then the server closes. At-least-once delivery
 * tolerates in-flight events being redelivered after crash — the
 * consumer inbox dedups.
 *
 * Kill switch: OUTBOX_RELAY_DISABLED=1 — operator disables without a
 * redeploy (same posture as RAIL_RELAY_DISABLED, LDR-133).
 * Interval: OUTBOX_RELAY_INTERVAL_SECONDS (default 15, clamp 5..3600).
 */
import type { FastifyInstance } from "fastify";
import { OutboxRelayScheduler, type OutboxRelaySchedulerOptions } from "./outbox-scheduler.js";

export interface WireOutboxRelaySchedulerOptions extends Omit<OutboxRelaySchedulerOptions, "intervalSeconds" | "signal"> {
  /** Default: process.env.OUTBOX_RELAY_DISABLED === "1". */
  disabled?: boolean;
  /** Seconds between fan-out cycles. Default: env OUTBOX_RELAY_INTERVAL_SECONDS or 15 (clamp 5..3600). */
  intervalSeconds?: number;
}

export interface WireOutboxRelaySchedulerResult {
  scheduler: OutboxRelayScheduler | null;
  /** Resolves after the scheduler's signal is aborted (loop drains). */
  stop(): Promise<void>;
}

function parseIntervalSeconds(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(3600, Math.max(5, Math.floor(n)));
}

export function wireOutboxRelayScheduler(
  app: FastifyInstance,
  opts: WireOutboxRelaySchedulerOptions,
): WireOutboxRelaySchedulerResult {
  const disabled = opts.disabled ?? process.env.OUTBOX_RELAY_DISABLED === "1";
  if (disabled) {
    return { scheduler: null, stop: async () => {} };
  }

  const controller = new AbortController();
  const { disabled: _d, intervalSeconds: _i, ...schedulerOpts } = opts;
  const scheduler = new OutboxRelayScheduler({
    ...schedulerOpts,
    intervalSeconds: parseIntervalSeconds(
      _i !== undefined ? String(_i) : process.env.OUTBOX_RELAY_INTERVAL_SECONDS, 15),
    signal: controller.signal,
  });
  scheduler.start();

  // Fastify v5 lifecycle: onClose runs after connections drain — the safe
  // release point (LDR-133 research). A wiring attempt AFTER the first
  // request throws FST_ERR_INSTANCE_ALREADY_LISTENING — call BEFORE.
  app.addHook("onClose", async () => {
    controller.abort();
  });

  return {
    scheduler,
    stop: async () => {
      controller.abort();
    },
  };
}
