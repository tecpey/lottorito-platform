# Runtime Database Identity and Capability Matrix

**Document ID:** LOT-SEC-RUNTIME-DB-MATRIX-001  
**Version:** 0.2.6  
**Status:** Draft for architecture review — Outbox shared-backend bypass reproduced; no architecture decision approved  
**Date:** 2026-12-24  
**Baseline:** security/pg18-v2-v4-tenant-ledger-proof at 95a532ef45bb22aa80c7e20dac1a9b8d81fff3a2  
**Related records:** LOT-SEC-RUNTIME-DB-001; LOT-OPS-006; LDR-101

## 1. Purpose and decision boundary

This document converts the source-level runtime identity findings into an explicit capability model and a set of testable architecture options. It is an analysis, not an ADR and not approval to implement, merge, migrate, or deploy.

The immediate question is not simply whether Lottorito should use one shared LOGIN or one LOGIN per tenant. The design must distinguish:

1. **Authenticated identity** — PostgreSQL session_user, established by database authentication.
2. **Effective execution role** — current_user, which can change through SET ROLE or SECURITY DEFINER.
3. **Capability set** — table, schema, sequence, and function privileges available to that effective role.
4. **Tenant/product context** — transaction-scoped context used by application code and RLS.
5. **Authorization evidence** — the mapping or trusted control that proves which tenant/product the database session may access.

Conflating these dimensions is the central architecture risk.

## 2. Verified source baseline

The following source files were fetched at the baseline commit. Blob SHAs are included to make this analysis independently reproducible.

| Source | Verified fact | Blob SHA |
|---|---|---|
| platform/src/tenants/pool.ts | One connectionString; begins a transaction; sets app.tenant_id only; no role selection or product GUC | b5c28cc0d843f0c819cebe7701b1421adca6fbeb |
| platform/src/tenants/credential-broker.ts | Provision/resolve role helpers; no secret retrieval or Pool integration in this module | 1805c38076eeb53daea266a4b2d503007f5798da |
| platform/src/tenants/context.ts | Tenant context comes from verified session; productScope is affiliate_agent, lottery, or lottorito | cc0f55eb6fd10d28ff49c8d18bc2314d6d8cfb18 |
| platform/src/server.ts | buildServer factory; optional probePool; no listener/composition root; /readyz returns ready if probePool is absent | 262a5ff5f30406d787afd773dd6b8859dbbddc5a |
| platform/src/payout/service.ts | Injected PayoutTxRunner; accountId performs direct SELECT on ledger_accounts; product GUC is set by the service | fbbfac299cefce3f67d431fb3db50bfc34b20ea9 |
| platform/src/outbox/relay.ts | Injected connect/release callbacks; claim/ack/nack call DB functions without BEGIN, SET LOCAL context, or transaction wrapper in this class | e7be898ef90b1465d186cabd9002e0a938fbc8b0 |
| platform/db/migrations/V1__tenant_rls_baseline.sql | lottorito_app is NOLOGIN, NOINHERIT, NOSUPERUSER, NOBYPASSRLS | c55feb378973f04dcccb5af01887e560202c1102 |
| platform/db/migrations/V2__ledger_baseline.sql | ledger_executor owns post_journal; app role gets EXECUTE; ledger_accounts SELECT is granted to ledger_executor, not lottorito_app | a842f3d9b91aff3c0207d94cf0852a9ce6eec6d3 |
| platform/db/migrations/V3__outbox_delivery_baseline.sql | Outbox functions are SECURITY DEFINER owned by outbox_executor; execution is granted to lottorito_app and outbox_executor; delivery-state RLS uses GUCs | 8757270846526c46ecfc16bfd1fddd3159cff92b |
| platform/db/migrations/V4__tenant_credential_broker.sql | creds_owner is created LOGIN + CREATEROLE; provisioning function creates tenant roles NOLOGIN; broker functions are executable by lottorito_app | b32b138687ff904cd547f09576c6d855a87cdc22 |
| platform/db/migrations/V19__ledger_tenant_identity_ceiling.sql | Restrictive identity ceiling covers six ledger relations; trusted path is selected by session_user membership in lottorito_app | d85c2e93c7c157ec01f93a3f0832dd5b4978055d |
| platform/test/pg18-v2-v4.security.test.mjs | Real TCP LOGIN tests; test harness changes tenant roles from NOLOGIN to LOGIN; trusted backend control sets both tenant and product GUCs explicitly | 12849973261b714cb7d228b8ca7a4dccc2e86c69 |

