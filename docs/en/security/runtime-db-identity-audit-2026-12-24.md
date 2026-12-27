# Runtime Database Identity Audit — PostgreSQL 18.7 / LOT-OPS-006

**Document ID:** LOT-SEC-RUNTIME-DB-001 | **Version:** 1.2.5 | **Status:** Static audit and PostgreSQL 18.7 shared-backend Ledger/Outbox/Broker findings plus conditional payout-batch path characterized; runtime integration gates remain OPEN | **Date:** 2026-12-24

## 1. Scope and evidence boundary

This is a read-only audit of branch `security/pg18-v2-v4-tenant-ledger-proof` at source baseline `7d99b3fef64b484f598c4fcbae055097533f8376`. It reviewed the platform TypeScript source, package scripts, V1–V4/V19 role and policy migrations, the V19 PostgreSQL 18.7 security test, and the P-08 deployment-scope statement.

No application source, migration, workflow, runtime secret, production database or deployment was changed or accessed by this audit. Findings below are static repository facts unless explicitly labelled as an inference. They do not prove the configuration of an external deployment.

## 2. Verified findings

### RTA-01 — No composed/deployable application runtime is present in the reviewed platform skeleton

- The tracked `platform/src/` tree contains 20 TypeScript files. It contains `server.ts` and bounded-context modules, but no concrete composition/bootstrap entrypoint that constructs the database pools, wires services and workers, registers the concrete plugins, and starts the server.
- `buildServer()` returns a Fastify instance; the reviewed `server.ts` contains no `listen()` call or executable bootstrap.
- `platform/package.json` declares `start: node dist/server.js`; the compiled module currently exports the factory rather than starting a listener. This command is therefore not evidence of a running application server.
- `/readyz` checks a database only when an optional `probePool` is supplied; if it is omitted, the handler returns `ready`. It does not verify database identity, role attributes, role membership, RLS status or a worker.
- The P-08 scope document explicitly says the repository has no production application or deployable product runtime and that P-08 is a vendor-neutral fixture.

**Conclusion:** do not describe the reviewed repository snapshot as a deployed runtime. The runtime identity question is currently an implementation/composition gate, not a verified fact about a running production service.

### RTA-02 — TenantPool is a shared-credential/GUC pool, not a per-tenant LOGIN pool

- `TenantPoolOptions` accepts one `connectionString`; the constructor creates one `pg.Pool` from that value.
- `withTenantTransaction()` opens a transaction and sets only `app.tenant_id` using transaction-local `set_config`. It does not call `resolveTenantRole()`, obtain a tenant secret, choose a per-tenant connection string, verify `session_user`, or issue `SET LOCAL ROLE`.
- Product scope is set separately by some service methods, e.g. `PayoutService.setProduct()`; the pool itself does not establish it.
- No call site for `resolveTenantRole()` or `new TenantPool()` was found in the reviewed `platform/src/` tree. The broker helper resolves a role name and validates the mapping/role existence; it does not retrieve a password or construct a connection pool.

**Conclusion:** the broker's per-tenant identity path is not wired into the reviewed platform source. The pool's shape indicates a shared backend credential model, but the actual authenticated LOGIN and its role memberships are not declared or verified by the composition layer.

### RTA-03 — Required role-switching contract is not implemented or proved end-to-end

- V1 defines `lottorito_app` as `NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS`.
- V2 defines `ledger_executor` as `NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS`; it owns `post_journal` and has the ledger table privileges used by direct ledger queries.
- V3 defines `outbox_executor` as `NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS`; it has the outbox-delivery table privileges used by direct worker operations.
- V19's restrictive ceiling identifies the trusted-backend path when the authenticated `session_user` is a member of `lottorito_app`. It does not itself provision a LOGIN or grant that LOGIN the required `SET` membership in `ledger_executor` / `outbox_executor`.
- The V19 CI test creates a disposable `lottorito_backend_ci` LOGIN and grants it membership in `lottorito_app`. It proves `session_user` and the trusted membership predicate, then proves SECURITY DEFINER posting and outbox claim/ack positive controls. It does not exercise the production `TenantPool` adapter, `SET LOCAL ROLE ledger_executor` for direct ledger reads, or `SET LOCAL ROLE outbox_executor` for direct worker table operations.
- `PayoutService` explicitly documents that its injected runner is responsible for tenant GUC and app-role setup, but no concrete runner is present in the reviewed platform source.
- `OutboxRelay` receives injected `connect/release` callbacks. Its methods do not themselves establish a transaction-local tenant/product context or role; correctness depends on an adapter that is not present in the reviewed source.

