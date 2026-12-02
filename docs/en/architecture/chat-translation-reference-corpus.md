# Live Chat Translation Reference Corpus and Challenge-Suite Specification

**Document ID:** LOT-CHAT-CORPUS-001 | **Version:** 1.0.0 | **Status:** Proposed corpus specification; no multilingual gold set authored and no benchmark executed

## 1. Purpose and relationship to qualification

This document defines the reference corpus and challenge-suite design consumed by LOT-CHAT-QUAL-001. It is deliberately separate from provider selection and runtime implementation.

The corpus must answer two different questions without conflating them:

1. **Can the system preserve the intended meaning and protected data in deliberately difficult support scenarios?** Use a fixed, versioned challenge suite with contrastive and adversarial cases.
2. **How well does the system perform on the expected distribution of real support conversations?** Use a separately sampled, risk-stratified representative corpus with a documented sampling frame.

A challenge suite is diagnostic and regression-oriented. Its deliberately enriched hard cases do not estimate real-world error prevalence. A representative sample estimates performance only for its declared sampling frame and period. Neither can replace the other.

No provider, locale direction, score threshold, sample size, model, region or production route is approved by this specification.

## 2. Design principles

- **Intent-first, not English-first:** each scenario begins as a language-neutral semantic specification. Qualified authors create natural source messages independently in each locale; they do not mechanically translate an English seed into all languages.
- **Direction-specific evidence:** every source→target direction is evaluated separately. A→B results never transfer to B→A.
- **Native-language validity:** a source message must be natural and plausible in its source locale before its translation is scored. Source defects are identified separately from translation defects.
- **Meaning over literal matching:** reference material records semantic propositions, terminology constraints and acceptable variants. It does not force one literal target sentence where multiple translations are valid.
- **Protected invariants:** amounts, signs, currencies, rates, dates, identifiers, URLs, security warnings, placeholders and message structure are checked independently of fluency.
- **Conversation-aware:** where context changes interpretation, the test unit is a conversation window, not an isolated sentence.
- **Blind and reproducible:** candidate identity is hidden from reviewers where practical; inputs, context, model route, glossary, policy, output and annotations are versioned and hashed.
- **Synthetic-first and privacy-safe:** no customer/player transcript, credential, personal data or production financial record enters the corpus or an external evaluation provider without separate explicit approval.
- **No false confidence:** challenge-set success, automatic metrics, back-translation and a small pilot cannot independently qualify a direction.

## 3. Corpus layers

Maintain five logically separate layers:

| Layer | Contents | Primary use | Can authorize release? |
|---|---|---|---|
| L0 — Semantic specification | Scenario intent, propositions, risk, invariants and expected behavior | Authoring and adjudication source of truth | No |
| L1 — Locale realization | Independently authored source messages and conversation context for each locale | Validate source naturalness and locale-specific meaning | No |
| L2 — Human reference | Target-locale semantic reference, terminology notes and acceptable variants | Human evaluation and adjudication | No, by itself |
| L3 — Candidate output | Provider/model/API/feature/region output with exact route metadata | Candidate comparison | No |
| L4 — Evaluation evidence | Reviewer annotations, MQM findings, invariant checks, adjudication and statistical report | Pair-level qualification evidence | Only as part of the complete LOT-CHAT-QUAL-001 gate set |

The English scenario seeds in the companion CSV are authoring prompts only. They are not approved production copy, gold translations or proof that the same wording is natural in other locales.

## 4. Fixed challenge-suite baseline

The first challenge-suite specification contains 48 scenario identities in six families:

| Family | Cases | Coverage |
|---|---:|---|
| GEN — General support language | 8 | Greeting, conversational register, typo/noise, empathy, escalation, code-switching, fragments and clarification |
| FIN — Financial meaning | 8 | Deposit/withdrawal, amount sign, decimal precision, currency, commission rate, fee vs commission, refund vs chargeback, settlement timing |
| SEC — Account and security | 8 | MFA, password reset, lockout, phishing warning, identity placeholders, ticket identifiers, redaction and session termination |
| CTX — Context and intent | 8 | Cross-turn reference, pending state, negation, modality, conditions, promise vs guarantee, emotional intent and source ambiguity |
| FMT — Format and locale integrity | 8 | Placeholders, HTML, Markdown, URL, expressive punctuation, RTL/mixed script, structured JSON/CSV and message segmentation |
| OPS — Live Chat behavior | 8 | Duplicate messages, partial output, retry, unsupported direction, provider outage, context isolation, tenant glossary and explicit locale preference |

The CSV is a stable scenario inventory, not the completed multilingual corpus. Every scenario must be authored and reviewed in all 12 baseline locales before the complete 132-direction challenge suite can be claimed as populated.

### 4.1 Contrastive pairs

Build contrast groups in which one controlled semantic atom changes while the rest of the scenario remains stable. Required contrast dimensions include:
- negation present vs absent;
- deposit vs withdrawal;
- positive vs negative amount;
- 1.25 vs 12.5 percent;
- pending vs completed;
- may vs must;
- refund vs chargeback;
- user-selected locale vs detected locale;
- original message available vs translation unavailable.