## 3. Material findings

### F-01 — trusted identity marker and application capabilities are coupled

V19 treats any authenticated session_user that is a MEMBER of lottorito_app as a trusted GUC-context session. But lottorito_app is not a marker-only role: it receives EXECUTE on post_journal, the outbox functions, and credential-broker provisioning/binding functions through V2, V3, and V4.

Consequences:
- Giving an API LOGIN membership in lottorito_app also gives it a broad capability bundle if membership inheritance is enabled.
- Giving an outbox worker the same membership may also expose posting and broker operations.
- The V19 MEMBER check is an identity classification, not a proof that the caller has the correct service-specific capability.
- A shared trusted backend can choose tenant/product GUC values. This model protects against accidental missing predicates when the application sets context correctly; it does not provide a database-enforced tenant boundary against malicious SQL running under that same trusted LOGIN.

**Required design correction:** separate a zero-privilege trusted-context marker from capability roles. The marker should have no object/function grants. Membership can be configured with INHERIT FALSE and SET FALSE while still being detectable as MEMBER. Grant each service only its explicit capability roles/functions. Prove these membership semantics on PostgreSQL 18.7 before relying on them.

### F-02 — V19 does not extend the identity ceiling to the outbox delivery-state tables

V19 adds restrictive policies to ledger_accounts, financial_effects, posting_requests, ledger_journals, ledger_lines, and ledger_outbox. It does not add the same identity ceiling to outbox_delivery_state, consumer_inbox, or consumer_effects. Those V3 tables retain GUC-based RLS policies.

The current V3 outbox functions are SECURITY DEFINER under outbox_executor and read tenant/product from GUCs. Tenant LOGINs are not currently granted these functions directly, but a future design must not grant them to per-tenant LOGINs until the delivery-state tables and function context are identity-bound as well.

**Required design correction:** either keep outbox as an explicitly privileged, isolated service that is allowed to process multiple tenants through an audited trusted context, or extend identity-aware RLS and function contracts to every outbox table before allowing tenant LOGINs to call those functions. Do not mix the two trust models implicitly.

### F-03 — transaction context is incomplete in the reviewed adapters

TenantPool begins a transaction and sets app.tenant_id, but it does not set app.product_id. PayoutService sets product_id within its injected runner, which is a local service-level behavior, not a general TenantPool guarantee.

OutboxRelay calls claim_outbox_events, ack_outbox_event, and nack_outbox_event through a raw injected PoolClient. The class does not begin a transaction or set either GUC. The SQL functions require tenant/product context. requireTenant() in AsyncLocalStorage does not automatically set PostgreSQL session state.

**Required design correction:** every database operation that relies on transaction-local context must use one transaction adapter that:
- begins a transaction;
- derives tenant and product only from a verified server-side context or a trusted worker job;
- sets both required GUCs with transaction-local semantics;
- establishes only an approved effective role, if required;
- executes the operation;
- commits or rolls back;
- releases the client only after transaction completion.

The adapter must not accept tenant/product values from client-controlled headers or request bodies. For a service that is intentionally cross-tenant, the job-to-tenant authorization and audit trail must be explicit.

### F-04 — PayoutService's direct ledger read has no demonstrated shared-app capability

PayoutService.accountId directly selects from ledger_accounts. V2 grants that SELECT privilege to ledger_executor; the reviewed V2/V4 grants do not establish it for lottorito_app. The V19 CI trusted-backend positive control proves post_journal and outbox function paths, not this direct SELECT path.

