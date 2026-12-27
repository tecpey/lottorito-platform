<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../assets/logo/wordmark-dark.svg">
    <img src="../../assets/logo/wordmark.svg" alt="Lottorito" width="240">
  </picture>
</p>

# Lottorito — English Documentation

**Document ID:** LOT-DOC-INDEX-EN-001 | **Version:** 2.4.6 | **Status:** Maintained index

This directory is the authoritative English documentation space for Lottorito. The Persian documentation under docs/fa/ is equally authoritative.

## Product direction

Until automated CI validation is implemented, reviewers must manually verify parity between both language versions for every change.

Official brand assets and usage rules: [assets/logo](../../assets/logo/README.md).
Lottorito's strategic direction is a global, modular, API-first, multi-tenant infrastructure platform supporting two independently usable product families:

1. **Affiliate & Agent Infrastructure** — partner programs, affiliate and agent networks, campaign tracking, attribution, commission policies, financial records, reconciliation, and operational reporting.
2. **Lottery Infrastructure** — provider-neutral lottery integrations and lifecycle capabilities for catalogs, tickets, results, validation, claims, prizes and settlement, subject to separate product, legal, provider and implementation gates.

Shared foundations may include identity and access, tenant management, API contracts, partner adapters, event processing, ledger and finance controls, notifications, audit, reporting and operations. This is strategic direction, not proof of implementation or release approval.

## Documentation coverage and maturity

LOT-PROD-001 and LOT-ARCH-001 remain early Affiliate-led drafts, not complete cross-product requirements or approved architecture. LOT-LOTTERY-001 and LOT-LOTINT-001 are discovery proposals, not provider compatibility or launch approval. LOT-DOM-001, LOT-TEN-001 and LOT-EVENT-001 are proposed architecture contracts, not physical schema or implemented services.

LOT-FIN-POST-001 defines proposed financial posting and reconciliation controls; it is not an accounting policy or permission to custody or pay funds. LOT-SEC-TM-001 is a proposed threat model, not a penetration test or security certification. LOT-API-001 is a proposed API contract baseline, not an implemented or published API. LOT-QA-001 defines proposed measurable quality scenarios and release gates; thresholds remain TBD pending approval. LOT-TECH-ADR-001 defines a proposed decision framework for technology, deployment, reliability, observability and data lifecycle; no stack or vendor is approved. LOT-PROVIDER-EVAL-001 defines a proposed cross-product evidence, RFI, due-diligence and provider approval process; no provider is selected.

## Documentation map

