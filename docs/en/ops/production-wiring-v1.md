# Production Reference Wiring v1 (single call-site for the full lifecycle)

**Document ID:** LOT-OPS-009 | **Version:** 1.0.0 | **Status:** Implemented (PR pending) | **Migration:** none (uses V39/V40 surfaces)

## Purpose

ONE reference file — `platform/src/production.ts` — that wires ALL lifecycle components in the PROVEN order, so no deployable entrypoint has to re-derive the wiring contract (the LDR-133 proof: between `buildServer()` and the FIRST request — Fastify freezes hooks at first request; wiring after `inject()`/`listen()` throws `FST_ERR_INSTANCE_ALREADY_LISTENING`):

1. **`resolveIdentity`** — fail-closed global-identity enforcement (LOT-PROD-USERS-002, LDR-134); the resolver is the V39 `private.resolve_user_subject` over a short-lived MANAGEMENT connection (granted to `lottorito_app` only; unknown/disabled/unlinked subject or outage → the same opaque 401).
2. **`wireRailRelayScheduler`** — rail inbox fan-out (LDR-130/133).
3. **`wireOutboxRelayScheduler`** — outbox fan-out (LOT-ENG-OB-001, LDR-135).

Both schedulers run over `TenantPoolRegistry`-backed factories — the SAME credential path HTTP uses (shared pools, no re-minted credentials, revoke stays fail-closed).

## Design decisions

- **Registry acquire for the outbox relay:** `TenantCredentialPool.acquire()` + `TenantPoolRegistry.acquireTenantClient()` hand a pooled client authenticated AS the tenant role WITHOUT a transaction. The V40 session_user-verified claim/ack/nack and the resolve-based `_tenant_login` policies verify the SESSION identity — no GUC stamping needed, and a spoofed GUC cannot cross tenants anyway. One claim holds one pooled connection for its whole batch (btravstack contract).
- **Outbox fan-out covers BOTH payout scopes** (`affiliate_agent`, `lottery`): `outbox_delivery_state` is keyed `(tenant_id, product_id)` and the registry credential path is per-product. This closes a fan-out bug the g19 slice found in the v1 scheduler (it fanned out per-tenant only — events of the second scope would never deliver).
- **Publisher fail-closed:** the outbox publisher is deployment-specific (webhook bus / queue); `buildProductionServer` throws when the scheduler is enabled and no publisher is supplied — the relay can never silently start with a no-op delivery.
- **Ops contract unchanged:** kill switches `RAIL_RELAY_DISABLED=1` / `OUTBOX_RELAY_DISABLED=1`; intervals `RAIL_RELAY_INTERVAL_SECONDS` / `OUTBOX_RELAY_INTERVAL_SECONDS`; `shutdown()` drains registry pools + closes the app (onClose aborts both loops; in-flight batches complete under their own bounded leases).
- **Multi-replica:** ONE scheduler-active process per cell (LDR-133); API replicas set both kill switches and scale horizontally.

## Tests (e2e, real PostgreSQL — G19-01..02, 2/2)

- **G19-01** `buildProductionServer` wires identity + rail + outbox; enforcement is live through the wired resolver (known subject passes, unknown → 401 fail-closed); both `disabled` options honored.
- **G19-02** env kill switches honored; enabled run starts both schedulers; `shutdown()` drains without error.

Regression (fresh DB per suite): outbox-scheduler 4/4 (G18-02 updated for the (tenant, scope) fan-out — broken tenant now fails once per scope, still attributed only to that tenant), rail-scheduler 5/5, rail-relay 5/5, rail-wiring 2/2, identity-baseline 5/5, identity-enforcement 6/6, outbox PGlite 10/10.
