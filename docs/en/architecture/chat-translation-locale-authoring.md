# Locale Authoring Briefs and Source Realization Package

**Document ID:** LOT-CHAT-LOCALE-AUTHORING-001 | **Decision:** LDR-041 | **Version:** 1.0.0 | **Status:** Proposed authoring specification; no locale content authored or approved

## 1. Purpose and boundary

This package defines how qualified authors create natural source messages independently for each of the 12 target locales from the language-independent semantic atoms in LOT-CHAT-SEMANTIC-ATOMS-001. It prevents English-first translation from becoming the hidden source of truth.

It does **not** contain locale-native messages, translations, gold references, reviewer credentials, benchmark results, provider decisions, or evidence of runtime support. All locale authoring and native review statuses remain `NOT_STARTED`; approval remains `NOT_APPROVED`.

## 2. Canonical authoring model

The authoring chain is:

1. **Intent contract:** semantic atoms, case contract, protected invariants and allow-listed context are authoritative.
2. **Locale brief:** the author applies the locale-specific register, script, regional and pragmatic constraints below.
3. **Independent source realization:** a qualified author writes a natural message in that locale without translating or viewing the English seed as a wording template.
4. **Source adequacy review:** a second qualified reviewer checks naturalness, meaning, ambiguity and atom coverage before any translation is scored.
5. **Versioned acceptance:** accepted source text is frozen with provenance and linked to exact versions of its intent and context.

The English seed is a scenario aid, not a gold source. Semantic atoms constrain meaning; they do not prescribe sentence structure or exact wording.

## 3. Shared author instructions

- Read the complete case contract, its atoms, protected-token manifest and only the context fixture explicitly allowed for that case.
- Realize every required atom and no unsupported proposition, promise, cause, permission, guarantee or inferred fact.
- Preserve polarity, modality, conditions, temporal scope, quantities, entity-to-state binding, uncertainty and intentional ambiguity.
- Use plausible support-chat language, not textbook examples or literal calques.
- Do not introduce market-specific law, payment rails, product behavior, policy or terminology absent from the case.
- Do not expose real personal, account, player or transaction data. Use synthetic values only.
- Keep canonical values neutral and machine-readable. Formatting digits, dates, currency symbols and punctuation for display is a separate, locale-aware presentation operation.
- Keep URLs, identifiers, placeholders, error codes, JSON keys and other protected tokens exact unless the case explicitly defines a safe transformation.
- For mixed-script or RTL content, record logical text order separately from rendered visual order; test bidi isolation in the actual rendering layer.
- If the intent cannot be expressed naturally without changing its meaning, mark the brief/case for clarification. Do not repair the semantic contract silently.

## 4. Locale-specific briefs

The machine-readable registry `chat-translation-locale-authoring.json` is the canonical structured inventory. It records script, direction, regional scope, register, authoring focus and watchouts for each locale.

| Locale | Script / direction | Authoring baseline |
|---|---|---|
| en | Latin / LTR | International plain support English; do not silently assume US or UK |
| zh-Hans | Simplified Han / LTR | Natural Simplified Chinese; Hans alone does not specify region |
| es | Latin / LTR | Neutral Spanish; record country/variety and tú/usted policy |
| hi | Devanagari / LTR | Contemporary accessible Hindi; record code-switching policy |
| ru | Cyrillic / LTR | Professional Russian; explicit ты/вы policy |
| ar | Arabic / RTL | Modern Standard Arabic unless a named dialect is approved |
| fr | Latin / LTR | Polite French; record France/Canada/other variety |
| pt-BR | Latin / LTR | Brazilian Portuguese, not pt-PT |
| ja | Japanese scripts / LTR | Natural concise polite Japanese; explicit politeness level |
| de | Latin / LTR | Standard German; record Germany/Austria/Swiss variant and Sie/du |
| fa | Arabic-derived / RTL | Clear standard Persian; Persian orthography and bidi checks |
| tr | Latin / LTR | Contemporary Turkish; explicit sen/siz policy and Turkish casing |

Do not treat script subtags as market selection. In particular, `zh-Hans`, `ar`, `fa`, `es`, `fr`, `de`, `en` and `ru` do not by themselves identify a country or dialect. Any market-specific choice must be recorded and approved.

## 5. Authoring and provenance record