| Area | Document | Purpose |
|---|---|---|
| Product | [Vision & PRD](product/vision-and-prd.md) | Initial Affiliate-led requirements draft |
| Product | [Lottery PRD](product/lottery-prd.md) | Proposed Lottery discovery baseline |
| Product | [Glossary](product/glossary.md) | Shared domain terminology |
| Architecture | [System architecture](architecture/system-architecture.md) | Initial architecture proposal |
| Architecture | [Domain model & logical ERD](architecture/domain-model-and-erd.md) | Proposed ownership and logical relationships; not physical schema |
| Architecture | [Tenant isolation model](architecture/tenant-isolation-model.md) | Proposed identity/context and isolation controls |
| Architecture | [Technology, deployment & reliability ADRs](architecture/technology-deployment-adrs.md) | LOT-TECH-ADR-001; proposed decision framework, no stack/provider approved |
| Architecture | [Quality attributes](architecture/quality-attributes.md) | LOT-QA-001; proposed measurable quality scenarios and release gates, thresholds TBD |
| Commission | [Commission engine](commission/commission-engine.md) | Versioned commission concepts and open policy choices |
| Finance | [Wallet & ledger](finance/wallet-and-ledger.md) | Initial ledger principles and open mappings |
| Finance | [Posting & reconciliation model](finance/financial-posting-and-reconciliation.md) | LOT-FIN-POST-001; proposed accounting controls, states and reconciliation |
| Finance | [Wallet domain and balance contract](finance/wallet-domain-contract.md) | LOT-WALLET-001; proposed ownership, wallet classes, typed units, balance projections, holds, transfers and ledger boundary; no custody/payment/payout approval |
| Finance | [Payout, withdrawal and disbursement contract](finance/payout-withdrawal-contract.md) | LOT-PAYOUT-001; proposed customer withdrawal, commission/prize disbursement, beneficiary verification, approvals, holds, provider execution and reconciliation; no payout authorization |
| Partners | [Affiliate integration contract](partners/integration-contract.md) | LOT-INT-001; initial partner-event and adapter boundary; actual partner API and sandbox not verified |
| Partners | [Affiliate & Agent API capability contract](partners/affiliate-agent-api-contract.md) | LOT-AFFILIATE-API-001; proposed program, membership, hierarchy, campaign, referral, attribution, partner-event, commission and reporting API inventory |
| Partners | [Initial customer pilot & delivery plan](partners/initial-customer-pilot-and-delivery-plan.md) | LOT-CUSTOMER-PILOT-001; owner-directed RaidenBet scope limited to Advanced Affiliate & Agent and Live Chat Widget, with customer review and controlled API handoff gates |
| Partners | [Lottery provider contract](partners/lottery-provider-contract.md) | Proposed provider-neutral Lottery lifecycle |
| Partners | [Provider evaluation standard](partners/provider-evaluation-standard.md) | LOT-PROVIDER-EVAL-001; proposed cross-product evidence, RFI, hard gates and decision process |
| Security | [Security baseline](security/security-baseline.md) | Initial security requirements |
| Security | [Threat model](security/threat-model.md) | LOT-SEC-TM-001; proposed trust boundaries, abuse cases and controls |
| Engineering | [API resource specification](engineering/api-resource-specification.md) | LOT-API-001; proposed API, auth, error, pagination and webhook conventions |
| Engineering | [API platform and developer experience](engineering/api-platform-and-developer-experience.md) | LOT-API-PLATFORM-001; proposed control/data planes, app registration, entitlement catalog, credentials, webhooks, SDKs, Developer Portal, sandbox, metering and lifecycle governance |
| Engineering | [Canonical event contract](engineering/canonical-event-contract.md) | Proposed event envelope and delivery semantics |
| Architecture | [Global localization standard](architecture/global-localization-standard.md) | LOT-I18N-001; 12 launch languages and equal quality gates |
| Architecture | [Live chat and customer communications](architecture/live-chat-and-communications.md) | LOT-COMMS-001; multilingual support and human handoff |
| Architecture | [Unified multi-tenant B2B2C platform architecture](architecture/unified-b2b2c-platform-architecture.md) | LOT-PLATFORM-001; proposed B2B/B2C/white-label experiences, tenants, identity, dashboards, wallet, payments, chat, security and delivery roadmap |
| Architecture | [Payment orchestration and provider adapter contract](architecture/payment-orchestration-contract.md) | LOT-PAYMENT-001; proposed provider-neutral intents/attempts, adapters, callbacks, routing, refunds, settlement and reconciliation; no provider selected |
| Product | [Role-based dashboards and workspace blueprint](product/role-based-dashboards-blueprint.md) | LOT-DASH-001; detailed workspaces for Platform, Tenant, White-Label, Affiliate/Agent, Support, Finance, Compliance and B2C, with journeys, KPIs and acceptance tests |
| Product | [First-party B2C application PRD](product/first-party-b2c-app-prd.md) | LOT-B2C-PRD-001; dedicated B2C tenant, customer journeys, eligible module composition, wallet/payments/payouts, chat, support, localization and release gates |
| Architecture | [Tenant, identity, membership and authorization model](architecture/tenant-identity-authorization-model.md) | LOT-IAM-TENANT-001; tenant lifecycle, principal/membership model, RBAC/ABAC, dashboard access matrix, isolation and security acceptance tests |
| Architecture | [Embeddable chat module](architecture/embeddable-chat-module.md) | LOT-CHAT-WIDGET-001; reusable first-party and third-party widget, secure session bootstrap and API contract |
| Architecture | [Future gaming domains and provider strategy](architecture/future-gaming-domains-and-provider-strategy.md) | LOT-GAMING-STRATEGY-001; future Sportsbook, Live Casino and E-Gaming taxonomy, provider RFI and regulatory gates |
| Architecture | [Bidirectional chat translation](architecture/chat-bidirectional-translation.md) | LOT-CHAT-TRANSLATION-001; per-participant language preferences and recipient-language translation |
| Architecture | [Chat translation language registry](architecture/chat-translation-language-registry.md) | LOT-CHAT-LANG-001; all 12 locales, 132 directed pairs and future locale onboarding |
| Architecture | [Chat translation provider evaluation](architecture/chat-translation-provider-evaluation.md) | LOT-CHAT-TRANSLATION-EVAL-001; provider shortlist, benchmark protocol and release gates |
| Architecture | [132-direction chat translation qualification](architecture/chat-translation-132-direction-qualification.md) | LOT-CHAT-QUAL-001; pair-level qualification, MQM human review, sampling and release gates |
| Architecture | [Chat translation reference corpus](architecture/chat-translation-reference-corpus.md) | LOT-CHAT-CORPUS-001; intent-first multilingual authoring, gold references, challenge vs representative sampling |
| Architecture/Data | [Chat translation challenge cases](architecture/chat-translation-challenge-cases.csv) | 48 synthetic scenario seeds across six risk-oriented families; not yet localized or gold-reviewed |
| Architecture/Data | [132-direction pair matrix](architecture/chat-translation-132-direction-matrix.csv) | Machine-readable inventory; all 132 directions start unassessed and disabled |
| Architecture | [Growth content automation](architecture/growth-content-automation.md) | LOT-GROWTH-001; multilingual SEO/GEO/AEO and channel workflow |
| Architecture | [Smart notifications](architecture/smart-notifications.md) | LOT-NOTIF-001; policy-gated inbox and delivery |
| Engineering | [Architecture prototype and evidence plan](engineering/architecture-prototype-plan.md) | LOT-PROT-001; eight required experiments and acceptance evidence |
| Engineering | [P-01 tenant isolation experiment](engineering/prototypes/p01-tenant-isolation.md) | LOT-PROT-P01-001; partial HTTP/PostgreSQL RLS and async-job experiment; 20 CI tests passed on the parent PR head; full P-01 remains inconclusive |
| Engineering | [P-01 support access prototype](engineering/prototypes/p01-support-breakglass.md) | LOT-PROT-P01-SUPPORT-001; scoped, time-bound, read-only support access with append-only audit; 26 CI tests passed on PR #39, synthetic-only and not production-ready |
| Engineering | [P-01 secondary data-plane isolation](engineering/prototypes/p01-data-plane-isolation.md) | LOT-PROT-P01-DATA-001; cache/object/search/reporting tenant boundaries; 30 CI tests passed on PR #42; synthetic adapters only, provider behavior unverified |
| Engineering | [P-01 tenant credential and pool broker](engineering/prototypes/p01-tenant-pool-broker.md) | LOT-PROT-P01-POOL-001; trusted tenant credential resolution, bounded pools, DB identity verification, lease-safe eviction/revocation/shutdown; 48 CI tests passed on PR #49, synthetic-only and P-01 remains partial |
| Engineering | [P-02 tenant-bound double-entry ledger](engineering/prototypes/p02-ledger-posting.md) | LOT-PROT-P02-001; exact integer amounts, per-currency balancing, immutable journal, request/effect idempotency, hardened SECURITY DEFINER boundary and transactional outbox; 25 CI tests passed on PR #46, synthetic only |
| Engineering | [P-03 tenant-scoped outbox delivery](engineering/prototypes/p03-outbox-delivery.md) | LOT-PROT-P03-001; leased relay, bounded retries/dead-letter, stale-worker fencing, idempotent consumer inbox; 10 CI tests passed on PR #50, synthetic only |
| Engineering | [P-04 schema evolution and compatibility](engineering/prototypes/p04-schema-evolution.md) | LOT-PROT-P04-001; additive expand, old/new app/worker compatibility, resumable tenant-scoped backfill, migration checksum, lock-timeout and concurrent-index recovery; 7 CI tests passed on PR #51, synthetic only |
| Engineering | [P-03C ledger outbox integration](engineering/prototypes/p03-ledger-outbox-integration.md) | LOT-PROT-P03C-001; connects P-02 immutable ledger_outbox to P-03 tenant-scoped delivery state in one PostgreSQL transaction; 15 CI tests passed on PR #60, synthetic-only |
| Engineering | [P-03D provider inbox to ledger integration](engineering/prototypes/p03-provider-ledger-integration.md) | LOT-PROT-P03D-001; signed provider inbox, atomic product-scoped P-02 posting + P-03C outbox; 22 P-03D, 15 P-03C and 25 P-02 CI tests passed on PR #61 head `b75a2e12`; synthetic only |
| Engineering | [P-03 provider event delivery](https://github.com/tecpey/lottorito-platform/pull/41) | Parallel provider-ingress/delivery experiment; 22 synthetic tests reported on PR #41; remains separate from P-02 posting |
| Engineering | [P-05A backup, restore and PITR](engineering/prototypes/p05-backup-restore-recovery.md) | LOT-PROT-P05A-001; physical backup, WAL archive, manifest validation and PITR drills; synthetic recovery proof |
| Engineering | [P-05B object, key and event recovery](engineering/prototypes/p05b-object-key-event-recovery.md) | LOT-PROT-P05B-001; object checksum, wrapped-key failure, ordered replay, idempotency and ledger reconciliation; synthetic recovery proof |
| Engineering | [P-05C failover, fencing and failback](engineering/prototypes/p05c-failover-fencing-failback.md) | LOT-PROT-P05C-001; replication divergence, fencing epochs, rewind and failback; synthetic HA proof, no production RPO/RTO claim |
| Engineering | [P-06 observability and privacy](engineering/prototypes/p06-observability-privacy.md) | LOT-PROT-P06-001; trace/log correlation, HMAC references, tenant RLS, audited forensic access and cardinality controls; synthetic-only |
| Engineering | [P-07A product boundaries](engineering/prototypes/p07a-product-isolation.md) | LOT-PROT-P07A-001; product dependency graph and deny-by-default shared capability ownership; synthetic architecture proof |
| Engineering | [P-07B shared platform and trust boundaries](engineering/prototypes/p07b-shared-trust-boundaries.md) | LOT-PROT-P07B-001; shared capability ownership, contract and authorization boundaries; synthetic security proof |
| Engineering | [P-07C independent product lifecycle](engineering/prototypes/p07c-independent-lifecycle.md) | LOT-PROT-P07C-001; product activation, schema/configuration isolation, promotion/rollback and white-label traceability; 41 CI tests passed, synthetic-only |
| Engineering | [P-08 deployment, health gates and rollback](engineering/prototypes/p08-deployment-health-rollback.md) | LOT-PROT-P08-001; deterministic artifact, provenance consistency, runtime-only secrets, health gates and schema-aware recovery; 45 CI tests passed on PR #59, synthetic-only |
| Engineering | [Agent operating manual](engineering/agent-operating-manual.md) | Low-context task routing and handoff |
| Engineering | [Decision register](engineering/decision-register.md) | Owner directions, proposals and unresolved decisions |
| Engineering | [P-10A production-readiness baseline](engineering/prototypes/p10a-production-readiness-baseline.md) | LOT-PROT-P10A-001; verified PR ancestry, exact-head CI, synthetic limitations and P-10B–P-10F migration/operations gates |
| Engineering | [P-10B read-only source inventory protocol](engineering/prototypes/p10b-read-only-source-inventory.md) | LOT-PROT-P10B-001; scoped read-only authorization, PostgreSQL metadata-only query template, lineage and ambiguity register; no source access executed |
| Engineering | [P-10C staged migration architecture](engineering/prototypes/p10c-migration-architecture.md) | LOT-PROT-P10C-001; source-neutral migration patterns, single-writer coexistence, resumable/idempotent backfill, financial reconciliation, cutover fencing and state-dependent recovery; no source/target selected or migration authorized |
| Engineering | [P-10D security and governance architecture](engineering/prototypes/p10d-security-governance-architecture.md) | LOT-PROT-P10D-001; Zero Trust, scoped authorization, end-to-end tenant isolation, RLS/runtime-role controls, workload identity, secrets/key lifecycle, audit, privacy and security verification; design only, no deployed controls assessed |
| Engineering | [Project status](engineering/project-status.md) | Verified state and continuation point |
| Engineering | [Roadmap](engineering/roadmap.md) | Proposed delivery sequence and gates |

## Automated documentation checks

The structural validator at [scripts/check_docs.py](../../scripts/check_docs.py) checks paired Markdown paths, stable and unique document IDs, level-one titles, version/status metadata, and relative local links. GitHub Actions runs it through the [Documentation Governance workflow](../../.github/workflows/docs-governance.yml). These checks do not establish semantic translation parity; human review remains mandatory. A prior P-08 PR #59 documentation revision (`1046b525...`) passed Documentation Governance in run [45577321154](https://github.com/tecpey/lottorito-platform/actions/runs/45577321154); consult PR #59 for the latest exact-head result. This is structural/link validation, not semantic translation certification.

## Evidence and status discipline

The repository remains documentation-first. A document or design does not prove implementation. Unless repository and test evidence supports it, do not represent application code, database schema, provider connectivity, sandbox certification, financial processing, payout, automated CI or production deployment as complete.

Use explicit states: **Proposed**, **Implemented**, **Verified** and **Blocked**. A claim of Verified must identify the behavior, test/evidence, commit and environment.

## Bilingual synchronization

Every meaningful change under docs/en/ must be made in the same branch and pull request as its semantically equivalent docs/fa/ counterpart. Review parity for formulas, amounts, constraints, statuses, examples, acceptance criteria and security requirements—not merely file existence.

## Governance

Read repository-root [AGENTS.md](../../AGENTS.md). Use a working branch and pull request. Do not merge, deploy, change repository settings or perform destructive operations without explicit owner authorization.


## Live Chat translation assurance
- [Reference corpus and challenge-suite specification](architecture/chat-translation-reference-corpus.md) and [case-level test-contract catalogue](architecture/chat-translation-test-contracts.md) define the evidence model. The 48-row [test-contract CSV](architecture/chat-translation-test-contracts.csv) is specified but not executed; locale-native fixtures, human references and a runtime harness remain pending.

- [Semantic atomization and context-fixture specification](architecture/chat-translation-semantic-atoms.md), [84 structured semantic atoms](architecture/chat-translation-semantic-atoms.json), and [four ordered context fixtures](architecture/chat-translation-context-fixtures.json) define the semantic test oracle; they are not locale-native gold data or execution evidence.

- [Annotator handbook and calibration protocol](architecture/chat-translation-annotator-handbook.md) and [12 anchor specifications](architecture/chat-translation-annotation-anchors.csv) define human review and calibration; no locale-specific calibration has been run.


## Live Chat localization quality
- [LOT-CHAT-LOCALE-AUTHORING-001 — Locale-native source authoring briefs](architecture/chat-translation-locale-authoring.md): intent-first independent source realization for all 12 locales; no native content or locale approval is claimed.

- [LOT-CHAT-AUTHOR-QUALIFICATION-001 — Author and reviewer qualification](architecture/chat-translation-author-qualification.md): role-scoped evidence-based qualification; no candidate is assessed or approved.


## Live Chat qualification assessment
- [LOT-CHAT-QUALIFICATION-ASSESSMENT-001 — Qualification assessment blueprint](architecture/chat-translation-qualification-assessment.md) and [machine-readable role/task blueprint](architecture/chat-translation-qualification-assessment.json): four separate role instruments, validity/reliability/fairness evidence, secure item-bank boundary and pilot-first thresholds; no candidate or locale is approved.


### Live Chat AI translation engine
- [LOT-CHAT-AI-ENGINE-001 — AI translation engine architecture](architecture/chat-ai-translation-engine.md) — proposed provider-neutral engine, OpenAI Responses API evaluation candidate, model benchmark governance and privacy/cost/fallback controls. No model or runtime approved.


### Live Chat model benchmark
- [LOT-CHAT-MODEL-BENCHMARK-001 — controlled model benchmark protocol](architecture/chat-model-benchmark.md) and [machine-readable protocol registry](architecture/chat-model-benchmark.json): paired, blinded, risk-based model comparison with human MQM, critical invariants, uncertainty and cost-per-accepted-translation; not executed and no model approved.


## Affiliate G09 decision records

- [Affiliate ADR-001 — Durable WorkItem Claim, Lease & Fencing](engineering/adr-001-workitem-claim-lease-fencing.md) — proposed temporal protocol; owner approval and independent review pending.
- [Affiliate ADR-002 — Atomic Ingress Acceptance & Unknown-Commit Reconciliation](engineering/adr-002-atomic-ingress-acceptance-reconciliation.md) — proposed atomic InboxReceipt + WorkItem acceptance, unknown-commit reconciliation, crash matrix and open owner decisions; no runtime authorization.


- [Affiliate G09-A11 — ADR-002 Adversarial Design Review](engineering/affiliate-g09-a11-adr002-adversarial-review.md) — same-workflow self-review; eight material findings and nine proposed NOT RUN subcases; independent review pending; no runtime authorization.

- [Affiliate G09-A12 — ADR-002 Independent Review Package](engineering/affiliate-g09-a12-adr002-independent-review-package.md) — reviewer-ready challenge protocol and evidence matrix; independent review NOT PERFORMED; all A11 findings remain OPEN; no runtime authorization.

- [Affiliate G09-A13 — Contract Validation Assurance Review](engineering/affiliate-g09-a13-contract-validation-assurance-review.md) — same-author review of exact-head CI scope, security/scope assertions, AsyncAPI dialect, dependency reproducibility, extension constraints and UNKNOWN response semantics; findings OPEN.

- [Affiliate G09-A14 — Contract Validation Hardening & Response-State Alignment](engineering/affiliate-g09-a14-contract-validation-hardening.md) — exact operation security/scope manifest, CloudEvents profile, AsyncAPI dialect guard, reproducible lockfiles and 11-root/53-fixture coverage; technical hardening verified on exact head `736390f86ab425a8c273dcf254cc5974e9eb55ae`; runtime/owner decisions remain open.


- [Affiliate G09-A15 — ADR-002 Persistence Proof Readiness & Owner Decision Matrix](engineering/affiliate-g09-a15-persistence-proof-readiness.md) — candidate-neutral proof obligations, 12 owner decisions, 12 deterministic proof schedules, independent evidence contract and staged gates; no candidate selected and no runtime proof executed.

- [Affiliate G09-A16 — ADR-002 Adversarial Architecture Review & Independent Reviewer Dossier](engineering/affiliate-g09-a16-adversarial-architecture-review.md) — author-led meta-review with ten cross-cutting challenge points, twelve deterministic schedule families, independent-oracle contract and reviewer hand-off; not independent sign-off or runtime proof.
- [Affiliate G09-A17 — ADR-002 Owner Decision Research & Recommendation Dossier](engineering/affiliate-g09-a17-adr002-owner-decision-research.md) — evidence-based analysis of OD-01..OD-12, conditional recommendations, rejected alternatives, proof requirements, decision dependencies and candidate hard gates; no owner decisions or technology selection made.

- [Affiliate G09-A18 — Persistence & Authority Candidate Architecture Evaluation](engineering/affiliate-g09-a18-persistence-authority-candidate-evaluation.md) — comparative research on engineered PostgreSQL HA, managed PostgreSQL HA, Distributed SQL, conditional Spanner and authority/outbox separation; defines G1–G7 hard gates and an R1 evidence plan; no candidate selected or runtime authorized.
- [Affiliate G09-A19 — Deployment Constraints & Candidate Qualification Matrix](engineering/affiliate-g09-a19-deployment-constraints-candidate-qualification.md) — constraint-first qualification: C-01..C-16 owner inputs, full data-flow/location inventory, G1–G9 hard gates, BIA-based recovery objectives and reproducible measurement; no provider, region or database selected.


## Affiliate G09-A20 — evidence acquisition and adversarial qualification

- [Affiliate G09-A20 — Constraint Evidence Acquisition & Adversarial Qualification Design](engineering/affiliate-g09-a20-constraint-evidence-adversarial-qualification.md) — evidence register for C-01..C-16, full data-flow inventory, candidate-neutral invariants/oracles, 28 adversarial test designs, execution safety gates and reproducibility manifest; all cases NOT RUN, no candidate qualified, no runtime authorization.


## Affiliate G09-A21 — adversarial assurance review

- [Affiliate G09-A21 — Adversarial Assurance Review of G09-A20](engineering/affiliate-g09-a21-adversarial-assurance-review.md) — internal self-review, not independent assurance; records 13 open findings (P0:1, P1:9, P2:3), traceability gaps and controlled A22–A24 remediation sequence. A20 remains research/test-design only; no runtime authorization.


## Affiliate G09-A22 — A20 specification remediation

- [Affiliate G09-A22 — A20 Specification Remediation](engineering/affiliate-g09-a22-a20-specification-remediation.md) — decision-gated identity/canonicalization, UNKNOWN-commit protocol, external receiver guarantees, retention/restore lifecycle, traceability, test-result semantics and strict synthetic-only financial boundary. Research only; no runtime authorization.


## G09-A23 Formal Model & Adversarial Test Strategy

- [G09-A23 — Formal Protocol Model & Adversarial Test Strategy](engineering/affiliate-g09-a23-formal-protocol-model-test-strategy.md) — LOT-AFFILIATE-G09-A23-001; state-machine contract, safety/liveness, finite-model bounds, TLA+/TLC strategy, history/concurrency testing, fault injection, schedule generation and A20/A7 mapping. M0–M2 have bounded TLC evidence; M2 baseline exhausted 136 distinct states and all six negative controls (including sink-fence rollback) produced expected counterexamples on exact head 66fa19c72418dd5376c179514d57970f5d29fe5f; M3 model drafted with eleven negative-control configs; TLC validation pending. M4–M7 are not authored. No candidate/runtime approval.

- [G09-A23-M2 — Authority Epoch and Writer Fencing Model](engineering/affiliate-g09-a23-m2-authority-epoch-model.md) — LOT-AFFILIATE-G09-A23-M2-001; candidate-neutral two-writer/two-epoch state machine, sink fencing barrier, partition, old-primary return, restore quarantine, one baseline and six negative controls; TLC-checked within finite bounds; baseline 136 distinct states and six expected negative controls on exact head 66fa19c72418dd5376c179514d57970f5d29fe5f; independent review and candidate refinement pending.

- Exact-head revalidation on PR head `66fa19c72418dd5376c179514d57970f5d29fe5f`: M0, M1, M2, Documentation Governance and Affiliate Contract Validation all passed (Runs `46175558972`, `46175558925`, `46175559007`, `46175559048`, `46175554261`). M2 baseline: 136 distinct states; six expected negative controls. Evidence remains bounded; no candidate/runtime approval.

- [G09-A23-M3 — Worker Lease and Claim Generation Model](engineering/affiliate-g09-a23-m3-worker-lease-model.md) — LOT-AFFILIATE-G09-A23-M3; candidate-neutral TLA+ model for claim/reclaim, lease expiry, post-lock fencing, worker-clock skew, state/token/lifecycle guards and zero-mutation failure. Eleven negative controls are authored; TLC validation is pending. ADR-001's PROCESSING reclaim semantics remain an explicit owner/reviewer decision.

## G09 M3 — clock-skew and state-abstraction research
- [G09 M3 Clock-Skew Transition Ablation](engineering/affiliate-g09-m3-clock-skew-ablation.md) — LOT-AFFILIATE-G09-M3-CLOCK-SKEW-ABLATION-001; source-preserving diagnostic restriction. All screening/benchmark runs remain incomplete or uncontrolled; no performance conclusion.
- [G09 M3 TLC VIEW Abstraction Sanity Gate](engineering/affiliate-g09-m3-view-sanity.md) — LOT-AFFILIATE-G09-M3-VIEW-SANITY-001; synthetic-only four-case control demonstrates congruent VIEW behavior and a deliberate false-negative when congruence is absent. No actual M3 projection is enabled.
- [G09 M3 Projection Source Audit](engineering/affiliate-g09-m3-projection-source-audit.md) — LOT-AFFILIATE-G09-M3-PROJECTION-SOURCE-AUDIT-001; source-pinned lexical inventory of all 14 A0 action families, hidden-state references, selected invariants and mapping identity. Static inventory only; no congruence proof or protocol VIEW.
- [G09 M3 Projection Congruence Action-by-Action Dossier](engineering/affiliate-g09-m3-projection-congruence.md) — LOT-AFFILIATE-G09-M3-PROJECTION-CONGRUENCE-001; candidate proof sketch for the 29-variable visible projection across all 14 A0 action families. Not machine-proved; no protocol VIEW authorization.

## Affiliate G09 M3 transition-relation factorization

- [G09 M3 transition-relation factorization proof obligations](engineering/affiliate-g09-m3-transition-factorization.md) — LOT-AFFILIATE-G09-M3-TRANSITION-FACTORIZATION-001; proposed action-by-action factorization and hidden-extension proof architecture; not mechanically proved and does not authorize protocol VIEW.
