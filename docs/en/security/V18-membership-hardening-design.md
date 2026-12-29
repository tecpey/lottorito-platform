# V18 Membership Lifecycle Hardening Design

**Document ID:** LOT-SEC-V18-HARDENING-001 | **Version:** 0.1.6 | **Status:** Proposed design; current-main cross-tenant capability reproduced; remediation not approved  
**Baseline:** `main` at `daf0e5f91fd691ef55c0c3a740a708a815c65244`  
**Related:** PR #225, PR #169, Issue #170, Issue #171, Issue #144

## 1. Objective and boundary

This document proposes a hardening design for the Membership lifecycle. It does not change migrations, runtime code, ACLs, or Production behavior. Its goals are to:

1. Prevent a proposer from rejecting their own membership change.
2. Preserve at least one active Admin per Tenant/Product under concurrent transactions.
3. Separate API Actor identity from database Principal identity and prove the Executor trust boundary.
4. Align the cancellation contract with actual implementation.
5. Preserve append-only audit, tenant isolation, maker-checker, and transaction semantics.

## 2. Verified facts on Main

### 2.1 Four-Eyes and last-Admin serialization: implementation advanced; proof coverage is incomplete

Migration V23 now contains a self-reject guard and Tenant/Product-scoped transaction serialization in the Membership lifecycle. The P23 test file contains tests for self-reject, concurrent last-Admin protection and session_user audit provenance.

However, the P23 concurrency test uses Promise.all without a deterministic barrier. It is not sufficient evidence for every interleaving. More importantly, the existing PB/P-13 workflow still runs its historical V18-only fixture; its 14/14 result does not validate the V23 functions on the current full migration chain. The V23 test file is not included in the unified regression runner or the PB real-PostgreSQL workflow.

Treat the V23 implementation as present in source, but keep the concurrency proof gate open until deterministic two-session tests run against the complete current migration chain.

### 2.2 Cancellation: V24 implementation exists; idempotency contract remains incomplete

V24 now adds the database cancellation function, service method, route and PostgreSQL tests. The implemented state rule is proposer-only cancellation while the change remains proposed; cancellation after approval is rejected. This matches the approved product semantics.

The implementation does not yet accept a durable idempotency identity or define stable same-key replay responses. P24-03 races cancellation against approval with Promise.all rather than a deterministic barrier. Issue #171 must remain open until replay semantics, same-key/different-payload conflict behavior and deterministic race proof are complete. The current production composition root also does not mount the Membership routes.

### 2.3 Actor provenance: API validation is not a database trust boundary

The HTTP Membership route derives Actor from the verified session subject and rejects caller-supplied Actor fields. That is a useful API control, but it does not bind the database function's Actor parameter to the authenticated database Principal.

V23 records session_user in Membership audit detail, but it does not reject a mismatch between session_user and the supplied Actor. V31 provisions Tenant LOGIN roles with EXECUTE on Membership SECURITY DEFINER functions. A holder of a Tenant-A database LOGIN can therefore call those functions directly and supply Tenant-B administrator subjects if the function's definer-owned row policies trust mutable GUC context.

PR #225 adds a full-migration real-PostgreSQL characterization. On the current Main migration chain, a Tenant-A LOGIN successfully completed propose/approve/apply while claiming two Tenant-B administrators and created an active Tenant-B administrator membership. The audit recorded Tenant-A session_user alongside the claimed Tenant-B actors. This is a reproduced cross-tenant database capability, conditional on possession or compromise of a Tenant-specific database LOGIN; it is not evidence that an unauthenticated end user can connect to PostgreSQL.

### 2.4 Cross-tenant GUC bypass: V30–V32 do not close SECURITY DEFINER paths

V30 grants provisioned Tenant roles EXECUTE on the payout destination and payout instruction transition functions. V31 extends those roles with Membership lifecycle function access. V32 changes the tenant-facing RLS policies to derive identity from session_user, but leaves the older owner policies from V6, V17 and V18 in place; those owner policies still use app.tenant_id and app.product_id GUCs.

The affected functions execute as ledger_owner under SECURITY DEFINER. PostgreSQL's default policy type is permissive: applicable permissive policies combine with OR, so the session_user policy does not negate an applicable owner GUC policy. The official PostgreSQL 18 documentation describes this behavior in CREATE POLICY and Row Security Policies.

