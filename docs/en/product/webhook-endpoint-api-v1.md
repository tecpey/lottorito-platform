# Webhook Endpoint Management API v1

**Document ID:** LOT-ENG-OB-004 | **Version:** 1.0.0 | **Status:** Implemented | **Migration:** none (uses V41)

## Purpose

HTTP management surface for the per-tenant webhook endpoint registry (V41 / LOT-ENG-OB-003). Resource-oriented routes under the authenticated scope; tenant + product ALWAYS come from the ALS tenant context (`requireTenant`), never from path or body (ADR-002/ADR-009).

## Route table (all tenant-scoped)

| Method | Path | Success | Notes |
|---|---|---|---|
| POST | /webhook-endpoints | 201 {endpoint, secret} | secret show-once |
| GET | /webhook-endpoints | 200 {data:[…]} | no secrets, no url_raw |
| GET | /webhook-endpoints/:id | 200 / 404 | no secrets |
| POST | /webhook-endpoints/:id/rotate | 201 {endpoint, secret} | new secret show-once; old row → rotating (overlap) |
| POST | /webhook-endpoints/:id/suspend | 200 {endpoint} | 409 from terminal |
| POST | /webhook-endpoints/:id/activate | 200 {endpoint} | 409 from rotating (overlap integrity) |
| DELETE | /webhook-endpoints/:id | 200 {endpoint} | → revoked, TERMINAL (every later transition 409) |

## Security contract

- **401 fail-closed:** missing/invalid bearer, unknown subject, disabled identity — all identical 401 (no oracle), enforced at the single authenticated-scope entry (server.ts).
- **Cross-tenant:** a foreign endpoint id is a uniform 404 — RLS behind the HTTP surface + tenant args from context only.
- **SSRF/https:** store-level enforcement reaches the API (plain http and invalid URLs → 400).
- **Show-once secrets:** the plaintext whsec_ exists ONLY in the create/rotate response; list/get never contain it.
- **Terminal revocation:** DELETE → revoked; every later transition 409.

## Wiring

`buildProductionServer({ webhookEndpoints: true, webhookSealKey, webhookAllowPrivateNetworks? })` — fail-closed: enabling without `webhookSealKey` throws. The store runs on the TENANT's own credential path (pool registry `acquireTenantClient`), so every store statement executes AS the tenant role with RLS live. The shared registry is now created BEFORE `buildServer` so authenticated plugins (tenantDb + payout + webhook routes) bind the same credential path the relay uses.

## Evidence (G24, real Fastify + real PostgreSQL, 7/7)

- G24-01 create + show-once + list/get leak-free
- G24-02 401 fail-closed surface (no auth / invalid token)
- G24-03 cross-tenant uniform 404 (no oracle)
- G24-04 rotate → new show-once secret, never readable afterwards
- G24-05 suspend → activate → revoke terminal; post-revoke transitions 409
- G24-06 invalid/http URL bodies → 400 (SSRF/https through the API)
- G24-07 unknown ids → uniform 404 on rotate/suspend
