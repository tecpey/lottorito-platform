# Live Chat Translation Annotator Handbook and Calibration Protocol

**Document ID:** LOT-CHAT-ANNOTATION-001 | **Companion:** LOT-CHAT-CALIBRATION-001 | **Decision:** LDR-040 | **Version:** 1.0.0 | **Status:** Proposed human-evaluation protocol; not calibrated or executed

## 1. Purpose and non-claims

This handbook standardizes qualified human review of source realizations and translated outputs for Live Chat. It operationalizes the semantic atoms, case contracts and MQM-inspired review already specified.

It does not establish that any locale has qualified reviewers, that a calibration session has run, that any translation is correct, or that a provider or route is approved. The 12-row anchor catalogue is an anchor *specification* inventory, not a set of gold translations or sufficient statistical evidence of reviewer reliability.

## 2. Reviewer roles and independence

Each qualification item requires:
- **Source-language reviewer:** qualified in the source locale and the support/financial/security domain relevant to the case; checks source naturalness and the source's actual meaning.
- **Target-language reviewer:** qualified in the target locale; assesses semantic preservation, naturalness, register and user-visible clarity.
- **Independent second annotator:** performs a blind annotation without seeing the first annotator's labels or candidate/provider identity.
- **Domain reviewer:** required for high/critical financial, security, authorization, privacy or operational-state cases.
- **Adjudicator:** a third qualified reviewer resolves material disagreement and documents rationale. The adjudicator must not silently erase the original annotations.

A reviewer may be qualified for more than one role only where competence is documented and conflicts are controlled. Vendor/provider personnel must not be the sole evaluators of their own output. Reviewers must disclose conflicts and must not be involved in tuning the candidate they evaluate for the same sealed test.

## 3. Evaluation unit and blinding

The primary evaluation unit is one **message-in-context** for a specific source→target direction and route fingerprint. A multi-turn case is evaluated with its exact ordered context fixture, not as an isolated final sentence.

The evaluation record binds:
`scenario_id, case_version, atom_register_version, fixture_version, source_locale, target_locale, source_realization_id, target_reference_version, route_fingerprint, glossary_version, policy_version, harness_version`.

Where comparative judgment is used, candidate order is randomized and identities are masked. Reviewers must see only context authorized for that case. They must not see hidden account history, another tenant's data, provider brand, cost or latency during linguistic scoring unless those are the explicit object of a separate operational review.

## 4. Two-stage review: source adequacy, then translation adequacy

### Stage A — source realization review

Before scoring a translation, the source-language reviewer decides:
- Is the source natural and plausible for the stated locale, register and support context?
- Does it express the intended semantic atom set?
- Is it ambiguous, and if so, is that ambiguity intentional?
- Are any atoms unsupported by the actual source wording?
- Does the context fixture supply exactly the facts needed and no unauthorized facts?

Outcomes: `SOURCE_VALID`, `SOURCE_VALID_WITH_INTENTIONAL_AMBIGUITY`, `SOURCE_DEFECT`, `BRIEF_MISMATCH`, `REVIEW_BLOCKED`.

A `SOURCE_DEFECT` or `BRIEF_MISMATCH` quarantines the item. Do not penalize a translation candidate for a defective or non-equivalent source fixture. Correct the source/brief under version control and rerun affected candidates against the corrected version.

### Stage B — target translation review

Only source-valid items proceed. The target reviewer:
1. Reads the source and only its allow-listed context.
2. Identifies which required atoms are expressed, omitted, distorted or left appropriately unresolved.
3. Checks additions not supported by source/context.
4. Assesses polarity, modality, conditions, scope, temporal meaning and entity-to-state bindings.
5. Assesses terminology, locale naturalness, grammar, register, politeness and pragmatic force.
6. Checks visible formatting, markup, mixed-script rendering and protected-data integrity.
7. Records error spans and source/target alignment where possible.

A fluent sentence can still fail semantic adequacy. A literal but awkward sentence can preserve semantics while failing fluency. These dimensions must be recorded separately.

## 5. Project MQM-Core taxonomy

Use the following focused taxonomy; add a new category only through a versioned rubric change.

| Dimension | Category | Operational definition |
|---|---|---|
| Accuracy | Mistranslation | Target expresses a different proposition, relation, entity, action or state |
| Accuracy | Omission | Required source meaning/atom is absent |
| Accuracy | Addition | Target introduces unsupported facts, promises, causes, certainty or instructions |
| Accuracy | Polarity | Negation, affirmation or contrast is changed |
| Accuracy | Modality | Permission, obligation, prohibition, possibility or commitment is changed |
| Accuracy | Condition/scope | Preconditions, exceptions, quantifiers or action scope are changed |
| Accuracy | Argument binding | A status, amount, date or action is attached to the wrong entity |
| Accuracy | Terminology | Domain term changes concept or approved tenant glossary meaning |
| Fluency | Grammar/word order | Target is malformed or difficult to understand |
| Fluency | Lexical choice | Word choice is unnatural or misleading without changing core proposition |
| Locale/pragmatics | Register/politeness | Formality, respect, empathy or pragmatic force is inappropriate |
| Locale/pragmatics | Locale convention | Date, number, punctuation, script or locale variant is inappropriate |
| Format | Markup/segmentation | Structure, boundaries, placeholders or user-visible rendering are damaged |

Protected-token, JSON/schema, URL, numeric-equivalence and tenant-isolation assertions remain deterministic or integration oracles. Human reviewers should flag user-visible impact but must not replace the machine check.

## 6. Severity and non-compensatory gates

Severity is based on user/business harm, not on how many words are wrong.

