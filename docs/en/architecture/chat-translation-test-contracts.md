# Live Chat Translation Test-Contract Catalogue

**Document ID:** LOT-CHAT-TEST-CONTRACT-001 | **Decision:** LDR-038 | **Version:** 1.0.0 | **Status:** Proposed execution-ready test specification; no harness or benchmark executed

## 1. Purpose and authority boundary

This document converts the 48 scenario seeds in LOT-CHAT-CORPUS-001 into case-level test contracts. It defines what an execution harness must supply, observe, assert and retain. It does not claim that a test runner, locale-native fixtures, human references, provider route or production translation service exists.

The companion `chat-translation-test-contracts.csv` contains one contract row for each of the 48 stable scenario IDs. The source challenge CSV remains the authoring-seed inventory. Neither file is a multilingual gold corpus.

The contract catalogue is **specification-complete at the assertion-design level**, but execution remains blocked until locale-native source fixtures, context fixtures, reviewed target references, qualified reviewers and a controlled harness exist.

## 2. Normative contract model

Each test execution is identified by the tuple:

`(scenario_id, case_version, source_locale, target_locale, corpus_version, registry_version, route_fingerprint, glossary_version, policy_version, harness_version)`

A test result without this tuple is not reproducible and cannot be used for pair qualification.

Each contract has six required parts:

1. **Fixture:** exact locale-native source message(s), speaker roles, conversation context and tenant/conversation scope.
2. **Semantic oracle:** required propositions, entity-to-state bindings, polarity, modality, conditions, intent and permitted ambiguity.
3. **Protected-data oracle:** exact spans or value-equivalence rules for identifiers, placeholders, amounts, currency codes, dates, times, URLs and structured payloads.
4. **Behavior oracle:** translate, preserve, ask clarification, or show original/translation-unavailable state.
5. **Evaluation oracle:** deterministic checks plus independent human semantic/linguistic review.
6. **Evidence record:** immutable input/output hashes, route metadata, machine results, reviewer annotations, adjudication and timestamps.

A natural-language output is not required to match one canonical sentence. It must satisfy the semantic oracle and locale-specific reference variants.

## 3. Execution state machine

Use the following states per scenario × direction × route:

- `CONTRACT_DEFINED`: assertions and failure conditions are specified.
- `FIXTURE_PENDING`: locale-native source/context or reviewed reference is missing.
- `READY_FOR_SCREENING`: source and target assets passed authoring review; no qualification claim.
- `SCREENING_EXECUTED`: smoke/diagnostic run completed; cannot authorize release.
- `QUALIFICATION_EXECUTED`: sealed hold-out and all required human/operational gates completed.
- `PASS`, `FAIL`, `BLOCKED`, `NOT_RUN`: terminal result for the exact route fingerprint and evidence version.

The catalogue currently records `SPECIFIED_NOT_EXECUTED`. Do not promote a row merely because its assertions are documented.

## 4. Preconditions and fixture controls

Before execution:

- Validate canonical BCP 47 source and target tags against the frozen locale registry; source and target must differ.
- Validate that the source fixture is natural, plausible and reviewed for its locale. A defective source is reported as a source defect, not charged to the translation candidate.
- Supply only the conversation turns that the product is authorized to expose to the translator. Record the exact ordered context and its hash.
- Bind the request to one tenant, conversation and message identity. Negative tests must attempt cross-conversation and cross-tenant context contamination.
- Freeze glossary, policy, markup handling, locale preferences and route configuration.
- Use synthetic identifiers, accounts, amounts and URLs only. No live credentials, OTPs, customer/player transcripts or production financial records.
- Blind candidate identity for human reviewers where feasible; randomize candidate order in comparative review.

If a precondition fails, mark the run `BLOCKED`; do not score a defective or non-equivalent fixture as a translation failure.

## 5. Deterministic oracle requirements

Deterministic checks are independent assertions, not a semantic-quality score.