A system must preserve the difference. A fluent output that collapses the contrast is a semantic failure. Keep the contrast group ID and mutation description in the case manifest.

### 4.2 Conversation windows

For multi-turn scenarios, preserve ordered turns, speaker roles, timestamps where relevant, and the exact context available to the translation request. Include cases where:
- a pronoun or short reply depends on the preceding turn;
- the same phrase changes meaning with earlier financial context;
- the customer corrects a prior amount or recipient;
- an agent makes a conditional statement that must not become a promise;
- a later message must not leak context from another conversation or tenant.

Score the translated message against the context actually supplied to the translator. Do not silently provide hidden conversation history to one candidate.

## 5. Authoring and reference creation

For each scenario and each locale:
1. A scenario editor confirms the language-neutral intent, risk and invariant checklist.
2. A qualified native or equivalent professional author creates a natural source message and any required preceding turns for that locale, without translating the English seed literally.
3. A second qualified linguist reviews source naturalness, pragmatic meaning, register, dialect/locale fit and ambiguity.
4. A separate qualified target-language linguist authors the semantic reference and acceptable variants from the scenario specification, not from a candidate Provider output.
5. A domain reviewer validates financial/security meaning for high- and critical-risk cases.
6. Disagreements are adjudicated and recorded; unresolved source ambiguity is either intentionally retained or designated as a clarification-required case.

Reference translations are not single-string truth. They are a reviewed semantic target containing:
- required propositions and their polarity/modality;
- required terminology and prohibited mistranslations;
- protected spans and exact-preservation rules;
- acceptable locale-appropriate alternatives;
- register, politeness and pragmatic intent;
- allowed normalization (if any);
- forbidden additions, omissions or inferred facts.

Do not use machine translation or an LLM output as the sole author of gold references. AI may assist with draft generation only if the workflow is disclosed, the output is independently rewritten/reviewed by qualified humans, and provenance is retained. Candidate outputs must never become their own reference.

## 6. Required case schema and provenance

Each corpus item must carry, at minimum:

- stable `scenario_id`, `case_id`, `case_version` and `contrast_group_id`;
- `source_locale`, `target_locale` and exact BCP 47 tags;
- scenario family, domain, risk tier and conversation-turn index;
- semantic specification version and source-authoring brief version;
- source text and preceding context with speaker roles;
- expected propositions, polarity, modality, conditions and intent;
- protected spans, token policy and permitted normalization;
- expected behavior: translate, preserve, ask clarification, or show original/failure state;
- human reference, acceptable variants and locale-specific reviewer notes;
- author, source reviewer, target reviewer, domain reviewer and adjudicator identifiers/qualification records;
- provenance, licence/consent basis, synthetic-data declaration and privacy classification;
- split (`DEV`, `CALIBRATION`, `SEALED_HOLDOUT`, `REGRESSION`), sampling stratum and inclusion probability where applicable;
- corpus, glossary, policy and schema versions; immutable content hash; creation/review timestamps.

Do not store reviewer identity in candidate-visible payloads. Keep personal reviewer records in a controlled evidence system with least-privilege access.

## 7. Locale and linguistic coverage

All 12 product locales are first-class: `en`, `zh-Hans`, `es`, `hi`, `ru`, `ar`, `fr`, `pt-BR`, `ja`, `de`, `fa`, `tr`.

The authoring plan must account for:
- script and direction, including Arabic RTL and Persian RTL with mixed Latin identifiers;
- locale-specific number, decimal, grouping, date, time, calendar and currency conventions;
- register, politeness, honorifics, formality and customer-support norms;
- dialect and regional vocabulary where the product explicitly targets a variant;
- morphology, inflection, agreement and word order;
- transliteration, borrowed terms, abbreviations and code-switching;
- punctuation, emoji, text expansion/contraction and line segmentation;
- Simplified Chinese script, Japanese scripts/register, Hindi Devanagari, Russian inflection, Turkish agglutination and Brazilian Portuguese usage.

A locale label alone does not define every dialect. Any additional market variant must be registered explicitly and assessed for material impact on existing locale coverage.

## 8. Sampling and statistical separation

The 48-case challenge suite is a fixed diagnostic baseline. It is not a representative sample and must not be used to claim a production error rate.

For the representative corpus:
- define the eligible support-conversation population, product/tenant scope and time window;
- stratify by domain, risk, message length, conversation depth, locale, direction, channel and interaction type;
- use a documented random or probability-based selection process within strata;
- record inclusion probabilities, exclusions, non-response and clustering;
- avoid oversampling one common template and then treating repeated variants as independent;
- determine sample sizes under LOT-CHAT-QUAL-001 based on risk, confidence bounds, desired power and design effect;
- report challenge results and representative-sample results separately.

For high/critical risk, add targeted challenge cases even if their prevalence is low. These cases measure the system's ability to handle dangerous semantics; they do not estimate how often those cases occur.

