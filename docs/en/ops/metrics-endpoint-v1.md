# Metrics Endpoint & SLO Baseline v1

**Document ID:** LOT-OPS-012 | **Version:** 1.0.0 | **Status:** Implemented | **Migration:** none

## Purpose

Deployment-checklist item 2 of the Production Readiness Review (LOT-OPS-011): a metrics surface + SLO baseline. Research basis: Prometheus *Zen of Prometheus* and official alerting practices (prometheus.io/docs/practices), the RED method (Rate/Errors/Duration), and the SRE three-output rule (pages/tickets/logging).

## Contract

- **Zero new dependencies:** a typed registry renders the Prometheus text format (0.0.4) with correct escaping — counters, gauges, histograms (`_bucket`/`_sum`/`_count`).
- **Counters rule:** raw counters only; Prometheus derives rates with `rate()`.
- **Cardinality discipline:** every label BOUNDED — the route label is the route PATTERN (`routeOptions.url`), never the raw path (tested: a raw path never appears as a label value). No tenant ids, no endpoint ids, no URLs.
- **Security:** `/metrics` is unauthenticated but read-only, registered OUTSIDE the authenticated scope (health-scope encapsulation, ADR-009); exposes NO tenant identifiers and NO secrets (tested).
- **Collector never fails the scrape:** each source is individually try/caught; a dead DB degrades the gauges, never the endpoint.

## Exposed metrics

| Metric | Type | Labels | Meaning |
|---|---|---|---|
| lottorito_build_info | gauge | version | running build |
| lottorito_http_requests_total | counter | method, route, code | RED R/E |
| lottorito_http_request_duration_seconds | histogram | method, route | RED D (10 buckets, 5ms..5s) |
| lottorito_outbox_pending / leased / published / dead | gauge | — | V16 delivery state (depth = context) |
| lottorito_outbox_oldest_pending_seconds / oldest_dead_seconds | gauge | — | AGE = the page signal (LDR-103 doctrine) |
| lottorito_rail_submitted_stale / in_transit_stale | gauge | — | rail payouts past the stale/unknown-outcome windows |
| lottorito_identity_cache_size / hits / misses / stale_drops | gauge | — | LDR-138 cache behaviour |
| lottorito_tenant_pools_open | gauge | — | pool registry size |
| lottorito_relay_scheduler_up | gauge | loop, state | scheduler liveness (outbox/rail) |

## SLO baseline (alerts on burn, not on every 500)

| SLI | Objective | Page signal |
|---|---|---|
| API availability (non-5xx) | 99.9% monthly | fast-burn 14.4× (5m) |
| Delivery lag (oldest pending) | < 60s | age > 300s → page; 60..300s → ticket |
| Dead-letter population | 0 | non-zero persisting past the confirmation window → page (LDR-103) |
| Identity denial rate | < 0.1% | sustained elevation → investigate (may be an attack) |

Burn-rate alerts follow the Prometheus practice: page on fast burn, ticket on slow burn — depth gauges are dashboard panels, never pages.

## Wiring

`buildProductionServer({ metrics: true })` — builds the registry, attaches RED hooks (whole app), registers `/metrics` outside the auth scope, and feeds runtime sources (outbox relay metrics fn, rail stale counts, identity cache stats, pool registry size, scheduler liveness).

## Evidence (G26, real Fastify + real PostgreSQL, 5/5)

- G26-01 Prometheus text format with HELP/TYPE + build_info
- G26-02 RED counter/histogram recorded on REAL requests (200 + 401 paths)
- G26-03 runtime gauges collected (outbox/rail/identity/pools/scheduler liveness)
- G26-04 cardinality: raw path never leaks into labels
- G26-05 no tenant uuids/secrets in the scrape; unauthenticated scrape succeeds
