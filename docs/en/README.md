# Lottorito — English Documentation

**Document ID:** LOT-DOC-INDEX-EN-001 | **Version:** 1.9.0 | **Status:** Maintained index

This directory is the authoritative English documentation space for Lottorito. The Persian documentation under docs/fa/ is equally authoritative.

## Product direction

Lottorito's strategic direction is a global, modular, API-first, multi-tenant infrastructure platform supporting two independently usable product families:

1. **Affiliate & Agent Infrastructure** — partner programs, affiliate and agent networks, campaign tracking, attribution, commission policies, financial records, reconciliation, and operational reporting.
2. **Lottery Infrastructure** — provider-neutral lottery integrations and lifecycle capabilities for catalogs, tickets, results, validation, claims, prizes and settlement, subject to separate product, legal, provider and implementation gates.

Shared foundations may include identity and access, tenant management, API contracts, partner adapters, event processing, ledger and finance controls, notifications, audit, reporting and operations. This is strategic direction, not proof of implementation or release approval.

## Documentation coverage and maturity

LOT-PROD-001 and LOT-ARCH-001 remain early Affiliate-led drafts, not complete cross-product requirements or approved architecture. LOT-LOTTERY-001 and LOT-LOTINT-001 are discovery proposals, not provider compatibility or launch approval. LOT-DOM-001, LOT-TEN-001 and LOT-EVENT-001 are proposed architecture contracts, not physical schema or implemented services.

LOT-FIN-POST-001 defines proposed financial posting and reconciliation controls; it is not an accounting policy or permission to custody or pay funds. LOT-SEC-TM-001 is a proposed threat model, not a penetration test or security certification. LOT-API-001 is a proposed API contract baseline, not an implemented or published API. LOT-QA-001 defines proposed measurable quality scenarios and release gates; thresholds remain TBD pending approval. LOT-TECH-ADR-001 defines a proposed decision framework for technology, deployment, reliability, observability and data lifecycle; no stack or vendor is approved.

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
| Partners | [Affiliate integration contract](partners/integration-contract.md) | Initial Affiliate partner-event contract |
| Partners | [Lottery provider contract](partners/lottery-provider-contract.md) | Proposed provider-neutral Lottery lifecycle |
| Security | [Security baseline](security/security-baseline.md) | Initial security requirements |
| Security | [Threat model](security/threat-model.md) | LOT-SEC-TM-001; proposed trust boundaries, abuse cases and controls |
| Engineering | [API resource specification](engineering/api-resource-specification.md) | LOT-API-001; proposed API, auth, error, pagination and webhook conventions |
| Engineering | [Canonical event contract](engineering/canonical-event-contract.md) | Proposed event envelope and delivery semantics |
| Architecture | [Global localization standard](architecture/global-localization-standard.md) | LOT-I18N-001; 12 launch languages and equal quality gates |
| Architecture | [Live chat and customer communications](architecture/live-chat-and-communications.md) | LOT-COMMS-001; multilingual support and human handoff |
| Architecture | [Embeddable chat module](architecture/embeddable-chat-module.md) | LOT-CHAT-WIDGET-001; reusable first-party and third-party widget, secure session bootstrap and API contract |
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
| Engineering | [Agent operating manual](engineering/agent-operating-manual.md) | Low-context task routing and handoff |
| Engineering | [Decision register](engineering/decision-register.md) | Owner directions, proposals and unresolved decisions |
| Engineering | [Project status](engineering/project-status.md) | Verified state and continuation point |
| Engineering | [Roadmap](engineering/roadmap.md) | Proposed delivery sequence and gates |

## Automated documentation checks

The structural validator at [scripts/check_docs.py](../../scripts/check_docs.py) checks paired Markdown paths, stable and unique document IDs, level-one titles, version/status metadata, and relative local links. GitHub Actions runs it through the [Documentation Governance workflow](../../.github/workflows/docs-governance.yml). These checks do not establish semantic translation parity; human review remains mandatory. The workflow has been added on the working branch; consult its run result before treating it as passing.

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


### Offline Live Chat benchmark harness
- [LOT-CHAT-BENCHMARK-HARNESS-001 — offline mock harness](architecture/chat-translation-benchmark-harness.md), [input schema](architecture/chat-translation-benchmark-input.schema.json), five-case synthetic smoke fixture and local runner. No network/API adapter or translation-quality evidence.
