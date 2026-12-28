# Rail Relay Wiring v1 (server startup lifecycle)

**Document ID:** LOT-ENG-PAYOUT-023 | **Version:** 1.0.0 | **Status:** Implemented (PR pending) | **Migration:** none (runtime-only)

## Purpose

Closes the LDR-130 owner-gated gap: the rail relay scheduler module now has a server-lifecycle wiring path. `wireRailRelayScheduler(app, opts)` starts the fan-out scheduler with the SAME registry-backed service factory HTTP uses, and stops it through the Fastify shutdown lifecycle.

## Contract (deep-researched, Fastify v5 shutdown lifecycle)

- **Call-site:** MUST be called right after `buildServer()` returns and BEFORE the first request / `app.ready()` — Fastify freezes hooks once the instance has started (`FST_ERR_INSTANCE_ALREADY_LISTENING`), so late wiring is structurally impossible. The natural call-site is immediately before `listen()`.
- **Shutdown:** Fastify `close()` stops listening → drains in-flight requests → runs `onClose` hooks — the wiring's `onClose` hook aborts the scheduler's AbortSignal, so `app.close()` is the single shutdown path. An explicit `handle.stop()` also exists.
- **Runner model:** in-process by default (single server process today). `RAIL_RELAY_DISABLED=1` is the operator kill switch without a code change. Multi-replica deployments must ensure one scheduler-enabled process per cell (external-runner pattern documented as a follow-up).
- **Env knobs:** `RAIL_RELAY_DISABLED` (kill switch), `RAIL_RELAY_INTERVAL_SECONDS` (interval override; module default 30 s, min 5 s).
- **Data path:** unchanged and unchanged-safe — the scheduler drives the same `relayInboxBatch` inside `runWithTenant`; pools are shared with HTTP via the registry, credentials are not re-minted, revoke stays fail-closed.

## API

| Export | Description |
|---|---|
| `wireRailRelayScheduler(app, opts)` | Start + lifecycle-bind; returns `{ started, stop }` |
| `RailRelayWiringOptions` | `managementConnect`, `makeService`, `intervalSeconds`, `workerId`, `disabled`, `log` |

## Tests (e2e, real PostgreSQL)

- **G16-01** wired scheduler relays a pending submit inside a live `buildServer` instance (lease stamped with the wiring's workerId); `app.close()` halts it cleanly
- **G16-02** `disabled` flag starts nothing (`makeService` would throw if constructed — the kill-switch path is proven non-executing)

Regression with wiring present: relay 5/5, scheduler 5/5, identity 5/5 — 15/15 green.
