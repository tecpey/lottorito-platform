/**
 * Outbox alerting suite — LOT-P3-STAGE-14 (LDR-103).
 *
 * Pure evaluator tests: the SAME snapshot + thresholds ALWAYS produce the
 * SAME alerts (deterministic, no IO, no clock). Covers the research
 * contract:
 *   - alert on AGE, not depth (a deep-but-young queue never pages)
 *   - steady-state DLQ is zero -> any sustained population is real
 *   - escalation ladder: confirm -> stale (ticket) -> abandoned (page)
 *   - storm and stale fire INDEPENDENTLY (most severe first ordering)
 *   - healthy snapshot -> no alerts (silent when nothing is wrong)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateOutboxAlerts, DEFAULT_THRESHOLDS, type OutboxMetrics } from "../src/outbox/alerts.js";

const T = DEFAULT_THRESHOLDS;

test("A1. healthy snapshot -> no alerts (silent when nothing is wrong)", () => {
  const m: OutboxMetrics = { pending: 3, leased: 1, published: 500, dead: 0,
                             oldestPendingSeconds: 12, oldestDeadSeconds: 0 };
  const a = evaluateOutboxAlerts(m, T);
  assert.deepEqual(a, []);
});

test("A2. deep-but-young pending queue -> NO alert (depth is context, age is signal)", () => {
  const m: OutboxMetrics = { pending: 50000, leased: 0, published: 0, dead: 0,
                             oldestPendingSeconds: 4, oldestDeadSeconds: 0 };
  assert.deepEqual(evaluateOutboxAlerts(m, T), []);
});

test("A3. single dead event inside the confirmation window -> NO page (ride out a trickle)", () => {
  const m: OutboxMetrics = { pending: 0, leased: 0, published: 10, dead: 1,
                             oldestPendingSeconds: 0, oldestDeadSeconds: 120 };
  assert.deepEqual(evaluateOutboxAlerts(m, T), []);
});

test("A4. dead population past the confirmation window -> page (steady state is zero)", () => {
  const m: OutboxMetrics = { pending: 0, leased: 0, published: 10, dead: 2,
                             oldestPendingSeconds: 0, oldestDeadSeconds: 900 };
  const a = evaluateOutboxAlerts(m, T);
  assert.equal(a.length, 1);
  assert.equal(a[0]!.rule, "dead_letters_present");
  assert.equal(a[0]!.severity, "page");
  assert.match(a[0]!.summary, /2 dead, oldest 900s/);
  assert.ok(a[0]!.mitigations.length >= 2);
});

test("A5. stale dead (past triage SLA) -> ticket", () => {
  const m: OutboxMetrics = { pending: 0, leased: 0, published: 10, dead: 3,
                             oldestPendingSeconds: 0, oldestDeadSeconds: 5 * 3600 };
  const a = evaluateOutboxAlerts(m, T);
  assert.equal(a.length, 1);
  assert.equal(a[0]!.rule, "dead_letters_stale");
  assert.equal(a[0]!.severity, "ticket");
});

test("A6. abandoned dead (approaching data loss) -> page", () => {
  const m: OutboxMetrics = { pending: 0, leased: 0, published: 10, dead: 5,
                             oldestPendingSeconds: 0, oldestDeadSeconds: 50 * 3600 };
  const a = evaluateOutboxAlerts(m, T);
  assert.equal(a.length, 1);
  assert.equal(a[0]!.rule, "dead_letters_abandoned");
  assert.equal(a[0]!.severity, "page");
  assert.match(a[0]!.summary, /data loss/);
});

test("A7. stalled pending (relay not draining) -> ticket with evidence", () => {
  const m: OutboxMetrics = { pending: 200, leased: 0, published: 0, dead: 0,
                             oldestPendingSeconds: 45 * 60 };
  const a = evaluateOutboxAlerts(m, T);
  assert.equal(a.length, 1);
  assert.equal(a[0]!.rule, "pending_stalled");
  assert.equal(a[0]!.severity, "ticket");
  assert.match(a[0]!.summary, /200 pending/);
  assert.match(a[0]!.summary, /2700s/);
});

test("A8. independent rules co-fire; page sorts before ticket", () => {
  // dead past the confirmation window (page) + stalled pending (ticket):
  // the two rules are independent — both fire, page routes first
  const m: OutboxMetrics = { pending: 200, leased: 0, published: 10, dead: 2,
                             oldestPendingSeconds: 45 * 60, oldestDeadSeconds: 900 };
  const a = evaluateOutboxAlerts(m, T);
  assert.equal(a.length, 2);
  assert.equal(a[0]!.rule, "dead_letters_present"); // page first
  assert.equal(a[0]!.severity, "page");
  assert.equal(a[1]!.rule, "pending_stalled");      // then ticket
  assert.equal(a[1]!.severity, "ticket");
});

test("A9. determinism: same snapshot -> same alerts (pure function)", () => {
  const m: OutboxMetrics = { pending: 100, leased: 2, published: 900, dead: 1,
                             oldestPendingSeconds: 3600, oldestDeadSeconds: 7200 };
  const t2 = { ...T, deadCountConfirmSeconds: 3600, pendingStaleSeconds: 1800 };
  const a1 = evaluateOutboxAlerts(m, t2);
  const a2 = evaluateOutboxAlerts(m, t2);
  assert.deepEqual(a1, a2);
  // both pending_stalled (3600 >= 1800) and dead_letters_present fire
  const rules = a1.map(x => x.rule).sort();
  assert.deepEqual(rules, ["dead_letters_present", "pending_stalled"]);
});

test("A10. zero/undefined metrics never crash (defensive on partial snapshots)", () => {
  assert.deepEqual(evaluateOutboxAlerts({}, T), []);
  assert.deepEqual(evaluateOutboxAlerts({ dead: 0, oldestDeadSeconds: 0 }, T), []);
});
