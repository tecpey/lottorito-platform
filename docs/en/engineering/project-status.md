# Verified Project Status and Continuation Point

**Document ID:** LOT-OPS-001 | **Version:** 0.4.0 | **Reviewed:** 2026-11-30

## Verified state at the latest review
- Repository `tecpey/lottorito-platform` is Public and uses `main` as its default branch, per the owner's decision (observed head: `874a2d8b8f0132d17f45e864e36eaf2456eeeed2`).
- `AGENTS.md`, root README, and `docs/fa` / `docs/en` READMEs exist.
- Official vector brand assets and favicon are committed in `assets/logo/` with dual-theme SVG support and documented in bilingual specification `LOT-BRAND-001`.
- PR #75 (brand identity, base `main`) is Open, non-Draft, mergeable, and carries the bilingual white-label/attribution hardening commit `817b45600ce2405e50b51e996b99ea6fa9e5cf24` (2026-11-30): tenant themes/logos are configurable only through approved, versioned assets and a controlled preview-and-publication flow; branding does not alter tenant or legal identity, eligibility, or authorization; arbitrary CSS/HTML/scripts are excluded; the Chat Widget requires separate entitlement and validated installation-level tokens. Persian and English versions were updated in the same commit.
- Separate workstream (repo `lottorito-platform` formal models, tracked in project PRs #76/#83): the G09 M3 TLC job budget was raised from 20 to 90 minutes in Draft PR #83 after run `46496949944` was cancelled mid-baseline by the 20-minute job timeout with no semantic error; measurement run `46502971323` was in progress at this review. No merge, deployment, or production access occurred.
- Issues #10–#14 continue to track Attribution, QA, Threat Model/Data Governance, UX, and SRE gaps; Issue #8 tracks the final roundtable; Issue #9 tracks the initial documentation audit.

## Initial audit conclusion
The documentation foundation is suitable for detailed design, but the actual partner contract and sandbox, complete OpenAPI/Event Contract, financial definitions, Attribution, QA Strategy, Threat Model/Data Governance, UX, and SRE/Operations require further work. See `LOT-AUDIT-DOC-001`.

## Not yet verified
No application implementation, executable schema/migration, test suite, GitHub Actions workflow, automated parity check, partner API connection, sandbox, financial calculation, payout, or production deployment has been verified. No status checks were reported for the current PR #7 head. Absence of status checks is not a passing test result.

## Continuation instructions for every agent
1. Read this document and `AGENTS.md`.
2. Read relevant documents in both languages, especially `LOT-DATA-001` and `LOT-AUDIT-DOC-001`.
3. Re-check actual branches, files, issues, and PRs on GitHub; the SHA here is only a review-time snapshot.
4. Search existing issues and PRs before creating work; do not duplicate LOT-001 through LOT-006.
5. Convert ambiguity into questions or issues; never turn assumptions into rules.
6. Deliver documentation changes in both languages, in one PR, with evidence.
7. Do not confuse the conceptual model with an executable schema or migration; resolve open decisions and ADRs first.
8. Do not merge, deploy, or perform financial/production operations without the required authorization.

## Next sequence
1. Specialist review of PR #7 and Persian/English parity.
2. Complete LOT-001 through LOT-006 and resolve DATA-Q01 through DATA-Q12 in approved records.
3. Complete new specifications tracked by Issues #10–#14.
4. Obtain the partner's actual contract and sandbox.
5. Approve technology/database ADRs, then logical schema and migrations.
6. Implement parity CI, tests, and application scaffolding.
7. Conduct the final roundtable after MVP completion and before release-readiness approval.

## Owner decisions required
Nature of the USD 100 promotional credit, NGR definition, commission rates/distribution, progression rules, withdrawal policy, sponsor/downline transfer model, jurisdictions, attribution model, and partner API details.
