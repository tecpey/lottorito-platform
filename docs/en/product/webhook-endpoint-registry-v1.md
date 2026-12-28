# Per-Tenant Webhook Endpoint Registry v1

**Document ID:** LOT-ENG-OB-003 | **Version:** 1.0.0 | **Status:** Implemented | **Migration:** V41

## Purpose

The Standard Webhooks publisher (LOT-ENG-OB-002) took STATIC secrets from deployment config. With the per-tenant endpoint registry, signing secrets resolve **PER DELIVERY**: the tenant registers HTTPS endpoints, each endpoint owns its own secret, and delivery verifies with the registry — the Svix multi-tenant doctrine: *the tenant, not the endpoint, is the unit of isolation*.

## Deep-research basis (Dec 2026 sweep)

- **Svix multi-tenant guide:** tenant-scoped data model; SSRF at registration AND connect time (DNS can change afterwards); secret rotation with an overlap window where BOTH secrets verify.
- **GetHook multi-tenant architecture:** per-customer secrets are security-critical (a shared secret lets any customer forge deliveries to any other); show-once plaintext (returned ONCE at creation/rotation); rotation overlap.
- **webhook-architecture.com:** subscription as a first-class resource; enforce tenancy at the STORAGE layer — "Postgres row-level security … makes a forgotten WHERE clause a failed query instead of a cross-tenant data leak."

## Schema (V41 — public.webhook_endpoints)

- PK `(tenant_id, product_id, endpoint_id)`; `url` + `url_raw` (audit copy of exactly what the tenant submitted); `event_types` array (`'*'` = all outbox event types); `secret_sealed` bytea; state machine `active|rotating|suspended|revoked`; `overlap_until` + `replaced_by` for rotation; CHECK constraints (https-only except loopback test shape; rotating ⇔ overlap_until; replaced_by ⇔ rotating).
- **RLS: session-identity keyed** (`resolve_tenant_id`/`resolve_product_id`) with `FORCE ROW LEVEL SECURITY` — a tenant role can never read another tenant's endpoints, even as the table owner. Management scope (`lottorito_app`) gets a SELECT policy.
- **Provisioning chain extended (rebuilt from the LAST V40 body — the LDR-135 lesson):** `provision_tenant_role` grants SELECT/INSERT/UPDATE on the table; a retroactive DO block grants existing roles.

## Repository (`platform/src/outbox/webhook-endpoint-store.ts`)

- **Secret lifecycle:** generate (`whsec_`, 32 bytes) → seal AES-256-GCM (iv‖tag‖ct, platform key from the secret manager) → store sealed bytes. Plaintext returned ONCE (`create`/`rotate` result `secret`), never stored unsealed; `list`/`get` carry NO secret fields; `secretFingerprint` = non-reversible 12-hex audit label.
- **Rotation with overlap (one transaction, FOR UPDATE lock on the old row):** insert the successor (new secret, `active`), flip the old row to `rotating` with `overlap_until = now()+overlap` and `replaced_by` = successor. Two concurrent rotations serialize on the row lock.
- **Delivery-time resolution:** `resolveSigningSecrets(endpointId)` — the endpoint's own secret + the predecessor's while `overlap_until > now()`; suspended/revoked → EMPTY; a rotating row whose overlap expired → EMPTY (fail-closed: nothing signs, nothing delivers unsigned).
- **SSRF at registration:** https-only (loopback exception mirrors the publisher contract test shape), private/reserved literal rejection, DNS-resolve check; the publisher re-checks DNS per attempt.
- **Quota:** `maxEndpointsPerScope` (default 20, clamp 1..100) enforced inside the INSERT transaction; `rotationOverlapSeconds` default 24 h (clamp 60..604800).

## Delivery bridge (`registry-publisher.ts`)

`RegistryWebhookPublisher.bindScope(tenant, product)` returns a scoped `OutboxPublisher` for the scheduler's per-tenant `makePublisher`: it lists subscribed ACTIVE endpoints for the event type, resolves ALL secrets per endpoint (multi-signature), and delivers one authenticated attempt per endpoint. Suspended/revoked/expired → resolved EMPTY → skipped (fail-closed). Unregistered event types are skipped (nothing registered = nothing to deliver, not an error).

## Tests (G22 4/4 + G23 2/2 — real PostgreSQL, full V1..V41 chain, real loopback receivers)

- **G22-01** RLS isolation: each tenant role sees exactly its own endpoint; cross-tenant read returns 0 rows; cross-tenant INSERT fails WITH CHECK; management sees its scope.
- **G22-02** show-once + sealing: sealed bytes ≠ plaintext; resolve round-trips to exactly the show-once secret; metadata carries no secret.
- **G22-03** rotation: successor active, predecessor `rotating` with `overlap_until`/`replaced_by`; in-window resolve = [new, old]; post-overlap old → EMPTY, new = [new].
- **G22-04** suspended → EMPTY (fail-closed); quota enforced; SSRF/https registration rejections; option bounds.
- **G23-01** registry → real receiver: one delivery to the registry URL, signature verifies with the registry secret; RLS scoping across two tenants.
- **G23-02** rotation in-flight over the wire: TWO signatures in `webhook-signature`, receiver verifies either; post-overlap only the new secret signs and the old stops verifying.