**Conclusion:** V19 proves its tested SQL authorization paths, not the complete application database session contract. The membership graph and controlled role-switching behavior remain unproved for a concrete application LOGIN.

### RTA-04 — Role membership semantics matter to the V19 trust predicate

PostgreSQL distinguishes membership from immediately inherited privileges and from permission to execute `SET ROLE`. `pg_has_role(..., 'MEMBER')` answers membership; `SET ROLE` requires the relevant `SET` option through the membership chain. `session_user` remains the authenticated connection identity while `current_user` changes after `SET ROLE` and during SECURITY DEFINER execution. Therefore a future runtime gate must check both:
1. the authenticated `session_user` is an explicitly approved member of `lottorito_app`; and
2. the session has only the intended `SET` paths to executor roles, with no superuser or `BYPASSRLS` capability.

Do not infer either property from `current_user`, a successful `SET ROLE` under a superuser test connection, or the existence of a broker mapping.

## 3. Architecture decision required before implementation

V19 intentionally supports two trust modes; the repository has not yet made their runtime ownership explicit.

### Mode A — Shared trusted backend LOGIN (fits the current TenantPool shape)

A dedicated non-superuser application LOGIN authenticates the backend. Its authenticated `session_user` is an approved member of `lottorito_app`; transaction-local tenant/product context is derived from the verified application session; narrowly scoped `SET LOCAL ROLE` transitions provide only the table privileges required by a specific operation. The application is the trusted tenant-context enforcement point. This model is compatible with a bounded shared pool, but requires a rigorously tested backend trust boundary, credential management, role graph and transaction adapter.

### Mode B — Per-tenant/product database LOGIN

Each tenant/product pool authenticates as its mapped tenant role. The database derives tenant/product identity from `session_user`; tenant roles are never members of trusted app/executor roles. This reduces reliance on tenant GUCs for that connection but requires secret issuance/rotation, pool lifecycle and connection-capacity controls. The reviewed `TenantPool` does not implement this mode.

These modes must not be mixed implicitly. A decision record must specify which components use each mode (API, payout worker, outbox worker, management/broker), exact role-membership edges and allowed `SET` transitions, credential owner/rotation/revocation, pool isolation, and fail-closed startup behavior. The separate payout Worker identity option in Issue #144 remains its own unapproved decision and is not settled by this report.

## 4. Required next proof — no implementation assumed