The full-migration test in PR #225 reproduced both paths on PostgreSQL 16.16 and 18.7:
- Direct Tenant-A SELECT of a Tenant-B payout destination remained hidden.
- The same Tenant-A LOGIN used forged Tenant-B GUCs to invoke the SECURITY DEFINER transition function and verify, approve and revoke Tenant B's destination, supplying distinct claimed Actor strings from the same DB session.
- The Membership propose/approve/apply path created an active Tenant-B admin, with the audit showing the Tenant-A session_user.

This is a confirmed failure of the database tenant-isolation boundary for a compromised/obtained Tenant LOGIN. It is a release-blocking security finding. No runtime or migration remediation is included in PR #225.

### 2.5 Current production composition and capability boundary

The current production composition root constructs TenantPoolRegistry and mounts payout routes using tenant-scoped database connections. This establishes that per-tenant database credentials are part of the production-shaped payout path.

The same composition root does not mount Membership routes or instantiate MembershipAdminService. Membership database functions and routes exist in source/tests, but the HTTP Membership capability is not wired into this production composition root.

The cross-tenant characterization requires possession of a Tenant-specific DB LOGIN. It does not show a public route allowing a tenant end user to connect directly to PostgreSQL. It does show that a compromised credential or arbitrary SQL execution through a tenant connection can cross the tenant boundary through the granted SECURITY DEFINER functions. Keep the threat model explicit about this precondition.

### 2.6 ACL, policy composition and SECURITY DEFINER

V30/V31 grant tenant-role EXECUTE on sensitive SECURITY DEFINER functions. V32 creates session_user-derived permissive policies but does not remove or constrain the older owner GUC policies. Effective ACL and RLS analysis must include the function owner, every applicable policy, direct and transitive role membership, SET options, schema USAGE, and all LOGIN roles—not just direct table grants.

PostgreSQL 18 states that permissive policies are the default and are combined with OR; restrictive policies combine with AND. SECURITY DEFINER changes current_user to the function owner while session_user remains the initiating database user. See the official references:
- https://www.postgresql.org/docs/18/sql-createpolicy.html
- https://www.postgresql.org/docs/18/ddl-rowsecurity.html
- https://www.postgresql.org/docs/18/functions-info.html
- https://www.postgresql.org/docs/18/sql-createfunction.html

The existing search_path uses public, private. V2 revokes CREATE on public from PUBLIC and private is controlled by ledger_owner, which reduces search-path risk; nevertheless the SECURITY DEFINER review must retain schema-qualified references and a minimal trusted search_path. This is a separate concern from the confirmed GUC/tenant-policy bypass.

## 3. Proposed design

### 3.1 Reject Four-Eyes

In the Reject function, after locking and reading the change row:

- If `p_actor` equals `proposed_by`, reject the operation with a distinguishable error and no State or Audit mutation.
- Actor must still be an active Admin in the same Tenant/Product.
- A mandatory reason remains required.
- A different authorized Admin may reject changes in the permitted states.
- Enforce this in the database transition; API-only validation is insufficient.

### 3.2 Tenant/Product-scoped serialization

**Preferred option after initial review:** a persistent Guard Row for each `(tenant_id, product_id)` pair in the private schema.

Conceptual structure:

```sql
CREATE TABLE private.membership_scope_guard (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id)
);
```

Internal lock helper, within the same transaction:

```sql
INSERT INTO private.membership_scope_guard (tenant_id, product_id)
VALUES (p_tenant_id, p_product_id)
ON CONFLICT DO NOTHING;

PERFORM 1
FROM private.membership_scope_guard
WHERE tenant_id = p_tenant_id
  AND product_id = p_product_id
FOR UPDATE;
```

This is a design sketch, not a final migration. The unique constraint coordinates concurrent first creation of a Guard Row; `SELECT ... FOR UPDATE` serializes transactions for the same scope. The row remains for each Tenant/Product; delete it only as part of Tenant/Product deletion after proving no active transaction can depend on it. The table should be owned by `ledger_owner`, with no direct PUBLIC or Executor access; only owner-executed SECURITY DEFINER functions should touch it.

Required rules:

