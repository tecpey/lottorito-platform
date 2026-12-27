# PostgreSQL 18.7 Tenant/Ledger Security Findings and V19 Candidate Proof

**Document ID:** LOT-SEC-PG18-V19-001 | **Version:** 1.1.5 | **Status:** V19 Ledger candidate proof passed; shared-backend Ledger/Outbox/Broker capabilities reproduced; conditional V14 payout-batch exposure reproduced; not approved for Production.

Assessment date: 2026-12-24

## Executive decision

The first completed real-PostgreSQL run demonstrates that the current V1–V4 authorization design does not enforce the intended tenant and ledger-write boundaries. Three negative tests failed because the attempted operations succeeded:

1. Tenant A invoked public.post_journal with Tenant B's forged transaction GUC and the function returned successfully.
2. Tenant A directly updated its own ledger account's account_type; PostgreSQL reported one affected row.
3. Tenant A directly inserted financial_effects, a corresponding ledger_journals row, and one debit ledger_lines row without using post_journal. All statements succeeded inside the test transaction.

The positive control (Tenant A's legitimate balanced posting) and A1 control (direct forged-GUC SELECT outside SECURITY DEFINER) passed. This contrast indicates that the cross-tenant failure is exposed by the SECURITY DEFINER execution path, not by ordinary direct SELECT.

All destructive probes ran in a disposable CI database. B1/B2 mutations were rolled back. A2 committed only inside the ephemeral CI database, which was discarded after the run. No production database, data, migration, or deployment was changed.

## Evidence provenance

- Repository: tecpey/lottorito-platform
- Branch: security/pg18-v2-v4-tenant-ledger-proof
- Tested commit: 2607c09e18ab9644dc7a698ddcdb05e7e6a170d9
- Workflow run: https://github.com/tecpey/lottorito-platform/actions/runs/51645003340
- Artifact: pg18-v2-v4-tenant-ledger-security-51645003340-1
- Artifact ZIP SHA-256: 16ca7a01a4f9c38c73bb5d694288fdcb4621438ae20985a739c6be45ea2cbcfe
- PostgreSQL server: 18.7 (Debian 18.7-1.pgdg12+5)
- Node.js: v26.13.0
- npm: 11.20.0
- PostgreSQL client: 16.16; server version separately recorded as 18.7
- Test file SHA-256: 4e2d3961ddf1bbde7877c35d84ec2815c97008fcea51cb55d7671c778435c928

Migration SHA-256 values:

| Migration | SHA-256 |
|---|---|
| V1 | 251dd71d8853e99db059c6d7a6e52e82a146695fcdab3279fe034865b59acc59 |
| V2 | 780e0f4711d54cd6faf78f4752412f069b6d8b09f92dded1a7206c301aa58bfc |
| V3 | d1e849966504dc5ab7d7d2b8c9482390fefacc635c78e3653de19bdcb076e93f |
| V4 | d291c263093d1eacaa992fea4bb3a61090a8ab04e8834c685b9b5b49f00ddf35 |

The run reported 4 passing and 3 failing tests. The three failures are expected security-test failures, not a passing security result.

## Findings

### F-01 — SECURITY DEFINER tenant-boundary bypass

Observed: A real Tenant A LOGIN set app.tenant_id and app.product_id to Tenant B and called public.post_journal with Tenant B account identifiers. The call returned successfully instead of being rejected.

Static explanation: V2's executor RLS policy is permissive and keyed to transaction GUCs. V4 adds a permissive tenant-login policy keyed to session_user. PostgreSQL OR-combines applicable permissive policies. Inside post_journal, current_user becomes ledger_executor while session_user remains Tenant A. The executor GUC policy can therefore admit Tenant B rows even though the tenant identity policy admits Tenant A rows.

Impact demonstrated: The Tenant A session successfully invoked the posting function with Tenant B context. The corrected follow-up run measured the exact Tenant B state delta: financial_effects 0→1, ledger_journals 0→1, ledger_lines 0→2, and ledger_outbox 0→1. The posting function therefore committed a complete Tenant B journal and outbox event from Tenant A's authenticated session.

### F-02 — Tenant roles have direct ledger-account DML

Observed: Tenant A's direct UPDATE of its own ledger account's account_type affected one row.

Static explanation: V4 provisions tenant roles with UPDATE and DELETE on ledger_accounts. V2 enables and forces RLS but has no immutable-mutation trigger on ledger_accounts. Tenant identity RLS scopes the mutation to the tenant; it does not make the account definition immutable.

Scope: The corrected follow-up also demonstrated DELETE: an unreferenced account was deleted with rowCount=1. Both UPDATE and DELETE were executed inside rollback-only transactions, so the test database was restored after each probe.

### F-03 — Tenant roles can directly construct ledger records

Observed: Tenant A successfully inserted rows into financial_effects, ledger_journals, and ledger_lines, creating a one-sided journal without invoking post_journal. The test rolled back the transaction afterward.

Static explanation: V4 grants tenant roles INSERT on these financial tables. V2 immutability triggers cover UPDATE/DELETE, not INSERT. Tenant-login RLS policies authorize rows belonging to the authenticated tenant; they do not require financial records to originate from the balanced posting function.

Impact demonstrated: Direct database privileges permit bypassing the controlled posting path and constructing an unbalanced ledger journal in the disposable test transaction.

## Controls that passed

- Real tenant LOGIN identities were observed as session_user and current_user.
- Legitimate balanced Tenant A posting through post_journal succeeded.
- Direct forged-GUC SELECT by Tenant A did not expose Tenant B's accounts.
- The V1–V4 migration chain applied successfully to PostgreSQL 18.7.

### Primary references

- PostgreSQL 18, [Row Security Policies](https://www.postgresql.org/docs/18/ddl-rowsecurity.html)
- PostgreSQL 18, [CREATE POLICY](https://www.postgresql.org/docs/18/sql-createpolicy.html)
- PostgreSQL 18, [SET SESSION AUTHORIZATION](https://www.postgresql.org/docs/18/sql-set-session-authorization.html)
- OWASP Developer Guide, [Secure Database Access](https://devguide.owasp.org/en/04-design/02-web-app-checklist/03-secure-database-access/)
- AWS Security Blog, [Security practices in AWS multi-tenant SaaS environments](https://aws.amazon.com/blogs/security/security-practices-in-aws-multi-tenant-saas-environments/)
- AWS Prescriptive Guidance, [Managed PostgreSQL for multi-tenant SaaS applications](https://docs.aws.amazon.com/prescriptive-guidance/latest/saas-multitenant-managed-postgresql/)

## Standards and industry design basis

- PostgreSQL 18 documents that applicable permissive RLS policies combine with OR, restrictive policies combine with AND, and a restrictive policy still needs at least one applicable permissive policy to grant rows. This is the direct database semantic behind F-01.
- PostgreSQL documents that SECURITY DEFINER executes with the function owner's effective privileges; current_user changes for permission checks while session_user remains the authenticated session identity.
- OWASP secure database guidance calls for least-privilege database access, distinct credentials for distinct trust boundaries, and stored procedures that can remove direct base-table permissions.
- AWS SaaS guidance recognizes pool, bridge and silo isolation patterns. Pool/RLS can be operationally efficient, but tenant isolation must be centrally and correctly enforced; there is no universal model that removes the need to define trust boundaries.

## Recommended architecture candidate — not yet approved

The current defect is not safely repaired by merely changing a comment or revoking one grant. The system currently mixes two trust models: tenant-authenticated database identities and a trusted executor whose RLS policy relies on caller-set GUCs. They must not share the same SECURITY DEFINER execution identity.

**Preferred candidate if per-tenant database LOGINs remain the selected model:**

1. Keep the existing GUC-scoped executor entrypoint separate and executable only by the trusted backend database identity. Tenant LOGIN roles must not execute it.
2. Introduce a tenant-authenticated posting entrypoint whose SECURITY DEFINER owner is a dedicated NOLOGIN, NOINHERIT, NOBYPASSRLS role that is not a table owner and is not a member of ledger_executor.
3. The tenant entrypoint must derive tenant_id and product_id from the private session_user mapping. It must not accept tenant identity from function arguments or trust app.tenant_id/app.product_id.
4. Factor common posting logic into a tightly permissioned SECURITY INVOKER helper, or prove an equivalent design. Under the tenant wrapper, the effective user must remain the dedicated tenant-poster owner, so the executor-only GUC policies do not become applicable; the PUBLIC tenant-identity policy must constrain every row read and write.
5. Revoke tenant-role INSERT/UPDATE/DELETE on ledger_accounts, financial_effects, posting_requests, ledger_journals and ledger_lines. Grant only the tenant-facing function capability and the minimum justified read surface. Keep account-definition changes behind a separately authorized and audited platform workflow.
6. Audit every SECURITY DEFINER function, its owner, EXECUTE grants, search_path, table grants and applicable RLS policies. A fix to post_journal alone is not proof of the complete database boundary.

**Architecture decision still open:** the long-term SaaS may use (A) pooled trusted application connections with GUC context, or (B) per-tenant authenticated database LOGINs. AWS recognizes both pooled and silo/bridge trade-offs. Option B gives the database a tenant-authenticated session identity but adds credential, rotation, pool sizing and connection-lifecycle costs. Option A can be sound only when the application is the trusted boundary, clients cannot issue arbitrary SQL, tenant context is derived from authenticated server state, and transaction-local context cannot leak. The current hybrid—tenant LOGINs invoking executor-owned GUC functions while also receiving direct ledger DML—is not acceptable.

**Validation gate before implementation:** model the policy applicability matrix; prove positive tenant and trusted-worker paths; prove forged-GUC attempts in both directions are denied; prove all direct tenant financial DML is denied; test the complete ordered migration chain, not only V1–V4; and verify runtime identity/pool composition. At the time of the initial findings, no remediation had been approved. The V19 candidate is recorded below and remains unapproved for Production.

## Initial remediation direction — superseded by the V19 candidate proof below

This section records the initial proposal after the findings. V19 was subsequently implemented and tested on the isolated branch; it remains unapproved for Production, and no runtime or Production changes have been made.

1. Separate trusted executor and tenant-authenticated posting paths. Do not expose a GUC-authoritative executor SECURITY DEFINER function to tenant LOGIN roles. A tenant-facing entrypoint should derive tenant/product from authenticated session_user mapping and ignore caller-controlled tenant GUCs. Keep any GUC-scoped executor entrypoint restricted to the trusted backend identity.
2. Remove direct tenant INSERT/UPDATE/DELETE grants on financial_effects, posting_requests, ledger_journals, ledger_lines, and ledger_accounts. Grant only justified read access; financial writes must pass through a narrowly scoped, audited posting capability.
3. Make authorization composition explicit. Do not infer policy intersection from comments or role non-membership. Prove the policy applicability matrix on PostgreSQL 18.
4. Preserve legitimate tenant posting, trusted worker posting, idempotency, balanced-per-currency validation, outbox atomicity, and tenant isolation.
5. Test forged GUC through SECURITY DEFINER, direct account UPDATE/DELETE, direct INSERT to every ledger table, role membership, function owner, permissive/restrictive policy modes, and independent before/after state counts.

## V19 candidate proof — isolated PostgreSQL 18.7 CI (2026-12-24)

**Candidate test suite: PASS — not production-approved.**

V19 was added as an additive migration on the isolated security branch. It installs a restrictive identity ceiling across all six ledger relations, removes direct tenant DML and broker-held DML grant options, and updates tenant-role provisioning so future roles receive read access plus the validated posting-function capability only.

**Exact proof provenance**

- Branch: `security/pg18-v2-v4-tenant-ledger-proof`
- Tested commit: `5b8ad7c4f6214b69d148cb7c5cdce4ed3fd0535f`
- Workflow run: https://github.com/tecpey/lottorito-platform/actions/runs/51647423227
- Result: 13 passed, 0 failed, 0 skipped, 0 cancelled
- PostgreSQL server: 18.7 (Debian 18.7-1.pgdg12+5)
- Node.js: v26.13.0; npm: 11.20.0; psql client: 16.16
- V19 SQL SHA-256: `7bfd230f8c4b411f3e7d0bfdcbeec7852291464896f29282c43045e6166e1938`
- Test source SHA-256: `a6fa41562ade2c0ca8981cc187e66300eaf2ea93173c4385d8105e000ed45d62`
- Artifact: `pg18-v2-v4-tenant-ledger-security-51647423227-1` (ID `17793123044`)
- Artifact ZIP SHA-256, independently downloaded and checked: `301d17167d746b358122d488588c418f71c6e7be977d796733b1b9333550c7e1`

**Controls passed**

1. The test applied every migration file present in this branch in numeric order: V1–V10, V12–V16, and V19. The test records the SHA-256 of every applied SQL file.
2. A mapped Tenant A LOGIN can still create a balanced journal for its own tenant/product through `post_journal`.
3. Existing Tenant A/B roles and a newly provisioned Tenant C role retain SELECT and the validated `post_journal` EXECUTE capability, but have no direct INSERT/UPDATE/DELETE on any of the six ledger relations.
4. `creds_owner` and `lottorito_app` have no direct ledger DML on those relations.
5. A separate test-only backend LOGIN, explicitly made a member of `lottorito_app`, can post using its transaction-local tenant/product GUCs.
6. The same trusted backend path can claim and acknowledge Outbox events.
7. All six ledger relations remain ENABLE+FORCE RLS and have the V19 restrictive identity ceiling.
8. Tenant A cannot read Tenant B rows by forging GUCs outside SECURITY DEFINER.
9. Tenant A cannot read or post into another product by forging only the product GUC.
10. Tenant A cannot use SECURITY DEFINER `post_journal` with Tenant B GUCs.
11. Tenant A cannot UPDATE or DELETE a ledger account directly.
12. Tenant A cannot INSERT directly into any of the six ledger relations.

**Migration inventory limitation**

This branch's current migration inventory does not contain V11, V17 or V18. V17/V18 are on separate unmerged payout work; they were not part of this run. The test harness discovers and applies all available V*.sql files automatically, so V17/V18 will be included in a later integration run when present. This run proves V19 against the current branch inventory, not against the future combined V17/V18 stack.

**Runtime identity limitation — release gate**

The positive backend test used a disposable CI-only LOGIN named `lottorito_backend_ci`, created as NOSUPERUSER/NOBYPASSRLS and granted membership in `lottorito_app`. It does not prove which database LOGIN the deployed `TenantPool` actually uses. Before any production cutover, independently verify that the real application LOGIN is a member of `lottorito_app` with the required inherited privileges, is not superuser and does not have BYPASSRLS, and that tenant LOGINs are not members of trusted roles. The current reviewed `TenantPool` source exposes a connection string and tenant GUC setup, but does not by itself establish the deployed authenticated session identity or the full composition root.

V19 therefore closes the tested six-ledger-relation authorization paths in this isolated proof environment; it is **not yet a production-ready release approval**. The production runtime identity, combined V17/V18 migration stack, complete SECURITY DEFINER inventory, and deployment dry-run remain open gates. No merge, production migration, or deployment was performed.

## Limitations and release posture

- Evidence is from an isolated CI database, not Production.
- Production credentials, live tenant data, production network paths, and deployed Worker identity were not tested.
- This is not a claim that data was exfiltrated or that a production incident occurred.
- V19 candidate proof passed on commit 5b8ad7c4f6214b69d148cb7c5cdce4ed3fd0535f (13/13 tests). It exists only on this isolated branch; no production migration or runtime integration has been applied.
- Do not merge, deploy, or run production migrations based solely on this prototype proof.
- Treat the V1–V4 tenant/ledger authorization path as a release blocker until V19 is integrated, the real production backend identity is verified, and the complete migration/runtime stack is independently re-proven.

 
## Follow-up red-team result — Outbox boundary (2026-12-24)

This follow-up supersedes any broad reading of the V19 positive Outbox control: that control proves the trusted backend can execute the tested Outbox function, not that it is tenant-confined.

A new real PostgreSQL 18.7 characterization test used Tenant B's password-authenticated TCP LOGIN to create a real journal/outbox event. The separate lottorito_backend_ci LOGIN, a member of lottorito_app, forged app.tenant_id and app.product_id for Tenant B, successfully claimed that event through V3 SECURITY DEFINER claim_outbox_events, and acknowledged it. A second characterization proved cross-tenant read access to dead-letter metrics and the V16 audited requeue function, including insertion into Tenant B's requeue-audit table. The cross-tenant state transitions are reproduced.

- Run: [51653458541](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541)
- Artifact: [17796200477](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541/artifacts/17796200477)
- Tested commit: 7115f608241ddcaa3b3fb6955ad8a04116ecf5072
- Artifact ZIP SHA-256: 5e09e4922057ee21995c85bc44248a35364ce01a7c22b3dcf9bac0a97f00b517
- Suite result: 17/17 passed because the red-team characterization expects this known bypass. This is NOT a security PASS.
- Exact migration inventory: V1–V10, V12–V16, V19; V11 absent, V17/V18 absent.

V3 delivery-state RLS relies on caller-writable GUCs; SECURITY DEFINER Outbox functions execute as outbox_executor and are executable by lottorito_app. V19's restrictive ceiling does not cover outbox_delivery_state, consumer_inbox, consumer_effects or the V16 requeue audit table. Therefore the V19 six-ledger-relation result remains valid within scope, but it does not close the overall tenant/ledger/Outbox security gate.

**Updated release posture:** if SQL injection or compromise under a shared API LOGIN must remain confined to that tenant, the shared trusted-backend GUC model is not acceptable. Separate service identity from service capabilities; design a narrow, independently authenticated Outbox worker contract; harden all Outbox state and function paths; invert the characterization to assert denial; and rerun the full real-login suite. No production system was accessed or changed.


A third characterization closes the remaining gap in the V19 trusted-backend control: the same shared-backend LOGIN forged Tenant B GUCs and successfully posted a balanced Tenant B journal through post_journal. V19's ledger_context_ceiling explicitly treats membership in lottorito_app as a trusted GUC path, so this is expected under the current trust model and proves that the shared LOGIN is multi-tenant authority for Ledger as well as Outbox. The updated 17/17 characterization run is linked above.


A third characterization also proved that the same shared-backend LOGIN can set Tenant B context and successfully post a balanced Tenant B journal through post_journal. The V19 trusted-backend branch explicitly accepts GUC context for sessions classified as lottorito_app members; therefore this shared LOGIN is multi-tenant authority for Ledger as well as Outbox. The 17/17 run includes this Ledger characterization and both Outbox characterizations. Its green result means the three expected cross-tenant paths were reproduced, not that they are secure.


A fourth red-team characterization proved that the same shared-backend LOGIN can invoke private_creds.provision_tenant_role for an arbitrary Tenant D UUID. The SECURITY DEFINER function, owned by creds_owner, created a deterministic NOLOGIN/NOSUPERUSER/NOBYPASSRLS role and inserted its tenant_role_map binding. The role is NOLOGIN, so this is not credential takeover or authenticated access to Tenant D; it is unauthorized broker provisioning authority and a role/map resource-consumption and namespace-pollution path exposed to the shared API LOGIN. This is why the broker EXECUTE capability must be removed from lottorito_app and placed behind a separate broker identity with authorization checks.


A fifth characterization validates a design primitive for splitting the trusted-GUC marker from service capabilities. On PostgreSQL 18.7, a LOGIN granted membership in a marker role using WITH INHERIT FALSE, SET FALSE still returns pg_has_role(...,'MEMBER') = true, while USAGE and SET are false, privileges granted to the marker are not inherited, and SET ROLE is rejected with SQLSTATE 42501. This validates marker-only membership semantics; it does not make a shared API safe if that API itself is granted membership in a marker that authorizes cross-tenant GUC context. Use distinct marker roles per trust boundary and never grant the Ledger trusted marker to a tenant-facing API LOGIN. Run [51655177673](https://github.com/tecpey/lottorito-platform/actions/runs/51655177673); tested commit 635d94ddc1ba5728aea2e07ecc816bd1094c4b41; artifact [17794714646](https://github.com/tecpey/lottorito-platform/actions/runs/51655177673/artifacts/17794714646); ZIP SHA-256 b25e1e0c4896e349802a4333caa708bf9c2d987580b22a370af873d65a729ac2. PostgreSQL server 18.7, Node v26.13.0, npm 11.20.0. The suite reports 18/18 passing with 0 skipped.


## V14 payout-batch definer ACL characterization (2026-12-24)

A sixth red-team characterization inspected `private.finish_payout_batch(uuid,text,jsonb,jsonb,jsonb,integer)`, introduced by V14. PostgreSQL 18.7 confirms the new SECURITY DEFINER overload retains default PUBLIC EXECUTE. The function owner is `ledger_owner`; its body selects and updates `payout_batch_runs` by `batch_id` only and does not independently bind the row to tenant/product GUCs. The table's FORCE RLS owner policy remains GUC-based.

Important scope qualification: the actual `lottorito_backend_ci` LOGIN currently has no USAGE on schema `private`, so it cannot resolve/call the function in the present ACL configuration. The test first proves that denial and confirms the shared backend has no direct UPDATE on the table; it then temporarily grants schema USAGE only inside the disposable CI database, for the duration of the probe, and demonstrates that the same shared LOGIN can forge Tenant B GUCs and finish Tenant B's running batch, altering status/stages/counters. The temporary grant is revoked in `finally`; no repository migration or production database was changed. Thus this is a confirmed conditional privilege-escalation path if private-schema USAGE is granted to the shared API or another shared service identity, not proof that the current backend can call it without that schema privilege.

The same ACL inspection found that the shared API LOGIN lacks SELECT on `public.ledger_accounts` and USAGE on `private`, while `PayoutService` directly selects `ledger_accounts` and invokes `private.apply_payout_transition`. Therefore the current PayoutService-to-database capability contract is not demonstrated and would fail if run under this shared LOGIN without a separately verified runner/identity. `TenantPool` itself sets tenant GUC only; no concrete composition root or runner wiring was found that proves the missing grants/role context are supplied.

The initial version of this new test failed because it attempted to resolve a `private.*` regprocedure from the restricted backend session. This was a test-harness introspection error, not a product test failure. The corrected test performs ACL metadata inspection as the administrative test connection, asserts the actual backend's schema denial, and then performs the explicitly temporary conditional probe. The corrected run is the only result used for the 19/19 statement below.

Remediation candidates (not yet implemented or approved): revoke PUBLIC EXECUTE from every SECURITY DEFINER function and grant narrowly to named service capabilities; keep `private` schema USAGE restricted; bind payout-batch functions to authenticated tenant/product identity rather than caller-controlled GUC alone; and implement a separately tested payout transaction adapter with explicit reader/transition capabilities. Do not solve the runtime failure by broadly granting `private` USAGE, `ledger_executor`, or direct Ledger SELECT to `lottorito_app`.

Run [51656771549](https://github.com/tecpey/lottorito-platform/actions/runs/51656771549); tested commit cce7f2d8924b32546c13eff4ad7e87c79e6c6d18; artifact [17796509991](https://github.com/tecpey/lottorito-platform/actions/runs/51656771549/artifacts/17796509991); independently downloaded ZIP SHA-256 50202ef14f24524fe7dc18d4b3d653c118abc1c98554a2fd7799090113d8f419; test-file SHA-256 dc2c45fc734fbe53e7c7a0811f5c306d755b085db17b73635550ff535582a0b5. PostgreSQL server 18.7, Node v26.13.0, npm 11.20.0. Exact available migration inventory: V1–V10, V12–V16, V19 (V11, V17 and V18 absent). 19/19 tests passed, 0 skipped. The red-team tests intentionally prove expected-positive capability paths; this is characterization evidence, NOT a security acceptance PASS.

Reference: [PostgreSQL 18 CREATE FUNCTION — SECURITY DEFINER and default PUBLIC EXECUTE](https://www.postgresql.org/docs/18/sql-createfunction.html); [PostgreSQL 18 row security — owner and FORCE RLS behavior](https://www.postgresql.org/docs/18/ddl-rowsecurity.html).