Every source realization must have a durable record containing:

- `realization_id`, `scenario_id`, immutable `source_text`, and exact source version;
- BCP 47 locale tag, declared regional variety/dialect (or explicitly `unspecified`), script and direction;
- exact versions of semantic atoms, case contract, context fixture and protected-token manifest;
- author qualification evidence reference, domain experience, role and conflict declaration (identity stored under access control);
- authoring method declaration: independently authored from intent; whether any machine/LLM assistance was used; tool/model/version if used;
- source reviewer qualification reference, review outcome, rationale and timestamp;
- status and change history; any edit after review creates a new version and invalidates dependent evaluations.

Do not place reviewer identity documents or sensitive personnel data in the public repository. Store only opaque evidence references and access-controlled records.

## 6. Required state machine

`NOT_STARTED → DRAFTED → SOURCE_REVIEW_PENDING → SOURCE_VALID`

Alternative terminal or blocking outcomes: `SOURCE_DEFECT`, `BRIEF_MISMATCH`, `REVIEW_BLOCKED`. A source defect or brief mismatch must be corrected and versioned before the item can enter translation evaluation. No status is advanced by automation alone.

## 7. Sampling and coverage rules

- The challenge suite remains a fixed diagnostic set, not a prevalence sample.
- The 48 scenario seeds and 84 atoms define the current semantic coverage baseline; each of the 12 locales requires an independently authored realization for every in-scope scenario before claiming full locale coverage.
- Native authoring status is tracked per locale and per scenario, not inferred from a locale-level checkbox.
- Representative corpus sampling remains a separate workstream with its own sampling frame, stratification, sample-size rationale and confidence intervals.
- Do not use the fixed challenge set to estimate real-world error prevalence.

## 8. Review gates

Source reviewers assess locale naturalness, intended register, semantic atom coverage, ambiguity, contextual sufficiency and protected-token integrity. Reviewers must be qualified for the locale and relevant support/finance/security domain. Material disagreement is adjudicated independently with the original annotations retained.

Only source-valid items proceed to target translation adequacy review under LOT-CHAT-ANNOTATION-001. Fluency cannot compensate for semantic drift; a source defect must not be scored as a translation defect.

## 9. Automated governance

The companion validator checks:
- exact presence of all 12 registered locale IDs, with no duplicates;
- required locale fields and valid direction/script metadata;
- explicit non-approval and `NOT_STARTED` status at this baseline;
- required shared constraints and no accidental claim of authored/approved content.

It does not assess linguistic naturalness, cultural appropriateness, human qualification, semantic equivalence, or translation quality. Those require qualified human review.

## 9.1 Additional machine-enforced constraints

The shared registry also requires versioned authoring provenance with separated author/reviewer roles; synthetic-only public fixtures; dependency-impact review and requalification after semantic-contract changes; strict separation of challenge diagnostics from representative prevalence estimates; and BCP 47 locale tags with explicit variety/dialect metadata.

## 10. References and standards

- W3C, [Internationalization Best Practices for Spec Developers](https://www.w3.org/TR/international-specs/) — language metadata, direction, non-English examples and locale-aware specification design.
- Unicode, [UTS #35: Unicode Locale Data Markup Language / CLDR](https://www.unicode.org/reports/tr35/) — BCP 47-based identifiers, locale data, date/number/currency formatting and neutral-data-first localization.
- W3C, [Internationalization and Localization Markup Requirements](https://www.w3.org/TR/itsreq/) — authoring metadata for terminology, do-not-translate content, markup and bidi.
- W3C, [Data on the Web Best Practices](https://www.w3.org/TR/dwbp/) — locale-neutral data representations and explicit language metadata.
- LOT-CHAT-SEMANTIC-ATOMS-001, LOT-CHAT-CONTEXT-FIXTURES-001, LOT-CHAT-TEST-CONTRACT-001, LOT-CHAT-CORPUS-001 and LOT-CHAT-ANNOTATION-001 — project-specific semantic and evaluation contracts.

## 11. Current disposition

Twelve locale briefs are specified at the policy level. **Zero** locale-native source realizations, native reviewer approvals, gold references, calibration outcomes or translation benchmarks are claimed. This is an authoring-control milestone only; it does not enable any language pair or authorize provider processing.
