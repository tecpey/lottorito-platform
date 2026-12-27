# Lottorito Architecture Prototype and Evidence Plan

**Document ID:** LOT-PROT-001 | **Version:** 1.6.0 | **Status:** Proposed experiment plan; execution and technology choices not approved

## 1. Purpose and authority

This plan operationalizes the eight experiments required by LOT-TECH-ADR-001 and maps each to measurable scenarios in LOT-QA-001. It defines what to prove before selecting a stack, database topology, runtime, queue/workflow engine, hosting model or deployment pattern.

This is a plan, not evidence that any prototype has run. No candidate technology is selected or approved here. The owner and relevant domain authorities must approve experiment scope, sensitive-data handling and acceptance exceptions before execution.

## 2. Required inputs and controls

Before an experiment starts:
- Identify the decision it informs, alternatives under test and accountable decision owner.
- Record the exact hypothesis; do not frame a preferred technology as a foregone conclusion.
- Use synthetic fixtures and isolated non-production infrastructure. No live player/customer/agent data, production exports, real funds, production credentials or real partner secrets.
- Document versions, configuration, topology, workload profile, failure injection, test commands and cleanup.
- Define expected behavior and pass/fail rules before running the test.
- Record limitations, assumptions, cost, operator burden and portability—not only whether the happy path worked.
- Do not expose public endpoints or contact a partner/provider as part of a prototype without explicit authorization.

A prototype may be **Pass**, **Fail**, **Inconclusive** or **Not run**. “Pass” means only that the defined experiment passed in its recorded environment; it does not establish production readiness or legal/compliance approval.

## 3. Experiment register

| ID | Prototype | Primary decision informed | Quality attributes |
|---|---|---|---|
| P-01 | Tenant boundary and context propagation | Isolation enforcement across request, database and asynchronous work | QA-01, QA-02, QA-09, QA-12 |
| P-02 | Financial transaction and reconciliation | Transaction boundary, exact amount handling, ledger and concurrency model | QA-03, QA-04, QA-07, QA-12 |
| P-03 | Provider failure and event delivery | Adapter, inbox/outbox, retry, replay and reconciliation design | QA-04, QA-06, QA-07, QA-11 |
| P-04 | Schema evolution and compatibility | Migration approach and application/worker version coexistence | QA-05, QA-14, QA-15 |
| P-05 | Backup, restore and recovery | Backup method, recovery dependencies and operational feasibility | QA-07, QA-08, QA-12 |
| P-06 | End-to-end observability and privacy | Telemetry architecture, correlation and sensitive-data controls | QA-09, QA-10, QA-12 |
| P-07 | Independent product composition | Bounded-context and packaging independence of Affiliate and Lottery | QA-01, QA-02, QA-13, QA-14, QA-15 |
| P-08 | Deployment, health gate and rollback | Artifact promotion, secrets injection, rollout and rollback safety | QA-06, QA-08, QA-09, QA-12, QA-14 |

## 4. Detailed prototype specifications

### P-01 — Tenant boundary and context propagation

**Question:** Can authenticated tenant context be derived, propagated and enforced across every data-access path without trusting caller-supplied tenant identifiers?

**Minimum fixture:** Two synthetic tenants, distinct users and API clients, an operator/support principal with explicitly scoped access, records with identical natural keys in both tenants, and one asynchronous job per tenant.

**Experiments:**
1. Authenticate a user and resolve tenant membership server-side; attempt to override tenant context in request parameters, headers and resource identifiers.
2. Read and mutate records through API and direct application service paths; test cross-tenant object references.
3. Enqueue, retry, schedule and replay jobs; verify tenant context is authenticated, immutable for the job and re-authorized at execution.
4. Exercise database access, cache keys, object storage, search, exports and reporting with colliding IDs.
5. Revoke membership and credentials while sessions/jobs are outstanding; test stale context behavior.
6. Exercise support/break-glass access with explicit reason, scope, expiry and audit trail.

**Pass criteria:**
- All cross-tenant read/write attempts are denied and produce no side effects.
- Tenant context cannot be elevated or switched by untrusted input.
- Every asynchronous and scheduled operation has an attributable tenant and workload identity.
- Revocation and privileged support access follow the documented policy.
- Tests cover each actual storage/cache/search/reporting boundary in the prototype; untested boundaries are recorded as gaps.

**Evidence:** test matrix by boundary, request/job traces, authorization outcomes, database policy evidence where applicable, negative-test output and an explicit list of untested paths.

**Current P-01 experiment note (2026-11-24):** PR #36 passed 20 synthetic integration tests. Follow-on PR #39 adds scoped, time-bound, read-only support grants and append-only audit; its latest observed CI run 45418177150 passed 26 tests on head d2e9fc81a17036e5d6e63c07ee1e64fa055a24eb. This is partial evidence only: support metadata minimization, production identity/MFA, endpoint race/failure stress, credential brokering, cache/storage/search/reporting, load and recovery remain open. No technology or production architecture is approved.

**Current P-01 secondary data-plane experiment (2026-11-24):** a stacked follow-on prototype adds tenant-derived cache keys, tenant-prefixed object keys, server-injected search filters and a separately RLS-protected reporting table. Cache/object/search use in-memory adapters only; provider-specific Redis/S3/OpenSearch/warehouse behavior remains explicitly unverified. The data-plane test suite passed 30 tests in run 45419828256 on code head 02850c6374dd295ec0df6ba42addf266a2d8a977. Provider-specific behavior remains unverified.
**Current P-01 credential/pool experiment (2026-11-24):** PR #43 adds server-side tenant credential resolution, concurrent acquisition coalescing, bounded tenant-pool and per-pool connection counts, LRU eviction of idle pools only, idle TTL sweep, pending/active lease draining, idempotent shutdown, database-identity verification before pool publication and sanitized errors. CI run [45422923250](https://github.com/tecpey/lottorito-platform/actions/runs/45422923250) passed 40 tests (0 failed, 0 skipped) on code head `1d79a7cb0aeb6d7e850555593260436ad6670a8d`; Documentation Governance run [45422923372](https://github.com/tecpey/lottorito-platform/actions/runs/45422923372) passed. Vault/secret-manager integration, credential rotation, distributed fleet quotas, PgBouncer, TLS policy, failover and scale benchmarks remain unverified.