1. Approve the runtime trust mode and component-by-component identity matrix.
2. Specify dedicated LOGIN role attributes and exact membership edges, including `INHERIT` and `SET` options; verify no superuser, `BYPASSRLS`, CREATEROLE or unintended membership.
3. Build a real PostgreSQL 18.7 integration test using the same concrete adapter intended for runtime:
   - connect over TCP with the dedicated LOGIN (not superuser and not `SET SESSION AUTHORIZATION));
   - assert `session_user`, `current_user`, role attributes and `pg_has_role` membership;
   - prove the exact allowed `SET LOCAL ROLE` transitions and deny all unapproved transitions;
   - prove tenant A/B isolation under forged tenant and product GUCs;
   - prove direct SELECT paths, posting, outbox claim/ack and all required payout operations;
   - prove rollback, pooled connection reuse, concurrent A/B checkouts and no context/role leakage;
   - prove startup/readiness fails closed for a wrong LOGIN, superuser, `BYPASSRLS`, missing membership or missing role-switch capability.
4. Only after the adapter proof, integrate the complete supported migration chain (including V17/V18 where applicable) and rerun the security suite.
5. Keep deployment credentials and production configuration owner-gated; do not use CI passwords as production credentials.

## 4A. Capability separation and additional source findings

The follow-up analysis is recorded in [LOT-SEC-RUNTIME-DB-MATRIX-001](runtime-db-identity-capability-matrix-2026-12-24.md). It identifies additional gates that must be resolved before choosing or implementing a runtime identity model:

- V19's trusted-session predicate uses membership in lottorito_app, but that role also carries posting, outbox, and broker EXECUTE grants. Identity marking and service capabilities must be separated.
- V19's restrictive ceiling covers six ledger relations, not outbox_delivery_state, consumer_inbox, or consumer_effects. Tenant LOGINs must not be granted outbox functions until those tables/functions are identity-bound.
- TenantPool sets app.tenant_id but not app.product_id. OutboxRelay's reviewed class does not establish a transaction or either GUC before invoking functions that require them.
- PayoutService performs a direct ledger_accounts SELECT, but no shared-app read-only capability or concrete runner is proved. SET access to ledger_executor is not an acceptable shortcut because that role has direct ledger INSERT privileges.
- V4 creates creds_owner as LOGIN + CREATEROLE and grants broker functions to lottorito_app. Owner LOGIN and runtime broker capability require separation.
- V4 tenant_role_binding remains SECURITY DEFINER without explicitly listing pg_temp last, but its tenant_role_map reference is schema-qualified; no temp-shadowing exploit is established by the reviewed body. Several V6–V15 payout SECURITY DEFINER functions also use search_path = public, private while their inspected table references appear schema-qualified. Complete the name-resolution audit and standardize search paths; do not claim a reproduced exploit.
- /readyz can report ready without a database probe; startup/readiness must fail closed on missing identity and capability checks.

These are source-level findings and design gates. The tenant_role_binding shadowing path is not yet a reproduced exploit. The matrix's hybrid option is provisional and has not been approved as an ADR.

## 5. Source inventory

| Source | Reviewed evidence | Blob SHA |
|---|---|---|
| `platform/src/tenants/pool.ts` | single connectionString; transaction + tenant GUC; no broker or role selection | `b5c28cc0d843f0c819cebe7701b1421adca6fbeb` |
| `platform/src/tenants/credential-broker.ts` | role mapping/provisioning helpers; no secret retrieval or pool wiring | `1805c38076eeb53daea266a4b2d503007f5798da` |
| `platform/src/server.ts` | app factory; optional probe; no listener or DB identity gate | `262a5ff5f30406d787afd773dd6b8859dbbddc5a` |
| `platform/src/payout/service.ts` | injected runner; runner expected to set role | `fbbfac299cefce3f67d431fb3db50bfc34b20ea9` |
| `platform/src/outbox/relay.ts` | injected connection callbacks; context/role adapter external | `e7be898ef90b1465d186cabd9002e0a938fbc8b0` |
| `platform/package.json` | start script targets the factory module | `455ca632f23265adc3f0d4c9eb58b12aab25adef` |
| `platform/db/migrations/V1`–`V4`, `V19` | role attributes, privileges, policies and identity ceiling | V1 `c55feb378973f04dcccb5af01887e560202c1102`; V2 `a842f3d9b91aff3c0207d94cf0852a9ce6eec6d3`; V3 `8757270846526c46ecfc16bfd1fddd3159cff92b`; V4 `b32b138687ff904cd547f09576c6d855a87cdc22`; V19 `d85c2e93c7c157ec01f93a3f0832dd5b4978055d` |
| `platform/test/pg18-v2-v4.security.test.mjs` | real LOGIN security controls; not full runtime adapter | `12849973261b714cb7d228b8ca7a4dccc2e86c69` |
| `docs/en/engineering/prototypes/p08-deployment-health-rollback.md` | explicitly states no production application/deployable runtime | `6cafdfa355f4113974462a621cf83c02c9a9533c` |

## 6. Research references

- PostgreSQL 18, [Role Membership](https://www.postgresql.org/docs/18/role-membership.html): membership, `INHERIT`, and `SET` are distinct.
- PostgreSQL 18, [SET ROLE](https://www.postgresql.org/docs/18/sql-set-role.html): `SET ROLE` changes `current_user`, not the authenticated `session_user`; requires the `SET` membership option.
- PostgreSQL 18, [System Information Functions](https://www.postgresql.org/docs/18/functions-info.html): `session_user` and `current_user` semantics.

**Release boundary:** this audit changes no runtime code and authorizes no migration, merge, production credential issuance or deployment.

 
## RTA-06 — Real PostgreSQL reproduction: shared-backend forged-GUC Outbox access

**Classification:** Reproduced authorization boundary failure in the isolated CI database; not a production incident.

A red-team characterization test was added to the existing PostgreSQL 18.7 suite and executed against the exact available migration inventory through V19. Tenant B created a real ledger journal/outbox event using its password-authenticated TCP LOGIN. The separate lottorito_backend_ci TCP LOGIN, a member of lottorito_app, then set transaction-local app.tenant_id and app.product_id to Tenant B and successfully called claim_outbox_events; it subsequently acknowledged the same Tenant B event with the returned lease token. The result directly demonstrates that the shared trusted-backend identity can cross the Outbox tenant boundary by forging GUC context.

- CI run: [51653458541](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541)
- Artifact: [17796200477](https://github.com/tecpey/lottorito-platform/actions/runs/51653458541/artifacts/17796200477)
- Tested commit: 7115f608241ddcaa3bfb6955ad8a04116ecf5072
- Artifact ZIP SHA-256: 5e09e4922057ee21995c85bc44248a35364ce01a7c22b3dcf9bac0a97f00b517
- PostgreSQL server: 18.7; Node: v26.13.0; npm: 11.20.0
- Result: 17/17 tests passed, including one explicitly named red-team characterization. The green job means the expected bypass was reproduced; it is NOT a security acceptance result.
- Migration inventory: V1–V10, V12–V16, V19. V11 is absent; V17/V18 are absent from this branch/run.

**Source explanation:** V3 Outbox delivery-state tables use GUC-based RLS for outbox_executor; the SECURITY DEFINER claim/ack functions execute as that role and read tenant/product from current_setting. V3 grants EXECUTE on those functions to lottorito_app. V19's restrictive identity ceiling is applied to six Ledger relations, not outbox_delivery_state, consumer_inbox, consumer_effects, or the V16 requeue audit relation. The test therefore reproduces a real cross-tenant Outbox state transition even though V19's Ledger negative controls continue to pass.

**Required containment:** do not treat membership in lottorito_app as a tenant-isolation boundary against SQL injection or a compromised shared API LOGIN. Do not grant the shared API LOGIN or per-tenant LOGINs Outbox worker capabilities by implication. Separate service marker roles from EXECUTE capabilities; design an Outbox identity contract that cannot accept caller-forged tenant context for cross-tenant dispatch; add restrictive identity policies and/or per-tenant worker identities as dictated by the approved threat model; then invert this characterization into a denial assertion and rerun the full real-login suite. No production system was accessed and no production remediation has been applied.


### RTA-07 — Shared-backend Ledger cross-tenant posting reproduced

A third PostgreSQL 18.7 red-team characterization used the same authenticated shared-backend LOGIN (member of lottorito_app), set Tenant B tenant/product GUCs, and successfully invoked post_journal to persist a balanced journal under Tenant B. This demonstrates that V19's trusted-backend branch is GUC-authoritative for sessions classified as lottorito_app members; it does not isolate tenants if that shared LOGIN is compromised or subject to SQL injection. The 17/17 suite on commit 7115f608241ddcaa3bfb6955ad8a04116ecf5072 includes this characterization and both Outbox characterizations. Run https://github.com/tecpey/lottorito-platform/actions/runs/51653458541; artifact 17796200477; ZIP SHA-256 5e09e4922057ee21995c85bc44248a35364ce01a7c22b3dcf9bac0a97f00b517. The green run records three reproduced cross-tenant authorization paths; it is not a security acceptance result.


### RTA-08 — Shared API LOGIN can invoke broker provisioning

A fourth real PostgreSQL 18.7 characterization showed that the shared-backend LOGIN, through its lottorito_app membership, can execute private_creds.provision_tenant_role for an arbitrary Tenant D UUID. The SECURITY DEFINER function owned by creds_owner created a deterministic role with NOLOGIN, NOSUPERUSER and NOBYPASSRLS, and inserted the tenant_role_map row. The created role cannot authenticate because it is NOLOGIN; this is not tenant credential takeover. It is nevertheless unauthorized broker provisioning authority exposed to the API LOGIN, with role/map namespace pollution and resource-exhaustion potential. The function validates parameter shape but does not independently authorize the caller for the target tenant. Remove broker EXECUTE from lottorito_app; put provisioning behind a distinct broker LOGIN/function boundary with explicit authorization and audit.

The 17/17 suite on commit 7115f608241ddcaa3bfb6955ad8a04116ecf5072 includes four red-team characterizations: shared-backend Ledger posting, Outbox claim/ack, Outbox metrics/requeue, and arbitrary tenant-role provisioning. Run https://github.com/tecpey/lottorito-platform/actions/runs/51653458541; artifact 17796200477; ZIP SHA-256 5e09e4922057ee21995c85bc44248a35364ce01a7c22b3dcf9bac0a97f00b517. The green result means the expected authority paths were reproduced, not that they are secure.


### RTA-09 — PostgreSQL 18.7 confirms non-inheriting, non-SET trust-marker semantics

A real LOGIN membership test granted a dedicated marker role with INHERIT FALSE and SET FALSE. PostgreSQL 18.7 returned MEMBER=true, USAGE=false and SET=false; a schema privilege granted only to the marker was not available to the LOGIN, and SET ROLE failed with 42501. This supports a capability-free marker design, provided the marker owns no objects and is granted no service capabilities. It does not mitigate the shared-GUC bypass if the tenant-facing API LOGIN is itself made a member of the Ledger trust marker. Keep separate markers for Ledger, Outbox and Broker trust boundaries. Run [51655177673](https://github.com/tecpey/lottorito-platform/actions/runs/51655177673); tested commit 635d94ddc1ba5728aea2e07ecc816bd1094c4b41; artifact [17794714646](https://github.com/tecpey/lottorito-platform/actions/runs/51655177673/artifacts/17794714646); ZIP SHA-256 b25e1e0c4896e349802a4333caa708bf9c2d987580b22a370af873d65a729ac2. PostgreSQL server 18.7, Node v26.13.0, npm 11.20.0. The suite reports 18/18 passing with 0 skipped.


### RTA-10 — V14 payout-batch SECURITY DEFINER overload and PayoutService ACL mismatch

PostgreSQL 18.7 real-login characterization confirms that V14's `private.finish_payout_batch(uuid,text,jsonb,jsonb,jsonb,integer)` is SECURITY DEFINER, owned by `ledger_owner`, and has default PUBLIC EXECUTE. Its body reads and updates `payout_batch_runs` by `batch_id` only. Current shared API LOGIN lacks USAGE on schema `private`, so it cannot call the function in the current ACL state. In the isolated test database only, temporarily granting that schema USAGE allowed the shared LOGIN to forge Tenant B GUCs and finish a Tenant B running batch. The grant was revoked in `finally`. This is a confirmed conditional exposure, not a claim that the current API can call it without schema USAGE. The table's FORCE RLS owner policy still trusts GUCs and does not bind them to session identity.

The same real-login check confirms the shared API LOGIN has neither SELECT on `public.ledger_accounts` nor USAGE on `private`; however, `PayoutService.accountId` directly selects the former and its transition methods invoke functions in the latter. `TenantPool.withTenantTransaction` sets only `app.tenant_id`; PayoutService sets `app.product_id`. No concrete runtime composition was found proving a separate runner establishes the required identity/role and read capability. Therefore the PayoutService database path remains unproven and would be denied under the tested shared LOGIN. Do not widen `lottorito_app` to make it work.

Corrected CI run [51656771549](https://github.com/tecpey/lottorito-platform/actions/runs/51656771549) passed 19/19, 0 skipped on cce7f2d8924b32546c13eff4ad7e87c79e6c6d18; artifact [17796509991](https://github.com/tecpey/lottorito-platform/actions/runs/51656771549/artifacts/17796509991); ZIP SHA-256 50202ef14f24524fe7dc18d4b3d653c118abc1c98554a2fd7799090113d8f419; test SHA-256 dc2c45fc734fbe53e7c7a0811f5c306d755b085db17b73635550ff535582a0b5. PostgreSQL 18.7 / Node 26.13.0 / npm 11.20.0. An earlier test attempt failed only because restricted-session schema resolution was used for ACL introspection; the corrected test queries ACL metadata as admin and tests the actual login separately.
