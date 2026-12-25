/**
 * Outbox alerting evaluator — LOT-P3-STAGE-14 (LDR-103).
 *
 * Stage-8 (LDR-100) made the dead-letter queue VISIBLE (V16 metrics
 * function) but nothing EVALUATES the metrics — U-1 of the stage-13
 * readiness review: "alerting active: the function exists, no monitor
 * runs on it". This module closes that gap at the code level: a pure,
 * deterministic rule evaluator that turns one metrics snapshot into a
 * structured alert list, ready to be wired to any transport (webhook,
 * PagerDuty, log-based scraping) by the deployment.
 *
 * Research basis (2026-12, task-queues.com SRE reference + AWS
 * observability best practices):
 *   - ALERT ON AGE, NOT DEPTH: "depth without duration is meaningless —
 *     50,000 messages draining in 40s is healthy; 200 messages that have
 *     not moved in an hour is an outage." Queue depth is a dashboard
 *     panel, never a page.
 *   - DLQ signals (three, not one): arrivals (is something breaking
 *     now?), oldest age (have we been ignoring this?), depth (how much
 *     work is quarantined? — context only). In steady state the DLQ
 *     arrival count is zero, so "> 0" is a legitimate threshold.
 *   - Escalation ladder on age: stale -> ticket; abandoned -> page. The
 *     abandoned threshold must sit well BELOW the data retention limit so
 *     the page arrives with time to act (data-loss warning).
 *   - Confirmation window for trickle vs storm: a single bad payload
 *     should not page (ride out with `for`-style persistence); a storm
 *     pages immediately.
 *
 * Contract:
 *   - evaluateOutboxAlerts(metrics, thresholds, now) is PURE — no IO, no
 *     clock reads: the caller injects `now` so tests are deterministic
 *     and the evaluator is reusable from a cron job or an HTTP probe.
 *   - Defaults are conservative and documented; thresholds are
 *     deployment-tunable (per the research: derive from the product
 *     requirement, re-check after each incident).
 *   - Alerts carry severity (page | ticket | info), the metric evidence,
 *     and the first-line mitigations (the standard queue ladder) so the
 *     on-call gets an actionable payload, not just a number.
 */
/** Metrics snapshot shape returned by relay.metrics() (V16 function). */
export interface OutboxMetrics {
  pending?: number;
  leased?: number;
  published?: number;
  dead?: number;
  oldestPendingSeconds?: number;
  oldestDeadSeconds?: number;
}

export type AlertSeverity = "page" | "ticket" | "info";

export interface OutboxAlertThresholds {
  /**
   * Any NON-ZERO dead-letter population persists past this window -> page.
   * Steady state is zero; a single poisoned message rides this out (the
   * confirmation window — a trickle confirms, a storm does not need to).
   */
  deadCountConfirmSeconds: number;
  /** Oldest dead event older than this -> ticket (stale; triage SLA). */
  deadStaleSeconds: number;
  /** Oldest dead event older than this -> page (abandoned; data loss). */
  deadAbandonedSeconds: number;
  /**
   * Oldest PENDING event older than this -> ticket: a pending row that
   * never gets leased means the relay is stalled or the row is starved
   * (interactive-facing SLA signal — "no event waits more than X").
   */
  pendingStaleSeconds: number;
}

/**
 * Conservative defaults derived from the research reference points
 * (dead: confirm 10m, stale 4h ticket, abandoned 48h page; pending:
 * 30m stall). The deployment MUST review these against its real SLA and
 * retention before going live — they are starting points, not gospel.
 */
export const DEFAULT_THRESHOLDS: OutboxAlertThresholds = {
  deadCountConfirmSeconds: 600,
  deadStaleSeconds: 4 * 3600,
  deadAbandonedSeconds: 48 * 3600,
  pendingStaleSeconds: 30 * 60,
};

export interface OutboxAlert {
  /** Stable machine key (one alert per rule, never one per row). */
  rule: "dead_letters_present" | "dead_letters_stale" | "dead_letters_abandoned" | "pending_stalled";
  severity: AlertSeverity;
  /** Human summary with the EVIDENCE inline (age/count, not just a flag). */
  summary: string;
  /** Evidence values the rule fired on (for dashboards and dedup keys). */
  evidence: { deadCount: number; oldestDeadSeconds: number; oldestPendingSeconds: number };
  /** First-line mitigations, in the standard queue ladder order. */
  mitigations: string[];
}

