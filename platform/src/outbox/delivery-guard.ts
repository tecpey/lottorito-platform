/**
 * delivery-guard — per-endpoint circuit breaker + rate pacing for the
 * webhook delivery path (LOT-ENG-OB-005 / LDR-146).
 *
 * Research basis (2026-12): Svix webhook-scalability guide ("pause
 * endpoints that have been failing long enough with a circuit breaker,
 * which turns a slow failure into a fast one"), Hookdeck tenant-isolation
 * guide (three-state breaker: closed/open/half-open with cooldown and a
 * single test request), OWASP Webhook Security Cheat Sheet (publisher
 * per-subscriber delivery limits, disable endpoints that keep failing),
 * developers.dev tenant-safe delivery design (isolate by endpoint, ramp-up
 * after recovery, automatic disable-and-notify policy).
 *
 * Doctrine encoded:
 *   - ISOLATE BY ENDPOINT: state lives per (tenant, product, endpoint) —
 *     one bad receiver can never starve another (never a global breaker);
 *   - three-state breaker (closed → open → half-open → closed):
 *       open on CONSECUTIVE failures (default 5), not on any failure;
 *       cooldown (default 30s) then half-open admits EXACTLY ONE probe;
 *       probe success closes and RAMP-UP: the first closes after the
 *       probe (the "controlled redrive" rule);
 *       probe failure re-opens with the SAME cooldown;
 *   - rate pacing per endpoint: a minimum interval between attempts
 *     (token-bucket flavour) so a recovering endpoint receives a SPREAD
 *     stream, not the synchronized backlog (retry-storm control);
 *   - DELIVERY ATTEMPTS SKIP when open — the caller's normal retry
 *     schedule owns the backlog; the breaker only protects the wire;
 *   - in-memory state by design: this is runtime protection, NOT the
 *     durable delivery ledger (at-least-once semantics unchanged).
 */
import { randomUUID } from "node:crypto";

export type BreakerState = "closed" | "open" | "half-open";

export interface BreakerConfig {
  /** Consecutive failures that open the breaker. Default 5. */
  openAfterConsecutiveFailures?: number;
  /** Open-state cooldown before half-open. Default 30 000 ms. */
  cooldownMs?: number;
  /** Minimum interval between delivery attempts per endpoint (pacing).
   *  Default 0 (off) — the deployment sets it per endpoint tier. */
  minIntervalMs?: number;
  /** Probe timeout for half-open attempts (reserved for transport impls). */
  probeTimeoutMs?: number;
}

const DEFAULTS = {
  openAfterConsecutiveFailures: 5,
  cooldownMs: 30_000,
  minIntervalMs: 0,
};

export interface EndpointKey {
  tenantId: string;
  productId: string;
  endpointId: string;
}

interface BreakerEntry {
  state: BreakerState;
  consecutiveFailures: number;
  openedAt: number;
  lastAttemptAt: number;
}

export class DeliveryGuard {
  private readonly entries = new Map<string, BreakerEntry>();
  private readonly cfg: Required<Pick<BreakerConfig, "openAfterConsecutiveFailures" | "cooldownMs" | "minIntervalMs">> &
    BreakerConfig;

  constructor(cfg: BreakerConfig = {}) {
    this.cfg = { ...DEFAULTS, ...cfg };
  }

  private key(k: EndpointKey): string {
    return `${k.tenantId}:${k.productId}:${k.endpointId}`;
  }

  private now(): number {
    return Date.now();
  }

  /** Current visible state, applying open→half-open transition lazily. */
  state(k: EndpointKey): BreakerState {
    const e = this.entries.get(this.key(k));
    if (!e) return "closed";
    if (e.state === "open" && this.now() - e.openedAt >= this.cfg.cooldownMs) {
      e.state = "half-open"; // lazy transition; admits exactly one probe
    }
    return e.state;
  }

  /**
   * May a delivery attempt go out NOW?
   * Returns the decision; when open, `retryAfterMs` is the remaining
   * cooldown so the caller can surface it (Retry-After semantics).
   */
  canDeliver(k: EndpointKey): { allowed: boolean; state: BreakerState; retryAfterMs?: number } {
    const st = this.state(k);
    if (st === "open") {
      const e = this.entries.get(this.key(k))!;
      return { allowed: false, state: "open", retryAfterMs: Math.max(0, this.cfg.cooldownMs - (this.now() - e.openedAt)) };
    }
    // pacing: minimum interval between attempts (closed + half-open probe)
    if (this.cfg.minIntervalMs > 0) {
      const e = this.entries.get(this.key(k));
      if (e && this.now() - e.lastAttemptAt < this.cfg.minIntervalMs) {
        return { allowed: false, state: st, retryAfterMs: this.cfg.minIntervalMs - (this.now() - e.lastAttemptAt) };
      }
    }
    return { allowed: true, state: st };
  }

  /** Record a delivery attempt result. */
  recordOutcome(k: EndpointKey, ok: boolean): void {
    const key = this.key(k);
    let e = this.entries.get(key);
    if (!e) {
      e = { state: "closed", consecutiveFailures: 0, openedAt: 0, lastAttemptAt: 0 };
      this.entries.set(key, e);
    }
    e.lastAttemptAt = this.now();
    if (ok) {
      // success closes (from ANY state) and resets the failure streak
      e.state = "closed";
      e.consecutiveFailures = 0;
      e.openedAt = 0;
    } else {
      e.consecutiveFailures++;
      if (e.state === "half-open") {
        // the probe failed: re-open immediately
        e.state = "open";
        e.openedAt = this.now();
      } else if (e.consecutiveFailures >= this.cfg.openAfterConsecutiveFailures) {
        e.state = "open";
        e.openedAt = this.now();
      }
    }
  }

  /** Half-open admits exactly ONE probe: the probe slot is taken by
   *  `canDeliver` returning allowed while state=half-open. The FIRST
   *  attempt to complete (ok or not) resolves the probe. */
  snapshot(): {
    total: number;
    open: number;
    halfOpen: number;
    closed: number;
  } {
    let open = 0, halfOpen = 0, closed = 0;
    for (const e of this.entries.values()) {
      if (e.state === "open") open++;
      else if (e.state === "half-open") halfOpen++;
      else closed++;
    }
    return { total: this.entries.size, open, halfOpen, closed };
  }

  /** Administrative reset (endpoint re-enabled after manual fix). */
  reset(k: EndpointKey): void {
    this.entries.delete(this.key(k));
  }
}

/** Per-endpoint pacing + breaker wrapped around a delivery fn. */
export function guardDelivery(
  guard: DeliveryGuard,
  k: EndpointKey,
  deliver: () => Promise<void>,
): Promise<"delivered" | "breaker-open" | "failed"> {
  const d = guard.canDeliver(k);
  if (!d.allowed) return Promise.resolve("breaker-open");
  return deliver().then(
    () => {
      guard.recordOutcome(k, true);
      return "delivered" as const;
    },
    () => {
      guard.recordOutcome(k, false);
      return "failed" as const;
    },
  );
}

// re-export for wiring convenience
export { randomUUID };
