# Database Trust-Boundary Architecture — Evidence and Decision Design

**Document ID:** LOT-SEC-TB-001 | **Version:** 0.1.0 | **Status:** Proposed design; not approved for implementation
**Baseline:** `main` at `daf0e5f91fd691ef55c0c3a740a708a815c65244` | **Reviewed:** 2026-12-30
**Related:** PR #225; Issues #144, #154, #170, #171, #226; PR #172 (historical Membership design)

## 1. Purpose and decision boundary

This document consolidates the database identity, tenant/product isolation, SECURITY DEFINER, management-credential and worker-execution evidence into one current architecture review. It is a design and evidence record only.

It does **not** approve a role change, migration, runtime change, secret rotation, production access, merge or deployment. No candidate below is an approved architecture. The immediate objective is to choose a coherent trust model before remediation is implemented.

## 2. Evidence vocabulary and baseline

- **Verified source fact:** directly visible in the named migration/runtime source at the baseline SHA.
- **Reproduced behavior:** observed by a real-PostgreSQL diagnostic test on the exact PR head.
- **Unproven deployment fact:** requires evidence from the deployed database, secret manager, network and process configuration; repository source is insufficient.
- **Design proposal:** an option for review, not an accepted decision.

The repository baseline is the exact Main SHA above. PR #225 is a diagnostic branch based on that Main baseline. Its exact head `7c51ea304ef3266e2f414812c03c00dc8b7e67a1` has successful Documentation Governance run `52768134080` and Real-PostgreSQL Security Audit run `52768134202`. Those green results mean the diagnostic and documentation checks passed; the security test intentionally reproduces unsafe behavior and is not a remediation pass.

## 3. Principal and role inventory

| Principal / role | Source-defined attributes or capability | Trust interpretation |
|---|---|---|
| `creds_owner` | V4 creates `LOGIN NOINHERIT NOSUPERUSER NOCREATEDB CREATEROLE NOBYPASSRLS`; owns `private_creds.tenant_role_map` and broker SECURITY DEFINER functions; holds GRANT OPTION on platform objects | High-impact role-administration principal. PostgreSQL 16/18 diagnostic evidence shows ADMIN OPTION on roles it creates and successful self-grant of SET followed by SET ROLE. External login reachability is unknown. |
| `lottorito_app` | NOLOGIN in the role baseline; EXECUTE on tenant provisioning and V25 issue/revoke functions | Capability/group role, not a proven authenticated management principal. Actual LOGIN membership and SET path are unknown. |
| `ledger_owner` | Owner of ledger/payout/membership SECURITY DEFINER functions and related tables in the domain migrations | Definer authority is broader than a normal tenant role. Function bodies and RLS behavior must be assessed as executed by this owner. |
| `ledger_executor` | NOLOGIN; receives payout and membership function/table capabilities and GUC-scoped executor policies | Intended shared executor capability. No production LOGIN/membership path is proven by migrations or the current production composition source. |
| `outbox_executor` | NOLOGIN executor capability in the outbox baseline | Separate executor capability; do not infer a production LOGIN or scheduler identity from its existence. |
| `lot_<tenant>_<product>` | Provisioned by V4 as NOLOGIN, made LOGIN-capable by V25; each binding is recorded in `private_creds.tenant_role_map` | Database-authenticated tenant/product identity when the session actually logs in as that exact role. Must not receive cross-tenant memberships. |
| Migration/bootstrap administrator | Executes migrations and role DDL | Operationally privileged principal; actual identity and deployment controls are outside the repository evidence reviewed here. |

### 3.1 Critical role-graph distinction

A role's initial `SET FALSE` / `INHERIT FALSE` membership flags are not equivalent to removal of ADMIN OPTION. The diagnostic on PostgreSQL 16.16 and 18.7 observed that `creds_owner` received ADMIN OPTION on created tenant roles and could grant itself SET, then assume the tenant role. Setting `createrole_self_grant` to an empty value does not remove this ADMIN OPTION capability.

The complete deployed role graph is still unknown. It must include all LOGINs, direct and transitive memberships, ADMIN/SET/INHERIT options, role attributes, object ownership, default privileges and grants made outside migrations.

## 4. Migration capability map

