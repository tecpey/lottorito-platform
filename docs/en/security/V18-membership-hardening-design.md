# V18 Membership Lifecycle Hardening Design

**Document ID:** LOT-SEC-V18-HARDENING-001 | **Version:** 0.1.6 | **Status:** Proposed design; current-main cross-tenant capability reproduced; remediation not approved  
**Baseline:** `main` at `daf0e5f91fd691ef55c0c3a740a708a815c65244`  
**Related:** PR #225, PR #169, Issue #170, Issue #171, Issue #144, Issue #226, Issue #154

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

The full-migration test in PR #225 reproduced these paths on PostgreSQL 16.16 and 18.7:
- Direct Tenant-A SELECT of a Tenant-B payout destination remained hidden.
- The same Tenant-A LOGIN used forged Tenant-B GUCs to invoke the SECURITY DEFINER transition function and verify, approve and revoke Tenant B's destination, supplying distinct claimed Actor strings from the same DB session.
- The Membership propose/approve/apply path created an active Tenant-B admin, with the audit showing the Tenant-A session_user.
- A Tenant-A affiliate_agent LOGIN kept its database-resolved product identity as affiliate_agent, forged app.product_id to lottery, and created an active lottery Admin in the same Tenant. This confirms a cross-product GUC bypass as well as the cross-tenant bypass.
- PostgreSQL catalog inspection showed creds_owner has automatic ADMIN-only membership in each role it creates: admin_option=true, set_option=false, inherit_option=false, while createrole_self_grant is empty. As a real non-superuser LOGIN, creds_owner successfully granted itself SET TRUE and then SET ROLE to a tenant role. The V4 comment that creds_owner is never a member of tenant roles is therefore inaccurate. NOINHERIT prevents automatic inheritance, but ADMIN OPTION allows the principal to self-grant SET.

These are confirmed failures of the database tenant/product trust boundary and a confirmed high-privilege management-principal capability. The tenant-role exploits are conditional on possession/compromise of a Tenant LOGIN or arbitrary SQL execution through that connection; the creds_owner path is conditional on compromise of the management credential. They are release-blocking security findings. PR #225 contains diagnostic tests, CI wiring and bilingual documentation only; no runtime or migration remediation has been implemented or approved.

### 2.5 Production composition, management identity and worker boundary

The current production composition root:
- constructs TenantPoolRegistry;
- mounts payout routes on tenant-scoped database connections;
- wires the rail relay and outbox relay schedulers through the same tenant-pool registry;
- does not mount Membership routes or instantiate MembershipAdminService.

The V11 daily batch coordinator is a different component. PayoutBatchV11Service explicitly states that it is not wired to the scheduler or server routes in this slice. V11 batch SECURITY DEFINER functions are granted to ledger_executor, which is NOLOGIN in V2. The current production root does not wire that V11 batch service; the concrete worker LOGIN/role-assumption path remains unproven. Do not confuse the wired rail/outbox relays with the V11 daily payout batch worker.

The management connection is also unresolved:
- V1/V2 define lottorito_app as NOLOGIN; V2 defines ledger_executor as NOLOGIN; V3 defines outbox_executor as NOLOGIN.
- V4 defines creds_owner as LOGIN NOINHERIT CREATEROLE. It owns the credential map/functions and has grant-option privileges needed to provision tenant roles.
- PostgreSQL 16.16 and 18.7 catalog results show that CREATEROLE automatically creates an ADMIN-only membership from creds_owner to each role it creates: ADMIN OPTION true, SET false and INHERIT false, even with createrole_self_grant empty. A real creds_owner LOGIN can use ADMIN OPTION to grant itself SET TRUE and then SET ROLE to a tenant role. The V4 comment claiming it is never a member of tenant roles is inaccurate. Treat creds_owner as a platform-root credential unless it is made non-login and the provisioning design is changed.
- Tenant roles are provisioned NOLOGIN and become LOGIN only through V25 issuance.
- A scan of all 37 current migration files found no explicit role-membership GRANT that lets a real LOGIN assume lottorito_app or ledger_executor.
- production.ts creates a management Client directly from databaseUrl and does not assert session_user/current_user or SET ROLE. The comments expect an lottorito_app-scoped management connection, but that role is NOLOGIN in the migrations. Whether an external LOGIN is provisioned and granted membership, or creds_owner is used, is not established by this repository snapshot.