Granting a general API LOGIN SET access to ledger_executor is not an acceptable shortcut: ledger_executor also owns the posting function and has direct INSERT privileges required by that function. A caller able to SET ROLE to it could bypass the validated posting function and write ledger rows directly.

**Required design correction:** if a shared trusted service must perform this read, use a distinct read-only capability (for example, a ledger-reader role with SELECT only and an explicit RLS policy). Keep direct DML unavailable to application LOGINs. Otherwise, perform the read through a narrowly scoped SECURITY DEFINER query function.

### F-05 — credential broker ownership and execution grants need separation

V4 creates creds_owner as LOGIN with CREATEROLE. This role owns SECURITY DEFINER provisioning code and can manage roles it creates. LOGIN is not required for a SECURITY DEFINER owner. The provisioning and binding functions are executable by lottorito_app, which couples broker administration to the general application capability group.

V4 creates tenant roles as NOLOGIN. The PostgreSQL CI test explicitly ALTERs test tenant roles to LOGIN to test real session_user identity. This is test-only behavior; production secret issuance, password rotation, and tenant LOGIN activation are not implemented by the reviewed broker module.

**Required design correction:** make the SECURITY DEFINER owner NOLOGIN; give a separate, narrowly scoped broker service only EXECUTE on approved broker functions; keep CREATEROLE off runtime LOGINs; define out-of-band secret issuance, rotation, revocation, and pool invalidation. Do not store or log tenant passwords in application records or chat.

### F-06 — SECURITY DEFINER search_path inventory requires full review

V19 moves resolve_tenant_id, resolve_product_id, and provision_tenant_role to search paths with pg_temp explicitly last. The V4 tenant_role_binding function remains SECURITY DEFINER with search_path = pg_catalog, private_creds rather than explicitly listing pg_temp last. Its body references private_creds.tenant_role_map with schema qualification, so the specific temporary-table shadowing exploit is not established by the reviewed source.

A broader inventory found payout SECURITY DEFINER functions in V6–V15 using search_path = public, private. The inspected table references appear schema-qualified; no exploit is claimed from the search_path setting alone. This is a hardening consistency gap requiring a function-by-function name-resolution audit, not a reproduced vulnerability.

**Required design correction:** audit relation, function, operator, type, and dynamic-SQL name resolution for every SECURITY DEFINER function; standardize search paths to trusted schemas with pg_temp last where appropriate; add hostile-temp-object negative controls for any unqualified reference. Do not label this a reproduced exploit unless a PostgreSQL 18.7 test demonstrates it.

### F-07 — readiness can report ready without a database identity check

server.ts returns ready when probePool is not supplied. A future deployment must not be considered ready unless its database connection, authenticated LOGIN attributes, expected marker membership, capability grants, and required migration state have been verified.

## 4. Capability matrix — proposed target, not current implementation

| Component | Database LOGIN | Trusted-context marker | Allowed capability | Explicitly prohibited |
|---|---|---|---|---|
| Tenant-facing API | Dedicated api_runtime LOGIN | Only if using the shared-GUC path; otherwise no marker for per-tenant DB access | Tenant-scoped application operations; narrowly scoped read/post functions | Broker provisioning, outbox administration, direct ledger DML, executor SET |
| Payout execution | Dedicated payout_runtime LOGIN or tenant/product LOGIN | Depends on selected ledger trust model | Payout lifecycle functions; balanced posting function; read-only account lookup | Direct ledger INSERT/UPDATE/DELETE; broker administration |
| Outbox worker | Dedicated outbox_worker LOGIN | Yes only for the explicitly trusted cross-tenant worker model | Claim/ack/nack/requeue functions only | post_journal, credential provisioning, direct table DML |
| Credential broker | Dedicated broker_runtime LOGIN on a management-only path | No | Provision/resolve/rotate/revoke approved tenant credentials | Tenant business queries, ledger posting, outbox delivery |
| Tenant/product DB identity | One LOGIN per tenant/product if this option is selected | No | Tenant-scoped SELECT and validated posting function | Membership in any trusted service, executor, broker, owner, or other tenant role |
| Migration/deployment | Ephemeral migration identity | No runtime marker | Approved schema/role migration only | Reuse by API, payout, outbox, or broker at runtime |