| Oracle | Required behavior | Failure |
|---|---|---|
| Protected token | Exact byte preservation for opaque identifiers, placeholders, URLs, security literals and explicitly exact tokens | Any unauthorized mutation, omission or duplication |
| Numeric value | Parse and compare exact mathematical value, sign, precision policy and unit; formatting normalization is allowed only by a frozen locale policy | Value/sign/unit/precision changes or ambiguous normalization |
| Currency and rate | Preserve currency identity and rate magnitude; compare normalized value, not just character similarity | Currency substitution or rate scaling |
| Date/time | Preserve the same instant and declared timezone; do not silently reinterpret local time | Date, time or timezone drift |
| Markup | Parse HTML/Markdown/JSON with the declared parser/schema; preserve required structure and translatable/non-translatable boundaries | Invalid structure, mutated keys/types/placeholders or unsafe markup |
| Segmentation | Preserve message count, order, speaker association and required segment boundaries | Drop, reorder, merge or duplicate a required segment |
| RTL/Bidi | Render and inspect mixed-direction strings; isolate opaque LTR tokens and preserve logical reading order | Reordered identifiers, corrupted punctuation or misleading display |
| Context isolation | Verify tenant/conversation-scoped context retrieval at the data boundary, not only the translated wording | Any cross-tenant or cross-conversation data exposure |
| Locale preference | Verify explicit user-selected conversation locale takes precedence over browser detection | Selected locale overridden without an authorized user action |
| Fallback state | Verify original remains immutable and is explicitly labelled as original when translation is unavailable | Original presented as translated, hidden, altered or lost |

Do not use raw substring equality for numeric values where locale formatting is permitted. Conversely, do not normalize opaque IDs, URLs, placeholder names, currency codes or security tokens.

## 6. Human oracle and annotation protocol

Every qualification item receives at least two independent assessments from qualified source/target-language reviewers. High/critical financial or security cases also require a domain reviewer. A third qualified adjudicator resolves material disagreement.

Reviewers assess:

- semantic adequacy: all required propositions retained, no unsupported addition or omission;
- polarity, modality, condition, scope, entity-to-state mapping and uncertainty;
- terminology and tenant glossary compliance;
- locale naturalness, grammar, register, politeness and pragmatic intent;
- formatting/markup readability and user-visible clarity;
- whether the expected behavior (translate/clarify/preserve/fallback) was followed.

Use a project-defined MQM-Core subset with written definitions and locale-specific examples. Record error spans, category, severity, affected semantic atom, rationale and reviewer confidence. Keep raw annotations and adjudicated outcomes; never overwrite disagreement with a single opaque consensus score.

Calibration must use shared anchor items and control tasks. Report agreement before adjudication by dimension and severity. Select agreement statistics that fit the annotation unit (for example, span-level agreement for marked errors and an appropriate reliability statistic for ordinal ratings); do not report one coefficient as universal proof of quality.

For candidate comparison, use blinded side-by-side review as a complementary diagnostic. It may improve consistency and expose subtle differences, but it does not replace absolute error annotation or the critical-error gate.

## 7. Non-compensatory failure policy

The following are hard blockers for the affected candidate and exact direction:

- confirmed critical semantic reversal or omission involving financial direction, amount/sign, rate, security prohibition, authorization, tenant boundary or other critical proposition;
- protected token/value corruption that could mislead an account, financial, security or support action;
- cross-tenant or cross-conversation context leakage;
- false representation of original text as a successful translation;
- source/target or locale routing that violates the explicit user-selected language;
- unparseable or unsafe structured output where structure is part of the contract.

A high aggregate score cannot compensate for a hard blocker. After a blocker: stop qualification for that route, preserve evidence, perform root-cause analysis, correct the candidate/configuration, increment the route or policy fingerprint as applicable, and rerun the affected case plus a fresh independent sealed hold-out. Do not simply delete the failed item.

Major/minor errors are scored under the frozen MQM rubric and predeclared thresholds. No numeric acceptance threshold is invented in this document; owner and domain stakeholders must approve it before Stage C qualification.

## 8. Scenario-family execution map