1. Hold the row lock in the same transaction; Commit/Rollback releases it.
2. Every Membership state-mutating function must lock the same Tenant/Product row: at minimum propose, approve, apply, reject, and cancel if approved.
3. Acquire the Guard Row lock before any `FOR UPDATE` on a change row and before Actor authorization; then revalidate Actor in the same scope.
4. In Apply, after acquiring the lock: validate the active Actor, lock the change row, validate approval/TTL, count active Admins, then mutate Membership and append Audit in the same transaction.
5. Propose should also acquire the lock before its initial count and insertion to avoid creating proposals from inconsistent observations.
6. Different Tenant/Product scopes have different Guard Rows and must not be globally serialized.
7. Do not use `SKIP LOCKED` for the Guard Row; Membership operations must wait and then evaluate the new state, not skip a locked scope.

**Alternative:** a transaction-level Advisory Lock with a deterministic namespaced Tenant/Product key. This avoids a persistent table, but a hash key can collide (which must only cause additional serialization), and every call path must explicitly obey the lock convention. PostgreSQL defines Advisory Locks as application-defined; the database does not ensure every path acquires them. Choose only after a prototype and two-session real-PostgreSQL tests.

### 3.3 Lock and authorization order

Proposed order for all mutations:

`Tenant/Product scope lock → Actor authorization → membership change row lock → invariant checks → state mutation → append-only audit`

Review this order against all Membership and Payout locks. No mutation path may lock a change row before acquiring the scope lock.

### 3.4 Executor separation and tenant-context binding

A dedicated NOLOGIN membership_executor role may reduce capability overlap, but **role separation alone does not fix the reproduced GUC bypass**.

Before approving an Executor design:
- No untrusted Tenant LOGIN may receive EXECUTE on tenant-crossing SECURITY DEFINER functions.
- Every function must bind its effective Tenant/Product scope to an authenticated, non-forgeable database identity or a separately verified tenant capability. Mutable GUC values alone are not proof.
- A session_user-derived restrictive tenant guard may be appropriate for per-tenant LOGINs, but must be evaluated against all real shared Executor and scheduled-worker paths. Do not blindly add AS RESTRICTIVE or remove owner policies before proving how ledger_executor obtains a tenant-bound identity.
- If a shared backend LOGIN is retained, the tenant context must be cryptographically or otherwise unforgeably bound to the request and verified inside the database function; the trust root and key lifecycle must be specified.
- Actor identity is a separate dimension: session_user identifies the database LOGIN (usually a Tenant role), not the human user. The supplied Actor must be bound to a verified session claim or signed capability, not merely recorded in audit.
- Enumerate every LOGIN, direct/transitive role membership, ADMIN OPTION, SET option, function ACL, schema privilege and credential issuance/revocation path on PostgreSQL 16 and 18.

Keep the payout worker/ledger_executor identity decision open until the real scheduler and all production call paths are traced. The Membership and Payout fixes must share one coherent tenant-context model.

### 3.5 ACL and search_path

- Explicitly REVOKE default PUBLIC EXECUTE from Membership SECURITY DEFINER functions.
- Grant EXECUTE only to the approved dedicated role.
- If `ledger_executor` is no longer an authorized consumer of Membership administration functions, remove its current grants after checking all call sites.
- Restrict search_path to trusted schemas; prefer `pg_catalog, pg_temp` and schema-qualify all application objects.
- Test effective ACLs, schema USAGE, function EXECUTE, direct/transitive Role Memberships, SET options, and Default Privileges on real PostgreSQL 16 and 18.

### 3.6 Approved product decision: cancellation

**Product-owner decision: APPROVED.** The cancellation contract for this lifecycle is fixed as follows:

- Only the original Actor recorded in `proposed_by` may cancel the change.
- Cancellation is allowed only while the exact state is `proposed`, before Approval.
- Cancellation after Approval, Apply/Consumption, Rejection, or a prior cancellation is forbidden.
- The operation must be scoped to the same Tenant/Product and run in one transaction. Acquire the Scope Guard before the Change Row lock, then revalidate Actor and State.
- The state transition and one `cancelled` append-only Audit event must commit atomically.
- Replaying the same request must not create another state change or Audit event; duplicate-response semantics must be explicit and stable. A different Actor, wrong scope, or invalid state must fail closed without data mutation.
- Cancel is not Reject and must not bypass the Four-Eyes control after Approval.

