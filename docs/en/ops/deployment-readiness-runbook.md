# Deployment Readiness & Runbook — Lottorito Platform

**Document ID:** LOT-OPS-DEPLOY-001 | **Version:** 1.0.0 | **Status:** Implemented foundation + operator checklist
**Companion:** LOT-OPS-006 (credential lifecycle), V25–V31 implementation notes, LDR-114

## 1. Current state (evidence-backed)

| Layer | Status |
|---|---|
| Route migration | COMPLETE — ledger, payout, membership all run on the authenticated tenant path (V28–V31); the shared TenantPool remains only for system contexts (scheduler, sweeper, relay) |
| Tenant identity | Per-tenant SCRAM roles (`lot_<tenant>_<product>`), dual identity gates per connection, dual GUCs, RLS fail-closed |
| Credentials | V25 issuance (secret returned ONCE, SHA-256 fingerprint audit) + V19 revocation with documented close() semantics |
| CI | Bilingual parity + pb-real-postgres on PG 16.16 and 18.7, green on every merge |
| Branch protection | **OFF — owner action required (see §4)** |

## 2. Production credential handling (the ONLY supported pattern)

The runtime never stores plaintext tenant secrets. The supported sequence:

1. **Issuance:** call the V25 issuer; it returns the base64url secret ONCE and records only its SHA-256 fingerprint in the audit table.
2. **Delivery:** hand the returned secret to your secret manager (Vault, AWS Secrets Manager, K8s Secret + KMS, or equivalent) — never to env files, repos, or chat.
3. **Rotation:** issue a NEW secret, update the secret manager, then `revoke` the old one AFTER the pools are drained (`closeTenantDbs(app)` semantics, V19/V26).
4. **Revocation recovery:** after a revocation, existing pooled connections die at the next gate check — the documented recovery is pool close + registry invalidate with `reissue:true`.

## 3. Required production environment variables

| Variable | Purpose |
|---|---|
| `DATABASE_URL` (management) | The management connection used by the tenant pool registry (V27/V28) |
| `LDR_SESSION_SECRET` or your session store config | Session/token verification (whatever `verifySession` binds to) |
| Secret-manager binding for tenant credentials | Issued per tenant, fetched at pool-registry bootstrap |

No plaintext tenant credential is ever set as an env var.

## 4. Owner checklist — branch protection (UI only, token returns 403)

On GitHub → Settings → Branches → Add rule for `main`:
- Require a pull request before merging; required checks: **Bilingual structure and local links**, **pb-real-postgres (16.16)**, **pb-real-postgres (18.7)**
- Require conversation resolution; include administrators; no force-push

## 5. Suggested production rollout order

1. Owner enables branch protection (§4).
2. Provision the production Postgres (SCRAM-encrypted password verifier, `password_encryption = scram-sha-256`).
3. Deploy migrations V1–V31 in order; verify the marker/policy checks of V30/V31.
4. Bootstrap the first tenant: provision → issue (secret → secret manager) → first admin membership seed.
5. Enable the scheduler/sweeper/relay in the system context (shared pool, executor role).
6. Load benchmark follow-up: re-run `pool.bench.pg` against production-shaped data.

## §6. Formal verification chain — status note

The 24 open research PRs (#79–#111) are a deep TLA+/TLC methodology chain on the G09 M3 claim-event model: state-space ablation, projection congruence proofs, mutation sensitivity harness, Apalache cross-check. They are owner-authored, draft, and stacked on each other. **This runbook deliberately does NOT merge, close, or rebase them** — per the formal-verification protection rule, only the owner decides their fate; the runtime work above does not touch the canonical TLA+ models.