**P-01 export-download experiment (2026-11-24):** a follow-on prototype adds subject-bound, tenant-scoped, expiring one-time download grants. Tokens are 256-bit random values; only SHA-256 hashes are stored; PostgreSQL row locks serialize redemption and export-status checks. CI run 45426108704 passed 36 tests on code head b88c83ad5f5160681ec0e132c1efe07d8b913da0, including active-membership reauthorization at grant issuance and redemption. HTTP streaming, provider-signed URLs, CDN behavior, content scanning and delivery retry semantics remain out of scope and unverified.

### P-02 — Financial transaction and reconciliation

**Question:** Can a concurrent, retried business event produce exactly one valid economic effect and a balanced, immutable journal?

**Minimum fixture:** Synthetic accounts across two tenants and at least two currencies; versioned sample commission inputs; controlled test clock; duplicate source-event deliveries and concurrent workers. No real money or withdrawable balance.

**Current P-02 first vertical slice (2026-11-24):** a separate synthetic prototype implements a tenant-bound SECURITY DEFINER posting boundary, immutable journal/line/request/outbox records, exact NUMERIC(38,0) minor-unit amounts, per-currency balance checks, two-level tenant-scoped idempotency (`idempotency_key` for request retries and `effect_id` for the logical financial effect), concurrent duplicate convergence and one-statement transactional outbox. Its tests cover rollback on outbox failure, 38-digit precision, multi-currency balance, tenant account isolation, different request keys for one effect, changed-content rejection and legitimate multiple effects from one source event. The expanded 25-test CI suite passed (0 failed, 0 skipped) in run [45465421133](https://github.com/tecpey/lottorito-platform/actions/runs/45465421133) on head `f4e8551c2297b9a4fd0771f66c3f9e7a91dbe7a0`; Documentation Governance run [45465421155](https://github.com/tecpey/lottorito-platform/actions/runs/45465421155) passed. The final schema separates immutable financial effects from immutable request-key aliases, rejects alias reuse for another effect, and propagates effect identity in the transactional outbox. Commission calculation, reversals, holds/balances and external reconciliation remain unimplemented.


**Experiments:**
1. Post balanced debit/credit entries with exact currency precision; reject invalid scale, currency mismatch and unbalanced journals.
2. Submit the same source event concurrently through multiple workers; vary transaction timing and process termination.
3. Separate source-event identity, economic-effect identity and journal-entry identity; test distinct source events that legitimately map to one or more effects.
4. Attempt to mutate/delete posted entries; verify correction requires linked reversal/adjustment.
5. Derive available/pending/held balances from journal and holds; compare independently computed statements.
6. Simulate partial failure before commit, after commit but before acknowledgement, and during downstream publication.
7. Reconcile source totals, calculation outputs, journal totals and derived balances.

**Pass criteria:**
- Every posted journal balances per currency and is immutable.
- The same economic-effect identity cannot post twice under concurrent or replayed delivery.
- Acknowledged postings survive the tested failure modes; retry returns the original result rather than creating another effect.
- Reversals/adjustments preserve lineage and do not rewrite history.
- Tenant/product/account ownership is enforced; no implicit cross-tenant or cross-product pooling occurs.
- Independent reconciliation detects deliberately injected discrepancies.

**Evidence:** transaction traces, journal fixtures, concurrency/replay test output, invariant checks, reconciliation report and documented isolation level/locking behavior.

### P-03 — Provider failure and event delivery

**Question:** Can the platform tolerate at-least-once, delayed, reordered and malformed provider events without silent loss or duplicate economic effects?

**Minimum fixture:** A local provider simulator with configurable latency, timeouts, rate limits, duplicate callbacks, out-of-order delivery, invalid signatures, schema versions, partial responses and settlement discrepancies.

**Experiments:**
1. Deliver valid, duplicate, delayed and reordered events through the adapter boundary.
2. Fail the process between event receipt, durable inbox persistence, domain processing and acknowledgement.
3. Fail between domain transaction and outbox publication; retry the dispatcher.
4. Simulate provider outage, rate limiting, malformed payload and schema drift.
5. Exercise bounded retries, backoff, circuit breaking, dead-letter inspection and controlled replay.
6. Compare provider statements/results with internal event and financial records; inject mismatches.

**Pass criteria:**
- Acknowledgement occurs only after the event is durably accepted according to the contract.
- Repeated delivery does not create duplicate economic effects.
- Unprocessable events remain visible and recoverable; no silent drop.
- Retry and replay are bounded, observable and safe; poison messages do not block unrelated tenants.
- Provider-specific translation remains inside the adapter; canonical domain events retain source provenance.
- Reconciliation identifies missing, duplicate, late and mismatched records.

**Evidence:** simulator configuration, delivery timeline, inbox/outbox records, retry/dead-letter history, reconciliation exceptions and recovery runbook draft.

**Execution evidence (2026-11-25):**
- PR #41, [Provider Event Delivery](https://github.com/tecpey/lottorito-platform/pull/41), head 42ffdadb...: Integration [45418733151](https://github.com/tecpey/lottorito-platform/actions/runs/45418733151) and Documentation Governance [45418733003](https://github.com/tecpey/lottorito-platform/actions/runs/45418733003) passed; the PR reports 22 synthetic tests. It remains Draft and is based on an older P-02 branch.
- PR #50, [Tenant-scoped Outbox Delivery](https://github.com/tecpey/lottorito-platform/pull/50), head 45b37700...: Integration [45469172124](https://github.com/tecpey/lottorito-platform/actions/runs/45469172124) and Documentation Governance [45469171778](https://github.com/tecpey/lottorito-platform/actions/runs/45469171778) passed; 10 synthetic tests. It remains Draft and is the base of the P-04–P-08 stack.
- PR #60, [P-03C Ledger Outbox Integration](https://github.com/tecpey/lottorito-platform/pull/60), specified in [LOT-PROT-P03C-001](prototypes/p03-ledger-outbox-integration.md), head 32b34f4c...: Integration [45576594884](https://github.com/tecpey/lottorito-platform/actions/runs/45576594884) passed 15/15 tests; Documentation Governance [45576594868](https://github.com/tecpey/lottorito-platform/actions/runs/45576594868) passed. It connects P-02 ledger_outbox to P-03 delivery state in one PostgreSQL database and remains Draft.
- **P-03 is still Partial:** PR #41 provider ingress and PR #50 delivery were separate fixtures; P-03C closes the P-02-to-P-03 outbound outbox bridge, but inbound provider callbacks are not yet connected to P-02 posting. A proposed P-03D should integrate signed provider inbox events with idempotent P-02 posting and the P-03C outbox path. No provider, broker or production transport is approved.

### P-04 — Schema evolution and compatibility

**Question:** Can data structures evolve while supported application versions and background workers coexist without data loss or prolonged unsafe locks?

**Minimum fixture:** Synthetic database with representative tenant, event, ledger and reporting data; two application versions and two worker versions.

**Experiments:**
1. Apply an expand/migrate/contract change with old and new application versions running concurrently.
2. Run backfill in resumable batches; interrupt and resume it.
3. Test old/new readers and writers against transitional schema.
4. Exercise index/constraint creation, lock duration and migration failure.
5. Test forward repair and rollback/roll-forward strategy; distinguish reversible code rollback from irreversible data transformation.
6. Verify idempotent migration execution and deployment ordering for workers.

**Pass criteria:**
- No committed business or financial record is lost or silently reinterpreted.
- Supported versions can coexist for the documented compatibility window.
- Backfill is resumable, observable and safe to repeat.
- Constraints are enforced before legacy paths are removed.
- Failure recovery has a documented, tested path; destructive changes require explicit approval.
- Data integrity and tenant ownership invariants pass before and after migration.

**Evidence:** migration scripts, before/after checksums/counts, lock/latency observations, compatibility matrix, interrupted-run recovery and rollback/roll-forward record.

### P-05 — Backup, restore and recovery

**Question:** Can a disposable Lottorito-like PostgreSQL cluster be backed up, verified, restored to a named recovery point, and shown to preserve tenant isolation and financial invariants?

**Decision boundary:** P-05 has three independently accepted slices. P-05A proves physical base backup, WAL archive continuity, PITR, restore verification and synthetic financial reconciliation. P-05B separately tests object-byte recovery, key/configuration recovery and event replay. P-05C separately tests failover, writer fencing, split-brain prevention and failback. Passing P-05A does not imply P-05B or P-05C passed.

**Minimum fixture:** Disposable PostgreSQL 18.7 cluster, two synthetic tenants with distinct login identities, source-event records, balanced journal fixtures, object-reference metadata and a post-restore-point incident marker. No production backup, real funds, live credentials, partner secrets or customer/player data.

**P-05A experiments:**
1. Enable WAL archiving before the base backup; create a physical backup with pg_basebackup and its manifest.
2. Run pg_verifybackup; deliberately tamper with a copy of the manifest and prove verification fails closed.
3. Create a named restore point, commit post-point synthetic financial/event data, force WAL switch and wait for the required segment to be archived.
4. Restore the base backup into a second isolated data directory; configure restore_command, recovery.signal and the named recovery target; promote only after reaching the target.
5. Prove pre-target data exists and post-target data does not; record restore logs and elapsed time.
6. Recompute journal balance, source-event-to-ledger control totals, economic-effect uniqueness and object-reference metadata integrity.
7. Connect using each tenant's distinct database login and prove RLS still prevents cross-tenant reads after restore.
8. Record missing-WAL, invalid-manifest, interrupted-restore and unavailable-archive failures; do not silently skip scenarios.

**P-05A pass criteria:** successful base backup and pg_verifybackup; rejection of the corrupted copy; exact named PITR boundary; restored cluster starts and accepts authenticated connections; zero unbalanced journals, duplicate economic effects, unexplained source-to-ledger differences or broken synthetic object references; zero cross-tenant visibility; required WAL continuity is explicit; exact versions, timings, commands and CI evidence are recorded.

**P-05B (not in this slice):** restore object payloads from an isolated object-store emulator; verify content hashes; recover synthetic envelope/key material using a separate test-only key-encryption hierarchy; replay events with inbox/economic-effect idempotency and provider/source reconciliation. A database object-reference row does not prove object bytes are recoverable. Never put production keys in database backups or CI fixtures.

**P-05C (not in this slice):** simulate primary/standby divergence, promotion, epoch-based writer fencing, stale-primary write rejection, timeline-aware rejoin and failback. pg_rewind is only a candidate: WAL availability, checksum-or-wal_log_hints prerequisites, clean shutdown, post-rewind WAL replay and failure fallback must be tested. A failed rewind may leave the target unusable and require a fresh base backup.

**RPO/RTO authority:** Numeric targets remain TBD in LOT-QA-001 and require owner/domain approval. Report measured RPO, RTO and restore throughput without claiming target compliance. Cloud-provider example targets are not Lottorito commitments.

**Evidence:** backup manifest and verification output, tamper-negative result, archived WAL inventory, restore-point LSN/timeline, restore logs and timing, pre/post-target assertions, tenant-isolation results, journal/reconciliation report, exact versions, runbook and limitations.

**Status:** P-05A positive PITR and negative recovery drills passed in combined synthetic CI on executable-code head `146a9bc635e3b03db568c423fb0958b62bc31c7b`. Integration run [45532825694](https://github.com/tecpey/lottorito-platform/actions/runs/45532825694) and Documentation Governance run [45532825916](https://github.com/tecpey/lottorito-platform/actions/runs/45532825916) passed on that head. PostgreSQL 18.7 was used. Before writable assertions, the positive path explicitly waited for `pg_is_in_recovery() = false`; `pg_ctl` readiness alone was not treated as completed recovery. The negative path rejected an incomplete restore staging directory via `pg_verifybackup` and server startup, and removed the exact target WAL segment from isolated copies; recovery startup failed closed before the requested target and the missing segment was identified in the log. P-05B object-byte/key recovery and ordered idempotent replay also passed in the same job. P-05C failover/fencing/failback remains not run. This is not production readiness, an RPO/RTO commitment or technology approval.


### P-05B — Object, key and event recovery

**Question:** After P-05A restores the database, can the platform recover the exact object bytes and the independent key material needed to decrypt them, then replay pending events without losing or duplicating economic effects?

**Synthetic fixture:** A binary object owned by Tenant A, SHA-256 reference stored in the restored database, AES-256-GCM encrypted payload with a random DEK, separately wrapped DEK and a synthetic recovery KEK stored in a separate backup set; tenant-scoped inbox, aggregate sequence cursor and two independent synthetic source events. No cloud, live KMS/HSM, broker, provider, production secret or real data.

**Experiments:**
1. Encrypt the full object payload with AES-256-GCM and AAD bound to tenant/object/version; wrap the DEK with a separate KEK and AAD bound to key/object identity.
2. Back up object bytes/manifest/envelope and synthetic key-recovery material independently; remove active copies; restore both sets and compare full plaintext byte count and SHA-256 to the trusted PostgreSQL object reference.
3. Inject missing-key, modified-ciphertext and modified-wrapped-DEK faults; every path must fail closed. Verify plaintext is absent from the object backup.
4. Deliver aggregate sequence 2 before 1, duplicate sequence 2 and submit a different event ID with a duplicate economic-effect ID. Sequence gaps must block cursor advancement; duplicate identities must collapse.
5. Inject failure after the replay function's writes but before transaction commit; verify journal, lines, inbox status and cursor all roll back. Retry and assert exactly one balanced journal per effect, correct sequence cursor, source-to-ledger reconciliation and no-op subsequent replay.
6. Verify Tenant B cannot read Tenant A object/inbox metadata and cannot write cross-tenant inbox rows.

**Pass criteria:** exact object byte/hash match; missing/corrupt key or object rejected; tenant isolation enforced; duplicate event/economic-effect IDs deduplicated; no sequence-gap advancement; interrupted replay fully rolled back; retry yields exactly two effects and no duplicates; journals balance; source and ledger control totals reconcile; second replay is a no-op.

**Key custody limitation:** The raw KEK file is synthetic CI-only recovery material. It is not a production KMS/HSM design, exportable root-key recommendation, split-knowledge process, key ceremony or authorization model. AES-GCM is an experiment primitive, not a selected platform standard.

**Not proven:** KMS/HSM outage/rotation/revocation/compromise, IAM and dual control, immutable/versioned object retention, legal hold, multipart/large objects, regional replication, external broker durability, provider reconciliation, cross-service saga, high concurrency, production throughput, RPO/RTO or compliance. P-05A missing-WAL and incomplete-restore negative drills passed only in the synthetic CI fixture; production restore orchestration and recovery acceptance controls remain unproven. The positive path now gates writable checks on `pg_is_in_recovery() = false`. P-05C failover/fencing/failback is separate.

**References:** AWS S3 checksum validation; Google Cloud Storage data validation/versioning; NIST SP 800-57 Part 1 Rev. 5 (Rev. 6 remains a draft); AWS transactional outbox and at-least-once event processing guidance.

**Status:** P-05B synthetic CI passed on validated branch head e4820884194ecf1ab3acd539d77145904f14ab73. Combined P-05A/P-05B Pull-request Integration [45526975173](https://github.com/tecpey/lottorito-platform/actions/runs/45526975173) and Documentation Governance [45526975222](https://github.com/tecpey/lottorito-platform/actions/runs/45526975222) passed. The restored 4,409-byte object matched its database SHA-256 reference; missing/corrupt key and object cases failed closed; duplicate/out-of-order replay, transaction interruption/retry, ledger reconciliation and tenant isolation assertions passed. No technology, vendor, production readiness, RPO/RTO or release approval is implied.

### P-05C — Failover, writer fencing and failback

**Question:** Can the recovery prototype demonstrate a controlled primary-to-standby promotion, reject stale writers, preserve a single writable node, rewind the former primary and complete a controlled failback?

**Synthetic topology:** Two independent PostgreSQL 18.7 clusters in one disposable container; physical streaming replication; data checksums and wal_log_hints; a database-local writer epoch/lease row; no external DCS, consensus cluster, watchdog, cloud instance or production infrastructure.

**Experiments:**
1. Seed a baseline event and prove streaming standby recovery.
2. Require a local promotion gate to refuse while the former primary process is still alive. Stop the standby, commit a deliberately unreplicated synthetic tail on the old primary, then stop the old primary before promotion.
3. Start and promote the standby; increment epoch 1 → 2. Reject stale writer identity/epoch and expired lease.
4. Race two promotion claimants against expected epoch 2; one atomic compare-and-swap must win epoch 3, the other must receive no token.
5. Rewind the stopped former primary with pg_rewind, rejoin it as a read-only standby, and verify the promoted event exists while the intentionally unreplicated old-primary tail is absent.
6. Wait for replay, perform a controlled switchover back to the original node, increment epoch 3 → 4, write a failback marker, rewind the other node and rejoin it as standby.
7. Assert one writable primary, one read-only standby and consistent epoch/active-writer state after failback.

**Pass criteria:** promotion refused while old primary is alive; old process stopped before promotion; standby promotion succeeds; stale token and expired lease fail closed; exactly one concurrent epoch claimant wins; pg_rewind rejoin succeeds; divergent unreplicated tail is absent; former primary is read-only after rejoin; controlled failback and second rewind succeed; final topology has exactly one writer.

**Critical limitations:** The process stop is a local CI fence simulation, not STONITH, host/storage fencing or watchdog. The writer-epoch row is replicated application data, not an independent quorum-backed DCS; it cannot stop a partitioned old primary from accepting local writes. The experiment intentionally loses one committed-but-unreplicated synthetic event to expose asynchronous replication's data-loss window. It does not test a real network partition, quorum loss, simultaneous live primaries, DCS outage, watchdog failure, regional failover, production traffic, RPO or RTO.

**References:** PostgreSQL 18 failover, hot standby and pg_rewind; Patroni lease/watchdog guidance; etcd atomic transactions, leases and linearizability.

**Status:** P-05C PR Integration [45533992674](https://github.com/tecpey/lottorito-platform/actions/runs/45533992674), P-05B regression Integration [45533992779](https://github.com/tecpey/lottorito-platform/actions/runs/45533992779), and Documentation Governance [45533992863](https://github.com/tecpey/lottorito-platform/actions/runs/45533992863) all passed on PR head `194c565c1471474a1d908efb3dfda89035d9d4cc`. Two divergent timelines and two real pg_rewind operations (35 MB and 67 MB), including discarding the second tail during failback, passed. PR #54 remains Draft and stacked on PR #53. No HA technology, vendor, topology, RPO/RTO or production readiness is approved.

### P-06 — End-to-end observability and privacy

**Question:** Can a synthetic affiliate/agent event be reconstructed from partner ingress through authentication, inbox, attribution, commission, outbox, worker, the real P-02 journal and reconciliation, without leaking secrets/PII or creating unbounded metric cardinality?

**Synthetic fixture:** PostgreSQL 18.7 with the existing P-02 ledger schema; one real balanced synthetic journal; nine W3C Trace Context-compatible spans; HMAC-derived opaque references; structured logs; 500 synthetic tenant identities aggregated into bounded metrics; tenant-scoped telemetry readers; audited forensic mapping; append-only privileged audit.

**Experiments:**
1. Post a real P-02 journal using Tenant A's runtime role and link the journal to the event/economic-effect trace references.
2. Build a parent-linked trace across ingress, authentication, inbox, attribution, commission, outbox, worker, ledger and reconciliation. Preserve trace context across the asynchronous boundary; do not put PII or credentials in traceparent/tracestate/baggage.
3. Keep raw tenant/actor/event/effect/journal identifiers out of general telemetry. Store HMAC-derived opaque references in spans/logs and raw mapping in a restricted forensic table.
4. Plant secret and PII canaries in in-memory event/exception input; assert they do not appear in spans, logs, metrics, alerts or audit. Normalize CR/LF event-name injection to a bounded validation failure.
5. Enforce RLS for spans/logs using authenticated database-role-to-tenant mapping. Prove cross-tenant reads return no rows and telemetry readers cannot access raw correlation mapping.
6. Require reason-coded forensic access in the same DB session before revealing raw mapping; record actor/action/target/reason/outcome in append-only audit.
7. Simulate 500 tenant identities while aggregating metrics only on bounded operation/outcome/product/reason labels; assert metric series count remains bounded and schema has no tenant/user/event/actor/journal identifier labels.
8. Seed five alert classes with severity, owner and stable runbook identifiers.

**Pass criteria:** actual P-02 journal is linked to nine spans; trace parent graph and async context are valid; source/effect/journal references correlate; all canaries/raw identifiers are absent from telemetry; baggage and log injection are neutralized; RLS enforces tenant scope; raw forensic mapping requires reason-coded audited access; audit is append-only; 500 tenants do not increase cardinality; all alert classes have owners/severity/runbook identifiers.

**Critical limitations:** The harness uses W3C-compatible IDs and OTel-style spans but does not integrate an OpenTelemetry SDK or send OTLP to a Collector. HMAC key is ephemeral CI material. No production retention, encryption, residency, sampling, collector hardening, export policy, alert delivery, SLO, legal/privacy approval or full telemetry-platform authorization is tested. Logs/traces/metrics/audit are not the financial ledger.

**References:** W3C Trace Context; OpenTelemetry context propagation and messaging conventions; OWASP Logging Cheat Sheet; Prometheus instrumentation/cardinality guidance; NIST SP 800-92 (published guide; Rev. 1 is not treated as final); OpenTelemetry Collector redaction processor maturity.

**Status:** P-06 PR Integration [45535315659](https://github.com/tecpey/lottorito-platform/actions/runs/45535315659) and Documentation Governance [45535315503](https://github.com/tecpey/lottorito-platform/actions/runs/45535315503) passed on PR head `9f30a2966ce77aca8a7df6acf8e803733bd723dd`. Nine spans linked the actual P-02 journal; 500 unique synthetic tenants produced four metric series; privacy, RLS, forensic audit and alert assertions passed. PR #55 remains Draft and stacked on P-05C PR #54. No production instrumentation, vendor, retention policy, legal basis or production readiness is approved.

### P-07 — Independent product composition

**Question:** Can Affiliate & Agent and Lottery be built, configured, deployed and operated independently while sharing only explicitly owned platform capabilities?

**Minimum fixture:** Synthetic product configurations, independent tenant/product entitlements, domain events and mock adapters; no live Lottery provider or real partner.

**Experiments:**
1. Build and run Affiliate-only composition without Lottery runtime dependency.
2. Build and run Lottery-only composition without Affiliate runtime dependency.
3. Disable one product and verify the other retains its declared critical journeys.
4. Test identity, tenant, finance, notifications and audit as shared capabilities with explicit ownership and authorization boundaries.
5. Attempt cross-product data access and event consumption without an explicit contract/entitlement.
6. Compare migrations, configuration, deployment artifacts and support operations for accidental coupling.

**Pass criteria:**
- Each product's declared core journey works without installing or enabling the other product.
- Shared capabilities have explicit interfaces, ownership, permissions and lifecycle.
- Cross-product access is denied by default and enabled only through an explicit contract.
- Product-specific migrations/configuration do not require unrelated product activation.
- Disabling one product does not corrupt the other's data or operations.
- White-label presentation does not remove Lottorito ownership, audit or technical traceability.

**Evidence:** separate build/run records, dependency graph, configuration matrix, negative authorization tests, migration inventory and independent-product operational checklist.

**Execution evidence (2026-11-25):**
- **P-07A — Product boundaries:** [PR #56](https://github.com/tecpey/lottorito-platform/pull/56), head 3932c1fa...; Integration [45569616972](https://github.com/tecpey/lottorito-platform/actions/runs/45569616972) and Documentation Governance [45569616782](https://github.com/tecpey/lottorito-platform/actions/runs/45569616782) passed. The synthetic manifest/validator proves logical dependency constraints, not real application import/build isolation.
- **P-07B — Shared platform and trust boundaries:** [PR #57](https://github.com/tecpey/lottorito-platform/pull/57), head a29bb2c5...; Integration [45570609387](https://github.com/tecpey/lottorito-platform/actions/runs/45570609387) and Documentation Governance [45570609463](https://github.com/tecpey/lottorito-platform/actions/runs/45570609463) passed. The synthetic contract/authorization fixtures do not prove production IAM, RLS or event-broker authorization.
- **P-07C — Independent lifecycle:** [PR #58](https://github.com/tecpey/lottorito-platform/pull/58), head 7d349789...; Integration [45571662643](https://github.com/tecpey/lottorito-platform/actions/runs/45571662643) and Documentation Governance [45571662650](https://github.com/tecpey/lottorito-platform/actions/runs/45571662650) passed; 41 tests passed. The lifecycle fixture does not prove independent production binaries, deployment units or migrations.
- All three PRs remain Draft, open and unmerged. P-07 has passed its three stated synthetic slices; this is not a production architecture approval or proof of live product independence.

### P-08 — Deployment, health gate and rollback

**Question:** Can an immutable artifact be promoted safely with controlled secrets injection, health verification and a tested rollback/roll-forward path?

**Minimum fixture:** Non-production environments, synthetic data, generated secrets, immutable build artifact and at least two application versions.

**Experiments:**
1. Build once and promote the same artifact digest across test/staging-like environments.
2. Inject secrets at runtime and scan artifacts, logs and build metadata for leakage.
3. Exercise readiness/liveness and dependency health gates before traffic or worker activation.
4. Simulate failed rollout, unhealthy worker, incompatible migration and partial deployment.
5. Roll back application code while preserving compatible data; exercise forward repair where rollback is unsafe.
6. Verify deployment audit, approvals, artifact provenance and separation of duties.

**Pass criteria:**
- The promoted artifact is immutable and its digest is traceable.
- No credential appears in source, artifact, image metadata, logs or test output.
- Traffic/worker activation is blocked when critical health gates fail.
- Rollback/forward procedures are tested and do not corrupt financial or tenant state.
- Deployment is attributable and auditable; production promotion remains approval-gated.
- No public exposure or production deployment is part of this experiment.

**Evidence:** artifact digest, deployment manifest, secret scan, health-check timeline, failure/rollback transcript, audit record and operator runbook.

**Execution evidence (2026-11-25):** [PR #59](https://github.com/tecpey/lottorito-platform/pull/59), exact current PR head `94320c62f1997cd3e7ba58fe74e3049ac30414b7`; latest code-bearing revision `d0e120a2afecd966c4f4867438b16b1b9ff54479`. Integration [45602775479](https://github.com/tecpey/lottorito-platform/actions/runs/45602775479) and independent repeat [45602765868](https://github.com/tecpey/lottorito-platform/actions/runs/45602765868) both passed on the exact current head: compile, deterministic double-build byte comparison and 46/46 tests with zero failures/skips. Both artifacts had SHA-256 `f02fe8ad957ab9cf6b19c64d7f57cdac66edc86744b01dd9c5c2384c3c1c076c`. Documentation Governance [45602775407](https://github.com/tecpey/lottorito-platform/actions/runs/45602775407) passed on the same head. The Persian/English P-08 scope, acceptance criteria and limitations were manually compared. PR #59 remains Draft/open/unmerged while stacked on unmerged P-07C PR #58. The fixture is not a production deployment, signed SLSA attestation, real secret manager, database migration or financial-ledger proof.
## 5. Cross-prototype acceptance rules

All prototypes must:
- Use isolated synthetic data and non-production credentials.
- Test both expected and adversarial/failure paths.
- Record reproducible commands, configuration and exact software versions.
- Include at least one negative test for authorization, integrity or safe failure.
- Report limitations and untested boundaries explicitly.
- Avoid converting a prototype outcome into an owner decision without an ADR update.

A prototype is **Pass** only if all mandatory criteria for its stated scope pass. Partial success is **Inconclusive** or **Fail**, not “mostly production-ready.” Any exception needs an accountable owner, compensating control, expiry date and recorded decision.

## 6. Execution order and dependencies

1. P-01 tenant boundary: establish context and isolation assumptions before shared data paths.
2. P-02 financial transaction: establish posting invariants and idempotency identity.
3. P-03 provider/event delivery: build on the event and financial invariants.
4. P-04 schema evolution: exercise representative domain, event and ledger structures.
5. P-05 recovery: restore the stateful foundations and reconcile.
6. P-06 observability/privacy: instrument and verify the critical paths and failure cases.
7. P-07 independent product composition: verify bounded-context and packaging independence.
8. P-08 deployment/rollback: promote and recover the selected candidate architecture safely.

The sequence may be adjusted when dependencies require it, but every prototype remains required unless the owner records an explicit waiver.

**Current evidence reconciliation (2026-11-25):** P-01 and P-02 have passing synthetic slices but remain partial against their broader acceptance scope. P-03 has passing provider-delivery and outbox slices plus the new P-03C integrated bridge; P-03 remains partial until inbound provider events are connected to P-02 posting and reconciliation. P-04, P-05A/B/C, P-06, P-07A/B/C and P-08 have passing synthetic evidence within their explicitly stated scopes. PRs #41 and #50–#60 remain open Draft/unmerged as applicable; no merge or production deployment is implied.

**Recommended next experiment:** P-03D — provider inbox to idempotent P-02 posting and P-03C outbox. It should validate signature/timestamp/replay controls, durable inbox acceptance before HTTP acknowledgement, provider-event-to-canonical-effect mapping, one financial posting per provider event, atomic inbox-processing/posting/outbox state, retry/dead-letter/replay and reconciliation. It must not introduce commission/NGR rules or real provider credentials; those require separate owner decisions.
## 7. Experiment report template

For each P-0x record:
- Decision and accountable owner:
- Hypothesis and alternatives:
- Candidate/version/configuration:
- Environment and topology:
- Synthetic data profile:
- Scenario IDs (LOT-QA-001):
- Commands and procedure:
- Expected result and pre-agreed threshold:
- Actual result and raw evidence links:
- Pass / Fail / Inconclusive / Not run:
- Failure modes and limitations:
- Cost and operational burden:
- Security/privacy/legal implications:
- Recommendation and confidence:
- Decision required / ADR update:
- Reviewer, date and expiry of any exception:

## 8. Completion gate

The prototype phase is complete only when all eight experiments have reproducible reports, mandatory invariants pass or have explicit owner-approved exceptions, risks and trade-offs are recorded, and the relevant technology ADRs are updated with evidence. This does not itself approve a technology stack, production readiness, market activation, merge or deployment.

## 9. Related documents

- LOT-QA-001 — architecture quality attributes and release gates.
- LOT-TECH-ADR-001 — technology, deployment and reliability decision framework.
- LOT-TEN-001 — tenant isolation model.
- LOT-FIN-POST-001 — financial posting and reconciliation.
- LOT-SEC-TM-001 — threat model.
- LOT-EVENT-001 — canonical event contract.
- LOT-OPS-001 — verified project status.

**Status reminder:** the plan remains proposed. The partial P-01 HTTP/PostgreSQL RLS slice on PR #36 passed 20 defined CI tests in run [45412556456](https://github.com/tecpey/lottorito-platform/actions/runs/45412556456) on code head `f53caa4e801c9eeed94dfe706e03c6dfcf02a660`, using the committed npm lockfile and SHA-pinned GitHub Actions. It covers tenant-scoped async jobs, atomic outbox/dispatch writes, concurrent dispatcher claims, Ed25519 envelopes, worker-side membership re-authorization and a comparative per-tenant LOGIN-role/session_user RLS model across records, membership and jobs, including SECURITY DEFINER owner/search_path and temporary-schema shadowing checks, plus deterministic two-connection proof that membership revocation waits behind an in-flight `FOR SHARE` transaction. This does not pass the full P-01 experiment: secure credential brokering, pool scaling, cache/object storage/search/reporting, support/break-glass, load and recovery remain untested. The shared-role custom-GUC trust limitation is explicitly demonstrated. No technology approval is claimed.


**Current P-04 experiment (2026-11-24):** Draft PR #51 on branch spike/p04-schema-evolution, based on P-03 head 45b37700cb2b9ad633158ba8d5f00b8c7f0553d5. The synthetic PostgreSQL candidate covers v1/v2 writer compatibility, additive expand, tenant-scoped resumable backfill, migration checksum/idempotency, lock-timeout failure, invalid concurrent-index recovery, staged constraint validation and a non-destructive contract rehearsal. Integration run 45471750215 passed 7 tests on head 15c536e5be2f61b1805191f5977a46b17eaf1971 and Documentation Governance run 45471750133 passed on the same head. This remains a synthetic experiment; no production migration, zero-downtime claim or technology approval is implied.

## P-03C/P-03D evidence and stack reconciliation — 2026-11-25

- P-03C links the immutable P-02 ledger outbox to tenant-scoped delivery state. P-03D connects signed provider inbox acceptance to atomic P-02 posting and P-03C delivery state. This completes the current synthetic inbound/outbound provider-to-ledger integration slice, not every P-03 platform requirement or production provider integration.
- P-03D regression coverage includes raw-body HMAC verification, timestamp freshness, canonical Base64, bounded body/header/configuration limits, trusted installation and database identity, durable inbox acceptance, duplicate/conflict handling, atomic posting/outbox/delivery, retry/dead-letter/quarantine, lease fencing, product isolation, reconciliation and database-enforced inbox-state invariants.
- PR #60 P-03C head 32b34f4c7c67b12874cdf6a14a2788d9a2f4c6dc passed 15 tests in [45576594884](https://github.com/tecpey/lottorito-platform/actions/runs/45576594884). PR #61 P-03D current head b75a2e128c4289f18366a52bbb50c07f6b62c136 passed P-02 25/25 in [45620428866](https://github.com/tecpey/lottorito-platform/actions/runs/45620428866), P-03C 15/15 and P-03D 22/22 in [45620428553](https://github.com/tecpey/lottorito-platform/actions/runs/45620428553), and Documentation Governance in [45620428404](https://github.com/tecpey/lottorito-platform/actions/runs/45620428404). All remain synthetic; no provider, KMS, transport, accounting policy or production migration is approved.
- P-04 PR #51 remains on P-03 PR #50, not on PR #60/#61. Current P-04 head 016695c0b8b6f06fb91c563338f1e0fd6d928f72 passed 8/8 tests in [45620775017](https://github.com/tecpey/lottorito-platform/actions/runs/45620775017); Documentation Governance [45620774995](https://github.com/tecpey/lottorito-platform/actions/runs/45620774995) passed.
- PRs #51–#59 form the P-04–P-08 stack; PRs #60–#61 form the P-03C/P-03D stack. Both diverged from common P-03 head 45b37700cb2b9ad633158ba8d5f00b8c7f0553d5. P-04 is an isolated schema/database fixture and does not import P-02/P-03 schema, but shared governance/status files overlap. Reconcile ancestry and shared documentation deliberately, then run the full P-02/P-03C/P-03D/P-04–P-08 regression on one candidate branch. No blind rebase, retarget, merge or deployment is authorized.\n\n## P-09 — Cross-Prototype Contract & Recovery Integration (2026-11-25)\n\nP-09A is open as Draft PR [#68](https://github.com/tecpey/lottorito-platform/pull/68), based on candidate head `c7f9ffa1f499fbd34d260b2aa6d3122d32e1ac7f`. It introduces ADR-009, the machine-readable identity contract, a standard-library validator and focused tests. Proposed scope distinguishes product IDs `affiliate_agent`/`lottery` from platform scope `lottorito`; `shared` remains an ambiguous legacy value. The validator is not yet wired into P-02–P-08. P-06, P-08, P-07B and P-05B integration remain the next implementation slices. No merge, production migration or deployment is authorized.\n

### P-09B execution update (2026-11-25)

The P-06 correlation map, forensic grant and forensic view now bind tenant + scope kind + scope ID + source-event ID + trace ID. The synthetic regression reuses one source UUID and trace ID in Affiliate and Lottery for the same tenant and proves reciprocal forensic isolation. P-06 CI [45628562800](https://github.com/tecpey/lottorito-platform/actions/runs/45628562800) passed on branch head `109530985a00bd158866e45a8c11e3bb5f520f53`. This closes only P-09B's P-06 slice; P-05B/P-07B/P-08 remain open.

## P-09C — Product-aware deployment artifacts and provenance (2026-11-25)

P-08 is no longer Affiliate-only in its synthetic build path. Product is an explicit allow-listed input; the selected product is bound into artifact bytes, release metadata, provenance external parameters and deployment lifecycle checks. CI [45629980686](https://github.com/tecpey/lottorito-platform/actions/runs/45629980686) passed 53/53 tests, including product-bound builds and cross-product promotion/rollback rejection. P-09C closes only the P-08 slice. P-05B recovery and P-07B canonical event mapping remain outstanding.

## P-09D — Canonical event contract mapping (2026-11-25)

P-07B's producer/consumer contract now carries canonical tenant UUID, product scope bound to the authenticated producer, source-event UUID, schema version and W3C traceparent. Its accepted dispatch result exposes `(tenant_id, scope_kind, scope_id, source_event_id)` plus trace ID for P-06 correlation. Synthetic tenant fixtures were normalized to UUIDs. P-07B CI [45631269584](https://github.com/tecpey/lottorito-platform/actions/runs/45631269584) passed 42/42 tests. Platform-originated events remain outside the product-service event profile. P-05B shared-record recovery is the remaining major cross-prototype integration gate.

## P-09E — Shared-record recovery proof (2026-11-25)

P-09E now passes on exact candidate head 73d7d0daa46e6a019020fc25ace315836d270a6f: P-05 workflow [45635972222](https://github.com/tecpey/lottorito-platform/actions/runs/45635972222) and Documentation Governance [45635972312](https://github.com/tecpey/lottorito-platform/actions/runs/45635972312). The recovery experiment applies the exact P-02/P-03C/P-03D SQL chain, backs up the database physically, verifies the backup, restores a second cluster and replays actual P-03D provider-inbox records through P-02 post_journal. It proves transaction rollback after injected failure, idempotent retries, same-source-UUID separation across product/tenant scopes, product/tenant RLS after restore, balanced journals, atomic outbox delivery-state creation and zero provider-ledger reconciliation exceptions. The legacy P-05B simplified fixture remains separate. Aggregate ordering, concurrent lease fencing, full Node worker orchestration and production recovery design are not claimed by this slice.

## P-09F — Concurrent worker and cross-scope proof (2026-11-25)

P-03C/P-03D CI [45637659485](https://github.com/tecpey/lottorito-platform/actions/runs/45637659485) passed on 2b393cc8c41226a20333f34559ac6952883901a3: 15/15 P-03C and 25/25 P-03D tests. Three P-09F tests use the real Node.js 26 provider worker on PostgreSQL 18.7: single-winner concurrent inbox claim/process; stale/current lease-token fencing under concurrent processing; and same provider event/source UUID processed independently across Affiliate, Lottery and a second tenant with one journal/outbox/delivery per scope and zero reconciliation exceptions. P-05/P-09/P-06/P-07B/P-08/P-05C and Documentation Governance also passed on the same head (45637659268, 45637659215, 45637659351, 45637659213, 45637659193, 45637659194, 45637659297). This closes the first P-09F concurrency slice only; aggregate ordering and direct Node-worker replay on the P-09E restored cluster remain open.
