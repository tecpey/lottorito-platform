# V18 Membership Lifecycle Hardening Design

**Document ID:** LOT-SEC-V18-HARDENING-001 | **Version:** 0.1.1 | **Status:** Proposed design; not approved  
**Baseline:** `main` at `96e62dc7cab08725eb49808cff8737fce0a4bb60`  
**Related:** PR #169, Issue #170, Issue #171, Issue #144

## 1. Objective and boundary

This document proposes a hardening design for the Membership lifecycle. It does not change migrations, runtime code, ACLs, or Production behavior. Its goals are to:

1. Prevent a proposer from rejecting their own membership change.
2. Preserve at least one active Admin per Tenant/Product under concurrent transactions.
3. Separate API Actor identity from database Principal identity and prove the Executor trust boundary.
4. Align the cancellation contract with actual implementation.
5. Preserve append-only audit, tenant isolation, maker-checker, and transaction semantics.

## 2. Verified facts on Main

### 2.1 Reject Four-Eyes is incomplete

`private.reject_member_change` reads `proposed_by` but never compares it with `p_actor`. P13-01 reproduced this behavior on real PostgreSQL.

### 2.2 The lockout guard is not atomic under concurrency

`private.apply_member_change` counts active Admins without a shared Tenant/Product lock. Two transactions can both observe the other active Admin and then revoke different rows. P13-03 reproduced the final zero-Admin state using two real connections and a test-only barrier.

### 2.3 The API derives Actor from the verified session; database binding remains unproven

- `tenantFromSession` builds `TenantContext.subject` from the verified `sub` claim.
- Membership routes derive Actor from `request.tenant.subject` and reject extra Actor fields in request bodies.
- V18 functions nevertheless accept a text Actor parameter and validate membership for that supplied subject; the function itself does not prove that the supplied subject is the authenticated database Principal.
- V2 creates `ledger_executor` as NOLOGIN, grants it USAGE on private schema, and V18 grants the Membership administration functions to it. A scan of all 18 migrations present on Main (V1–V10 and V12–V19; V11 is absent from Main) found no `GRANT ledger_executor TO ...` for a real Login. This does not rule out out-of-migration grants.
- P13-02 proves only that a synthetic Login granted `ledger_executor` membership inside an isolated database can supply a different Actor. It does not prove Production reachability.
- The actual runner, credential path, and production composition-root mounting of the routes have not been established by repository evidence.

### 2.4 Cancellation contract does not match implementation

The V18 header describes proposer cancellation before approval, but no cancellation function, service method, route, or test exists. This is tracked separately in Issue #171.

### 2.5 ACL and SECURITY DEFINER

V18 grants its SECURITY DEFINER functions to `ledger_executor`. PostgreSQL grants EXECUTE to PUBLIC by default for new functions, but this migration revokes PUBLIC access to the private schema and grants schema USAGE only to the Executor; PUBLIC EXECUTE alone must therefore not be misrepresented as direct reachability. Still, the remediation should make ACLs explicit and least-privileged.

V17 and V18 use `search_path = public, private`. V2 revokes CREATE on public from PUBLIC, and private is owned by `ledger_owner`, which limits the risk. PostgreSQL's recommended SECURITY DEFINER pattern is nevertheless to restrict the path to trusted schemas and put `pg_temp` last. The remediation should retain schema-qualified references and use a minimal, auditable search path.

## 3. Proposed design

### 3.1 Reject Four-Eyes

In the Reject function, after locking and reading the change row:

- If `p_actor` equals `proposed_by`, reject the operation with a distinguishable error and no State or Audit mutation.
- Actor must still be an active Admin in the same Tenant/Product.
- A mandatory reason remains required.
- A different authorized Admin may reject changes in the permitted states.
- Enforce this in the database transition; API-only validation is insufficient.

### 3.2 Tenant/Product-scoped serialization

**Initial preferred option:** a transaction-level Advisory Lock with a deterministic, namespaced key for the pair `(tenant_id, product_id)`.

Conceptual key expression:

```sql
pg_advisory_xact_lock(
  pg_catalog.hashtextextended(
    'lottorito:membership:' || tenant_id::text || ':' || product_id,
    731942
  )
)
```

This is a design sketch, not a final migration. Hash collisions must cause only additional serialization, never a missed lock for the same pair. The key and namespace must be audited against all other project Advisory Locks.

Required rules:

1. Use a transaction-level lock, not a session-level lock; release it on Commit/Rollback and do not let it survive connection pooling.
2. Every Membership state-mutating function must acquire the same lock for its Tenant/Product: at minimum propose, approve, apply, reject, and cancel if approved.
3. Acquire the lock before any `FOR UPDATE` on a change row and before Actor authorization; then revalidate Actor in the same scope.
4. In Apply, after acquiring the lock: validate the active Actor, lock the change row, validate approval/TTL, count active Admins, then mutate Membership and append Audit in the same transaction.
5. Propose should also acquire the lock before its initial count and insertion to avoid creating proposals from inconsistent observations.
6. Different Tenant/Product scopes must not be globally serialized.

