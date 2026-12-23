/**
 * DORA metrics tests — pure computation invariants + collector mapping.
 * All fixtures are synthetic (node:test only, no network in the suite).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  deploymentFrequency,
  changeLeadTimeMedianHours,
  changeFailureRate,
  reworkRate,
  failedDeploymentRecoveryMedianHours,
  computeDoraReport,
} from "../src/dora/metrics.js";

test("deployment frequency: deployments per day", () => {
  const deps = [
    { deployedAt: "2026-12-20T10:00:00Z", rework: false },
    { deployedAt: "2026-12-20T11:00:00Z", rework: false },
    { deployedAt: "2026-12-21T09:00:00Z", rework: false },
  ];
  assert.equal(deploymentFrequency(deps, 3), 1); // 3 deployments / 3 days
  assert.equal(deploymentFrequency([], 5), 0);
  assert.throws(() => deploymentFrequency(deps, 0));
  assert.throws(() => deploymentFrequency(deps, -1));
});

test("change lead time: median with odd samples, unmeasurable accounting", () => {
  const pulls = [
    { number: 1, commitTimes: ["2026-12-22T10:00:00Z", "2026-12-22T11:00:00Z"], mergedAt: "2026-12-22T14:00:00Z", labels: [] }, // 4h (first commit)
    { number: 2, commitTimes: ["2026-12-22T09:00:00Z"], mergedAt: "2026-12-22T13:00:00Z", labels: [] }, // 4h
    { number: 3, commitTimes: ["2026-12-22T12:00:00Z"], mergedAt: "2026-12-22T12:30:00Z", labels: [] }, // 0.5h
    { number: 4, commitTimes: [], mergedAt: "2026-12-22T14:00:00Z", labels: [] }, // unmeasurable (no commits)
    { number: 5, commitTimes: ["2026-12-22T18:00:00Z"], mergedAt: "2026-12-22T17:00:00Z", labels: [] }, // skew → unmeasurable
    { number: 6, commitTimes: ["2026-12-22T10:00:00Z"], mergedAt: null, labels: [] }, // not merged → unmeasurable
  ];
  const r = changeLeadTimeMedianHours(pulls);
  // samples: 4h, 4h, 0.5h → median 4
  assert.equal(r.medianHours, 4);
  assert.equal(r.unmeasurable, 3);
});

test("change failure rate: label-based, merged-only", () => {
  const pulls = [
    { number: 1, commitTimes: [], mergedAt: "2026-12-22T10:00:00Z", labels: ["dora:failed"] },
    { number: 2, commitTimes: [], mergedAt: "2026-12-22T11:00:00Z", labels: [] },
    { number: 3, commitTimes: [], mergedAt: "2026-12-22T12:00:00Z", labels: ["dora:failed", "dora:rework"] },
    { number: 4, commitTimes: [], mergedAt: null, labels: ["dora:failed"] }, // not merged → excluded
  ];
  const r = changeFailureRate(pulls);
  assert.equal(r.total, 3);
  assert.equal(r.failed, 2);
  assert.ok(Math.abs(r.percent - 200 / 3) < 1e-9); // float-safe comparison
});

test("rework rate: incident-driven share of deployments", () => {
  const deps = [
    { deployedAt: "2026-12-21T10:00:00Z", rework: true },
    { deployedAt: "2026-12-21T11:00:00Z", rework: false },
    { deployedAt: "2026-12-22T10:00:00Z", rework: false },
    { deployedAt: "2026-12-22T11:00:00Z", rework: true },
  ];
  const r = reworkRate(deps);
  assert.equal(r.total, 4);
  assert.equal(r.rework, 2);
  assert.equal(r.percent, 50);
});

test("failed deployment recovery: median over restored incidents only", () => {
  const incidents = [
    { startedAt: "2026-12-22T10:00:00Z", restoredAt: "2026-12-22T11:30:00Z" }, // 1.5h
    { startedAt: "2026-12-22T09:00:00Z", restoredAt: "2026-12-22T10:00:00Z" }, // 1h
    { startedAt: "2026-12-22T08:00:00Z", restoredAt: null }, // unmeasurable (open)
  ];
  const r = failedDeploymentRecoveryMedianHours(incidents);
  assert.equal(r.medianHours, 1.25);
  assert.equal(r.unmeasurable, 1);
});

test("computeDoraReport: end-to-end + positioning + data quality", () => {
  const base = 1_766_000_000_000; // fixed epoch ms
  const iso = (ms: number) => new Date(base + ms).toISOString();
  const report = computeDoraReport({
    days: 2,
    deployments: [
      { deployedAt: iso(0), rework: false },
      { deployedAt: iso(6 * 3_600_000), rework: true },
    ],
    pulls: [
      { number: 1, commitTimes: [iso(0)], mergedAt: iso(2 * 3_600_000), labels: [] },
      { number: 2, commitTimes: [iso(0)], mergedAt: iso(4 * 3_600_000), labels: ["dora:failed"] },
    ],
    incidents: [{ startedAt: iso(4 * 3_600_000), restoredAt: iso(5 * 3_600_000) }],
  });
  assert.equal(report.deploymentFrequencyPerDay, 1); // 2 deployments / 2 days
  assert.equal(report.changeLeadTimeMedianHours, 3); // median(2, 4)
  assert.equal(report.changeFailureRatePercent, 50);
  assert.equal(report.deploymentReworkRatePercent, 50);
  assert.equal(report.failedDeploymentRecoveryMedianHours, 1);
  assert.equal(report.dataQuality.deployments, 2);
  assert.equal(report.dataQuality.mergedPulls, 2);
  assert.equal(report.dataQuality.unmeasurableLeadTime, 0);
  assert.equal(report.dataQuality.unmeasurableRecovery, 0);
  assert.equal(report.positioning["deployment-frequency"], "best range (on demand)");
  assert.equal(report.positioning["change-failure-rate"], "above best band");
});

test("computeDoraReport: empty data reports NaN metrics with 'no data' positioning", () => {
  const report = computeDoraReport({ deployments: [], pulls: [], incidents: [], days: 7 });
  assert.equal(report.deploymentFrequencyPerDay, 0);
  assert.ok(Number.isNaN(report.changeLeadTimeMedianHours));
  assert.ok(Number.isNaN(report.changeFailureRatePercent));
  assert.equal(report.positioning["change-lead-time"], "no data");
  assert.equal(report.dataQuality.unmeasurableLeadTime, 0);
});
