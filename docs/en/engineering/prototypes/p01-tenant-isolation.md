# P-01 — Tenant Isolation Prototype

**Document ID:** LOT-PROT-P01-001 | **Version:** 0.7.0 | **Status:** Prototype implemented; identity-bound comparison CI passed; full P-01 remains partial | **Review date:** 2026-12-25

## Purpose and decision boundary

This disposable experiment tests one narrow slice of LOT-PROT-001: server-resolved tenant context across a native Node.js HTTP boundary and PostgreSQL row-level security (RLS), including pooled-connection reuse.

It is not a production service, authentication implementation, complete P-01 pass, approved technology decision, customer integration, or production-readiness claim. Node.js 26.13.0, PostgreSQL 18.7 and node-postgres 8.23.1 are pinned experiment candidates only. PostgreSQL 19 is not evaluated in this experiment.

## Implemented experiment slice

- Two synthetic tenants with intentionally colliding record UUIDs and natural keys.
- An injected authentication seam; the test-only authenticator maps synthetic bearer tokens to server-side principals. It is not production authentication and no token is valid outside the test fixture.
- Tenant identity is taken only from the authenticated principal. A caller-supplied x-tenant-id is ignored; a conflicting tenant_id in a write body is rejected.
- Every database operation checks out one pooled connection, opens a transaction, applies transaction-local set_config('app.tenant_id', ..., true), performs parameterized queries and commits/rolls back on that same connection.
- PostgreSQL RLS is enabled and forced on the fixture table. The runtime role is explicitly NOSUPERUSER, NOBYPASSRLS, non-owner, and lacks database/role creation privileges.
- A single-connection pool deliberately forces alternating tenant requests to reuse the same physical connection.
- Job creation writes a tenant-scoped job row and metadata-only dispatch row in one database transaction; the tenant ID is derived from the authenticated principal.
- A separate non-superuser/non-BYPASSRLS dispatcher role can claim global dispatch metadata with `FOR UPDATE SKIP LOCKED`, but has no grant on job payloads. Its UPDATE grant is limited to dispatch status/attempt/lease columns.
- Dispatch envelopes bind key ID, version, tenant ID, job ID, attempt and issue time with Ed25519 signatures. The dispatcher holds the private signing key; the worker receives only the public verification key and verifies before setting tenant context and reloading the job under RLS. Tests generate a fresh ephemeral key pair for each run.
- The worker re-checks the originating subject's active membership in the job transaction, uses row locks and an idempotent status transition, and rejects jobs whose membership was revoked before execution.
- A second, explicitly comparative database identity model uses separate synthetic LOGIN roles for Tenant A and B. A private role-to-tenant map is readable only by a dedicated NOLOGIN, non-superuser, non-BYPASSRLS owner role; a narrowly defined SECURITY DEFINER function maps immutable `session_user` to tenant ID, with a fixed `search_path` (`pg_catalog, private, pg_temp`). RLS policies use that database-authenticated identity instead of the mutable application GUC. Tests inspect function ownership/configuration and attempt temporary-schema shadowing.
- The per-tenant role tests attempt to spoof `app.tenant_id`, switch to the other tenant role, change `SESSION AUTHORIZATION`, read the private role map and insert another tenant's row. They also verify that tenant membership rows and async job payloads are scoped to the authenticated database role.

## Acceptance scenarios

