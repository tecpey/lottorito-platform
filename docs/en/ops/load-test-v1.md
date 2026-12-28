# Load Test (Prod-Shaped, 2x Peak) v1

**Document ID:** LOT-OPS-015 | **Version:** 1.0.0 | **Status:** Implemented | **Migration:** none

## Purpose

Deployment-checklist item 3 of the Production Readiness Review (LOT-OPS-011). Research basis: navtutorial API-performance guide (percentiles + throughput + error rate define capacity; define broken before you start), loadfocus autocannon tutorial (threshold wrapper fails the run), OphirPay PERFORMANCE.md doctrine (mixed prod-shaped workload through REAL route handlers; thresholds as a hand-maintained policy file; CI-optional developer-run gate).

## Harness (`platform/bench/loadtest.ts`)

- REAL production-shaped server (`buildProductionServer`: fail-closed identity, tenant pool registry, payout routes, metrics) on a REAL PostgreSQL — never a mock.
- Prod-shaped route mix through real handlers: `/healthz` (plain), `/metrics` (collector fan-out), `/whoami` (auth + identity-cache + ALS tenant binding) — the authenticated route IS the tenant-resolution path.
- Step ladder: baseline 10c → peak 50c → **2x peak 100c** (gated) → 150c stress (observe only, never gated).
- Best-of-N samples (default 2) for shared-runner noise; latency thresholds apply a documented margin (OphirPay doctrine); **error rate stays ABSOLUTE** (a single 5xx fails the level).
- Policy file `platform/bench/baselines.json` is AUTHORITATIVE (no silent merge with defaults); thresholds are deliberate, not recorded.

## VERIFIED evidence (2026-12-28, real PostgreSQL, best-of-2 × 8s)

```
healthz@100c  rps=1499 p95=122ms p99=161ms err=0%
metrics@100c  rps= 763 p95=319ms p99=512ms err=0%
whoami@100c   rps=2063 p95= 84ms p99= 90ms err=0%
LOAD TEST PASS — all SLO thresholds held through 2x peak
```

## Engineering finding fixed by the harness (LDR-148)

The harness exposed a REAL defect: `/metrics` was ~27 rps with multi-second p99 under load — every scrape opened fresh management connections per DB-backed source. Fix: DB-backed sources (outbox/rail age signals) moved OFF the scrape path into `collectDbMetrics()` driven by a background interval loop (`startDbMetricsLoop`, 5s, unref'd, stopped on shutdown); the scrape path collects in-memory sources only and renders — **/metrics: 27 → 763+ rps at 100c**. G26 updated for the new split (5/5).

## Operational rules

- CI-optional developer-run gate: run before merging changes to hot paths (server wiring, metrics, identity, pool registry); never against production or third parties.
- Update `baselines.json` deliberately when behavior intentionally changes; the stress level documents the knee, it does not gate.
- Capacity summary for planning: through 100 concurrent, ≥763 rps on the worst route with 0 errors in the gated ladder; knee first visible at 150c stress (p99 tail growth).