This is not proof that no deployment-specific role grant exists. It is a material repository evidence gap. Before release, document the exact management LOGIN, its membership/SET path, its secret owner, effective privileges and rotation/revocation process. Do not silently substitute a superuser or the high-privilege creds_owner for ordinary request handling.

The per-tenant pool has a strong tenant identity gate: it checks session_user/current_user and resolve_tenant_id. However, the transaction gate does not also assert that the context productScope and resolve_product_id match the pool's configured productId. The registry key includes tenant/product, but the pool-level defense-in-depth check should cover both dimensions, and acquire() should be reviewed against the same contract.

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

Current Main V23 uses a transaction-level Advisory Lock keyed by Tenant/Product for Membership mutation paths. This is the implemented baseline, not proof that every interleaving is safe. The current P23 concurrency test uses Promise.all without a deterministic two-session barrier; the concurrency proof remains open.

Keep the current lock mechanism unchanged until deterministic PostgreSQL 16/18 tests establish:
- all mutation paths acquire the same namespaced Tenant/Product lock;
- lock acquisition precedes change-row locking and invariant checks;
- same-scope operations serialize and re-read state after waiting;
- independent scopes do not block one another;
- rollback releases the lock and leaves no partial state or audit event.

A persistent Guard Row is an alternative design, not the current implementation and not approved. It may avoid hash-key collisions but adds durable lifecycle state and deletion/retention rules. Compare it with the current Advisory Lock only through a reviewed ADR and real two-session tests. Do not add a Guard Row or change lock strategy merely to make a race test green.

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
6. Enumerate every LOGIN, NOLOGIN, direct/transitive role membership, ADMIN OPTION, SET option, function ACL, schema privilege and credential issuance/revocation path from the actual PostgreSQL catalog; compare with the migration-defined role graph.
7. Prove the production management connection's actual session_user/current_user, allowed role assumptions, and least-privilege effective grants. A NOLOGIN group role is not a usable connection identity without an explicit trusted LOGIN/SET path.
8. TenantCredentialPool must reject both tenant and product mismatch; test with the correct tenant/wrong product and wrong tenant/correct product, including direct pool calls and registry calls.
9. Proposer cannot reject their own change; a different active Admin can reject with a mandatory reason.
10. Concurrent last-Admin revocations and grant/revoke interleavings use deterministic barriers and two independent connections; final state retains at least one active Admin.
11. Cancel is allowed only to the original proposer in proposed state; every other actor/state/scope fails closed.
12. Same idempotency identity replay returns a stable response without another state transition or audit event; same key with different content conflicts.
13. Cancel/Approve/Apply races use deterministic barriers; exactly one valid terminal transition wins and the audit remains consistent.
14. Different Tenant/Product scopes do not block one another unnecessarily.
15. The production composition root test proves the real HTTP route, verified session, management LOGIN, TenantPoolRegistry, Runner, per-tenant DB LOGIN, role membership and function ACL chain.
16. Payout worker/scheduler tests prove tenant identity for every claim, heartbeat, takeover, finish, retry and reconciliation path; V11 batch worker must be separately wired or explicitly declared inactive.
17. Wrong Tenant/Product, wrong Role, expired approval, replay, rollback, partial failure and privilege escalation attempts fail closed.
18. Migration upgrade tests start from supported prior schemas and prove privilege revocation, compatibility and rollback behavior without weakening the security boundary.

## 5. Migration ordering and dependencies

- The current Main baseline is daf0e5f91fd691ef55c0c3a740a708a815c65244 and already contains V20/V21, V30–V32 and V39–V42. The earlier note that V20/V21 numbering was still open is historical and superseded.
- Preserve all existing migration history; never rewrite an applied migration to hide or repair a security defect.
- No migration number is assigned for the GUC/SECURITY DEFINER remediation. First map all current migration files, migration runner behavior, database roles, function owners, ACLs and all live callers on the target branch.
- The remediation migration must address both the permissive-policy composition and function-level tenant/actor binding. Revoking V30/V31 function grants, replacing owner policies or adding restrictive policies must be justified against every real LOGIN and scheduled-worker path.
- Add forward-only changes with explicit rollback/recovery analysis, compatibility for existing pools/workers, and tests for upgrade from supported prior schemas.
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
