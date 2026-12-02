# Lottorito Decision Register

**Document ID:** LOT-ADR-REG-001 | **Version:** 1.9.0 | **Status:** Maintained register; entries retain their individual authority state

## How to read this register
This register prevents agents from turning discussion, examples or proposals into product rules. A record is not approved merely because it is listed here. The state and authority column govern. Evidence must be linked for every change.

**States:** Owner direction = explicit strategic instruction; Proposed = candidate requiring review; Open = no decision; Rejected = explicitly disallowed; Superseded = replaced with a linked record.

## Recorded directions and proposals

| ID | Topic | Current state | Recorded position / constraint | Authority and next action |
|---|---|---|---|---|
| LDR-001 | Global product scope | Owner direction | Lottorito is intended as a global platform from inception; East Asia may be an initial entry market, not a product boundary. | Owner instruction in project context; preserve globally neutral design. |
| LDR-002 | Product independence | Owner direction | Affiliate & Agent and Lottery must be independently adoptable and commercializable; combined use is optional and explicit. | Owner instruction; validate every shared capability against independent adoption. |
| LDR-003 | Delivery models | Proposed | Affiliate-only, Lottery-only, combined, API-only, white-label and embedded/SSO are target models. | Not evidence of current availability or commercial offer; define entitlements and support model later. |
| LDR-004 | Multi-tenancy and white-label | Owner direction / design constraint | Multi-tenant and white-label are strategic requirements; tenant branding must not erase Lottorito platform identity, ownership or technical traceability. | Owner direction; detailed tenant isolation ADR and threat model required. |
| LDR-005 | Provider neutrality | Owner direction | Avoid dependence on one provider; provider-specific behavior belongs behind adapters and versioned contracts. | Owner direction; no provider is selected or certified by this statement. |
| LDR-006 | Global-first localization | Owner direction | Global readiness is required; language, timezone, currency, calendar and jurisdiction must be modeled explicitly. | Owner direction; market-specific activation remains gated. |
| LDR-007 | Bilingual documentation | Owner direction | Persian and English are equally authoritative and must be updated together with semantic parity. | Owner direction; automated parity CI is not yet verified. |
| LDR-008 | Initial architecture | Proposed | A domain-oriented modular monolith is the preferred starting hypothesis; extract services only when measured needs justify it. | Architecture proposal, not stack/deployment approval. See LOT-ARCH-001. |
| LDR-009 | Technology stack | Open | Framework, ORM, queue, hosting, database topology, cloud and deployment regions are not finally selected. | Requires comparative ADR and prototype; do not infer from examples. |
| LDR-010 | Lottery product scope | Proposed | Provider-neutral catalog, order/ticket lifecycle, draws/results, validation, claims, settlement and operations form a discovery baseline. | LOT-LOTTERY-001 is not approved for implementation or launch. |
| LDR-011 | Lottery legal activation | Open / release gate | Jurisdiction, licensing/operating model, permitted mechanics, responsible-use obligations and customer purchase flow are unresolved. | Legal/compliance and owner approval required before market activation. |
| LDR-012 | Lottery provider | Open | No provider, API, sandbox, credentials, callback schema or certification is verified. | Vendor research and technical/legal due diligence required. |
| LDR-013 | new-lotto.net API reference | Research lead only | The previously supplied API URL is a discovery lead, not validated evidence of capability, authority, security or commercial availability. | Inspect actual docs, ownership, terms, endpoints and sandbox before any adapter decision. |
| LDR-014 | RaidenBet | Proposed Affiliate pilot only | RaidenBet has been discussed as a possible Affiliate partner; no verified contract, API or sandbox is established here. | Do not describe as exclusive, integrated, or a Lottery provider. |
| LDR-015 | Financial source of truth | Design constraint | Financial truth should be represented by immutable double-entry records; balances are derived. Corrections are linked reversals/adjustments. | Architecture principle in LOT-FIN-POST-001; chart of accounts and posting policy need finance approval. |
| LDR-016 | USD 100 agent credit | Open | USD 100 was discussed as an illustrative initial agent/promotional credit; ownership, funding, use, transfer, expiry, clawback, withdrawability and budget are undecided. | No default credit or financial commitment; keep separate from withdrawable commission. |
| LDR-017 | Commission rates | Open | A 20%–40% range appeared in prior discussion but is not approved. | Require signed commercial schedule and owner approval before configuration as a default. |
| LDR-018 | NGR definition | Open | No universal NGR formula is assumed; components and timing depend on each partner contract. | Partner-specific definition and versioned formula required. |
| LDR-019 | Network depth/progression | Open | L1–L10 and monthly progression were mentioned as initial needs, not approved policy. | Define attribution, qualification, share allocation, historical treatment and abuse controls. |
| LDR-020 | Custody and payouts | Open / excluded by default | No custody, banking, payout execution or end-user fund handling is approved by current documentation. | Requires legal, provider, finance, security and owner gates. |
| LDR-021 | Future product horizons | Not in current scope | Casino, poker, blackjack, backgammon, sportsbook and VPN/exchange-related ideas are future horizons, not approved current modules. | Separate product and legal decision required for each. |
| LDR-022 | Merge/deploy authority | Owner constraint | No merge, production deployment, repository settings change or destructive operation without explicit owner approval. | Mandatory across all agent tasks. |

