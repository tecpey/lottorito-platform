# Outbox Relay Scheduler v1 (per-tenant fan-out over the tenant registry)

**Document ID:** LOT-ENG-OB-001 | **Version:** 1.0.0 | **Status:** Implemented (PR pending) | **Migration:** V40 — outbox tenant-identity access

## Purpose

Closes the last manually-driven loop (the Stage-46 audit finding): the outbox relay contract (`claim → publish outside tx → fenced ack/nack`, at-least-once + consumer-inbox idempotency, OB-3/LDR-100) is now driven by a self-scheduling fan-out loop — one cycle reads the platform tenant registry on EVERY tick and runs the relay body per tenant inside a fresh AsyncLocalStorage tenant context. No route call needed.

## Research basis (December 2026 deep sweep)

- **go-bricks Relay:** fan-out per tenant with per-tenant failure isolation — "one unhealthy tenant does not block the others".
- **btravstack:** one claim holds one pooled connection for its whole batch; replicas take turns rather than race.
- **ASI outbox governance:** claim leasing before emission; "one active worker per partition" as the safe default.
- **babushkai:** claim commits BEFORE network I/O; completion conditioned on the current generation (fenced finalize).

## Scheduler contract

- **Self-scheduling loop** (mirrors rail-scheduler, LDR-130): next wait starts only after the previous cycle ENDS — no overlap; every per-tenant body is try/caught so one failing tenant never kills the loop.
- **Injection boundary:** the caller supplies `makeRelay(ctx)` + `makePublisher(ctx)` — production uses the SAME factories as HTTP (shared pools, no re-minted credentials).
- **Lifecycle wiring** (`wireOutboxRelayScheduler`, mirrors LDR-133): call between `buildServer()` and the first request; `onClose` aborts the AbortSignal; kill switch `OUTBOX_RELAY_DISABLED=1`; interval env `OUTBOX_RELAY_INTERVAL_SECONDS` (default 15, clamp 5..3600).
- **Drained-tenant shortcut:** a tenant with no pending events runs one no-op batch and stops (G18-03).

## V40 — outbox tenant-identity access (three P1 gaps closed)

All three found by the G18 e2e:

1. **claim/ack/nack EXECUTE** was granted only to `lottorito_app`/`outbox_executor` (V3/V16) — tenant roles hit `permission denied`. V40 grants EXECUTE to tenant roles (retroactive loop + provisioned for future roles).
2. **outbox_delivery_state had NO tenant-login policy** — `ledger_outbox` has one (V4) but delivery_state only had role-specific executor policies; a tenant role on a FORCE RLS table with no matching policy sees NOTHING (fail-closed). V40 adds `_tenant_login` SELECT+UPDATE policies using `resolve_tenant_id()/resolve_product_id()` — session_user-verified, spoof-proof.
3. **claim/ack/nack identity hardening:** the functions now verify session identity — a tenant SCRAM session resolves tenant/product from the role map (V4 contract), a spoofed `app.tenant_id` GUC is ignored; management-scope sessions keep the GUC path unchanged.

Also: **provision_tenant_role must be rebuilt from the LATEST body (V37)** — a draft based on V30 silently dropped the `payout_rail_events` grants and regressed the rail tests; caught by regression, fixed before PR.

## Tests (e2e, real PostgreSQL — G18-01..04, 4/4)

- **G18-01** fan-out delivers each tenant's events; delivery state reaches `published` with ≥1 attempt (fenced finalize clears lease_owner at rest)
- **G18-02** per-tenant failure isolation — a broken relay for tenant A does not block tenant B; the error is attributed to A only
- **G18-03** drained tenant runs one clean no-op batch; publisher never invoked
- **G18-04** lifecycle wiring — scheduler live after wiring; `stop()` aborts cleanly; kill switch returns null scheduler

Regression (fresh DB per suite): relay 5/5, rail-relay 5/5, wiring 2/2, rail-scheduler 5/5×2 (one timing flake on the first run, clean on two consecutive re-runs), identity-baseline 5/5, identity-enforcement 6/6, outbox PGlite 10/10.

## Notes

- The scheduler holds no privileged data access of its own; claims run under each tenant's DB identity (credential broker + RLS).
- Multi-replica: outbox events per tenant are claimed under the tenant identity with SKIP LOCKED + lease fencing — replicas take turns; consumers dedup via the inbox. A single scheduler-active process per cell remains the recommended posture (LDR-133).
