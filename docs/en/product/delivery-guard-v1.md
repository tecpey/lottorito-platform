# Delivery Guard: Per-Endpoint Circuit Breaker & Pacing v1

**Document ID:** LOT-ENG-OB-005 | **Version:** 1.0.0 | **Status:** Implemented | **Migration:** none

## Purpose

Deployment-checklist item 4 / residual-risk row 1 of the Production Readiness Review (LOT-OPS-011): per-tenant delivery protection. Research basis: Svix webhook-scalability guide ("pause endpoints that have been failing long enough with a circuit breaker — turns a slow failure into a fast one"), Hookdeck tenant-isolation guide (three-state breaker with cooldown and a single probe), OWASP Webhook Security Cheat Sheet (per-subscriber delivery limits; disable endpoints that keep failing), developers.dev tenant-safe delivery design (isolate by endpoint; controlled redrive).

## Doctrine encoded

- **Isolate by endpoint:** state lives per (tenant, product, endpoint) — one bad receiver can never starve another; never a global breaker (tested: A open → B delivers normally).
- **Three-state breaker** (closed → open → half-open → closed):
  - opens on CONSECUTIVE failures (default 5), not on any single failure;
  - cooldown (default 30s), then lazy open→half-open transition admits exactly ONE probe;
  - probe success closes and resets the streak (the controlled-redrive rule);
  - probe failure re-opens immediately.
- **Rate pacing per endpoint:** minimum interval between attempts (off by default; per-endpoint tier setting) so a recovering receiver gets a SPREAD stream, not the synchronized backlog (retry-storm control).
- **Wire-skip semantics:** while open, delivery attempts are SKIPPED — the relay's existing retry/dead-letter schedule still owns the backlog; the breaker protects the wire, not the contract. At-least-once semantics unchanged (in-memory state by design — NOT the durable delivery ledger).
- **Retry-After surface:** `canDeliver` returns the remaining cooldown so transports can honour it.

## Wiring

`new RegistryWebhookPublisher(store, publisherFactory, guard?)` — the guard is OPTIONAL; without it delivery behaves exactly as before. With it, `publish` consults the breaker per endpoint before constructing a publisher and skips open endpoints.

## Evidence (G27, real store + real publishers, 6/6)

- G27-01 opens after N consecutive failures; wire skipped while open; Retry-After surface
- G27-02 cooldown → half-open → one probe → probe success closes; streak reset (4 failures < 5 stay closed)
- G27-03 probe failure re-opens immediately
- G27-04 endpoint isolation through the WIRED publisher: A open → zero wire attempts for A, B delivers normally (real PostgreSQL registry, RLS live)
- G27-05 pacing per endpoint (min interval; a different endpoint is not paced)
- G27-06 snapshot observability + admin reset