This decision approves product semantics only. It does **not** authorize implementation, a migration, runtime changes, merge, or deployment. The idempotency-key identity and replay response must be specified in the DB/API contract before implementation.

## 4. Required acceptance tests

All security acceptance tests must run on PostgreSQL 16 and 18 against the complete current migration chain. PGlite remains supplementary.

1. Tenant A with a real LOGIN cannot read, insert, update, transition or infer Tenant-B payout, Membership, Ledger, Outbox, Reconciliation or Batch state after forging every relevant GUC.
2. Tenant A cannot call Membership or Payout SECURITY DEFINER functions to mutate Tenant B; the test must prove no state, audit, outbox or financial side effect.
3. Direct table access and SECURITY DEFINER access are tested separately for each affected table and function.
4. Actor claims that differ from the trusted request identity are rejected; one DB session cannot satisfy maker-checker by supplying two different human Actor strings.
5. Audit must preserve authenticated database Principal and trusted human Actor as distinct, verifiable fields.
6. Proposer cannot reject their own change; a different active Admin can reject with a mandatory reason.
7. Concurrent last-Admin revocations and grant/revoke interleavings use deterministic barriers and two independent connections; final state retains at least one active Admin.
8. Cancel is allowed only to the original proposer in proposed state; every other actor/state/scope fails closed.
9. Same idempotency identity replay returns a stable response without another state transition or audit event; same key with different content conflicts.
10. Cancel/Approve/Apply races use deterministic barriers; exactly one valid terminal transition wins and the audit remains consistent.
11. Different Tenant/Product scopes do not block one another unnecessarily.
12. The production composition root test proves the real HTTP route, verified session, TenantPoolRegistry, Runner, database LOGIN, role membership and function ACL chain.
13. Payout worker/scheduler tests prove tenant identity for every claim, heartbeat, takeover, finish, retry and reconciliation path; stale or cross-tenant worker identity fails closed.
14. Wrong Tenant/Product, wrong Role, expired approval, replay, rollback, partial failure and privilege escalation attempts fail closed.
15. Migration upgrade tests start from supported prior schemas and prove privilege revocation, compatibility and rollback behavior without weakening the security boundary.

## 5. Migration ordering and dependencies

- This design has no final migration number yet.
- Preserve V17, V18, and V19 history.
- PR #164's Payout Lane/Attempt candidate is based on an old Main and its V17 conflicts with current Main V17.
- If Membership hardening requires the next migration, Lane Integration must be re-reviewed and placed after it; V20/V21 numbering is not final until the complete integration plan is reviewed.
- No migration or runtime change is authorized before design approval and explicit permission.

## 6. Status and limitations

- Product semantics for cancellation are approved; V24 implementation exists, but idempotency/replay and deterministic race proof remain incomplete.
- V23 contains self-reject and serialization changes, but current CI's P13 suite uses an older V18-only fixture; do not treat its 14/14 result as current-main V23 proof.
- The V30–V32 GUC/SECURITY DEFINER cross-tenant capability is reproduced on PostgreSQL 16.16 and 18.7 in diagnostic PR #225. The PR is Draft and contains diagnostic tests, CI wiring and bilingual documentation only; no runtime or migration remediation has been implemented or approved.
- Issues #144 and #170 remain open. The production payout worker identity and shared Executor trust boundary remain unresolved.
- The Membership routes are not mounted in the current production composition root.
- This document is a current security assessment and proposed design, not an approved remediation ADR. It authorizes no runtime/migration change, merge, production deployment or scheduler activation.

## 7. Official references

- PostgreSQL 18 — Row-Level Locks / SELECT FOR UPDATE: https://www.postgresql.org/docs/18/explicit-locking.html
- PostgreSQL 18 — SELECT locking clause: https://www.postgresql.org/docs/18/sql-select.html
- PostgreSQL 18 — Advisory Locks (alternative): https://www.postgresql.org/docs/18/functions-admin.html
- PostgreSQL 18 — Transaction Isolation: https://www.postgresql.org/docs/18/transaction-iso.html
- PostgreSQL 18 — Safe SECURITY DEFINER Functions: https://www.postgresql.org/docs/18/sql-createfunction.html
- PostgreSQL 18 — session_user/current_user: https://www.postgresql.org/docs/18/functions-info.html