| LDR-023 | Financial posting and reconciliation | Proposed | LOT-FIN-POST-001 defines immutable posting, account dimensions, balance states and reconciliation controls; it does not authorize custody or payouts. | Owner/finance/legal review required; accounting policy and account mapping remain open. |
| LDR-024 | Security threat model | Proposed | LOT-SEC-TM-001 defines trust boundaries, abuse cases and minimum verification; it is not a security audit or certification. | Security review and implementation evidence required. |
| LDR-025 | API resource contract | Proposed | LOT-API-001 defines resource, auth, tenant context, error, pagination, idempotency and webhook conventions; no endpoint is thereby implemented. | Architecture and owner approval required before publishing API commitments. |
| LDR-026 | Technology and deployment framework | Proposed | LOT-TECH-ADR-001 defines evidence criteria and candidate directions for architecture, database, async work, hosting, observability, recovery, security and data lifecycle; it does not approve a stack or vendor. | Owner and relevant security/finance/legal/operations review plus prototypes required. |
| LDR-027 | Architecture quality attributes | Proposed | LOT-QA-001 defines measurable quality scenarios, cross-cutting invariants, evidence methods and release gates; numeric thresholds remain TBD. | Product, engineering/SRE, security, finance, legal/privacy and owner review; approve thresholds per workload and release tier. |
| LDR-028 | Architecture prototype evidence plan | Proposed | LOT-PROT-001 defines eight reproducible experiments and acceptance evidence mapped to LOT-QA-001; no experiment is claimed as executed. | Execute only in isolated synthetic environments after experiment scope and accountable owners are approved; record results and ADR updates. |
| LDR-029 | Twelve-language launch quality | Owner direction / shortlist proposed | Launch planning targets ten globally significant languages plus Persian and Turkish, 12 total, with equal product/content/support quality. LOT-I18N-001 proposes the ten-language set and locale tags; market activation remains separately gated. | Owner directed 12-language parity; approve the ten-language shortlist, locale variants, native reviewer capacity and per-market legal availability before activation. |
| LDR-030 | Live chat and customer communications | Proposed | LOT-COMMS-001 defines multilingual support, human handoff, tenant/product isolation, privacy and operational controls; no chat provider/runtime is selected. | Select vendor or build approach only after capability, data residency, security, language coverage, exportability and cost evaluation. |
| LDR-031 | Content growth and SEO/GEO/AEO automation | Proposed | LOT-GROWTH-001 defines evidence-led multilingual content workflows, channel adapters, editorial approvals and measurement; no channel integration or autonomous publication is approved. | Approve channel/market policy, content claims, paid budget authority, provider terms and human approval roles before activation. |
| LDR-032 | Smart notifications | Proposed | LOT-NOTIF-001 defines policy-gated creation, durable inbox/read state, deduplication, preferences, consent, fatigue controls and channel delivery; no provider/runtime is selected. TecPey source patterns were inspected; its in-app/fa-en/single-tenant pilot limits and delivered-only frequency count are documented as non-transferable gaps. | Reuse architectural principles only; build 12-locale, multi-tenant/product-aware policy and pending-aware fatigue controls with independent tests. No code copy or provider is approved. |
| LDR-033 | Embeddable Chat module | Owner direction / architecture proposed | Chat must be usable inside Lottorito and offered as an embeddable module/API to third-party platforms. LOT-CHAT-WIDGET-001 proposes one shared conversation core, isolated web widget, tenant-bound installations and secure short-lived sessions. | Owner direction establishes the product requirement, not implementation or commercial availability. Approve authentication, hosting/data residency, API/SDK, privacy, security, support and pricing decisions only after evidence and review. |
| LDR-034 | Bidirectional live-chat translation | Owner direction / architecture proposed | Each customer and support agent selects an independent conversation language; every customer-visible message is preserved canonically and translated for its recipient in that recipient's selected language. LOT-CHAT-TRANSLATION-001 defines provider-neutral orchestration, immutable source messages, tenant-scoped terminology, privacy safeguards and acceptance gates. | This records the product requirement, not a translation runtime, language-pair quality, provider, processing jurisdiction or production availability. Evaluate providers and verify all enabled language pairs, privacy, security, cost and reliability before implementation/activation. |

