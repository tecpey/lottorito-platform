# Chat Translation Language Registry and Extensibility Contract

**Document ID:** LOT-CHAT-LANG-001 | **Decision:** LDR-036 | **Version:** 1.0.0 | **Status:** Owner-directed requirement; architecture proposed

## 1. Purpose and decision

Lottorito Live Chat translation must cover the complete 12-locale product portfolio defined by LOT-I18N-001 and support future language/locale additions without redesigning the message model, translation orchestration, database schema or provider integration.

The 12 locales are the initial product baseline, not a closed enum or maximum. The system must be registry-driven and provider-neutral.

**Important distinction:** a locale being available in the product UI does not automatically mean that every translation direction involving that locale is quality-qualified or enabled. The platform may register and localize a language before a provider supports it; it must not falsely advertise translation availability.

## 2. Initial 12-locale baseline

| Product locale | BCP 47 tag | UI direction |
|---|---|---|
| English | `en` | LTR |
| Simplified Chinese | `zh-Hans` | LTR |
| Spanish | `es` | LTR |
| Hindi | `hi` | LTR |
| Russian | `ru` | LTR |
| Arabic | `ar` | RTL |
| French | `fr` | LTR |
| Brazilian Portuguese | `pt-BR` | LTR |
| Japanese | `ja` | LTR |
| German | `de` | LTR |
| Persian | `fa` | RTL |
| Turkish | `tr` | LTR |

The product's canonical locale identifiers must remain stable and standards-based. Provider-specific language codes belong in adapter mappings, never in the canonical product registry. For example, an adapter may map product locale `pt-BR` to a provider's `pt` code only where that provider documents that mapping.

## 3. Coverage model: locales are not language pairs

For N enabled locales, the complete directed non-identity translation matrix contains N × (N − 1) directions. The 12-locale baseline therefore contains **132 directed source→target pairs**. A↔B represents two independently evaluated directions, not one symmetric result.

The product requirement is:
- All 12 initial locales are first-class registry entries.
- All 132 directed pairs are represented in the coverage matrix.
- Each direction receives independent provider capability evidence and language-quality qualification before it is advertised as fully supported.
- Pair-level gaps must be visible. A high aggregate score must never conceal a weak pair.
- New locales create the required new directed pair records; no hard-coded 12-language ceiling is permitted.

Provider/model capability, quality qualification and tenant activation are separate dimensions. A provider claiming both languages does not prove that the exact direction, model, feature, domain, dialect, endpoint or region is supported at acceptable quality.

## 4. Registry and data contract

The logical registry must be data-driven and versioned. It should represent at least:

- canonical BCP 47 locale tag and canonicalization status;
- stable internal locale ID (not the display name or provider code);
- native display name and localized display names;
- script, text direction and locale formatting metadata (prefer CLDR-derived data);
- lifecycle state: proposed, registered, UI-localized, translation-capable, quality-qualified, enabled, deprecated;
- product/tenant availability policy and effective dates;
- resource/catalog version and reviewer evidence;
- provider-code mappings scoped by provider, API, model and feature;
- deprecation/successor metadata without rewriting historical message locale tags.

Do not store a single global `translation_supported=true` flag on a locale. Translation capability belongs to a directed pair plus provider/model/feature/region/version. A capability snapshot must record source and target support independently, exact API/method, model, endpoint/region, retrieval time and evidence hash.

Suggested logical records (names are illustrative, not a mandate for a specific database schema):
- Locale Registry;
- Tenant/Product Locale Policy;
- Provider Locale Mapping;
- Provider Capability Snapshot;
- Directed Pair Qualification;
- Tenant Glossary / Termbase Version;
- Translation Policy Version.

A schema migration must not be required merely to add a valid locale or a new provider mapping. A data migration may be used to add registry records and policy; schema changes require a separate justified architecture decision.

## 5. Locale identity, direction and negotiation

- Use BCP 47 language tags as the interchange/canonical identifier; validate and canonicalize against the IANA Language Subtag Registry.
- Use BCP 47 language matching (RFC 4647) for negotiation; do not implement ad-hoc prefix matching.
- Use Unicode CLDR for locale display, number/date conventions, script and direction metadata. Store product direction explicitly in the registry snapshot when required for deterministic rendering; do not infer RTL/LTR solely from a two-letter language code.
- A user's explicit conversation-language choice outranks browser hints and automatic detection.
- UI locale, preferred conversation locale, detected message locale and translation target locale are distinct fields.
- Per-message detection may identify code-switching or mixed-script content; it must not silently overwrite the participant's selected conversation language.
- Unknown or malformed tags must be rejected or mapped through an explicit, audited fallback policy. Never silently coerce an unknown locale to English.

