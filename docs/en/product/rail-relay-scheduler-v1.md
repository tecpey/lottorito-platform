# Rail Relay Scheduler v1 (fan-out over the tenant registry)

**Document ID:** LOT-ENG-PAYOUT-022B | **Version:** 1.0.0 | **Status:** Implemented (PR pending) | **Migration:** none (V39 not required — the scheduler is runtime-only)

## Purpose

The rail inbox relay (`relayInboxBatch`, LOT-ENG-PAYOUT-021) is driven manually via `POST /payout/rail-relay`. The scheduler closes the loop: one background loop fans out over the platform tenant registry and drives the SAME relayInboxBatch per tenant, so pending rail events are applied without any operator action.

## Pattern (research basis)

- **Fan-out over tenants** (Quartz tenancy guidance, "one job over every tenant"): one loop reads the tenant list on every cycle — new tenants are picked up automatically, no per-tenant trigger to maintain.
- **Per-tenant fresh context** (Nazar Boyko / Veira SaaS guidance): the relay body runs inside `runWithTenant(ctx, ...)`; there are NO unscoped global queries.
- **Self-scheduling non-overlapping loop** (Node timers guidance): the next cycle starts after the previous one ENDS, so overlap is structurally impossible; a failing tenant is captured per-tenant and never kills the loop (fail-open scheduling, fail-closed data access).
- **Injection boundary:** `makeService(ctx)` is supplied by the caller — in production the SAME registry-backed factory HTTP uses, so pools are shared, credentials are not re-minted and revoke stays fail-closed.

## API surface

| Export | Description |
|---|---|
| `relayAllTenants(opts)` | One fan-out cycle; returns per-(tenant, scope) outcomes |
| `startRailRelayScheduler(opts)` | The loop; returns `stop()`; abortable via AbortSignal |
| `listTenantIds(mgmt)` | Reads `platform.tenants` (management scope) |

Options: `intervalSeconds` (default 30, min 5), `maxBatchesPerTenant` (default 3), `batchSize` (default 10, cap 50), `leaseSeconds` (default 120, clamp 30..600), `workerId` (default `rail-relay-scheduler`), `signal`, `onError`, `onTenantCycle`.

## Tenant context of the scheduler

The scheduler acts as the tenant with subject `scheduler:<workerId>` and only the two payout-permitting product scopes (`affiliate_agent`, `lottery`). It holds NO privileged data access: every query goes through the tenant's own authenticated pool (credential broker + RLS), so a revoked tenant is blocked exactly as over HTTP (fail-closed).

## Tests (e2e, real PostgreSQL)

- **G14-01** fan-out relays TWO tenants' pending inbox in one cycle, each in its own authenticated context (lease stamped with the scheduler's workerId)
- **G14-02** drained tenant stops the batch loop; a second cycle is a clean no-op
- **G14-03** live scheduler applies a fresh event within one interval; `stop()` halts cleanly
- **G14-04** an unprovisioned tenant does not poison the fan-out (per-tenant error isolation)
- **G14-05** `listTenantIds` reads exactly the platform registry