| ID | Scenario | Expected outcome |
|---|---|---|
| P01-HTTP-01 | Missing/invalid synthetic credential | 401; no data access |
| P01-HTTP-02 | Tenant A and B list records | Each sees only its own fixture |
| P01-HTTP-03 | Forged tenant header | Authenticated tenant remains unchanged |
| P01-HTTP-04 | Same object UUID in two tenants | Each tenant sees only its own row |
| P01-HTTP-05 | Conflicting tenant ID in write body | 403; no write side effect |
| P01-HTTP-06 | Write without caller tenant ID | Server assigns authenticated tenant |
| P01-HTTP-07 | Revoke a tenant membership, then issue a new request | Revoked subject is denied; another tenant remains unaffected |
| P01-DB-01 | Alternate A/B/A through pool size 1 | No cross-request context leakage |
| P01-DB-02 | Inspect runtime role, table flags, policy composition and membership grants | Not superuser, owner or BYPASSRLS; RLS and FORCE RLS enabled; tenant guard is RESTRICTIVE; UPDATE is granted only on inert lock_version, not active |
| P01-DB-03 | Query/insert without tenant context | Select sees zero rows; insert denied |
| P01-DB-04 | Attempt to set app.tenant_id using shared app_runtime role | Expected exposure: role can assert another tenant; proves GUC RLS is not a boundary against compromised runtime credentials |
| P01-DB-05 | UPDATE/DELETE tenant-B-only object while scoped to A | Zero rows affected; B's object remains unchanged |
| P01-DB-06 | INSERT a tenant-B row while scoped to A, bypassing HTTP | RLS WITH CHECK rejects the write; failed transaction is rolled back before pool reuse |
| P01-DB-07 | Read tenant membership rows under A and B contexts | Membership table RLS exposes only the active tenant's membership rows |
| P01-DB-08 | Connect as separate Tenant A/B database login roles; spoof GUC, attempt role/session authorization switch, shadow identity-map name in temp schema and forge writes | `session_user` maps to exactly one tenant; owner is NOLOGIN/non-privileged; fixed SECURITY DEFINER search_path resists temp shadowing; GUC cannot switch tenant; cross-role switch/map access/write are denied |
| P01-DB-09 | Hold a membership `FOR SHARE` lock in an in-flight tenant transaction while another connection revokes membership | Revocation waits on the row lock; the in-flight request serializes first; after commit, subsequent requests observe revocation |
| P01-ASYNC-01 | Enqueue a job as A/B and attempt caller tenant override | Job and dispatch metadata are atomic; tenant comes from principal; forged tenant is denied |
| P01-ASYNC-02 | Inspect dispatcher role and query job payloads | Dispatcher can read/claim metadata only; payload SELECT is denied; role has no BYPASSRLS |
| P01-ASYNC-03 | Change tenant ID in a signed queue envelope | Ed25519 signature verification fails before any tenant-scoped data access |
| P01-ASYNC-04 | Two dispatcher connections claim concurrently; reclaim a lease and replay delivery | `SKIP LOCKED` yields distinct jobs; only current attempt can acknowledge; job effect completes once; replay is idempotent |
| P01-ASYNC-06 | Force dispatch foreign-key failure after job insert | Whole transaction rolls back; no orphan tenant job remains |
| P01-ASYNC-05 | Revoke actor membership after enqueue but before execution | Worker marks the job rejected and does not execute its payload |

## Important security interpretation

RLS is defense in depth, not a substitute for authentication, membership authorization or tenant-aware application design. This slice now checks active membership inside the same transaction as tenant data access and locks the membership row FOR SHARE; revocation affects subsequent requests, while a concurrent revocation must serialize with the in-flight transaction. A custom PostgreSQL setting is trusted only because the application controls the database connection and binds the value after authenticating the principal. An explicit red-team test demonstrates that app_runtime itself can set the custom GUC to another tenant and then read that tenant's rows. This is an expected exposure of the shared-role design, not a passing isolation control. Therefore this prototype proves defense against accidental missing tenant predicates and untrusted HTTP tenant hints, but it does NOT prove isolation against arbitrary SQL execution, SQL injection or compromise of the shared application credential. Parameterized SQL, strict query boundaries, least privilege and injection testing remain mandatory. A production threat model must decide whether the shared application process is inside the trusted computing base or whether a stronger database-verifiable tenant identity mechanism is required. The comparative per-tenant-login-role variant binds RLS to PostgreSQL `session_user`; setting `app.tenant_id` no longer changes the result, and the login role cannot `SET ROLE` to another tenant without an explicit membership grant. This reduces the SQL-injection blast radius for a connection already authenticated as one tenant. It does not protect against compromise of a credential broker or application component that can obtain every tenant's database credentials. It also introduces per-tenant credentials, secret rotation, connection-pool partitioning, onboarding/offboarding and potentially large connection counts. This is an experiment, not a selected architecture. AWS guidance explicitly identifies the operational trade-off: runtime context variables are operationally simpler, while one PostgreSQL user per tenant adds user/credential management.