| LDR-035 | Translation provider evaluation and benchmark | Research baseline / proposed protocol | LOT-CHAT-TRANSLATION-EVAL-001 defines an evidence hierarchy, candidate shortlist, language-direction coverage, domain corpus, MQM-style human review, automatic diagnostics, operational measurements and release gates. Google and Azure are primary evaluation candidates; DeepL is conditional; NLLB-200 is research-only pending licensing review. | No provider is selected or approved. Capability, exact language directions, quality, privacy, region, contract, cost and reliability must pass controlled evaluation and owner review before integration or production use. |

| LDR-036 | Full 12-locale translation coverage and future locale extensibility | Owner direction / architecture proposed | Live Chat translation targets all 12 LOT-I18N-001 locales and all 132 directed non-identity pairs; future BCP 47 locales must be registerable without hard-coded enums or message-schema redesign. LOT-CHAT-LANG-001 defines pair-level qualification, registry lifecycle and onboarding. | The initial six-direction tranche is sequencing only. No pair is considered enabled without exact capability, quality, privacy, security and operational evidence. No provider or runtime is approved. |
| LDR-037 | 132-direction translation qualification and benchmark | Proposed | LOT-CHAT-QUAL-001 defines pair-specific capability, human MQM quality qualification, statistical sampling and operational/privacy gates. LOT-CHAT-CORPUS-001 defines the 48-case challenge-suite and separate representative-corpus design; its CSV is a scenario seed inventory, not multilingual gold data. All 132 pair rows begin unassessed; no provider, pair or runtime is approved. | Owner/product/support/finance/security/privacy review required to approve risk tiers, tolerances, sample plans and release criteria before qualification. |
| LDR-038 | Case-level translation test contracts and evaluation reliability | Proposed | LOT-CHAT-TEST-CONTRACT-001 and its 48-row CSV convert LOT-CHAT-CORPUS-001 seeds into case-level semantic, protected-data, behavior, deterministic and human-review assertions. Critical failures are non-compensatory; side-by-side judgment complements but does not replace MQM-style analysis. | This is an execution-ready specification only. Locale-native fixtures, target references, annotator calibration, validator/harness and benchmarks remain incomplete; no provider, route or production enablement is approved. |
| LDR-039 | Semantic atomization and scoped context fixtures | Proposed | LOT-CHAT-SEMANTIC-ATOMS-001 defines 84 language-independent semantic atoms across all 48 challenge cases; LOT-CHAT-CONTEXT-FIXTURES-001 defines four ordered synthetic fixtures for all multi-turn cases, including ambiguity variants and tenant/conversation isolation. | These are test-oracle specifications, not locale-native source, gold references or benchmark results. Native authors/reviewers, domain-owner validation, fixture execution and exact-head CI evidence remain pending; no provider or production route is approved. |
| LDR-040 | Human annotation handbook and locale-specific calibration | Proposed | LOT-CHAT-ANNOTATION-001 defines reviewer roles, source-validity gating, project MQM-Core taxonomy, severity, blind double annotation, adjudication, MQM re-annotation and reliability reporting. LOT-CHAT-CALIBRATION-001 contains 12 anchor specifications; case risk tier is separate from potential error severity. | No locale-native anchor, reviewer calibration, inter-annotator reliability result or benchmark is claimed. Approve locale/domain reviewer qualifications and reliability thresholds before qualification. |