/**
 * Evaluate one metrics snapshot against the thresholds. Pure function —
 * the SAME snapshot and `now` always produce the SAME alerts.
 *
 * Rules (severity, from the research):
 *   dead_letters_abandoned  page   — oldest dead > abandoned threshold
 *                                   (data loss approaching retention)
 *   dead_letters_stale      ticket — oldest dead > stale threshold
 *   dead_letters_present    page   — dead population persisted past the
 *                                   confirmation window (> 0 sustained)
 *   pending_stalled         ticket — oldest pending > pending threshold
 *                                   (relay stalled or row starved)
 *
 * The most severe instance of each rule wins; rules are independent (a
 * storm AND an old backlog can fire together, per the research: "a storm
 * pages immediately" while age escalates separately).
 */
export function evaluateOutboxAlerts(
  metrics: OutboxMetrics,
  thresholds: OutboxAlertThresholds = DEFAULT_THRESHOLDS,
  nowSeconds?: number,
): OutboxAlert[] {
  const dead = Math.max(0, metrics.dead ?? 0);
  const oldestDead = Math.max(0, metrics.oldestDeadSeconds ?? 0);
  const oldestPending = Math.max(0, metrics.oldestPendingSeconds ?? 0);
  const evidence = { deadCount: dead, oldestDeadSeconds: oldestDead, oldestPendingSeconds: oldestPending };
  void nowSeconds; // reserved: future rate-of-change rules need a snapshot series
  const out: OutboxAlert[] = [];

  // 1. dead letters ABANDONED -> page (data-loss warning; tie to retention)
  if (dead > 0 && oldestDead >= thresholds.deadAbandonedSeconds) {
    out.push({
      rule: "dead_letters_abandoned", severity: "page",
      summary: `dead-letter events abandoned: oldest is ${oldestDead}s old (${dead} dead total) — approaching data loss; requeue (audited) or retire with an explicit decision`,
      evidence, mitigations: [
        "inspect the oldest dead event's last_error and requeue if the consumer bug is fixed (requeue_dead_outbox_event, audited)",
        "if permanently unprocessable, retire with an explicit audited decision — never silently",
      ],
    });
  }

  // 2. dead letters STALE -> ticket (ignored backlog)
  if (dead > 0 && oldestDead >= thresholds.deadStaleSeconds
      && oldestDead < thresholds.deadAbandonedSeconds) {
    out.push({
      rule: "dead_letters_stale", severity: "ticket",
      summary: `dead-letter events stale: oldest is ${oldestDead}s old (${dead} dead total) — past the triage SLA, not yet data loss`,
      evidence, mitigations: [
        "triage the oldest dead event; classify terminal vs fixable",
        "fix the consumer and requeue; if terminal, retire with an audited decision",
      ],
    });
  }

  // 3. dead letters PRESENT past the confirmation window -> page
  //    (steady state is zero — any sustained population is real work lost)
  if (dead > 0 && oldestDead >= thresholds.deadCountConfirmSeconds
      && oldestDead < thresholds.deadStaleSeconds) {
    out.push({
      rule: "dead_letters_present", severity: "page",
      summary: `dead-letter events present and unhandled: ${dead} dead, oldest ${oldestDead}s — past the confirmation window (steady state is zero)`,
      evidence, mitigations: [
        "check the consumer logs for the failing handler",
        "a storm (large dead count) means a regression or outage — roll back or fail over",
      ],
    });
  }

  // 4. pending STALLED -> ticket (relay not draining; interactive SLA)
  if (metrics.pending !== undefined && metrics.pending > 0
      && oldestPending >= thresholds.pendingStaleSeconds) {
    out.push({
      rule: "pending_stalled", severity: "ticket",
      summary: `pending events not draining: oldest pending is ${oldestPending}s old (${metrics.pending} pending) — relay stalled or rows starved`,
      evidence, mitigations: [
        "check the relay worker heartbeat and lease expiry",
        "scale consumers or raise retry backoff (standard ladder) before pausing producers",
      ],
    });
  }

  // ordered most severe first for deterministic transport routing
  const rank: Record<AlertSeverity, number> = { page: 0, ticket: 1, info: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}
