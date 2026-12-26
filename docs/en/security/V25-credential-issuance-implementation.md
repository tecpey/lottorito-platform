# V25 — Tenant Credential Issuance Implementation

**Document ID:** LOT-SEC-V25-CRED-ISSUE-IMPL-001 | **Version:** 1.0.0 | **Status:** Implemented (validated on a real SCRAM-sha-256 PostgreSQL cluster)
**Completes:** LOT-OPS-006 — the credential broker now mints LOGIN credentials in-platform (previously out-of-band, owner-gated)

## 1. Contract

| Function | Behavior |
|---|---|
| `private_creds.issue_tenant_credential(tenant_id, product_id, password)` | Flips the provisioned (V4) role to LOGIN with the given password (SCRAM verifier pinned in-function), appends an audit row with a SHA-256 password FINGERPRINT (never plaintext), returns the role name. Re-issue = rotation. |
| `private_creds.revoke_tenant_credential(tenant_id, product_id)` | NOLOGIN — new authentications with the old secret stop immediately; already-open sessions survive until they end (callers must drop pools). |

## 2. Security rules

- Roles are administered only by `creds_owner` (PG16+ CREATEROLE scoping — it created them).
- EXECUTE on both functions is granted to `lottorito_app` ONLY: a tenant role calling issue/revoke fails with `permission denied` (privilege-gate test).
- Password entropy is the caller's obligation (runtime layer: 32 random bytes, base64url = 43 chars); the DB enforces ≥ 43 chars as a backstop.
- `password_encryption = scram-sha-256` is pinned inside the function — the stored verifier is never a legacy hash regardless of cluster defaults.
- The audit table `private_creds.credential_issuance` is append-only, has NO plaintext column, records `session_user`, and stores only the SHA-256 fingerprint.

## 3. Runtime layer (`platform/src/tenants/credential-issuer.ts`)

- `generateCredentialSecret()` — 32 random bytes from node:crypto, base64url.
- `issueTenantCredential()` — mints the secret, calls the SECURITY DEFINER function on a MANAGEMENT connection (never a tenant role), verifies the returned role name equals the deterministic `tenantRoleName`, returns the secret EXACTLY ONCE (never logged or stored).
- `revokeTenantCredential()` — flips NOLOGIN; caller must drop pooled sessions opened with the revoked secret.

## 4. What V25 does NOT change

- V4 provisioning semantics, RLS policies, grants, and the identity rules are untouched — issuance only flips LOGIN on an already-provisioned role.

## 5. Evidence (real SCRAM PostgreSQL cluster)

- Full stack V1–V25 applies cleanly on a fresh database (P15B baseline characterization on a disposable SCRAM cluster — PASS).
- `platform/test/credential.issuance.pg.test.ts` (skip-guarded via `TENANT_CRED_TEST_DATABASE_URL`):
  - P25-01 issued credential authenticates via REAL SCRAM; `session_user` = tenant role; tenant sees own rows only; forged GUC gains nothing — PASS
  - P25-02 wrong password rejected by the server — PASS
  - P25-03 rotation: old secret stops working, new works; audit fingerprint = sha256(new); no plaintext column exists — PASS
  - P25-04 revoke → NOLOGIN; live session survives until it ends; NEW logins with the old secret fail; audit carries `revoke` — PASS
  - P25-05 privilege gate: a tenant role can neither issue nor revoke — PASS
  - P25-06 fail-closed: short password and unknown binding refused — PASS
- Regression: credential.broker 8/8, tenant.pool 5/5, PB 14/14, V23 3/3, V24 4/4, lane pg 8/8, batch-lease pg 4/4, full PGlite suite 0 failures.