## Decision-change protocol
1. Propose a change with rationale, alternatives, impact and evidence.
2. Identify the decision owner and affected documents/domains.
3. Obtain explicit approval where required; record who/when and scope.
4. Update this register and all affected English/Persian documents in one PR.
5. Mark the previous record superseded rather than deleting history.
6. Link implementation, tests and release evidence separately; approval is not implementation.

## Required next decisions
Prioritize jurisdiction/operating model and initial Lottery product boundary; provider selection and source-of-truth policy; technology/deployment ADR; financial account ownership and USD 100 credit policy; commission basis/NGR and network progression; and the exact initial commercial release scope.

## LDR-041 — Locale-native source authoring package

**State:** Proposed process control; no locale content or launch approval.

**Position:** Create independent source realizations for all 12 target locales from language-independent semantic atoms, not by translating the English challenge seed. Source naturalness/adequacy review is a separate gate before target translation evaluation. Each realization must preserve the case contract, protected invariants and allow-listed context and carry versioned author/reviewer provenance.

**Artifacts:** LOT-CHAT-LOCALE-AUTHORING-001 (`docs/en/architecture/chat-translation-locale-authoring.md`, Persian counterpart, and `chat-translation-locale-authoring.json`); validator `scripts/check_chat_translation_locale_authoring.py`, integrated into Documentation Governance.

**Non-claims:** Locale authoring and native review remain NOT_STARTED; approval remains NOT_APPROVED. No locale-native source, gold reference, reviewer qualification, translation benchmark, provider route or runtime support is asserted. Script/locale tags do not select a market or dialect. Representative sampling remains separate from the fixed challenge suite.


## LDR-042 — Author and reviewer qualification framework

**State:** Proposed qualification policy; no candidate assessed or authorized.

**Position:** Qualification is role-, locale/variety- and domain-scoped. Separate LSA, SAR, TQE and ADJ roles; use evidence dossiers, blind synthetic performance tasks, independent assessment, supervised pilot, conflict controls and non-compensatory critical gates. Do not equate native-speaker status, degree, certificate or LLM score with competence. Do not set universal score thresholds before pilot and uncertainty analysis.

**Artifacts:** LOT-CHAT-AUTHOR-QUALIFICATION-001 (English/Persian specification and machine-readable role matrix); validator `scripts/check_chat_translation_author_qualification.py`, integrated into Documentation Governance.

**Non-claims:** Zero candidate assessments, zero evidenced qualified people, zero calibration runs; no locale is approved for native content production or release. The framework is project policy, not ISO/EMT/ATA certification or conformity claim.


## LDR-043 — Live Chat qualification assessment package

**State:** Proposed assessment blueprint; no candidate assessed, form piloted or threshold approved.

**Position:** Convert LDR-042 into four separate performance-assessment instruments for LSA, SAR, TQE and ADJ. Build evidence for validity, reliability and fairness; use unseen synthetic task variants, role-specific rubrics, independent scoring, critical non-compensatory gates, supervised pilot and measurement analysis. Do not set pass marks, sample sizes or reliability thresholds before pilot evidence and uncertainty analysis.

**Artifacts:** LOT-CHAT-QUALIFICATION-ASSESSMENT-001 (English/Persian specification and machine-readable blueprint); validator `scripts/check_chat_translation_qualification_assessment.py`, integrated into Documentation Governance.

**Security boundary:** The repository is public. Secure scored items, answer keys, seeded mutants, candidate responses, private assessor notes and personal dossiers must remain outside the public repository in an approved private controlled system. No storage provider is selected.

