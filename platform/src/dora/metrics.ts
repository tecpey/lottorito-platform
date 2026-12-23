/**
 * DORA delivery metrics — pure computation layer (ADR-005 / LOT-OPS-007).
 *
 * Research basis (2025-2026, dora.dev + IBM + groundcover):
 *  - the current model has FIVE metrics in two factors:
 *      throughput:  deployment frequency, change lead time,
 *                   failed deployment recovery time (moved to throughput in 2024)
 *      instability: change failure rate, deployment rework rate (added 2024)
 *  - 2023: MTTR was renamed Failed Deployment Recovery Time — only
 *    deployment-caused failures count, external outages are excluded;
 *  - 2025: the fixed Elite/High/Medium/Low tiers were retired in favour of
 *    response distributions — this module therefore reports each metric's
 *    position against the published best/common response ranges instead of
 *    assigning a fixed tier;
 *  - medians are used for lead time and recovery time to reduce the
 *    influence of extreme values (groundcover formula table, 2026-12).
 *
 * Data sources (this slice, stage 1): GitHub PR/deployment records.
 * Stage 2 (runtime OTel traces via @fastify/otel) is deliberately gated on
 * the observability-vendor decision, which is owner-gated per ADR-004 —
 * instrumenting runtime without a destination backend would be wasted scope.
 */

export interface PullRecord {
  /** PR number */
  number: number;
  /** ISO timestamps of the commits in the PR, ascending */
  commitTimes: string[];
  /** ISO timestamp the PR was merged to the production branch */
  mergedAt: string | null;
  /** DORA tagging labels carried by the PR */
  labels: string[];
}

export interface DeploymentRecord {
  /** ISO timestamp of a successful production deployment */
  deployedAt: string;
  /** true when the deployment was an incident-driven unplanned fix */
  rework: boolean;
}

export interface IncidentRecord {
  /** ISO timestamp the deployment-caused failure was detected */
  startedAt: string;
  /** ISO timestamp service was restored */
  restoredAt: string | null;
}

const FAILED_LABEL = "dora:failed";
const REWORK_LABEL = "dora:rework";
const HOUR = 3_600_000;