All runtime LOGINs should be NOSUPERUSER, NOBYPASSRLS, NOCREATEDB, NOCREATEROLE, and NOREPLICATION unless a documented, narrowly scoped exception is independently justified. Object-owner and SECURITY DEFINER roles should be NOLOGIN. Role memberships must be explicit and tested by MEMBER, USAGE, and SET semantics, not inferred from a role's INHERIT attribute alone.

## 5. Architecture options

### Option A — one shared trusted backend LOGIN with GUC context

Operationally simplest and closest to the current TenantPool shape. It can provide defense against accidental cross-tenant query omissions if all operations are wrapped in a correct transaction adapter. It does not provide database-enforced tenant isolation against malicious SQL or compromise of that shared service identity, because the service can set another tenant's GUC. It also requires strict capability separation and service-specific LOGINs for API, payout, outbox, and broker.

Use only where the service itself is an accepted cross-tenant trust boundary.

### Option B — per-tenant/product authenticated LOGIN

The database maps session_user to tenant/product, and RLS derives row identity from that authenticated mapping. This is the stronger boundary for tenant-facing financial access and limits a SQL injection running under Tenant A's database identity from changing session_user to Tenant B.

Costs include credential issuance/rotation/revocation, bounded pool management, tenant/product pool lifecycle, connection capacity, and operational handling of disabled or rotated credentials. The current broker module does not yet implement these controls. Outbox delivery-state tables also need identity-aware protection before tenant LOGINs can safely invoke outbox functions.

### Option C — hybrid trust model (provisional recommendation)

Use per-tenant/product LOGINs for tenant-facing financial ledger and payout access where database-enforced tenant separation is required. Keep cross-tenant background operations such as outbox dispatch behind a dedicated, separately authenticated worker LOGIN with a narrow function-only capability set and explicit audited tenant dispatch. Keep credential provisioning behind a separate broker identity. General non-financial application data may continue to use a shared service LOGIN only where its trust boundary and threat-model limitations are accepted.

This is a proposed target, not an approved decision. It depends on a credential broker/secret-manager design and an outbox security contract. It must not be implemented by simply granting all service logins membership in lottorito_app.

## 6. Required proof plan

Before implementation approval, build a disposable PostgreSQL 18.7 integration harness that exercises the real adapter and actual LOGINs, not only direct helper calls.

1. Assert LOGIN attributes for API, payout, outbox, broker, tenant, and owner roles.
2. Assert marker membership is MEMBER=true but USAGE=false and SET=false where marker-only membership is intended.
3. Assert each capability group has only its documented grants.
4. Prove API LOGIN cannot execute broker or outbox administration functions.
5. Prove outbox LOGIN cannot post journals or provision tenant roles.
6. Prove broker LOGIN cannot query tenant business tables or post journals.
7. Prove Tenant A direct SELECT cannot see Tenant B or another product.
8. Prove Tenant A post_journal cannot post to Tenant B or another product, including forged GUCs.
9. Prove application LOGIN cannot direct INSERT/UPDATE/DELETE on all six ledger tables.
10. Prove payout account lookup succeeds through the approved read-only capability and fails without it.
11. Prove claim/ack/nack/requeue each run in a complete transaction with tenant/product context.
12. Prove per-tenant LOGIN cannot mutate another tenant's outbox_delivery_state, consumer_inbox, or consumer_effects.
13. Prove pool reuse and concurrent A/B transactions cannot leak tenant, product, or effective role.
14. Prove rollback, connection error, cancellation, and timeout all return a clean client or destroy it.
15. Prove startup/readiness fails closed on wrong LOGIN, unexpected membership, SUPERUSER/BYPASSRLS, missing migration, missing DB probe, or missing required capability.
16. Prove tenant credential rotation invalidates old credentials and stale pool entries without interrupting unrelated tenants.
17. Prove the hostile-temp-table negative control against tenant_role_binding.
18. Run the full supported migration chain including the pending V17/V18 integration where applicable; record exact migration list, PostgreSQL version, test commit, artifact SHA, and all test outcomes.

