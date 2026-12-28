# Production Readiness Review v1 (LOT-OPS-011, LDR-141)

**Document ID:** LOT-OPS-011 | **Version:** 1.0.0 | **Status:** Implemented | **Migration:** none

## Purpose

Roadmap step 10 — independent readiness review before external pilots. Built on the Google SRE **Production Readiness Review (PRR)** framework (sre.google, Simple PRR Model: architecture, failure modes, monitoring, security review, capacity, processes/automation) and the SRE **Launch Coordination Checklist** (appendix E). This document states, with repo evidence, what is DONE and what remains BEFORE the first production deployment attempt.

## Verdict per SRE axis

| Axis | Verdict | Evidence |
|---|---|---|
| Tenant isolation | **STRONG** | RLS keyed on session identity with FORCE RLS (V41), fail-closed identity resolver (LDR-134), per-tenant DB roles (V4 chain), G-series negative tests incl. cross-tenant probes |
| Financial integrity | **STRONG** | Double-entry ledger, immutable journal, outbox atomicity, sufficiency gate (V5), recon control totals |
| Delivery pipeline (outbox → webhook) | **STRONG** | Standard Webhooks v1.0.0 publisher (LDR-137), endpoint registry (V41/LDR-139), identity pool+cache (LDR-138), relay lease/fencing |
| Auth/session | **GOOD** | Single authenticated-scope entry point (server.ts), requireTenant enforcement at one choke point |
| Kill switches | **PARTIAL** | OUTBOX_RELAY_DISABLED / RAIL_RELAY_DISABLED exist; **no UI/API kill switch, no per-tenant circuit breaker** |
| Observability | **PARTIAL** | Structured logs exist; **no metrics endpoint, no alerting spec, no SLOs** |
| Capacity/performance | **NOT READY** | No load test, no capacity numbers, no graceful load shedding |
| Backup/DR | **NOT READY** | No backup/restore procedure, no PITR config, no DR drill evidence |
| On-call/incident process | **NOT READY** | No on-call rotation, no runbook for stuck relay, no incident template |
| Formal verification | **PRESERVED** | TLA+ canonical models untouched during 51 stages (§9 compliance) |

## Deployment checklist (must-pass before first production deploy)

1. Backup/PITR: WAL archiving + tested restore drill (evidence required)
2. Metrics endpoint + alerting spec (pages/tickets/logging per SRE three-output rule)
3. Load test at 2× expected peak; record capacity numbers
4. Per-tenant rate limiting / circuit breaker on webhook delivery
5. On-call runbook: stuck relay, credential revocation, rotation window abuse
6. Secrets to secret manager (AES seal key from KMS, not env file)
7. Regression runner (LOT-OPS-010) green on release SHA + CI evidence
8. Formal verification re-run at release SHA (tool version + model SHA recorded)

## Security posture summary

- SSRF: two-layer (literal + DNS-per-attempt), https-only, 64 KiB cap, 15s hard timeout
- Secrets: AES-256-GCM sealed, show-once, rotation with overlap, audit fingerprint
- Negative testing: G-series (22 groups, 80+ tests) incl. forged GUC, SET ROLE bypass, cross-tenant probes
- Multi-signature delivery during rotation overlap windows

## Residual risks (tracked, not blockers for the DOCUMENT; blockers for DEPLOY)

- No per-tenant delivery rate limiting yet → mitigations: registry quota (20/scope) + timeout caps
- Single-replica assumption for relay lease — multi-replica needs DB-level fencing (present) + ops discipline
- Platform seal key from env until KMS migration
