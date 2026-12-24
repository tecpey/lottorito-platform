/**
 * Outbox relay worker — per ADR-003 Stage A (LOT-TECH-ADR-002).
 * Planned extraction from the CI-verified P-03C/D relay pattern.
 *
 * Delivery semantics (deep-research-aligned): AT-LEAST-ONCE with
 * lease + fencing token (lease_token regenerated per claim; ack/nack
 * accepted only for the current lease), bounded attempts with
 * dead-letter quarantine, and consumer-inbox idempotency.
 * ORDERING IS NOT GUARANTEED: claim() returns events in created_at order,
 * but concurrent workers may deliver out of order — consumers needing
 * order must enforce it themselves (per-aggregate sequencing). The
 * contract is at-least-once + consumer-inbox idempotency, NOT ordered
 * delivery and NOT exactly-once (OB-3, LDR-100).
 * The tenant identity comes from the pool GUCs — never from arguments.
 */
import type { PoolClient } from "pg";
import { requireTenant } from "../tenants/context.js";

export interface OutboxClaim {
  event_id: string;
  aggregate_id: string;
  event_type: string;
  payload: unknown;
  attempt: number;
  lease_token: string;
  lease_until: string;
}

export interface RelayOptions {
  batchSize?: number;      // 1..100
  leaseSeconds?: number;   // 1..300, must exceed publish timeout
  workerId: string;        // /^[A-Za-z0-9._:-]{1,80}$/
  retrySeconds?: number;   // nack backoff (0..86400)
}

export interface RelayResult {
  eventId: string;
  outcome: "published" | "published_unacknowledged" | "stale" | "pending" | "dead";
}

/** Validate options fail-closed (mirrors the SQL-side checks). */
export function assertRelayOptions(o: RelayOptions): void {
  if (!/^[A-Za-z0-9._:-]{1,80}$/.test(o.workerId)) throw new Error("workerId is invalid");
  const bs = o.batchSize ?? 10;
  const ls = o.leaseSeconds ?? 30;
  if (!Number.isInteger(bs) || bs < 1 || bs > 100) throw new Error("batchSize must be 1..100");
  if (!Number.isInteger(ls) || ls < 1 || ls > 300) throw new Error("leaseSeconds must be 1..300");
}

export class OutboxRelay {
  constructor(
    private readonly connect: () => Promise<PoolClient>,
    private readonly release: (c: PoolClient) => void,
  ) {}

  /** Claim a batch: short transaction, lease persisted before COMMIT. */
  async claim(opts: RelayOptions): Promise<OutboxClaim[]> {
    assertRelayOptions(opts);
    requireTenant(); // repository code must run inside tenant scope
    const c = await this.connect();
    try {
      const r = await c.query<OutboxClaim>(
        "SELECT * FROM claim_outbox_events($1,$2,$3)",
        [opts.batchSize ?? 10, opts.leaseSeconds ?? 30, opts.workerId],
      );
      return r.rows;
    } finally { this.release(c); }
  }

  /** Ack only if the lease token still matches (fenced finalize). */
  async ack(eventId: string, leaseToken: string): Promise<boolean> {
    const c = await this.connect();
    try {
      const r = await c.query<{ acknowledged: boolean }>(
        "SELECT ack_outbox_event($1,$2) AS acknowledged", [eventId, leaseToken]);
      return r.rows[0]?.acknowledged === true;
    } finally { this.release(c); }
  }

  /** Nack: bounded retry with backoff, or dead-letter on attempt exhaustion. */
  async nack(eventId: string, leaseToken: string, error: unknown, retrySeconds = 5): Promise<string> {
    const msg = error instanceof Error ? error.message.slice(0, 1000) : String(error).slice(0, 1000);
    const c = await this.connect();
    try {
      const r = await c.query<{ outcome: string }>(
        "SELECT nack_outbox_event($1,$2,$3,$4) AS outcome",
        [eventId, leaseToken, msg, retrySeconds]);
      return r.rows[0]?.outcome ?? "stale";
    } finally { this.release(c); }
  }

  /** Idempotent consumption receipt (consumer inbox). */
  async consume(consumerName: string, eventId: string): Promise<boolean> {
    if (!/^[A-Za-z0-9._:-]{1,80}$/.test(consumerName)) throw new Error("consumerName is invalid");
    const c = await this.connect();
    try {
      const r = await c.query<{ applied: boolean }>(
        "SELECT consume_outbox_event($1,$2) AS applied", [consumerName, eventId]);
      return r.rows[0]?.applied === true;
    } finally { this.release(c); }
  }

  /** OB-1 (LDR-100): per-status counts + oldest pending/dead ages. */
  async metrics(): Promise<Record<string, number>> {
    requireTenant();
    const c = await this.connect();
    try {
      const r = await c.query<{ outbox_delivery_metrics: Record<string, number> }>(
        "SELECT outbox_delivery_metrics() AS outbox_delivery_metrics");
      return r.rows[0]?.outbox_delivery_metrics ?? {};
    } finally { this.release(c); }
  }

  /**
   * OB-2 (LDR-100): audited dead-letter replay — dead -> pending with
   * attempts reset; actor + note are mandatory and append-only audited.
   */
  async requeueDead(eventId: string, actor: string, note: string): Promise<Record<string, unknown>> {
    requireTenant();
    const c = await this.connect();
    try {
      const r = await c.query<{ requeue_dead_outbox_event: Record<string, unknown> }>(
        "SELECT requeue_dead_outbox_event($1,$2,$3) AS requeue_dead_outbox_event",
        [eventId, actor, note]);
      return r.rows[0]?.requeue_dead_outbox_event ?? {};
    } finally { this.release(c); }
  }

  /**
   * Full delivery cycle: claim → publish (outside tx) → fenced ack/nack.
   * publish() failures never abort the batch; each event classified separately.
   */
  async deliverBatch(
    publish: (event: OutboxClaim) => Promise<void>,
    opts: RelayOptions,
  ): Promise<RelayResult[]> {
    assertRelayOptions(opts);
    const events = await this.claim(opts);
    const results: RelayResult[] = [];
    for (const event of events) {
      try {
        await publish(event);
        const ok = await this.ack(event.event_id, event.lease_token);
        results.push({ eventId: event.event_id, outcome: ok ? "published" : "published_unacknowledged" });
      } catch (err) {
        const outcome = await this.nack(event.event_id, event.lease_token, err, opts.retrySeconds ?? 5);
        results.push({ eventId: event.event_id, outcome: outcome as RelayResult["outcome"] });
      }
    }
    return results;
  }
}