## 6. Future language onboarding workflow

Adding a language is a governed lifecycle, not a code release that edits a fixed enum:

1. **Propose:** record business need, language/locale/script/dialect, market and legal/privacy implications.
2. **Register:** validate BCP 47/IANA tag; add stable registry ID, CLDR metadata and provider mappings as separate records.
3. **Localize UI:** translate product resources, plural rules, date/number/currency formatting, fonts, search, accessibility, RTL/mixed-script behavior and support content.
4. **Discover translation capability:** query live provider capability endpoints where available and run exact source→target test calls; capture model, API, region and timestamp.
5. **Build evaluation assets:** create licensed/synthetic domain corpus, native reviewers, terminology and challenge cases for every new direction.
6. **Qualify directions:** human and automatic diagnostics, protected-token checks, reliability, latency, cost and privacy/security review.
7. **Enable by policy:** enable only approved directions and tenants; preserve an explicit unsupported/unavailable state for all others.
8. **Monitor and renew:** revalidate after provider/model/region changes, quality regressions, material terminology changes or locale deprecation.

Adding locale L to an existing set of N locales creates 2N new directed pairs (L→each existing locale and each existing locale→L), plus any approved same-language locale transformations. For example, adding a 13th locale to the current 12 creates 24 new directed non-identity pairs.

## 7. Translation routing and fallback

- Use direct source→target translation when the exact pair is qualified.
- A pivot route (for example source→English→target) is allowed only as an explicit, versioned route with end-to-end evaluation, cost/latency measurement and owner approval. No silent pivoting.
- The routing decision records all hops, provider/model versions, region, glossary versions and policy version.
- Fallback to original source text is always available. Fallback to another provider is permitted only when that provider and exact direction are qualified and privacy/region policy allows it.
- A provider outage or missing pair must not block canonical chat delivery.
- Never claim the whole product is “12-language translated” while one or more required directed pairs are unqualified. Publish pair-level availability.

## 8. Message and translation data invariants

The original message remains immutable and canonical. Store its BCP 47 source locale (or an explicit unknown/undetermined state) separately from participant preference. A translation is a derived, recipient-specific artifact linked to:
- original message ID and immutable content hash/version;
- source and target BCP 47 tags;
- route and directed-pair qualification ID;
- provider, model, API and endpoint/region versions;
- glossary/termbase and translation policy versions;
- request/response timestamps, latency, status and safe error class;
- output hash and review/correction provenance.

Corrections create a new translation revision; they never overwrite the canonical source. Historical messages retain the locale and translation versions used at the time.

## 9. Acceptance criteria

- Registry loads all 12 LOT-I18N-001 locales without hard-coded branching.
- The directed matrix contains exactly 132 non-identity pair identities for the initial 12 locales.
- Pair records distinguish discovered, provider-capable, quality-qualified, enabled and suspended states.
- Adding a 13th valid locale adds 24 directed pair identities without changing message schema or application enums.
- Provider code changes do not alter canonical BCP 47 tags.
- RTL/LTR and mixed-script rendering use locale metadata and pass UI tests.
- Explicit participant preference is never silently replaced by detection.
- Unsupported pairs show an honest fallback and never trigger an undocumented pivot.
- Every enabled pair has reproducible human-quality evidence, protected-token regression results and approved privacy/region controls.
- Tenant policies cannot enable a pair that has not passed platform-level qualification and applicable tenant-specific controls.

## 10. Governance and non-goals

This document does not approve any translation provider, model, region, commercial contract, legal basis, processing of customer transcripts or runtime implementation. It does not claim that all 132 directions have already been benchmarked. It does not require every future language to be enabled immediately after registration.

The target is extensibility with truthful capability disclosure, not a promise that every language pair has equal machine-translation quality.

## 11. Normative and technical references

- IETF RFC 5646 / BCP 47, language tag structure and registry: https://www.rfc-editor.org/rfc/rfc5646
- IETF RFC 4647, language-tag matching: https://www.rfc-editor.org/rfc/rfc4647
- Unicode CLDR, locale identifiers and locale data: https://www.unicode.org/reports/tr35/
- Google Cloud Translation language capability and live supported-language API: https://docs.cloud.google.com/translate/docs/languages and https://docs.cloud.google.com/translate/docs/list-supported-languages
- Microsoft Azure Translator language/feature matrix: https://learn.microsoft.com/azure/ai-services/Translator/language-support
- ISO 5060:2024, translation output evaluation guidance: https://www.iso.org/standard/80701.html

**Release constraint:** this is a product requirement and proposed architecture contract. It does not certify any locale pair or authorize customer-facing translation.