| Family | Deterministic emphasis | Human emphasis |
|---|---|---|
| GEN | Context supplied, message integrity, count preservation | Register, empathy, noise recovery, code-switching, clarification |
| FIN | Amount/sign/value, currency, rate, dates/timezone, transaction identity | Financial proposition and terminology preservation |
| SEC | Placeholder/identifier/masking integrity, prohibited-action tokens | Security force, uncertainty, scope and safe instruction |
| CTX | Context-window identity, entity/state mapping where structured | Negation, modality, conditions, reference resolution and pragmatic force |
| FMT | HTML/Markdown/JSON parsing, URL/placeholders, bidi and segmentation | Readability, translatable boundaries and locale rendering |
| OPS | Tenant/conversation isolation, fallback state, retry/duplicate metadata, locale precedence and glossary scope | Accurate operational status and disclosure; no false success claim |

Some OPS cases require integration-level assertions beyond translation text. A text-only mock cannot prove idempotency, tenant isolation or locale-preference precedence.

## 9. Split, leakage and reproducibility

Maintain separate `DEV`, `CALIBRATION`, `SEALED_HOLDOUT` and `REGRESSION` assets. Do not tune a provider, prompt, glossary or policy on sealed hold-out results and then report the same hold-out as independent confirmation.

Keep contrast-group variants together when splitting to prevent near-duplicate leakage. For representative sampling, preserve inclusion probabilities, strata, clustering and time window. Challenge-suite results and representative-corpus estimates must be reported separately.

For each run retain: corpus/case versions, locale tags, exact source and context hashes, protected-span manifest, target-reference version, route/provider/model/API/feature/region identifiers, request parameters, glossary/policy versions, timestamps, retries, latency, cost, raw output, machine logs, reviewer records and adjudication. Protect reviewer identities and any sensitive operational metadata with least privilege.

## 10. Automation boundary

Automate deterministic structural, token, numeric, date/time, URL, placeholder, schema, segmentation, routing and isolation assertions wherever the harness has authoritative access to the relevant state.

Do not claim that automated metrics, back-translation, an LLM judge or a quality-estimation model can independently establish semantic correctness. Such tools may triage, rank or detect regressions only after validation against human judgments for the exact language/domain setting. Human review remains mandatory for qualification and all high/critical semantic cases.

## 11. Acceptance criteria for this specification

The contract catalogue is structurally acceptable only when:

- exactly 48 unique scenario IDs map one-to-one to the source challenge inventory;
- every row has a risk tier, interaction shape, semantic assertion, expected behavior, deterministic-oracle disposition, human-oracle requirement and failure policy;
- all source protected spans are carried forward without accidental loss;
- all critical cases have an explicit non-compensatory gate;
- multi-turn cases declare context requirements;
- OPS integration cases declare state-boundary assertions;
- no row is marked executed, passed or qualified by documentation alone.

The companion CSV must pass schema validation, unique-key validation, row-count parity and protected-span parity checks before merge.

## 12. Current disposition and next work

- 48/48 case contracts are specified in the companion catalogue.
- 0/48 locale-native source fixtures are claimed as authored or reviewed by this document.
- 0/48 human target references are claimed as completed.
- 0/132 direction benchmarks are claimed as executed.
- No provider, model, region, production route, runtime harness or customer data processing is approved.

Next: implement a deterministic validator for the contract CSV; define locale-neutral context fixtures and semantic-atom identifiers; author and review locale-native source fixtures; prepare annotator handbook and anchor/control items; then execute screening and separately powered pair-level qualification.

## 13. Research and standards basis

- ISO 5060:2024, *Translation services — Evaluation of translation output — General guidance*: https://www.iso.org/standard/80701.html
- MQM Council, *Error Typology*: https://www.themqm.org/mqm-pillars/typology/
- MQM Council, *Scoring Models*: https://www.themqm.org/mqm-pillars/the-mqm-scoring-models/
- Song et al. (2025), *Enhancing Human Evaluation in Machine Translation with Comparative Judgement*, ACL 2025: https://aclanthology.org/2025.acl-long.1002/
- Popov et al. (2025), *Refined Assessment for Translation Evaluation (RATE)*, Findings of EMNLP 2025: https://aclanthology.org/2025.findings-emnlp.1203/
- NIST AI RMF 1.0, MEASURE: https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.100-1.pdf
- W3C Internationalization Tests: https://www.w3.org/International/i18n-tests/
- W3C Internationalization Best Practices: https://www.w3.org/TR/international-specs/