## 9. Annotation protocol and scorecard

Use a Lottorito-specific MQM subset selected from MQM-Core/Full, with definitions and examples fixed before evaluation. Minimum dimensions:
- Accuracy: mistranslation, omission, addition, negation/polarity, modality, condition, ambiguity and hallucination;
- Terminology: domain term, product term, inconsistent terminology and glossary violation;
- Locale convention: numeric/date/time/currency formatting, script, direction and punctuation;
- Fluency: grammar, syntax, readability and unnatural phrasing;
- Style/register: politeness, formality, empathy and voice;
- Format/markup: placeholder, URL, HTML/Markdown, structured payload and segmentation integrity.

Annotate span, type, severity, rationale and affected semantic atom. Use severity levels Neutral, Minor, Major and Critical with a project-specific rubric. Critical is a non-compensatory release blocker for the affected candidate/direction until root-cause analysis and independent retest. Do not allow a high aggregate score to offset a critical semantic or security error.

At least two independent qualified reviewers assess each qualification item, blinded to candidate identity where practical. Calibrate with shared anchors. A third reviewer adjudicates material disagreement. Record inter-annotator agreement by error type/severity and report uncertainty; do not hide disagreement inside a consensus-only score.

Use automated checks for protected tokens, placeholders, schema validity, URL preservation, message ordering and RTL rendering as independent diagnostics. Automated pass does not prove semantic correctness.

## 10. Privacy, security and source defects

- Use wholly synthetic names, accounts, ticket IDs, URLs and financial values.
- Never include live OTPs, passwords, access tokens, private keys or real identity documents.
- Include explicit tests that one conversation's context cannot enter another conversation or Tenant's translation.
- Do not send corpus items to an external Provider until its data-use, retention, training, subprocessor, region and deletion terms are approved for that test.
- Distinguish source defects (ambiguous, contradictory, malformed or unsafe source) from translation errors. The expected behavior may be to ask for clarification or preserve an explicitly required ambiguity; it must not invent missing facts.
- Keep the original message immutable and available whenever translation fails or is unavailable.

## 11. Benchmark execution protocol

For every candidate route:
1. Freeze corpus version, locale registry, glossary, translation policy, candidate configuration and test harness.
2. Validate source naturalness and all required references before unsealing the hold-out.
3. Submit the same eligible inputs and equivalent context to each candidate; randomize execution order where practical.
4. Capture exact provider/model/API/feature/endpoint/region/version, request parameters, timestamps, retries, errors, cost and output hash.
5. Run deterministic invariant and format checks.
6. Obtain blinded human annotations and adjudication.
7. Compute MQM results by direction, risk tier, family, severity and message type; report critical errors separately.
8. Report latency p50/p95/p99, failure/retry rate and cost separately from linguistic quality.
9. Preserve raw outputs and annotations under controlled access; publish only approved aggregate evidence.
10. Re-run a sealed regression subset after any material model, prompt, glossary, API, routing or locale-registry change.

Do not compare candidates with different context windows, glossary content, instruction policy or output constraints and attribute the result solely to model quality.

## 12. Release and corpus governance

The corpus may be used for qualification only when:
- all included source messages are linguistically validated;
- each target reference is independently reviewed and adjudicated;
- case IDs and versions are stable and unique;
- contrast groups have verified expected differences;
- protected-token expectations are executable and independently checked;
- hold-out material is access-controlled and not exposed to candidate tuning;
- provenance, licence, synthetic-data and privacy records are complete;
- corpus hashes and manifest are reproducible.

Any correction to a reference creates a new corpus version and a documented impact assessment. Never silently replace a gold reference after seeing a candidate's output. If a defect is found in the gold set, quarantine the affected case, adjudicate independently, increment the corpus version and re-evaluate all affected candidates against the corrected hold-out.

## 13. Normative and research references

- ISO 5060:2024, *Translation services — Evaluation of translation output — General guidance*: https://www.iso.org/standard/80701.html
- MQM Council, *The MQM Scoring Models*: https://www.themqm.org/mqm-pillars/the-mqm-scoring-models/
- MQM Council, *The MQM FULL Typology*: https://www.themqm.org/mqm-pillars/the-mqm-full-typology/
- WMT 2026 General MT and Test Suite task: https://www2.statmt.org/wmt26/translation-task.html
- WMT 2024, *Error Span Annotation: A Balanced Approach for Human Evaluation of Machine Translation*: https://www2.statmt.org/wmt24/pdf/2024.wmt-1.131.pdf
- BCP 47 / RFC 5646 and RFC 4647: https://www.rfc-editor.org/rfc/rfc5646 and https://www.rfc-editor.org/rfc/rfc4647

## 14. Current disposition

The companion CSV contains 48 scenario seeds across six families. It does not contain 12-locale source realizations, target-language gold references, reviewer annotations or provider outputs. Therefore the multilingual corpus is **not yet populated**, no challenge benchmark has been run, and no translation direction is qualified by this document.
