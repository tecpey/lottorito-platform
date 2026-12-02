# Bidirectional Chat Translation Architecture

**Document ID:** LOT-CHAT-TRANSLATION-001 | **Decision record:** LDR-034 | **Version:** 1.0.0 | **Status:** Proposed owner-directed product requirement and architecture contract; no translation runtime or provider verified

## 1. Decision and intent

Lottorito Live Chat must support bidirectional, per-participant language translation so a customer and a support agent can converse naturally while each reads and writes in their own configured language.

**Owner direction:** A support agent may select Persian while a customer selects Turkish, Arabic, English or another enabled locale. The customer's message is presented to the agent in the agent's selected language; the agent's reply is presented to the customer in the customer's selected language. This is a core capability of the embeddable Chat product, not merely UI localization and not a post-launch assumption.

This document extends LOT-CHAT-WIDGET-001 and LOT-COMMS-001. It records a product requirement and proposed design; it does not claim implementation, select a translation vendor, authorize a data-processing jurisdiction or approve commercial terms.

## 2. Normative conversation behavior

1. Each participant has an explicit preferred conversation language: the customer and the agent independently configure theirs.
2. On customer entry, an explicit customer choice takes precedence. If absent, use a previously authenticated preference where permitted, then a reliable language-detection result, then the installation's configured fallback. Ask the customer to confirm when detection is uncertain; never silently override an explicit choice.
3. On agent assignment, use the agent's configured support language. A change to the agent's language affects future rendered translations for that agent; it never mutates the original message or the customer's preference.
4. Persist and deliver the canonical source message first. Translation is an asynchronous derived representation and must not block message acceptance, ordering or delivery.
5. Render the recipient-language translation by default when available, with an explicit affordance to inspect the original. Clearly label translated content and its language. If translation is pending or fails, show the original with a non-blocking status.
6. Translate in both directions: customer source locale → assigned agent locale, and agent source locale → customer locale. Internal notes, hidden system events and AI-only content are excluded unless a separate policy explicitly authorizes them.
7. Customer and agent may explicitly change their own language. The system must not infer that a single message written in another language changes their persistent preference.
8. The 12 target locales defined by LOT-I18N-001 are the initial required language set for this capability. Any locale not yet enabled must receive a disclosed fallback or an unavailability notice; do not claim universal language coverage.

## 3. Source of truth and data model

The original message is immutable and remains the source of truth for transcript, audit, dispute handling and any downstream workflow. A translation is a versioned derivative, never a replacement.

Proposed conceptual translation record:
- tenant_id, conversation_id, message_id and recipient/participant scope;
- source_locale and target_locale (BCP 47 tags);
- source_message_version or content hash;
- translated_text and translation status (queued, processing, succeeded, failed, rejected);
- provider/engine identifier and model/version where disclosed;
- glossary/terminology-pack version and translation-policy version;
- created_at, completed_at, latency and bounded quality/confidence metadata where available;
- retry/idempotency identity and error classification, excluding sensitive provider payloads.

A translation is reusable only when tenant, source content/version, source and target locales, glossary version, policy version and engine version match. A change in any relevant dimension requires a new derived translation. Never overwrite the canonical message. Retention and deletion of derivatives must follow the parent transcript's approved data policy.

## 4. Translation orchestration and delivery

The proposed flow is:

1. Authenticate and authorize the sender, validate tenant/conversation membership and persist the canonical message with its monotonic conversation sequence.
2. Resolve the recipient's effective locale from explicit preference and conversation policy.
3. Enqueue an idempotent translation job keyed to the canonical message version and translation target.
4. Apply tenant-scoped terminology, protected-token handling and approved privacy transformations.
5. Invoke a provider-neutral translation adapter under tenant policy and data-processing constraints.
6. Validate the response, preserve protected values and store the derived translation.
7. Deliver a translation-ready event correlated to the original message and conversation sequence. Clients must tolerate translation arriving after later messages without reordering the canonical timeline.
8. On failure, retry only under bounded policy; preserve the original message and deliver it immediately. Expose status and safe operational telemetry.

Translation must be an enhancement to durable chat delivery, not a dependency in the canonical message write path. Duplicate jobs and provider retries must not create duplicate translations or messages. Provider timeouts with ambiguous outcomes must be reconciled or safely retried using provider capabilities; do not promise exactly-once provider execution.

## 5. Language resolution and mixed-language messages

- Store locale tags using BCP 47 conventions and align locale identifiers with LOT-I18N-001.
- Distinguish interface locale from conversation language. A user may use a Persian UI while conversing in Turkish.
- Distinguish participant preference from per-message detected source language. Detection may assist, but must not silently change a participant's persistent preference.
- Support mixed-script and mixed-language text where the selected provider can do so. Preserve URLs, email addresses, code, transaction references, account identifiers and explicitly protected tokens.
- For unsupported or uncertain source language, request clarification or show the original; do not fabricate a translation.
- RTL/LTR presentation must be applied to each rendered language correctly, including bidirectional isolation for embedded numbers, IDs and Latin text.

### 5.1 Language portfolio and extensibility

The translation target is the complete 12-locale portfolio in LOT-I18N-001 and all 132 directed non-identity pairs, not only the initial Persian-centric evaluation tranche. The locale registry is open-ended: future valid BCP 47 locales must be addable without hard-coded language enums or message-schema redesign. UI localization, conversation-language preference, detected message language and translation-pair qualification remain separate concepts. Only pair-qualified routes may be enabled or advertised. See LOT-CHAT-LANG-001 for the normative registry, lifecycle and acceptance contract.

## 6. Domain terminology and semantic safeguards