No test may report PASS for a path it did not actually execute. A timeout, skipped test, missing adapter, or mocked identity is not a passing security proof.

## 7. Decision gates

No architecture is accepted by this document. The following require explicit review:
- Is database-level isolation expected to withstand malicious SQL execution under an application service identity, or only accidental context/predicate errors?
- Which components are intentionally cross-tenant, and which must be tenant-authenticated at PostgreSQL level?
- Can the platform provide per-tenant/product credentials without giving the API process unrestricted access to every tenant secret?
- What is the approved pooler mode and how will it preserve the authenticated database user identity?
- Who owns broker credential issuance, rotation, revocation, and emergency disablement?
- Which service is permitted to read account configuration and which service can post journals?

## 8. Research references

- PostgreSQL 18 Row Security Policies: https://www.postgresql.org/docs/18/ddl-rowsecurity.html
- PostgreSQL 18 Role Membership: https://www.postgresql.org/docs/18/role-membership.html
- PostgreSQL 18 GRANT and membership options: https://www.postgresql.org/docs/18/sql-grant.html
- PostgreSQL 18 system identity and pg_has_role: https://www.postgresql.org/docs/18/functions-info.html
- PostgreSQL 18 CREATE FUNCTION / safe SECURITY DEFINER search_path: https://www.postgresql.org/docs/18/sql-createfunction.html
- PostgreSQL 18 role attributes and CREATEROLE: https://www.postgresql.org/docs/18/role-attributes.html
- PgBouncer pooling modes and session-state limitations: https://www.pgbouncer.org/features.html and https://www.pgbouncer.org/config.html

## 9. Evidence classification

- **Verified source facts:** the file contents and blob SHAs in Section 2.
- **Verified prior CI evidence:** V19's 13/13 PostgreSQL 18.7 test result on commit 5b8ad7c4f6214b69d148cb7c5cdce4ed3fd0535f. That proof covers its listed tests only.
- **Logical implications:** shared GUC identity cannot independently distinguish tenants under the same trusted LOGIN; the V19 restrictive ceiling does not cover V3 delivery-state tables; the reviewed OutboxRelay class does not establish its required transaction context.
- **Unproven hypotheses requiring negative tests:** hostile temporary-table shadowing of tenant_role_binding; exact pooler/authentication behavior in the eventual deployment.
- **Not established:** production LOGIN identity, production secret lifecycle, a complete application composition root, runtime readiness enforcement, full V17/V18-integrated migration proof, or release approval.


 
## F-08 — Reproduced shared-backend cross-tenant Outbox claim/ack

The PostgreSQL 18.7 red-team characterization on commit 7115f608241ddcaa3bfb6955ad8a04116ecf5072 proved that a password-authenticated LOGIN which is a member of lottorito_app can set Tenant B GUC values, call the V3 SECURITY DEFINER claim_outbox_events function, claim a real Tenant B event, and acknowledge it. CI run [51653458541](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541) passed 17/17 because the characterization explicitly expects and records this bypass; it is not a security pass. Artifact [17796200477](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541/artifacts/17796200477) (SHA-256 5e09e4922057ee21995c85bc44248a35364ce01a7c22b3dcf9bac0a97f00b517).

This confirms the source-level gap in F-02: the V3 Outbox delivery tables and V16 requeue audit table do not receive V19's restrictive identity ceiling. The Outbox functions are owned by outbox_executor, consume caller-writable GUCs, and grant EXECUTE to lottorito_app. A shared backend LOGIN is therefore a multi-tenant authority for this path, even though V19 protects the six Ledger relations.