| Migration family | Source-level capability | Security consequence / required review |
|---|---|---|
| V4 | Creates `creds_owner`; provisions per-(tenant, product) roles; maps `session_user` to tenant and product; grants tenant-role provisioning EXECUTE to `lottorito_app` | Good identity primitive for tenant-login policies, but the management broker is a powerful LOGIN + CREATEROLE role. Provisioning accepts tenant/product parameters and depends on the caller being a trusted management principal. |
| V6–V11 | Payout-domain owner policies and SECURITY DEFINER operations use transaction-local tenant/product GUCs; V11 executor functions use GUC context | A caller able to reach these definer capabilities while choosing GUCs may select another scope. Actual executor LOGIN reachability is not established. |
| V17–V19 / V23–V24 | Membership lifecycle functions, actor parameters, state transitions and cancellation semantics | DB functions accept actor text; database principal identity is not automatically proof of human actor identity. V24 implementation exists, but Issue #171 still tracks idempotency/replay and concurrency/real-PG integration gaps; older PR #172 statements that no cancel implementation exists are stale. |
| V25 | SECURITY DEFINER issue/revoke functions alter tenant role LOGIN/password; EXECUTE granted to `lottorito_app` | A management-capability compromise can issue/revoke credentials for arbitrary tenant/product parameters unless authorization is bounded outside and inside the function contract. |
| V30–V31 | Tenant roles receive payout and Membership function EXECUTE; initial per-tenant policies use mutable GUCs | Direct function EXECUTE is a material capability, even when direct table SELECT is hidden by RLS. |
| V32 | Replaces the V30/V31 tenant policies with `resolve_tenant_id()` / `resolve_product_id()` predicates | Does not remove older applicable permissive owner policies from V6/V17/V18. PostgreSQL permissive policies OR together; a new identity policy does not negate an old GUC policy. |
| V33–V36 | Commission/hold/rule/payout-bridge surfaces; several policies use session identity and domain functions perform explicit resolver checks | Review each function separately; do not assume all later functions share the same trust root. |
| V40 | Extends tenant provisioning with broad commission, payout-rail and outbox grants; outbox functions prefer session-derived identity but retain a GUC fallback for unmapped management sessions | Tenant-role grants and management fallback are separate execution modes. Validate the effective ACL and identity branch for every caller. |
| V42 | Replaces destination transition logic with a SECURITY DEFINER function that reads `app.tenant_id` and `app.product_id`; adds maker-checker actor separation | Maker-checker correctness does not establish tenant identity. V42's function body remains GUC-scoped; its exact reachable callers and effective grants require dedicated negative tests. |

This table is a capability map, not a claim that every row has a demonstrated production exploit. The strongest direct evidence remains the PR #225 real-PostgreSQL characterization of cross-tenant Membership, cross-tenant payout transitions, cross-product Membership and `creds_owner` self-assumption.

## 5. Runtime and worker wiring

### 5.1 Management connection

`platform/src/production.ts` creates management Clients directly from `databaseUrl`. The reviewed source does not assert `session_user` / `current_user` or perform an explicit, verified `SET ROLE lottorito_app` transition at connection creation. The comments describe a management connection with `lottorito_app` scope, but comments are not evidence of the actual database LOGIN, role membership, authentication method, network path or secret ownership.

Required deployment evidence: sanitized role identity (never credentials), `session_user` and `current_user`, role graph, TLS/authentication configuration, pg_hba/network reachability, secret-manager owner and rotation/revocation controls.

### 5.2 Tenant pool and Product binding

`TenantPoolRegistry` keys pools by `(tenantId, productScope)`, resolves and issues the matching role, and constructs a pool with that tenant/product pair. `TenantCredentialPool.withTenantTransaction` checks the context Tenant against the pool Tenant and verifies the connected role plus `resolve_tenant_id()`; it does not explicitly compare `ctx.productScope` with the pool's immutable `productId`, nor verify `resolve_product_id()` at that boundary. The registry's keying reduces exposure through its normal path, but the pool-level invariant is incomplete and needs a direct negative test and explicit fail-closed check.

This is a defense-in-depth and correctness gap to close; it is not, by itself, proof of a cross-product exploit through the public registry path.

### 5.3 Production schedulers

The inspected `buildProductionServer` wires the rail relay and outbox relay through tenant-pool-backed factories. It does not wire the V11 payout-batch scheduler/service in this composition root. The actual deployment may have out-of-repository processes, but no such worker identity, LOGIN, secret or role-assumption path is evidenced here. Do not remove executor policies or grants until every legitimate worker path is identified and tested.