**Non-claims:** Blueprint only; secure item bank not created, candidate forms not administered, assessor calibration and pilot not run, measurement study not run, zero candidates assessed, zero qualified people evidenced, no locale approved. Structural validation does not establish test validity, reliability, fairness or competence.


## LDR-044 — AI-assisted Live Chat translation engine

**State:** Proposed architecture and benchmark plan; no provider/model selected, no runtime implemented.

**Position:** OpenAI API is an initial evaluation candidate, not an approved provider. Use the Responses API as the candidate interface for a new integration, behind a provider-neutral adapter. Evaluate currently catalogued model IDs (GPT-6 Luna, GPT-6.1 Terra/Sol, GPT-6.2 Sol/Astra) only after account-level access checks. GPT-4.2 was not listed in the public API catalogue snapshot dated 2026-12-02 and remains unverified; GPT-4.1/mini and GPT-4o/mini were shown as deprecated. Model choice must be evidence-based per direction, risk and cost.

**Artifacts:** LOT-CHAT-AI-ENGINE-001 (English/Persian architecture and machine-readable candidate/governance registry); validator `scripts/check_chat_ai_translation_engine.py`, integrated into Documentation Governance.

**Non-claims:** No model API access test, benchmark, pair qualification, provider selection, region, contract, budget, runtime or real-customer processing is approved. Six Persian/Turkish/Arabic/English directions are only the first benchmark tranche; the product target remains 132 independently qualified directed pairs. AI cannot be sole gold author, evaluator, final adjudicator or qualification authority. Structural validation does not prove quality, security, privacy or runtime behavior.


## LDR-045 — Controlled model benchmark protocol for Live Chat translation

**Status:** Proposed protocol; not executed; no model, provider or direction approved.

Adopt LOT-CHAT-MODEL-BENCHMARK-001 as the controlled evaluation method. It separates the 48-case fixed challenge suite from a separately sampled representative corpus; retains all 132 directional pairs; begins screening with six Persian/Turkish/Arabic/English directions; requires frozen prompts/configuration, opaque model labels, hard non-compensatory semantic/token/tenant gates, independent double MQM annotation, third-party adjudication, blinded pairwise comparison, validated secondary metrics, paired/cluster-aware statistical analysis, uncertainty reporting and total cost per accepted translation. Challenge results must never be treated as prevalence estimates. No arbitrary sample size or universal score threshold is approved.

GPT-6 Luna, GPT-6.1 Terra/Sol and GPT-6.2 Sol/Astra remain unbenchmarked candidates. GPT-4.2 remains unverified against the public catalogue snapshot; legacy GPT-4.x models are not production baselines. No API eligibility test, benchmark run, representative corpus approval, model selection, direction qualification, production data transfer, runtime, shadow or canary is authorized.

**Artifacts:** bilingual LOT-CHAT-MODEL-BENCHMARK-001, machine-readable protocol registry, and scripts/check_chat_model_benchmark.py wired into Documentation Governance.

**Non-claims:** Structural validation does not establish statistical validity, annotation reliability, translation quality, model access, privacy, security or production readiness.


## LDR-046 — Offline-only benchmark harness contract

**Status:** Implemented as a local mock harness; no external API adapter or live request is implemented or authorized.

Adopt LOT-CHAT-BENCHMARK-HARNESS-001. The package accepts only explicitly SYNTHETIC input, executes a deterministic MockProviderAdapter, records a run manifest and JSONL results, reuses a stable per-case idempotency key across bounded attempts, retries only explicitly classified transient categories, rejects response-shape/protected-token failures without retry, and records semantic evaluation as NOT_EVALUATED. The harness must remain provider-neutral; adding any live adapter requires a separate reviewed change and authorization.

**Artifacts:** bilingual harness specification, JSON input schema, four-case synthetic smoke fixture, offline Python runner, unit tests and structural validator. Documentation Governance runs the validator and offline tests.

**Non-claims:** This harness does not call an API, translate text, evaluate semantic quality, qualify any model/direction, prove tenant isolation, establish privacy compliance or authorize production processing. Baseline remains zero API calls, zero model benchmark runs and 0/132 qualified directions.
