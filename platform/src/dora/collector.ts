/**
 * DORA metrics GitHub collector — stage-1 implementation against the real
 * repository records (ADR-005 / LOT-OPS-007).
 *
 * Uses the GitHub REST API through Node 22's built-in fetch — no extra
 * dependencies. Tags come from PR labels:
 *   dora:failed  — the deployment (merge to main) caused a production incident
 *   dora:rework  — incident-driven unplanned deployment
 *
 * Evidence discipline: read-only API access; nothing is written back.
 */
import { computeDoraReport, type DoraReport, type DeploymentRecord, type IncidentRecord, type PullRecord } from "./metrics.js";

// Optional corporate-proxy support: when http(s)_proxy is set and undici is
// available, requests go through undici's own fetch+ProxyAgent pair (mixing
// a standalone ProxyAgent with the global fetch breaks on version drift).
type FetchFn = (url: string, init: { headers: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
const PROXY = process.env.https_proxy ?? process.env.HTTPS_PROXY ?? process.env.http_proxy ?? "";
let doFetch: FetchFn = async (url, init) => {
  const res = await fetch(url, { headers: init.headers });
  return { ok: res.ok, status: res.status, json: () => res.json() };
};
if (PROXY) {
  try {
    const undici = await import("undici");
    const agent = new undici.ProxyAgent(PROXY);
    doFetch = async (url, init) => {
      const res = await undici.fetch(url, { headers: init.headers, dispatcher: agent });
      return { ok: res.ok, status: res.status, json: () => res.json() };
    };
  } catch { /* no undici — proceed direct */ }
}

async function fetchJson<T>(url: string, headers: Record<string, string>): Promise<T> {
  const res = await doFetch(url, { headers });
  if (!res.ok) throw new Error(`GitHub API ${res.status} on ${url}`);
  return (await res.json()) as T;
}

const FAILED_LABEL = "dora:failed";
const REWORK_LABEL = "dora:rework";
const REPO = process.env.LOT_REPO ?? "tecpey/lottorito-platform";

interface GhPull {
  number: number;
  merged_at: string | null;
  labels: { name: string }[];
}

interface GhCommit {
  commit: { author: { date: string } };
}

export interface DoraCollectOptions {
  token?: string;
  repo?: string;
  /** look-back window in days (default 30) */
  days?: number;
  /** cap on PRs fetched per page (default 100) */
  perPage?: number;
  /** max pages of closed PRs to walk (default 3) */
  maxPages?: number;
}

/** Fetch merged PRs of the repository over the look-back window and compute the report. */
export async function collectDoraFromGitHub(opts: DoraCollectOptions = {}): Promise<DoraReport> {
  const token = opts.token ?? process.env.GITHUB_TOKEN ?? "";
  const repo = opts.repo ?? REPO;
  const days = opts.days ?? 30;
  const perPage = opts.perPage ?? 100;
  const maxPages = opts.maxPages ?? 3;
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "lottorito-dora-collector",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const pulls: PullRecord[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const url = `https://api.github.com/repos/${repo}/pulls?state=closed&sort=updated&direction=desc&per_page=${perPage}&page=${page}`;
    const batch = await fetchJson<GhPull[]>(url, headers);
    for (const pr of batch) {
      if (!pr.merged_at) continue;
      if (pr.merged_at < since) continue;
      pulls.push({
        number: pr.number,
        mergedAt: pr.merged_at,
        labels: pr.labels.map((l) => l.name),
        commitTimes: [], // filled below
      });
    }
    if (batch.length < perPage) break;
  }

  // commit timestamps per PR (bounded: only merged PRs inside the window)
  for (const pr of pulls) {
    try {
      const commits = await fetchJson<GhCommit[]>(`https://api.github.com/repos/${repo}/pulls/${pr.number}/commits?per_page=100`, headers);
      pr.commitTimes = commits.map((c) => c.commit.author.date);
    } catch { /* degrade gracefully — counted unmeasurable */ }
  }

  const deployments: DeploymentRecord[] = pulls.map((p) => ({
    // stage-1 proxy: each merge to main is one production deployment
    deployedAt: p.mergedAt ?? "",
    rework: p.labels.includes(REWORK_LABEL),
  }));

  const incidents: IncidentRecord[] = []; // merges tagged dora:failed mark failures; restoration timestamps arrive with stage 2

  return computeDoraReport({ deployments, pulls, incidents, days });
}