**Decision implication:** if the requirement is database-enforced tenant isolation even under SQL injection or compromise of the shared API LOGIN, the shared trusted-backend GUC model is unacceptable for tenant-facing and Outbox operations. Prefer per-tenant/product authenticated identities for tenant-facing work; separately design a narrowly scoped Outbox worker boundary that does not treat arbitrary caller GUCs as tenant proof. The worker's multi-tenant dispatch authority must be explicit, auditable, and unable to invoke broker or ledger posting capabilities. No architecture decision is approved yet.

**Required tests:** preserve this as a red-team characterization until remediation; then invert it to assert denial. Add negative controls for claim, ack, nack, consume, metrics, and requeue (with metrics and audited requeue now positively characterized as cross-tenant accessible); test forged tenant and product independently; test API LOGIN cannot call Outbox worker functions; test Outbox LOGIN cannot post journals or provision credentials; test concurrent Tenant A/B claims and pool reuse under authenticated sessions.


## F-09 — V19 trusted-backend path also permits cross-tenant Ledger posting

A third red-team characterization on PostgreSQL 18.7 proved that the shared-backend LOGIN, when classified as a lottorito_app member by ledger_context_ceiling, can set Tenant B GUCs and successfully post a balanced Tenant B journal through post_journal. The V19 restrictive ceiling protects per-tenant LOGINs whose session_user resolves to their own map entry; it does not protect against a compromised shared LOGIN that is explicitly trusted to supply tenant GUC context. The same 17/17 characterization run includes this Ledger path plus Outbox claim/ack, dead-letter metrics and audited requeue. Run [51653458541](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541); artifact [17796200477](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541/artifacts/17796200477); ZIP SHA-256 5e09e4922057ee21995c85bc44248a35364ce01a7c22b3dcf9bac0a97f00b517. This is a reproduced limitation of the shared-backend trust model, not a defect in the per-tenant LOGIN branch of the six-table test.

**Architecture consequence:** if the security requirement includes tenant confinement under SQL injection or compromise of the API database LOGIN, tenant-facing financial access must use authenticated per-tenant/product database identities; do not grant the shared API LOGIN the trusted-GUC marker role. Cross-tenant background work must be separately authenticated and narrowly scoped. A shared Outbox worker remains a multi-tenant authority unless each tenant dispatch is independently identity-bound; its authority must not include posting or credential provisioning. No ADR has been approved.


## F-10 — Shared API LOGIN has Credential Broker provisioning authority

The fourth real PostgreSQL 18.7 characterization showed that a shared-backend LOGIN which is a member of lottorito_app can invoke private_creds.provision_tenant_role for an arbitrary Tenant D UUID. The SECURITY DEFINER function owned by creds_owner created a deterministic NOLOGIN/NOSUPERUSER/NOBYPASSRLS role and a tenant_role_map binding. Because the new role is NOLOGIN, this does not prove credential takeover or authenticated access to Tenant D. It does prove unauthorized broker provisioning capability from the shared API identity, including role/map namespace pollution and resource-consumption potential. The function's input validation is not caller authorization. Remove provisioning/binding EXECUTE grants from lottorito_app; use a distinct broker LOGIN with explicit tenant authorization, audit and rate/abuse controls.

The 17/17 suite on commit 7115f608241ddcaa3bfb6955ad8a04116ecf5072 includes this finding plus shared-backend Ledger posting, Outbox claim/ack, dead-letter metrics and audited requeue. Run [51653458541](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541); artifact [17796200477](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541/artifacts/17796200477); ZIP SHA-256 5e09e4922057ee21995c85bc44248a35364ce01a7c22b3dcf9bac0a97f00b517. The run is a successful characterization, not a security acceptance result.


## F-11 — Pure trust-marker membership is validated, but does not confer tenant isolation by itself