## 6. Human Actor provenance

`session_user` proves the database login role, not the human who initiated a request. A tenant DB role is a service/tenant principal, not a per-user actor identity. Passing `p_actor` to a SECURITY DEFINER function is not cryptographic or database-level proof of that actor.

The design must preserve three distinct identities:
1. **Database principal:** authenticated PostgreSQL LOGIN / `session_user`.
2. **Tenant/Product scope:** immutable mapping from that principal, or a separately reviewed signed capability.
3. **Human/service actor:** authenticated application subject with action-specific authorization and tamper-resistant provenance.

The trust bridge between (1) and (3) must be explicit, bounded, auditable and non-forgeable by an untrusted tenant caller. Never infer the human actor from a caller-controlled GUC or free-form function argument.

## 7. Architecture options for owner/security review

### Option A — Tenant-authenticated database sessions for tenant data plane

- Retain per-(tenant, product) LOGIN roles as the database identity for tenant data access.
- Bind every tenant-facing RLS policy and SECURITY DEFINER capability to the database-derived tenant/product mapping, not mutable GUCs.
- Remove shared executor paths from tenant-facing reachability; retain a distinct worker identity only where required and prove its isolation.
- Carry human actor provenance through a separately authenticated application capability, validated at the database boundary or by a narrowly trusted service boundary.

**Benefits:** strong database-verifiable tenant/product identity; smaller blast radius for a tenant credential; compatible with current TenantPoolRegistry direction.

**Costs / risks:** role and pool cardinality, credential lifecycle and rotation, connection limits, operational complexity, and the need to redesign shared-worker operations without weakening tenant isolation.

### Option B — Dedicated trusted workload executors

- Use separate LOGIN identities for each workload class (management, payout worker, outbox worker); never expose executor credentials to tenant-facing request paths.
- Keep executor roles NOLOGIN and grant SET membership only to the exact workload LOGIN that requires it.
- Replace raw GUC trust with a reviewed, unforgeable tenant capability bound to the authenticated workload session; validate tenant/product and job provenance within every privileged function.
- Separate human/operator actions from machine delivery permissions.

**Benefits:** fewer tenant database pools and potentially simpler worker scaling.

**Costs / risks:** a shared executor becomes a high-value confused-deputy boundary; capability issuance, expiry, replay, revocation and actor provenance become critical. A GUC alone is not an acceptable capability.

### Option C — Hybrid

A hybrid may be justified only if every workload has a documented principal and one explicit trust mechanism. Tenant-facing CRUD can use per-tenant LOGIN roles; batch workers can use workload-specific credentials plus signed, short-lived, tenant/product-scoped job capabilities. Management credential issuance remains separate from both. No implicit fallback from a missing session mapping to arbitrary GUC scope is allowed for tenant-facing functions.

**No option is selected by this document.** Option C is a candidate for detailed evaluation, not an approved target.

## 8. Credential-broker target pattern (proposal only)

A candidate to evaluate is:
- `creds_owner`: NOLOGIN owner role with only the role-management authority needed by SECURITY DEFINER broker functions.
- `lottorito_app`: NOLOGIN capability/group role with narrowly scoped EXECUTE grants, not a tenant role and not a general-purpose application super-capability.
- A dedicated management LOGIN: authenticated only by the trusted backend; no CREATEROLE and no direct membership in tenant roles; explicit and tested SET membership to the narrow capability role if required.
- Provision/issue/revoke functions: explicit caller authorization, bounded tenant/product inputs, audited invocation, safe password handling, and no caller-controlled actor claims.
- Startup assertions: expected `session_user`, `current_user`, database, TLS state and effective capability; fail closed on mismatch.

This pattern is not automatically safe merely because `creds_owner` becomes NOLOGIN. Function ownership, SECURITY DEFINER search_path, default EXECUTE, role membership and the exact management capability still require proof.

## 9. RLS and SECURITY DEFINER design rules

