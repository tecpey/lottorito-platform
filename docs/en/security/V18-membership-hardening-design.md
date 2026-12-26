# V18 Membership Lifecycle Hardening Design

**Document ID:** LOT-SEC-V18-HARDENING-001 | **Version:** 0.1.5 | **Status:** Proposed design; not approved  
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

### 2.5 Runner and composition-root path is not yet proven

The Main source review produced the following evidence:

- `MembershipAdminService` accepts an injected `MembershipRunner`; it does not construct a production Runner. Its `setScope` method sets only `app.product_id` and explicitly assigns the tenant GUC and DB role to the Runner.
- `TenantPool.withTenantTransaction` opens a READ COMMITTED transaction and sets `app.tenant_id` with transaction-local configuration. The inspected implementation does not execute `SET ROLE ledger_executor` or connect to `resolveTenantRole` / the Credential Broker.
- V4's Credential Broker creates tenant roles as `NOLOGIN`; password issuance is explicitly deferred to an out-of-band Secret Manager. `credential-broker.ts` resolves a role binding but does not itself issue a usable Password/Login credential for a Pool.
- `platform/src/server.ts` exports only `buildServer`. Route mounting is supplied through the optional `authenticatedPlugins` array; this file does not itself mount `membershipRoutes`. In addition, `platform/tsconfig.json` sets `rootDir` to `.` and `outDir` to `dist`, compiling only `src/**/*.ts` and `test/**/*.ts`; therefore `src/server.ts` emits to `dist/src/server.js`, not `dist/server.js`. No `platform/server.ts` or corresponding root entrypoint was found, while `platform/package.json` maps `start` to `node dist/server.js`. This is a directly verifiable mismatch between the start script and TypeScript output path; the declared start target does not match the inspected server source.
- The Membership test constructs a synthetic PGlite Runner and executes `SET LOCAL ROLE ledger_executor` plus GUC setup inside that test harness. This proves test behavior, not Production Login, Role Membership, Secret, Pool, or Route wiring.
- Therefore, the inspected source does not establish which real Login can reach the Membership Executor, who may assume it, or how an HTTP request is connected to that Runner.

This is **not proof of an exploit or proof that no external deployment exists**. It is an evidence gap in the repository as inspected. Before technical approval of ACLs or activation, prove the Composition Root, listener, route mount, concrete Runner, Pool/connection factory, Login, and Role Membership chain with a real integration test.

### 2.6 ACL and SECURITY DEFINER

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
11. Approved cancellation contract: only the proposer may cancel only a Proposed change; a different Actor, wrong scope, and every other state fail closed.
13. Replay with the same idempotency identity must not create a duplicate Audit event or state transition; the same key with different content must conflict.
14. Race Cancel against Apply/Approve using the Scope Guard and two real sessions; exactly one valid winner and a consistent Audit trail must remain.
15. Run a real integration test from the HTTP route through the Composition Root, Runner, Pool, and PostgreSQL using the actual Login and Role Membership; make the Secret/credential path and route mount traceable.
12. Race tests use a deterministic barrier and two independent connections; `Promise.all` or Sleep alone is not sufficient evidence.

## 5. Migration ordering and dependencies

- This design has no final migration number yet.
- Preserve V17, V18, and V19 history.
- PR #164's Payout Lane/Attempt candidate is based on an old Main and its V17 conflicts with current Main V17.
- If Membership hardening requires the next migration, Lane Integration must be re-reviewed and placed after it; V20/V21 numbering is not final until the complete integration plan is reviewed.
- No migration or runtime change is authorized before design approval and explicit permission.

## 6. Status and limitations

The product semantics for cancellation in §3.6 are approved. The remaining design elements are still proposals and are not a final approved ADR until technical review. This document does not authorize implementation. PR #169 remains diagnostic evidence only and must not be merged as a security fix. Issue #144 remains open for Executor identity and Production-path proof.

## 7. Official references

- PostgreSQL 18 — Row-Level Locks / SELECT FOR UPDATE: https://www.postgresql.org/docs/18/explicit-locking.html
- PostgreSQL 18 — SELECT locking clause: https://www.postgresql.org/docs/18/sql-select.html
- PostgreSQL 18 — Advisory Locks (alternative): https://www.postgresql.org/docs/18/functions-admin.html
- PostgreSQL 18 — Transaction Isolation: https://www.postgresql.org/docs/18/transaction-iso.html
- PostgreSQL 18 — Safe SECURITY DEFINER Functions: https://www.postgresql.org/docs/18/sql-createfunction.html
- PostgreSQL 18 — session_user/current_user: https://www.postgresql.org/docs/18/functions-info.html
