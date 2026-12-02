# Author and Reviewer Qualification Framework

**Document ID:** LOT-CHAT-AUTHOR-QUALIFICATION-001 | **Decision:** LDR-042 | **Version:** 1.0.0  
**Status:** Qualification policy specification only; no individual has been assessed or approved.

## 1. Purpose and non-claims

Define an auditable, role-specific qualification process for people who author locale-native Live Chat source messages or review source adequacy and translation quality. Qualification is tied to a declared locale/variety, task role and domain scope; it is not a generic badge.

This framework does not certify a person, confer an external credential, establish employment, or claim that any locale has qualified personnel. A degree, native-speaker claim, professional title, portfolio, automated score or LLM opinion is supporting evidence, never sufficient by itself.

## 2. Research basis and adaptation

- **ISO 17100:2015 + Amd 1:2017** provides process/resource requirements for translation services. ISO currently marks the 2015 edition as to be revised and identifies ISO/AWI 17100 as under development; this project uses it as a process reference, not a claim of conformity or certification.
- **ISO 5060:2024** explicitly addresses evaluator competence/qualification, analytical error evaluation and sampling, and can also support source-text evaluation. Its scope is evaluation guidance, not the whole corrective-action system.
- **EMT Competence Framework 2026** (European Commission, published 26 October 2026) integrates linguistic-cultural, transfer, digital/technology, thematic-information research, and interpersonal/service-provision competence, with stronger critical-thinking and ethics expectations in an AI-enabled profession.
- **MQM** supplies an adaptable error taxonomy across terminology, accuracy, linguistic conventions, style, locale conventions, audience appropriateness, and design/markup. It is an evaluation vocabulary, not a personnel certification scheme.
- **ATA certification guidance** provides an example of performance-oriented assessment of comprehension, meaning transfer, target-language writing and compliance with instructions. It is not a universal credential for all 12 project locales.

The project adopts competency evidence and observed work samples rather than relying on any single credential.

## 3. Role separation

### A. Locale Source Author (LSA)
Creates natural source messages independently from language-neutral semantic atoms. Must demonstrate native-equivalent command of the declared target locale/variety, genre/register judgment, semantic-contract discipline, and domain literacy appropriate to assigned cases.

### B. Source Adequacy Reviewer (SAR)
Independently reviews source naturalness, semantic atom coverage, pragmatic force, ambiguity and protected tokens. Must not be the author of the item under review. Requires locale competence plus assessment/review skill and sufficient domain literacy.

### C. Translation Quality Evaluator (TQE)
Assesses target translations against an accepted source, intent contract and MQM-derived rubric. Requires source/target language competence for the direction, translation evaluation expertise and domain competence. A source-only author is not automatically qualified as a bilingual TQE.

### D. Adjudicator (ADJ)
Resolves material disagreement using evidence and the project rubric. Must be qualified for the relevant locale/direction and domain, independent of the disputed author and first reviewers, and trained in adjudication. An adjudicator cannot erase original annotations.

One person may hold more than one role only after separate qualification for each role. For a given item, author, first reviewer and adjudicator must be distinct people. TQE independence is recorded; conflicted evaluators are recused.

## 4. Competency domains

Each candidate is assessed against the exact locale and variety, not just a language label.

1. **Language mastery:** grammar, orthography, punctuation, idiom, register, pragmatic force, reading comprehension and contemporary usage.
2. **Locale/cultural competence:** regional variety, audience expectations, politeness conventions, script, numerals, date/number conventions, bidi/mixed-script behavior where applicable.
3. **Semantic fidelity:** ability to preserve polarity, modality, conditions, time, quantities, entity-state links, uncertainty and intentional ambiguity.
4. **Domain literacy:** support operations, account/security concepts, and financial concepts relevant to assigned cases. Domain-specific scope is separately recorded; no blanket finance/security authority.
5. **Authoring/evaluation method:** ability to use atoms, fixtures, protected-token manifests, case contracts, MQM error categories and severity definitions correctly.
6. **Research and tool literacy:** ability to verify terminology and locale conventions using authoritative sources; disclose machine/LLM assistance and independently validate outputs.
7. **Ethics and confidentiality:** synthetic-data discipline, privacy, conflict disclosure, impartiality, copyright awareness and safe handling of restricted content.
8. **Operational reliability:** version discipline, traceable rationales, timely escalation, reproducibility and adherence to review workflow.

## 5. Evidence dossier

For each candidate retain an access-controlled dossier with:
- opaque candidate ID; declared locale tag, regional variety/dialect and script;
- role(s) requested and exact domain scopes;
- CV/experience summary and evidence references for education, professional work, native/community use or equivalent language exposure;
- two or more independently verifiable work samples where available, with permissions and sensitive data removed;
- structured assessment results, task versions, rubric version, assessors and adjudication;
- conflict-of-interest declaration, confidentiality agreement and data-handling acknowledgement;
- decision, rationale, restrictions, validity/review date, and full change history.

Do not put passports, identity documents, home addresses, private contact details or unredacted CVs in the public repository. Store references/decisions only; keep personal data in a controlled system with purpose limitation and retention rules.

## 6. Assessment protocol

### Stage 0 — Eligibility and scope
Verify identity through an authorized process outside the public repository; confirm claimed locale/variety, role, experience, availability, conflicts and data-handling acceptance. Unsupported claims remain unverified.

### Stage 1 — Evidence review
Review qualifications and work samples. Formal education/certification is positive evidence but not mandatory where equivalent competence can be demonstrated. Native-speaker status is neither presumed nor treated as proof of professional writing/review competence.