function median(values: number[]): number {
  if (values.length === 0) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function isFiniteIso(t: string): boolean {
  return Number.isFinite(Date.parse(t));
}

/** Deployment frequency: successful production deployments per day. */
export function deploymentFrequency(deployments: DeploymentRecord[], days: number): number {
  if (!Number.isFinite(days) || days <= 0) throw new Error("days must be a positive number");
  const ok = deployments.filter((d) => isFiniteIso(d.deployedAt));
  return ok.length / days;
}

/**
 * Change lead time (median hours): first commit of the merged PR → merge.
 * PRs without commits or without a merge timestamp are excluded (and counted
 * as unmeasurable so callers can detect data-quality gaps).
 */
export function changeLeadTimeMedianHours(pulls: PullRecord[]): { medianHours: number; unmeasurable: number } {
  const samples: number[] = [];
  let unmeasurable = 0;
  for (const pr of pulls) {
    if (!pr.mergedAt || !isFiniteIso(pr.mergedAt) || pr.commitTimes.length === 0) {
      unmeasurable += 1;
      continue;
    }
    const first = [...pr.commitTimes].sort((a, b) => Date.parse(a) - Date.parse(b))[0]!;
    if (!isFiniteIso(first)) { unmeasurable += 1; continue; }
    const h = (Date.parse(pr.mergedAt) - Date.parse(first)) / HOUR;
    if (h < 0) { unmeasurable += 1; continue; } // clock skew / bad data — never report
    samples.push(h);
  }
  return { medianHours: samples.length ? median(samples) : NaN, unmeasurable };
}

/** Change failure rate (%): merged PRs tagged dora:failed ÷ all merged. */
export function changeFailureRate(pulls: PullRecord[]): { percent: number; failed: number; total: number } {
  const merged = pulls.filter((p) => p.mergedAt);
  const failed = merged.filter((p) => p.labels.includes(FAILED_LABEL)).length;
  return {
    percent: merged.length ? (failed / merged.length) * 100 : NaN,
    failed,
    total: merged.length,
  };
}

/** Deployment rework rate (%): incident-driven deployments ÷ all deployments. */
export function reworkRate(deployments: DeploymentRecord[]): { percent: number; rework: number; total: number } {
  const rework = deployments.filter((d) => d.rework).length;
  return {
    percent: deployments.length ? (rework / deployments.length) * 100 : NaN,
    rework,
    total: deployments.length,
  };
}

/** Failed deployment recovery time (median hours): only deployment-caused
 * incidents with a recorded restoration are measurable (2023 redefinition). */
export function failedDeploymentRecoveryMedianHours(incidents: IncidentRecord[]): { medianHours: number; unmeasurable: number } {
  const samples: number[] = [];
  let unmeasurable = 0;
  for (const i of incidents) {
    if (!i.restoredAt || !isFiniteIso(i.startedAt) || !isFiniteIso(i.restoredAt)) { unmeasurable += 1; continue; }
    const h = (Date.parse(i.restoredAt) - Date.parse(i.startedAt)) / HOUR;
    if (h < 0) { unmeasurable += 1; continue; }
    samples.push(h);
  }
  return { medianHours: samples.length ? median(samples) : NaN, unmeasurable };
}

export interface DoraReport {
  deploymentFrequencyPerDay: number;
  changeLeadTimeMedianHours: number;
  failedDeploymentRecoveryMedianHours: number;
  changeFailureRatePercent: number;
  deploymentReworkRatePercent: number;
  dataQuality: { unmeasurableLeadTime: number; unmeasurableRecovery: number; deployments: number; mergedPulls: number };
  /** Position against the 2025 published response ranges (no fixed tiers). */
  positioning: Record<string, string>;
}

const BEST_RANGES: Record<string, (v: number) => boolean> = {
  "deployment-frequency": (v) => v >= 1, // on demand: ~1+/day
  "change-lead-time": (v) => v < 1, // < 1 hour
  "failed-deployment-recovery-time": (v) => v < 1, // < 1 hour
  "change-failure-rate": (v) => v <= 2, // 0-2% best band, 2025
  "deployment-rework-rate": (v) => v <= 2,
};

/** Position each metric against the 2025 best/common response ranges. */
export function positionAgainst2025(ranges: Partial<DoraReport>): Record<string, string> {
  const pos: Record<string, string> = {};
  const put = (key: string, v: number, best: string, common: string) => {
    if (!Number.isFinite(v)) { pos[key] = "no data"; return; }
    pos[key] = BEST_RANGES[key]?.(v) ? best : common;
  };
  put("deployment-frequency", ranges.deploymentFrequencyPerDay ?? NaN, "best range (on demand)", "below best range");
  put("change-lead-time", ranges.changeLeadTimeMedianHours ?? NaN, "best range (< 1 h)", "wider than best range");
  put("failed-deployment-recovery-time", ranges.failedDeploymentRecoveryMedianHours ?? NaN, "best range (< 1 h)", "wider than best range");
  put("change-failure-rate", ranges.changeFailureRatePercent ?? NaN, "best band (0-2%)", "above best band");
  put("deployment-rework-rate", ranges.deploymentReworkRatePercent ?? NaN, "best band (0-2%)", "above best band");
  return pos;
}

/** One-call report from the raw records. */
export function computeDoraReport(input: {
  deployments: DeploymentRecord[];
  pulls: PullRecord[];
  incidents: IncidentRecord[];
  days: number;
}): DoraReport {
  const df = deploymentFrequency(input.deployments, input.days);
  const lt = changeLeadTimeMedianHours(input.pulls);
  const rec = failedDeploymentRecoveryMedianHours(input.incidents);
  const cfr = changeFailureRate(input.pulls);
  const rw = reworkRate(input.deployments);
  const merged = input.pulls.filter((p) => p.mergedAt).length;
  return {
    deploymentFrequencyPerDay: df,
    changeLeadTimeMedianHours: lt.medianHours,
    failedDeploymentRecoveryMedianHours: rec.medianHours,
    changeFailureRatePercent: cfr.percent,
    deploymentReworkRatePercent: rw.percent,
    dataQuality: {
      unmeasurableLeadTime: lt.unmeasurable,
      unmeasurableRecovery: rec.unmeasurable,
      deployments: input.deployments.length,
      mergedPulls: merged,
    },
    positioning: positionAgainst2025({
      deploymentFrequencyPerDay: df,
      changeLeadTimeMedianHours: lt.medianHours,
      failedDeploymentRecoveryMedianHours: rec.medianHours,
      changeFailureRatePercent: cfr.percent,
      deploymentReworkRatePercent: rw.percent,
    }),
  };
}
