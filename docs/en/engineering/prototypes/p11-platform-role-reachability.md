# P-11 — Platform Role Reachability and PostgreSQL Security Characterization

**Document ID:** LOT-PROT-P11-001 | **Version:** 0.3.0 | **Status:** PostgreSQL 18.7 characterization verified; exposures reproduced (not a security pass) | **Review date:** 2026-12-25

## Purpose and decision boundary

This disposable, synthetic-only experiment characterizes the actual role, function, table and RLS reachability of the platform migrations on a real PostgreSQL 18.7 server. It follows the earlier read-only source audit and tests the exact migration set present on the selected main base.

It is not a remediation, production credential design, complete tenant-isolation pass, external penetration test, production-readiness approval or authorization to activate Tenant Login, Outbox workers or payouts. It does not modify any platform migration or runtime source.

## Verification record — 2026-12-25

- GitHub Actions run: [51675676562](https://github.com/tecpey/lottorito-platform/actions/runs/51675676562) — completed successfully on exact current PR head 1db789ccfea0f79f79984d4d0f28ffbb9bfde05d.
- Immutable evidence artifact: [p11-platform-role-reachability-51675676562-1](https://github.com/tecpey/lottorito-platform/actions/runs/51675676562/artifacts/17804032895), 6,111 bytes, 30-day retention.
- PostgreSQL: 18.7 (Debian 18.7-1.pgdg12+5), server_version_num 180007; createrole_self_grant was empty (default).
- Node.js: v26.13.0; node-postgres: 8.23.1.
- Test source SHA-256: 334a456a4683d83d7ce20a627d96e34055b662e4e7ca58cf164ab5f5b12a4753.
- Exact migrations: 15 files, V1–V10 and V12–V16; each SQL file's SHA-256 is in the artifact report.
- Migration-defined role baseline was captured before test activation: lottorito_app NOLOGIN; creds_owner LOGIN + CREATEROLE + NOINHERIT; ledger_executor and outbox_executor NOLOGIN. V4-created Tenant Roles were NOLOGIN.
- Outcome: 5 EXPOSURE_CONFIRMED, 2 NEGATIVE_CONTROL_PASS and 2 OBSERVED catalog snapshots. The workflow is green because it successfully reproduced the expected findings; it is not a security pass.

A separate, pre-existing branch, [security/pg18-v2-v4-tenant-ledger-proof](https://github.com/tecpey/lottorito-platform/tree/security/pg18-v2-v4-tenant-ledger-proof), contains a V19 candidate and its own 19/19 real-PostgreSQL test report. That candidate is not on main and is not included in this P-11 run. Keep its remediation evidence separate from this frozen main-baseline characterization.

## Frozen source baseline

- Repository: tecpey/lottorito-platform.
- Base branch: main.
- Base commit: f9cc3886979385bf4adfdb7adf820a17b1fe5676.
- Applied migration set: V1–V10 and V12–V16. V11 is absent from this main commit and is intentionally not imported from an open PR.
- PostgreSQL: 18.7, using the existing postgres:18.7-bookworm CI image convention.
- Node.js: 26.13.0.
- node-postgres: exact version resolved from platform/package-lock.json.
- Migration-defined role baseline, captured before test-only changes: lottorito_app is NOLOGIN; creds_owner is LOGIN + CREATEROLE + NOINHERIT; ledger_executor and outbox_executor are NOLOGIN. V4-created Tenant Roles are also NOLOGIN.
- Tenant IDs, account IDs, passwords, journal events and all inserted records are synthetic and generated for the disposable CI database.

The harness fails closed if the migration version set differs from the frozen list. It records SHA-256 for every SQL migration, PostgreSQL version/version_num, createrole_self_grant, Node.js version, node-postgres version and checked-out source commit in its JSON output.

## Implemented experiment

1. Apply every migration in the frozen main migration set to a fresh PostgreSQL database using the administrative test connection.
2. Capture migration-defined role attributes first. In the disposable database only, set a test password and enable LOGIN for lottorito_app; provision synthetic Tenant A, Tenant B and Tenant C through the actual V4 SECURITY DEFINER provisioning function; enable LOGIN only for A and B. Tenant C remains NOLOGIN. creds_owner is already LOGIN in V4, but receives only a temporary test password. No production credential is used.
3. Snapshot pg_roles, pg_auth_members, pg_has_role reachability (MEMBER, USAGE and SET), SECURITY DEFINER owners and EXECUTE reachability, table ACLs and pg_policies composition.
4. Verify the implicit CREATEROLE membership created for creds_owner and whether that role can grant itself SET on a Tenant Role inside a transaction that is rolled back.
5. Attempt SET ROLE from lottorito_app and Tenant A to both ledger_executor and outbox_executor, and from Tenant A to Tenant B. Capture the actual PostgreSQL SQLSTATE.
6. Compare a direct Tenant A SELECT with a forged Tenant B GUC against a call to post_journal made by Tenant A with that same forged GUC.
7. Attempt direct Tenant A INSERTs into financial_effects and ledger_journals, then test the V5 balance gate, the Tenant Role's UPDATE of allow_negative_balance and a credit-only ledger_lines INSERT.
8. Call V16 outbox metrics and requeue as lottorito_app with Tenant B GUC and a caller-supplied actor value; inspect the resulting audit record.
9. Emit a JSON report containing catalog snapshots, migration hashes, exact runtime provenance and observed findings; write JSON and provenance text files and upload them as a 30-day GitHub Actions artifact.

## Security interpretation and findings under test

The experiment distinguishes three outcomes:

- NEGATIVE_CONTROL_PASS: an expected denial or isolation control was actually observed.
- EXPOSURE_CONFIRMED: the current migration/runtime SQL permitted the adversarial action being characterized.
- OBSERVED: catalog evidence was captured without asserting that the configuration is safe.

A green CI run means the current-state behaviors were reproduced. It does not mean the security posture passed.

### P11-ROLE-01 — CREATEROLE membership semantics

PostgreSQL 18 automatically creates an ADMIN membership from a non-superuser CREATEROLE role to a role it creates. The expected membership options are ADMIN=true, INHERIT=false and SET=false under the default createrole_self_grant setting. The harness checks the catalog and attempts a self-grant of SET inside a transaction, then rolls it back.

This is not a direct membership in ledger_executor or outbox_executor. It does mean the statement in V4 that creds_owner is never a member of any Tenant Role is inaccurate: it has an implicit ADMIN membership, although it cannot immediately inherit or SET ROLE by default. V4 defines creds_owner as LOGIN + CREATEROLE + NOINHERIT; the migration does not itself establish that a usable password or production connection path exists. ADMIN is a powerful role-administration capability and must be treated as part of the credential-broker trust boundary.

### P11-BROKER-01 — Shared backend can invoke Tenant Role provisioning

lottorito_app has direct EXECUTE on the V4 provisioning function. The real PostgreSQL run used a test-only LOGIN for this NOLOGIN role to create an arbitrary synthetic Tenant C mapping and NOLOGIN role. Catalog checks confirmed the new role is not SUPERUSER and does not have BYPASSRLS. This is provisioning, role-namespace and resource authority. It is not evidence that the migration-defined lottorito_app can log in in production, that it can log in as Tenant C, or that Tenant C credentials were issued. The production database login and API authorization path remain unverified.

### P11-ROLE-02 — Executor membership versus direct function EXECUTE

Actual SET ROLE attempts by Tenant A and lottorito_app to ledger_executor and outbox_executor were denied with SQLSTATE 42501; Tenant A also could not SET ROLE to Tenant B. This confirms there is no SET-role path in the tested membership graph. It does not prevent direct EXECUTE on SECURITY DEFINER functions: Tenant A has EXECUTE on post_journal, and lottorito_app has EXECUTE on post_journal, broker provisioning, V16 metrics and requeue. Direct EXECUTE and SET ROLE are separate authority paths and must be reviewed independently.

### P11-RLS-02 — SECURITY DEFINER policy composition

The expected negative control is that a direct SELECT by Tenant A remains scoped to Tenant A even when app.tenant_id is forged to Tenant B. The adversarial function call is different: post_journal is SECURITY DEFINER and runs with current_user=ledger_executor while session_user remains Tenant A. The executor GUC policy and the PUBLIC session_user policy are both applicable and permissive policies OR-combine. A Tenant B GUC can therefore satisfy the executor policy inside the function.

The run reproduced a balanced journal written under Tenant B by a test-login Tenant A after setting the Tenant B GUC. The migration-created Tenant Roles are NOLOGIN; the harness enabled LOGIN only in the disposable database. This proves that V4's cross-neutralisation explanation is incorrect for this SECURITY DEFINER path if Tenant Login is activated. It is a database-level cross-tenant exposure in the migration design, not proof that an external attacker has reached the database in production.

### P11-LEDGER-01 — Tenant Role direct financial DML

V4 grants Tenant Roles SELECT, INSERT, UPDATE and DELETE on multiple ledger tables. The harness tests the actual PostgreSQL privileges and an end-to-end direct-write sequence that bypasses post_journal. It also checks whether the Tenant Role can change allow_negative_balance after the V5 trigger rejects an overdraft.

The run reproduced this sequence with a test-login Tenant A (the migration-created Tenant Role is NOLOGIN). V5 correctly rejected the initial credit-only insert with SQLSTATE 22023. Tenant A then changed allow_negative_balance from false to true and inserted a credit-only line, leaving a negative derived balance and an unbalanced direct-written journal. This demonstrates that V5's trigger is not a substitute for restricting direct financial DML before Tenant Login is enabled. It does not imply that UPDATE/DELETE immutability triggers were bypassed; the test uses direct INSERT and an allowed account configuration UPDATE.

### P11-OUTBOX-01 — Shared GUC and actor provenance

V16 grants lottorito_app EXECUTE on metrics and requeue SECURITY DEFINER functions. Those functions scope data using app.tenant_id/app.product_id and accept p_actor as a caller-supplied string. The run confirmed that a test-login lottorito_app can read Tenant B metrics with a caller-set GUC and persist the supplied actor string verbatim in the requeue audit. The migration-defined lottorito_app is NOLOGIN, and the actual production connection identity/role mapping is unverified. This characterizes the SQL trust boundary only.

This characterizes the SQL trust boundary. It does not prove that the production HTTP route accepts an untrusted actor; that requires separate API/runtime authorization and wiring tests.

## Acceptance criteria

| ID | Scenario | Expected observation |
|---|---|---|
| P11-01 | Apply the exact migration set | All 15 migrations apply on PostgreSQL 18.7 |
| P11-02 | Catalog provenance | Role, membership, function, ACL, policy and migration-hash report emitted |
| P11-03 | creds_owner membership | ADMIN=true, INHERIT=false, SET=false; temporary self-granted SET is usable and rolled back |
| P11-04 | SET ROLE negative controls | Tenant A and lottorito_app cannot SET ROLE ledger_executor or outbox_executor; Tenant A cannot SET ROLE Tenant B |
| P11-10 | Broker provisioning authority | lottorito_app can provision Tenant C mapping/NOLOGIN role; no login is granted |
| P11-05 | Direct SELECT with forged GUC | Tenant A sees only Tenant A |
| P11-06 | post_journal with forged GUC | Current migration exposure is reproduced or the observed behavior is recorded for review |
| P11-07 | Direct ledger DML and V5 | Actual SQLSTATE and resulting journal/line/account state are recorded |
| P11-08 | V16 metrics/requeue | Actual execution result and audit actor provenance are recorded |
| P11-09 | Evidence provenance | Exact source commit, database version and migration SHA-256 values are emitted |

## Reproduction

From the repository root, install the locked platform dependency and run against a fresh disposable PostgreSQL 18.7 database:

    cd platform
    npm ci --ignore-scripts --no-audit --no-fund
    ADMIN_DATABASE_URL='postgres://postgres:<test-password>@127.0.0.1:5432/lottorito_p11' node ../prototypes/p11-platform-role-reachability/run.mjs

The GitHub Actions workflow provisions the database, uses the pinned Node.js version, checks out the exact PR head, applies the migrations, runs the experiment and uploads the JSON/provenance artifact. No production database or external service is contacted.

## Explicit limitations

- No production credentials, secret manager, PgBouncer, connection-pool partitioning or credential rotation are tested.
- The experiment uses an administrative bootstrap connection to apply migrations, seed synthetic accounts, and enable LOGIN on NOLOGIN roles. This is test scaffolding, not a production provisioning design.
- No production Fastify route, authenticated session, TenantPool wiring or OutboxRelay lifecycle is invoked.
- No SQL injection, compromised process, network boundary, TLS, KMS, backup, failover, load or operational incident test is claimed.
- The harness characterizes the SQL privilege boundary; it does not remediate it.
- A successful workflow is not authorization to enable Tenant Login, issue credentials, run payout jobs or process real funds.

## Authoritative references

- [PostgreSQL 18 role attributes and automatic CREATEROLE membership](https://www.postgresql.org/docs/18/role-attributes.html).
- [PostgreSQL 18 createrole_self_grant configuration](https://www.postgresql.org/docs/18/runtime-config-client.html).
- [PostgreSQL 18 CREATE POLICY and permissive/restrictive composition](https://www.postgresql.org/docs/18/sql-createpolicy.html).
- [PostgreSQL 18 SECURITY DEFINER and safe search_path guidance](https://www.postgresql.org/docs/18/sql-createfunction.html).

## Required follow-up before activation

1. Decide and document the intended database trust model for Tenant Login and trusted shared-backend execution.
2. Remove direct Tenant Role write privileges from financial tables; preserve the V5 account gate under a separately controlled account-administration path.
3. Redesign the SECURITY DEFINER tenant identity contract so executor GUC policies cannot widen a Tenant Login's session_user scope.
4. Treat creds_owner as a highly privileged credential-broker identity; remove LOGIN where feasible, narrow its capabilities and document its implicit ADMIN memberships.
5. Bind Outbox actor identity to an authenticated server-side principal and explicitly authorize requeue operations.
6. Repeat the adversarial suite after remediation on the exact candidate SHA, with positive and negative controls and bilingual evidence.
7. Pin createrole_self_grant to a known value in the role-creating SECURITY DEFINER function. The P-11 database used the empty default; V4 does not pin the setting, so a deployment-level override could change automatic INHERIT/SET behavior. PostgreSQL explicitly recommends a known function-level setting for SECURITY DEFINER functions that create roles.
8. Harden V4's SECURITY DEFINER search_path and run a separate temporary-object shadowing test. PostgreSQL recommends trusted schemas followed by pg_temp last; P-11 did not prove a pg_temp exploit.

> **Baseline note (2026-12-26):** This diagnostic was authored against the historical main baseline (V1–V10, V12–V16; V11 absent). Main now has V1–V21 (V11 lanes + runtime via #138/#175, V20 atomic fencing, V21 audit-link preservation). The P-12 finding about the V14 NULL-attempt fencing bypass is **resolved by V20**; the GUC/actor-provenance exposures remain valid inputs for the V18 hardening design (#172). A re-pinned follow-up against the current baseline is planned.