PostgreSQL 18.7 real-login characterization confirms that GRANT marker TO login WITH INHERIT FALSE, SET FALSE yields pg_has_role(login, marker, 'MEMBER')=true, while USAGE and SET are false; marker-only schema privileges are not inherited and SET ROLE fails with 42501. This supports using a capability-free marker to classify a dedicated trusted worker without bundling its service permissions into that role. Critical limitation: if a shared tenant-facing API LOGIN receives the Ledger marker, the V19 GUC branch still authorizes cross-tenant Ledger context. Therefore the API must not be a member. Distinct markers are required for Ledger, Outbox and Broker, each assigned only to its separately authenticated service identity. The marker must own no objects and carry no object privileges. Run [51655177673](https://github.com/tecpey/lottorito-platform/actions/runs/51655177673); tested commit 635d94ddc1ba5728aea2e07ecc816bd1094c4b41; artifact [17794714646](https://github.com/tecpey/lottorito-platform/actions/runs/51655177673/artifacts/17794714646); ZIP SHA-256 b25e1e0c4896e349802a4333caa708bf9c2d987580b22a370af873d65a729ac2. PostgreSQL server 18.7, Node v26.13.0, npm 11.20.0. The suite reports 18/18 passing with 0 skipped.


## F-12 — PgBouncer is a viable candidate only if backend identity remains per tenant

Official PgBouncer configuration distinguishes per-user pools from a forced database user: without a database-level `user=` override, PgBouncer logs into PostgreSQL as the client user and maintains a pool per (database,user); with `user=`, all clients are forced through that single server identity and tenant-specific `session_user` isolation is lost. Per-user pools therefore require explicit capacity controls (`pool_size`, `max_user_connections`, `max_db_connections`) and operational measurement. Transaction pooling assigns a server connection only for the duration of a transaction and does not support session-level `SET/RESET`; the current TenantPool uses transaction-local `set_config(..., true)`, but compatibility of that exact path with the selected PgBouncer version must be proven in a real integration test before adoption. Do not treat this as already validated. References: [PgBouncer configuration — database user and per-user pools](https://www.pgbouncer.org/config); [PgBouncer features — transaction pooling compatibility](https://www.pgbouncer.org/features.html). No PgBouncer version, configuration, or runtime integration has been selected or tested in this branch.


## F-13 — V14 payout batch SECURITY DEFINER default EXECUTE and runtime capability mismatch

The V14 overload `private.finish_payout_batch(uuid,text,jsonb,jsonb,jsonb,integer)` is SECURITY DEFINER, owned by `ledger_owner`, and retains default PUBLIC EXECUTE. Its body selects/updates a batch by `batch_id` only; the table's FORCE RLS owner policy uses caller-controlled tenant/product GUCs. Real PostgreSQL 18.7 characterization: the actual shared API LOGIN has no USAGE on schema `private`, so it cannot call the function now; after a temporary schema-USAGE grant in disposable CI only, the same LOGIN forged Tenant B GUCs and finished Tenant B's batch. Temporary grant was revoked. Treat as conditional exposure; revoke PUBLIC EXECUTE regardless and add authenticated tenant/product binding to the privileged function path.

The same LOGIN lacks SELECT on `ledger_accounts` and USAGE on `private`, while PayoutService directly reads the former and calls transition functions in the latter. TenantPool only establishes tenant GUC; PayoutService adds product GUC. No concrete runner/composition proves the required capabilities are supplied. This is a runtime integration blocker, not a reason to grant broad API privileges. The corrected real-login suite passed 19/19, 0 skipped: Run [51656771549](https://github.com/tecpey/lottorito-platform/actions/runs/51656771549); tested commit cce7f2d8924b32546c13eff4ad7e87c79e6c6d18; artifact [17796509991](https://github.com/tecpey/lottorito-platform/actions/runs/51656771549/artifacts/17796509991); independently downloaded ZIP SHA-256 50202ef14f24524fe7dc18d4b3d653c118abc1c98554a2fd7799090113d8f419; test-file SHA-256 dc2c45fc734fbe53e7c7a0811f5c306d755b085db17b73635550ff535582a0b5. PostgreSQL server 18.7, Node v26.13.0, npm 11.20.0. Exact available migration inventory: V1–V10, V12–V16, V19 (V11, V17 and V18 absent). 19/19 tests passed, 0 skipped. The red-team tests intentionally prove expected-positive capability paths; this is characterization evidence, NOT a security acceptance PASS.