Translation quality is especially consequential for financial support and account operations. Each tenant may maintain a versioned, permission-controlled glossary for approved product names, payment terms, currencies, transaction states and domain vocabulary. Platform-wide protected terminology must not be silently overridden by a tenant glossary.

Protect structured values (amounts, currency codes, percentages, dates, transaction IDs, URLs and account references) using typed placeholders or equivalent verified mechanisms, then validate exact preservation after translation. Do not rely on prompt instructions alone to preserve financial values.

A translation is not authorization, evidence of settlement, a financial instruction or a new customer claim. The canonical source text governs disputes and audit. For high-impact or ambiguous content, surface an explicit translation caveat and provide an escalation path to a bilingual human or approved interpreter. Never let translation trigger a payout, wallet mutation, account recovery, KYC decision or responsible-use restriction change.

## 7. Privacy, security and provider governance

Before any provider is enabled, evaluate the exact provider, legal entity, processing role, data location, subprocessors, retention, training use, security controls, deletion behavior, contractual terms and applicable jurisdiction under LOT-PROVIDER-EVAL-001 and the project's privacy/security governance.

Minimum requirements:
- Tenant isolation for translation requests, caches, glossaries, credentials, logs and usage/metering.
- No cross-tenant reuse of translated content or terminology data.
- No use of transcripts for model training unless separately supported by lawful basis, notice/consent where required and explicit approval.
- Minimize data sent to providers. Redact or replace secrets and unnecessary personal data with reversible, request-scoped placeholders where feasible; verify restoration and prevent placeholder collision.
- Encrypt data in transit and at rest; keep provider credentials server-side in an approved secret-management boundary.
- Do not expose raw transcripts, credentials or sensitive provider responses in logs, traces, analytics or error messages.
- Define retention, deletion, export, access logging, incident handling and regional processing controls before production activation.
- Translation providers are untrusted processors from the application's perspective: validate output as text, encode safely and never execute returned markup, links, scripts or instructions.
- Treat message content as untrusted data. Prompt injection or instructions embedded in a message must not alter system policy, tool permissions or provider configuration.

## 8. Reliability, latency, cost and user experience

Define measurable SLOs only after representative workload and provider benchmarks. Measure end-to-end translation latency by language pair, queue delay, provider error/timeout rates, retry volume, fallback rate, quality incidents and cost per translated character/message. Do not invent a universal latency or quality guarantee before measurement.

Use bounded queues, per-tenant quotas, concurrency limits, circuit breakers, backpressure, exponential backoff with jitter and dead-letter/replay controls. Prioritize active support conversations without starving other tenants. Cache only under the exact versioned identity described in Section 3 and the approved privacy policy.

The UI must distinguish original, translated, pending and failed states accessibly. Translation failure must never prevent either party from sending or receiving the original message. Provide a report-translation-issue path and a human escalation path.

## 9. Acceptance scenarios

- CT-01: Turkish customer ↔ Persian agent; both see the other's message in their own selected language and can inspect the original.
- CT-02: Arabic customer ↔ English agent, including RTL/LTR and mixed-script content.
- CT-03: All 12 LOT-I18N-001 target locales are covered by a verified language-pair support matrix, not merely a locale list.
- CT-04: Customer explicit language choice overrides browser hints and detection.
- CT-05: Agent language preference is independent of UI locale and customer language.
- CT-06: Changing agent language affects future display translations without modifying source messages or customer preference.
- CT-07: Detection uncertainty or unsupported language falls back safely and is disclosed.
- CT-08: Amounts, currency codes, percentages, dates, URLs and transaction identifiers survive translation exactly.
- CT-09: Duplicate delivery, queue retry and provider timeout do not duplicate canonical messages or derived translation records.
- CT-10: Delayed translation does not reorder the canonical transcript or block original delivery.
- CT-11: Provider outage, quota exhaustion and malformed output preserve original-message functionality.
- CT-12: Tenant A cannot read, infer, cache or reuse Tenant B's messages, glossary, credentials or translations.
- CT-13: Redaction and placeholder restoration preserve intended values and do not leak secrets.
- CT-14: Provider retention/training/data-location policy is enforced and auditable.
- CT-15: Internal notes, hidden events and unauthorized AI content are never translated to customers.
- CT-16: RTL/LTR, accessibility, mobile, screen-reader and mixed-script QA passes for every enabled locale pair.
- CT-17: Translation output is rendered as inert text; malicious markup and prompt-injection content cannot execute or change policy.
- CT-18: Users can report a bad translation and support can inspect the canonical source.

## 10. Release gates and open decisions

Before implementation approval: approve the language-pair matrix; select an accountable product owner; complete provider and jurisdiction evaluation; approve data-processing and retention terms; define tenant glossary governance; define quality evaluation datasets and native-speaker review; define SLO and cost budgets from benchmarks; complete threat modeling and adversarial tests; and verify the acceptance scenarios.

Provider selection, model selection, data residency, exact retention, opt-in/out controls, per-tenant provider choice, glossary authoring roles, quality thresholds, translation SLOs and commercial pricing remain open. No provider is selected by this document.

**Release constraint:** LOT-CHAT-TRANSLATION-001 remains Proposed until the provider, privacy, security, language-quality, reliability and runtime gates are evidenced. Documentation approval alone does not establish a working translation feature.

## 11. Related documents

LOT-CHAT-WIDGET-001; LOT-COMMS-001; LOT-I18N-001; LOT-CHAT-LANG-001; LOT-CHAT-TRANSLATION-EVAL-001; LOT-PROVIDER-EVAL-001; LOT-SEC-TM-001; LOT-QA-001; LOT-API-001.