**Alternative:** a guard table keyed by Tenant/Product and locked with `SELECT ... FOR UPDATE`. Evaluate this if hash-based locking is not acceptable for auditability or operational stability. Choose only after a prototype and two-session real-PostgreSQL tests.

### 3.3 Lock and authorization order

Proposed order for all mutations:

`Tenant/Product scope lock → Actor authorization → membership change row lock → invariant checks → state mutation → append-only audit`

Review this order against all Membership and Payout locks. No mutation path may lock a change row before acquiring the scope lock.

### 3.4 Executor separation

**Design option to evaluate:** a dedicated NOLOGIN `membership_executor` role with minimum capability:

- USAGE on the private schema only;
- EXECUTE only on public Membership lifecycle functions;
- no direct DML on Membership tables;
- no financial or Payout capabilities owned by `ledger_executor`.

A trusted Backend Login may assume this role only through a reviewed Credential and Role Membership path. Before selecting this model, identify the actual Runner Login and enumerate direct/transitive role memberships and SET options. No Tenant Login may receive this capability.

This option does not replace proof of the Production path. If a shared-backend model is selected, the API trust boundary must be explicit in the Threat Model, and direct Executor access by untrusted clients must be disproven. A mutable GUC alone is not identity proof.

### 3.5 ACL and search_path

- Explicitly REVOKE default PUBLIC EXECUTE from Membership SECURITY DEFINER functions.
- Grant EXECUTE only to the approved dedicated role.
- If `ledger_executor` is no longer an authorized consumer of Membership administration functions, remove its current grants after checking all call sites.
- Restrict search_path to trusted schemas; prefer `pg_catalog, pg_temp` and schema-qualify all application objects.
- Test effective ACLs, schema USAGE, function EXECUTE, direct/transitive Role Memberships, SET options, and Default Privileges on real PostgreSQL 16 and 18.

### 3.6 Cancellation decision

Issue #171 must be resolved before the migration. Initial product recommendation, based on the existing V18 contract:

- Only the proposer may cancel;
- only while status is `proposed`, before approval;
- append a `cancelled` event to immutable Audit;
- cancellation after approval is not permitted; use Reject by an independent authorized actor or another explicitly defined transition.

This remains a proposal until the product owner approves it.

## 4. Required acceptance tests

All critical tests must run on real PostgreSQL 16 and 18; PGlite is supplementary.

1. Proposer cannot reject their own change.
2. A different Admin can reject with a mandatory reason.
3. Two sessions cannot revoke the last two Admins concurrently; final state retains at least one active Admin.
4. Concurrent grant/revoke, revoke/revoke, retries, and duplicate requests have defined stable behavior.
5. Independent Tenant/Product scopes do not block one another unnecessarily.
6. Forged Actor values from API, query, header, or body are rejected or ignored.
7. Ordinary Tenant Logins cannot assume Membership or Payout Executor roles.
8. The trusted Backend Login has only the required capability.
9. Wrong Tenant/Product, wrong Role, expired approval, replay, and rollback fail closed.
10. The full append-only Audit chain is reconstructable and correctly ordered.
11. If cancellation is approved: only the proposer may cancel only a Proposed change; other actors/states fail closed.
12. Race tests use a deterministic barrier and two independent connections; `Promise.all` or Sleep alone is not sufficient evidence.

## 5. Migration ordering and dependencies

- This design has no final migration number yet.
- Preserve V17, V18, and V19 history.
- PR #164's Payout Lane/Attempt candidate is based on an old Main and its V17 conflicts with current Main V17.
- If Membership hardening requires the next migration, Lane Integration must be re-reviewed and placed after it; V20/V21 numbering is not final until the complete integration plan is reviewed.
- No migration or runtime change is authorized before design approval and explicit permission.

## 6. Status and limitations

This is a proposed design, not an approved ADR or implementation authorization. PR #169 remains diagnostic evidence only and must not be merged as a security fix. Issue #144 remains open for Executor identity and Production-path proof.

## 7. Official references

- PostgreSQL 18 — Advisory Locks: https://www.postgresql.org/docs/18/explicit-locking.html
- PostgreSQL 18 — Advisory Lock Functions: https://www.postgresql.org/docs/18/functions-admin.html
- PostgreSQL 18 — Transaction Isolation: https://www.postgresql.org/docs/18/transaction-iso.html
- PostgreSQL 18 — Safe SECURITY DEFINER Functions: https://www.postgresql.org/docs/18/sql-createfunction.html
- PostgreSQL 18 — session_user/current_user: https://www.postgresql.org/docs/18/functions-info.html
