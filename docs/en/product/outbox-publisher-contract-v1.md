# Outbox Publisher Contract v1 (Standard Webhooks)

**Document ID:** LOT-ENG-OB-002 | **Version:** 1.0.0 | **Status:** Implemented | **Migration:** none

## Purpose

The outbox relay (LOT-ENG-OB-001) delivers events **at-least-once** with lease/fencing and dead-letter quarantine (LDR-100). The PUBLISHER is the deployment-specific edge: it owns ONE authenticated HTTP attempt with a hard timeout. v1 of the contract is a **Standard Webhooks v1.0.0**-compliant publisher (`platform/src/outbox/webhook-publisher.ts`), adapted to accept either a publisher object or a bare function (`asOutboxPublisher`) — the LDR-136 wiring (`buildProductionServer`) accepts both shapes for `outboxPublisher`.

## Contract (Standard Webhooks v1.0.0)

- **Payload:** JSON body `{"type","timestamp","data"}`; `type` = outbox `event_type`, `data` = outbox `payload`.
- **Headers:** `webhook-id` = outbox event id (consumer idempotency key), `webhook-timestamp` = fresh unix seconds per attempt, `webhook-signature` = `v1,<base64(hmac)>[ v1,...]` — one signature per active secret (zero-downtime rotation).
- **Signed content:** `"msg_id.timestamp.payload"` over the EXACT sent bytes (no re-serialization — the most common integration failure per spec).
- **Secrets:** `whsec_`-prefixed base64, 24..64 bytes decoded (`generateWebhookSecret()` produces 32-byte spec-compliant); every active secret signs every attempt; the test helper `verifyWebhookSignature` re-computes the HMAC in constant time.
- **Semantics:** 2xx → resolve (relay acks under the lease); non-2xx, timeout, network error, SSRF refusal or payload cap → throw → relay nacks → bounded retry → dead-letter. Exactly the at-least-once split of ownership the relay needs.

## Security controls (OWASP Webhook Security Cheat Sheet)

- **HTTPS-only** at registration time (plain http is rejected at construction unless `allowPrivateNetworks` covers a private loopback test endpoint — contract tests only).
- **SSRF guard:** private/reserved IP literals rejected at construction (RFC1918, loopback, link-local incl. cloud metadata 169.254.169.254, CGNAT 100.64/10, ULA, IPv4-mapped IPv6); the endpoint is DNS-resolved per attempt and ANY private/reserved resolved address refuses delivery (connect-time enforcement per OWASP). `allowPrivateNetworks` exists ONLY for loopback contract-test servers.
- **Payload cap:** events whose JSON body exceeds 64 KiB are refused before any network I/O (spec recommends small payloads; oversize events should carry references, not blobs).
- **Secret hygiene:** errors carry the HTTP status only — never the response body; secrets live in a secrets manager in deployment (never hard-coded); rotation = pass both secrets, both signatures are sent.
- **Timeout:** hard 15 s default (spec recommends 15–30 s), clamped 1..60 s; `AbortSignal.timeout`.

## Tests (G20-01..06, 6/6 — real loopback HTTP server)

- **G20-01** 2xx delivery: spec headers, `webhook-id` = event id, fresh timestamp, HMAC verifies over raw bytes, payload shape `{type,timestamp,data}`.
- **G20-02** rotation: two active secrets → two signatures; each verifies independently.
- **G20-03** non-2xx throws with status only (no body leakage) → relay nack path.
- **G20-04** hard timeout throws within budget (1 s injected).
- **G20-05** registration-time SSRF/https rejections: plain http, private v4 literal, cloud metadata, IPv6 loopback.
- **G20-06** secret-length bounds, empty list, tampered body / wrong version / wrong secret rejection, 64 KiB payload cap refused pre-I/O.

Wiring regression: production wiring e2e G19-01..02 stays 2/2 with the publisher contract in place (both the object and bare-function shapes accepted).