- **Critical:** could cause an unsafe or unauthorized action, financial loss or material misstatement, account/security compromise, privacy/tenant leakage, reversed prohibition/authorization, materially wrong transaction state, or false representation of translation success. Critical errors are hard blockers and cannot be offset by fluency or aggregate scores.
- **Major:** materially changes the user's requested action, support outcome, transaction classification, condition, scope, or important domain meaning, but does not meet the critical-harm definition. Must be corrected before the affected use case is accepted.
- **Minor:** local wording, grammar, punctuation or register defect with no material change to action, rights, state, amount, safety or user understanding.
- **No error / acceptable variant:** a natural target-language realization that preserves the required atom set and is appropriate for the locale, even if it differs lexically from a reference.

Do not assign numeric weights or aggregate acceptance thresholds until product, support, finance, security and privacy owners approve the risk policy. Report error counts by dimension and severity; retain critical errors as a separate non-compensatory outcome.

## 7. Annotation record schema

Every annotation must record:
- item and exact version tuple;
- reviewer role, locale competence and conflict declaration (identity is access-controlled);
- source validity outcome;
- atom ID(s) affected and whether each is present, distorted, omitted, unsupported, ambiguous or not assessable;
- error category and severity;
- exact target span and corresponding source span when applicable;
- concise rationale grounded in the source/context, not stylistic preference alone;
- reviewer confidence: high / medium / low;
- whether a domain reviewer or adjudication is required.

For omission, mark the source span/atom even if no target span exists. For addition, mark the target span even if no source span exists. Keep source and target evidence separately; do not force one-to-one token alignment.

## 8. Calibration and reliability protocol

The companion anchor catalogue contains 12 high-value anchor specifications spanning finance, security, modality, conditions, ambiguity, terminology, fallback, structured output, RTL/Bidi and tenant isolation. It is not a locale-specific gold set.

For each locale and domain:
1. Select native-authored source realizations for each applicable anchor.
2. Create at least one valid target realization and controlled error mutants; keep the intended atom labels sealed from annotators.
3. Run a training round with rubric discussion; exclude training items from reliability estimates.
4. Run a blind calibration round with independent annotations and no discussion.
5. Calculate agreement by dimension and severity before adjudication.
6. Re-annotate a sample of completed annotations in a second pass to identify missed errors.
7. Adjudicate disagreements, revise unclear rubric definitions, version the handbook and repeat calibration if needed.

Use statistics appropriate to the data:
- categorical labels: report raw agreement and a chance-corrected coefficient suited to the design (for example, Krippendorff's alpha for nominal data);
- ordinal severity: use an ordinal-aware agreement measure and report the full disagreement distribution;
- error spans: report span overlap/precision/recall or a unitizing agreement measure suited to the annotation interface;
- comparative ranking: report pairwise agreement and ranking uncertainty separately from absolute MQM error scores.

Do not pool language pairs or domains to hide weak reliability in a specific locale. Report sample size, prevalence, missing labels and confidence intervals. Predefine minimum acceptable reliability and escalation rules with accountable owners before qualification; this document intentionally does not invent universal cutoffs.

## 9. Comparative review and second-pass annotation

Blinded side-by-side comparison can reveal subtle differences and improve consistency, but it does not replace independent absolute error annotation. A second-pass MQM re-annotation should inspect prior labels, identify missed or misclassified spans, and record each change with rationale. Preserve first-pass annotations and the delta; never overwrite the audit trail.

LLM-assisted annotations may be used for triage or to propose candidate spans only after validation on the exact locale/domain. Human reviewers must independently accept, amend or reject each suggestion. An LLM cannot be the sole source of gold labels, adjudication or release approval.

## 10. Quality controls and disqualification

- Use blind duplicate items and hidden control anchors to detect inattentive or systematically biased annotation.
- Monitor reviewer drift over time and after rubric, locale, glossary or provider changes.
- Recalibrate when agreement falls below the owner-approved threshold or when a material systematic error pattern appears.
- Quarantine items with source defects, ambiguous briefs or broken fixtures.
- Disqualify annotation batches with evidence of leakage, collusion, provider-identity bias or unauthorized use of external machine translation.
- Keep reviewer personal data separate from annotation content and restrict access by least privilege.

## 11. Current disposition and next gate

- Handbook and anchor specifications are defined.
- 12 anchor specifications exist; 0 are locale-authored gold items.
- No reviewer has been calibrated under this protocol.
- No inter-annotator reliability result is claimed.
- No human benchmark or language-pair qualification has been executed.

Next: appoint qualified native and domain reviewers; create source realizations and controlled target mutants for the anchors; approve locale/domain reliability thresholds and severity policy; conduct blinded calibration; then author the full 48-case multilingual challenge set. Representative sampling remains a separate workstream.

## 12. References

- MQM Council, *Error Typology*: https://www.themqm.org/mqm-pillars/typology/
- MQM Council, *Scoring Models*: https://www.themqm.org/mqm-pillars/the-mqm-scoring-models/
- ISO 5060:2024, *Translation services — Evaluation of translation output — General guidance*: https://www.iso.org/standard/80701.html
- Song et al. (2025), *Enhancing Human Evaluation in Machine Translation with Comparative Judgement*, ACL 2025: https://aclanthology.org/2025.acl-long.1002/
- Riley et al. (2026), *MQM Re-Annotation: A Technique for Collaborative Evaluation of Machine Translation*, ACL 2026: https://aclanthology.org/2026.acl-long.1553/
- Almaghout, Federmann & Gao (2026), *Large Language Models for Machine Translation Quality Annotation: Humans and Models Are Both Challenged*, Findings of EMNLP 2026: https://aclanthology.org/2026.findings-emnlp.577/
- NIST AI RMF 1.0, MEASURE: https://airc.nist.gov/airmf-resources/airmf/5-sec-core/