### Stage 2 — Blind performance assessment
Use unseen, synthetic, project-specific tasks derived from the semantic contracts, not copied from the challenge gold/anchor material. Assessors should not know candidate identity where practical.

For LSA, tasks include:
- independently realizing a natural support message from semantic atoms without an English wording template;
- detecting an impossible/underspecified brief and escalating rather than inventing policy;
- preserving security, financial, conditional and uncertainty invariants.

For SAR, tasks include:
- identifying unnatural or regionally mismatched source language;
- tracing each required atom and detecting unsupported additions/omissions;
- distinguishing source defect, ambiguity requiring escalation and acceptable stylistic variation.

For TQE/ADJ, tasks include:
- identifying and classifying seeded translation errors with MQM-derived labels;
- assigning severity based on consequence, not stylistic preference;
- explaining decisions against the intent contract and protected invariants;
- resolving a controlled disagreement while preserving minority/initial annotations.

### Stage 3 — Independent scoring and gate decision
At least two qualified assessors score role-relevant dimensions independently; a third qualified assessor adjudicates material disagreement. The candidate must pass every critical gate. Strength in fluency cannot compensate for a critical semantic/security/financial failure. Do not invent a universal weighted average or pass percentage before pilot calibration.

### Stage 4 — Supervised pilot
A provisionally qualified candidate completes a limited, low-risk, synthetic pilot under independent review. Pilot evidence checks consistency on real workflow conditions; it does not retroactively convert unreviewed content into approved content.

### Stage 5 — Authorization and monitoring
Issue a scoped authorization record with locale/variety, role, domain scope, restrictions, approver, evidence references, effective date and review trigger. Monitor drift, material errors, missed escalations, conflicts and policy changes. Suspend scope when evidence indicates risk.

## 7. Critical non-compensatory gates

Automatic fail / hold for the relevant role:
- changes or omits polarity, prohibition, permission, condition, amount/sign, security warning, identity/account binding or uncertainty in a way that changes operational meaning;
- invents product policy, legal claims, financial promises, guarantees or facts absent from the contract;
- cannot distinguish an ambiguity that requires escalation from an invitation to guess;
- exposes real personal/account/player data or violates confidentiality;
- fabricates qualifications, work provenance or tool-use disclosures;
- reviews own work or conceals a conflict;
- cannot reproduce the rationale or disregards the controlled semantic source.

A fail is scoped to the construct/role and triggers remediation/reassessment; do not infer permanent incapacity from one isolated error without review.

## 8. Calibration and reliability

Before production annotation, candidates complete shared training using separate calibration materials. Measure agreement by error category and severity, not only one aggregate coefficient. Report raw agreement and an appropriate chance-corrected statistic (e.g., weighted Cohen's kappa for two raters where assumptions fit, or Krippendorff's alpha for suitable designs), with confidence intervals and category prevalence. Rare critical errors require targeted challenge items; a high overall agreement rate cannot prove competence on rare high-consequence constructs.

Set minimum acceptance thresholds only after pilot data, task design review and uncertainty analysis. Preserve individual annotations, disagreements, adjudication reasons and rubric versions. Recalibrate after material rubric, locale, domain or tool changes.

## 9. Independence, conflicts and governance

- The author cannot be the source reviewer for the same item.
- The first reviewers cannot adjudicate their own disagreement.
- Candidate/assessor relationships, financial interests, vendor ties and prior authorship are disclosed.
- Assessors must not see candidate identity where practical during scoring.
- LLMs may assist with task preparation or terminology discovery only when declared; they cannot be sole assessor, adjudicator or source of qualification.
- All authorization is least-privilege and scoped to locale, role, domain and task type.

## 10. Decision states

`NOT_ASSESSED → EVIDENCE_PENDING → ASSESSMENT_SCHEDULED → ASSESSED`

Possible outcomes: `QUALIFIED_SCOPED`, `PROVISIONAL_SUPERVISED`, `REMEDIATION_REQUIRED`, `NOT_QUALIFIED`, `SUSPENDED`, `EXPIRED`.

No candidate state is advanced by a registry validator. Only an authorized human governance decision supported by the dossier can change qualification status.

## 11. Project baseline

At publication of this specification:
- 12 locale authoring briefs exist at policy level.
- Candidate count: 0 assessed in project evidence.
- Qualified authors/reviewers/TQEs/adjudicators: 0 evidenced.
- Calibration and reliability studies: not run.
- No locale is approved for native content production or release by this document.

## 12. References

- ISO, [ISO 17100:2015 — Translation services requirements](https://www.iso.org/standard/59149.html) (published edition; currently marked to be revised; use as process reference only).
- ISO, [ISO 5060:2024 — Translation output evaluation](https://www.iso.org/standard/80701.html).
- European Commission, [EMT Competence Framework 2026 update](https://translation.ec.europa.eu/news-and-events/news/new-european-masters-translation-emt-competence-framework-reflects-how-ai-changing-translation-2026-10-26_en), 26 October 2026.
- MQM Council, [Error Typology](https://www.themqm.org/mqm-pillars/typology/) and [Scoring Models](https://www.themqm.org/mqm-pillars/the-mqm-scoring-models/).
- American Translators Association, [Certification Exam Guidelines](https://www.atanet.org/wp-content/uploads/2026/02/Guidelines-Online-Exam.pdf).
- Project controls: LOT-CHAT-ANNOTATION-001, LOT-CHAT-CALIBRATION-001, LOT-CHAT-LOCALE-AUTHORING-001, LDR-037, LDR-040 and LDR-041.