1. Inventory all policies per table, including owner-specific and historical policies. Record command, role, permissive/restrictive mode, USING and WITH CHECK.
2. Model the effective policy expression. Multiple permissive policies OR together; restrictive policies AND with the permissive result. Do not add a restrictive gate until all legitimate executor/owner paths are modeled.
3. For each SECURITY DEFINER function, record owner, EXECUTE grantees, schema USAGE, search_path, referenced tables, RLS bypass/owner behavior, tenant/product source, actor source and audit output.
4. Never treat GUC values as authenticated identity. GUCs may be transport hints only after an independent trusted binding is established.
5. Keep tenant and product checks inseparable. Test same-tenant cross-product and cross-tenant same-product cases.
6. Make PUBLIC/default function EXECUTE explicit; use minimal trusted search_path and schema-qualified object references.
7. Preserve immutable audit and transaction atomicity. A failed authorization must leave no partial state or misleading audit event.

## 10. Required evidence and acceptance matrix

| Gate | Required evidence | Negative tests | Positive-path preservation |
|---|---|---|---|
| Role graph | PG16/18 catalog export for all roles, attributes, memberships and ACLs | creds_owner self-grant/SET ROLE; transitive membership; tenant-to-executor assumption | broker can provision/revoke only through intended capability |
| Management identity | exact process-to-DB identity and secret/network controls | wrong LOGIN/current_user, missing role, revoked secret | startup and health checks fail closed; intended broker call succeeds |
| Tenant isolation | all table policies and definer function map | forged tenant GUC; cross-tenant reads/writes/transitions | legitimate tenant CRUD and approved lifecycle transitions |
| Product isolation | DB mapping plus pool binding | same tenant/different product; different tenant/same product | legitimate independent product access |
| Actor provenance | signed/authenticated actor bridge and audit contract | actor spoofing, replay, stale/revoked subject | authorized proposer/approver/rejector and service actors |
| Worker identity | scheduler/process inventory, LOGIN and role graph | tenant LOGIN assumes worker role; forged job scope | rail/outbox and any approved payout batch/reconciliation path |
| Financial integrity | journal/outbox/payout invariant tests | duplicate, replay, rollback, concurrent transitions | balanced posting, exactly-once economic effect, recoverable delivery |
| RLS policy composition | complete effective-policy evaluation | permissive OR bypass and owner/definer paths | legitimate owner/worker functions remain operational |

Run the matrix on PostgreSQL 16 and 18 using real non-superuser LOGINs. PGlite-only tests are supplementary. Every result must record exact migration set, commit SHA, role catalog, commands, test report and artifact digest.

## 11. Stop conditions and unresolved deployment facts

The following are unknown and must not be inferred:
- whether `creds_owner` is remotely reachable or has a usable production password;
- which LOGIN backs `databaseUrl` in each deployed process;
- actual pg_hba, TLS, firewall, secret-manager and rotation/revocation configuration;
- any out-of-band GRANT or role membership;
- whether a separately deployed V11 worker exists;
- whether the production database has the exact Main migration set;
- whether any tenant or product credentials are currently issued in a live environment.

Until these facts and the architecture decision are reviewed, tenant credential issuance, cross-tenant payout/membership capabilities and production worker activation remain release gates. Do not perform production role changes or secret rotation from this design exercise.

## 12. Next decision sequence

1. Produce a read-only role/ACL/policy inventory query pack for PostgreSQL 16/18 and validate it against the complete migration set.
2. Obtain sanitized deployment identity evidence for management, tenant pools, rail relay, outbox relay and any payout worker.
3. Evaluate Options A/B/C against the evidence and workload constraints; select one explicit trust model.
4. Derive a migration/runtime sequence with rollback and compatibility analysis.
5. Add adversarial tests and legitimate-path regression tests before remediation.
6. Update the threat model, role runbooks and bilingual decision register only after the owner/security decision is explicit.

## 13. References

- PR #225 — diagnostic real-PostgreSQL characterization: https://github.com/tecpey/lottorito-platform/pull/225
- Issue #144 — payout/tenant executor trust boundary: https://github.com/tecpey/lottorito-platform/issues/144
- Issue #154 — outbox operator identity/requeue: https://github.com/tecpey/lottorito-platform/issues/154
- Issue #170 — Membership actor and lifecycle hardening: https://github.com/tecpey/lottorito-platform/issues/170
- Issue #171 — Membership cancellation implementation gaps: https://github.com/tecpey/lottorito-platform/issues/171
- Issue #226 — credential broker root principal: https://github.com/tecpey/lottorito-platform/issues/226
- PostgreSQL role attributes: https://www.postgresql.org/docs/16/role-attributes.html
- PostgreSQL role membership options: https://www.postgresql.org/docs/18/sql-createrole.html