The table owner creates the fixture and owns the table; the application connects only as app_runtime. FORCE ROW LEVEL SECURITY is enabled. A permissive baseline policy is paired with a RESTRICTIVE tenant guard: PostgreSQL combines permissive policies with OR, so the restrictive guard remains ANDed with them and prevents a later broad permissive policy from widening tenant access. PostgreSQL superusers and BYPASSRLS roles can bypass RLS, and table ownership ordinarily bypasses it unless FORCE RLS is enabled. See the official [PostgreSQL 18 row security documentation](https://www.postgresql.org/docs/18/ddl-rowsecurity.html).

## Platform V4 follow-on finding — P-11

The comparative per-tenant LOGIN experiment above establishes that a direct query under Tenant A remains bound to session_user even when the caller changes app.tenant_id. It must not be generalized to every SECURITY DEFINER path. A source-level review of platform V2/V4 found that post_journal executes as ledger_executor while session_user remains Tenant A; the executor GUC policy and PUBLIC session_user policy are both applicable and permissive, so their OR composition can admit Tenant B when the function reads a forged Tenant B GUC. V4's earlier cross-neutralisation explanation is therefore not valid for this function path. V4 also provisions Tenant Roles with broad direct ledger DML grants; this is a separate posting-boundary issue.

LOT-PROT-P11-001 ran against the exact V1–V10/V12–V16 main migration set on PostgreSQL 18.7. Run 51675676562 on exact PR-head source commit 1db789ccfea0f79f79984d4d0f28ffbb9bfde05d reproduced the Tenant A -> forged Tenant B GUC -> SECURITY DEFINER post_journal cross-tenant journal and the direct ledger DML/V5 gate-mutation path. Direct SELECT remained scoped to Tenant A, which confirms the gap is specifically in the SECURITY DEFINER execution path and policy composition. The run also verified CREATEROLE ADMIN membership, migration-defined NOLOGIN baseline, and lottorito_app provisioning/Outbox reachability. Artifact: https://github.com/tecpey/lottorito-platform/actions/runs/51675676562/artifacts/17804032895. Therefore, the per-tenant LOGIN comparison is not evidence that the platform's complete ledger call graph is tenant-isolated. See [P-11](p11-platform-role-reachability.md), [PostgreSQL role attributes](https://www.postgresql.org/docs/18/role-attributes.html), [CREATE POLICY](https://www.postgresql.org/docs/18/sql-createpolicy.html) and [SECURITY DEFINER guidance](https://www.postgresql.org/docs/18/sql-createfunction.html).

## Explicitly out of scope / not yet proven

- Real authentication, session revocation, MFA, workload identity or production membership storage.
- A deterministic two-connection membership-revocation serialization test now proves the revocation UPDATE waits behind an in-flight `FOR SHARE` lock and takes effect for subsequent requests. High-contention race stress, cancellation, lock timeout and failover behavior remain untested. PostgreSQL requires UPDATE privilege on at least one column for SELECT FOR SHARE; the runtime role receives this only on inert lock_version, not on the active authorization flag.
- A real message broker, external queue delivery, scheduled jobs, exponential backoff, dead-letter queue, dispatcher concurrency/load testing, and production key rotation/KMS integration. The current dispatch table is a provider-neutral outbox/claim simulation, not a selected queue product.
- Operator/support/break-glass authorization and audit.
- Asynchronous queue jobs, retries, scheduled jobs and replay.
- Cache, object storage, search, exports, analytics and reporting isolation.
- Concurrent load, tenant skew, transaction isolation trade-offs and performance.
- Membership revocation during an active request/job.
- Database failover, connection loss during commit, migration and recovery.
- SQL injection, penetration testing, external security review or legal/privacy approval.

These omissions prevent declaring the complete LOT-PROT-001 P-01 experiment passed, even if this HTTP/database slice passes CI.

## Reproduction

From this directory, start the disposable local database:

```sh
docker compose -f compose.yaml up -d --wait
export ADMIN_DATABASE_URL='postgres://postgres:p01-admin-only-not-production@127.0.0.1:55432/lottorito_p01'
export DATABASE_URL='postgres://app_runtime:p01-only-not-for-production@127.0.0.1:55432/lottorito_p01'
export DISPATCHER_DATABASE_URL='postgres://job_dispatcher:p01-dispatcher-not-for-production@127.0.0.1:55432/lottorito_p01'
export TENANT_A_DATABASE_URL='postgres://tenant_a_runtime:p01-tenant-a-not-for-production@127.0.0.1:55432/lottorito_p01'
export TENANT_B_DATABASE_URL='postgres://tenant_b_runtime:p01-tenant-b-not-for-production@127.0.0.1:55432/lottorito_p01'
npm ci --ignore-scripts --no-audit --no-fund
npm test
docker compose -f compose.yaml down
```

The workflow provisions an ephemeral PostgreSQL 18.7 service and uses synthetic credentials only. The workflow also exposes a manual-dispatch trigger. The SQL setup drops and recreates the prototype fixture tables and resets synthetic roles; never point it at a shared, staging or production database. The dispatcher credential is a synthetic test value only; Ed25519 test keys are generated ephemerally by the test process and are never stored in the repository.

## Dependency and CI limitations

The prototype pins the direct `pg` dependency and commits `package-lock.json`; CI uses `npm ci` for lockfile-based installation. GitHub Actions are pinned to immutable full commit SHAs. This improves repeatability of the experiment but is not a complete software-supply-chain security program.

## Result record

- Implementation state: files added on spike/p01-tenant-isolation.
- CI result: PASS — GitHub Actions run [45412556456](https://github.com/tecpey/lottorito-platform/actions/runs/45412556456), on code head `f53caa4e801c9eeed94dfe706e03c6dfcf02a660`. Node.js v26.13.0 + PostgreSQL 18.7; `npm ci` with the committed lockfile; 20 Node tests passed, 0 failed, 0 skipped. Documentation Governance run [45412556497](https://github.com/tecpey/lottorito-platform/actions/runs/45412556497) also passed. GitHub Actions are pinned to verified immutable commit SHAs.
- The passing run includes the earlier request-time RLS, pool reuse, membership re-authorization and async outbox/dispatcher/Ed25519 job-envelope tests, plus the comparative per-tenant LOGIN-role test: session identity maps to exactly one tenant; changing the custom GUC cannot change visibility; `SET ROLE`/`SET SESSION AUTHORIZATION` to the other tenant, reading the private identity map and cross-tenant inserts are denied; membership and async-job rows are also tenant-scoped. The function owner, NOLOGIN/non-BYPASSRLS attributes, fixed `search_path` and temporary-schema shadowing attempt are verified. The test also confirms that the per-tenant roles cannot change `SESSION AUTHORIZATION` and that identity scoping applies to membership and job rows.
- A deliberate red-team test still demonstrates that a compromised shared `app_runtime` role can set the custom GUC to another tenant. This is a known trust boundary, not evidence of adversarial isolation. The per-tenant LOGIN-role variant is stronger against SQL injection confined to one tenant connection, but depends on safely brokering credentials and partitioning connection pools; those operational controls and scale characteristics are not yet tested.
- Local execution: Not run in this environment; the verified run is GitHub-hosted CI.
- Overall P-01: Inconclusive / partial scope only. The comparison proves one database-level identity pattern in a synthetic fixture, not end-to-end tenant isolation across cache, object storage, search, exports, reporting, support access, production workload identity or deployment boundaries.
- Technology decision: remains Proposed; no stack approval is implied.

## References

- LOT-PROT-001 — architecture prototype and evidence plan.
- LOT-TECH-ADR-001 — technology, deployment and reliability ADRs.
- PostgreSQL 18 — [Row Security Policies](https://www.postgresql.org/docs/18/ddl-rowsecurity.html), [Session Information Functions](https://www.postgresql.org/docs/18/functions-info.html), [SET ROLE](https://www.postgresql.org/docs/18/sql-set-role.html), [SET SESSION AUTHORIZATION](https://www.postgresql.org/docs/18/sql-set-session-authorization.html), [CREATE FUNCTION / safe SECURITY DEFINER](https://www.postgresql.org/docs/18/sql-createfunction.html), and [Privileges](https://www.postgresql.org/docs/18/ddl-priv.html) (SELECT FOR SHARE privilege requirement).
- OWASP — [Multi-Tenant Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html), including tenant-context provenance, transaction-local context and isolation-strategy selection.
- AWS — [Choose the right PostgreSQL data access pattern for your SaaS application](https://aws.amazon.com/blogs/database/choose-the-right-postgresql-data-access-pattern-for-your-saas-application/), including the trade-off between shared runtime variables and per-tenant database roles.
- AWS Prescriptive Guidance — [Transactional outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html), including atomic outbox writes and idempotent at-least-once consumers.
- PostgreSQL 18 — [SELECT locking clause](https://www.postgresql.org/docs/current/sql-select.html), including `SKIP LOCKED` for queue-like multi-consumer claims.
- Node.js — [release schedule](https://github.com/nodejs/Release).
