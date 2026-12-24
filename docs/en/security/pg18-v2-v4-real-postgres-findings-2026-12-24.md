# PostgreSQL 18.7 V1–V4 Tenant/Ledger Security Findings

Assessment date: 2026-12-24  
Status: Findings reproduced in an isolated CI database; remediation not implemented or approved.

## Executive decision

The first completed real-PostgreSQL run demonstrates that the current V1–V4 authorization design does not enforce the intended tenant and ledger-write boundaries. Three negative tests failed because the attempted operations succeeded:

1. Tenant A invoked public.post_journal with Tenant B's forged transaction GUC and the function returned successfully.
2. Tenant A directly updated its own ledger account's account_type; PostgreSQL reported one affected row.
3. Tenant A directly inserted financial_effects, a corresponding ledger_journals row, and one debit ledger_lines row without using post_journal. All statements succeeded inside the test transaction.

The positive control (Tenant A's legitimate balanced posting) and A1 control (direct forged-GUC SELECT outside SECURITY DEFINER) passed. This contrast indicates that the cross-tenant failure is exposed by the SECURITY DEFINER execution path, not by ordinary direct SELECT.

All destructive probes ran in a disposable CI database. B1/B2 mutations were rolled back. A2 committed only inside the ephemeral CI database, which was discarded after the run. No production database, data, migration, or deployment was changed.

## Evidence provenance

- Repository: tecpey/lottorito-platform
- Branch: security/pg18-v2-v4-tenant-ledger-proof
- Tested commit: 2607c09e18ab9644dc7a698ddcdb05e7e6a170d9
- Workflow run: https://github.com/tecpey/lottorito-platform/actions/runs/51645003340
- Artifact: pg18-v2-v4-tenant-ledger-security-51645003340-1
- Artifact ZIP SHA-256: 16ca7a01a4f9c38c73bb5d694288fdcb4621438ae20985a739c6be45ea2cbcfe
- PostgreSQL server: 18.7 (Debian 18.7-1.pgdg12+5)
- Node.js: v26.13.0
- npm: 11.20.0
- PostgreSQL client: 16.16; server version separately recorded as 18.7
- Test file SHA-256: 4e2d3961ddf1bbde7877c35d84ec2815c97008fcea51cb55d7671c778435c928

Migration SHA-256 values:

| Migration | SHA-256 |
|---|---|
| V1 | 251dd71d8853e99db059c6d7a6e52e82a146695fcdab3279fe034865b59acc59 |
| V2 | 780e0f4711d54cd6faf78f4752412f069b6d8b09f92dded1a7206c301aa58bfc |
| V3 | d1e849966504dc5ab7d7d2b8c9482390fefacc635c78e3653de19bdcb076e93f |
| V4 | d291c263093d1eacaa992fea4bb3a61090a8ab04e8834c685b9b5b49f00ddf35 |

The run reported 4 passing and 3 failing tests. The three failures are expected security-test failures, not a passing security result.

## Findings

### F-01 — SECURITY DEFINER tenant-boundary bypass

Observed: A real Tenant A LOGIN set app.tenant_id and app.product_id to Tenant B and called public.post_journal with Tenant B account identifiers. The call returned successfully instead of being rejected.

Static explanation: V2's executor RLS policy is permissive and keyed to transaction GUCs. V4 adds a permissive tenant-login policy keyed to session_user. PostgreSQL OR-combines applicable permissive policies. Inside post_journal, current_user becomes ledger_executor while session_user remains Tenant A. The executor GUC policy can therefore admit Tenant B rows even though the tenant identity policy admits Tenant A rows.

Impact demonstrated: The Tenant A session successfully invoked the posting function with Tenant B context. The corrected follow-up run measured the exact Tenant B state delta: financial_effects 0→1, ledger_journals 0→1, ledger_lines 0→2, and ledger_outbox 0→1. The posting function therefore committed a complete Tenant B journal and outbox event from Tenant A's authenticated session.

### F-02 — Tenant roles have direct ledger-account DML

Observed: Tenant A's direct UPDATE of its own ledger account's account_type affected one row.

Static explanation: V4 provisions tenant roles with UPDATE and DELETE on ledger_accounts. V2 enables and forces RLS but has no immutable-mutation trigger on ledger_accounts. Tenant identity RLS scopes the mutation to the tenant; it does not make the account definition immutable.

Scope: The corrected follow-up also demonstrated DELETE: an unreferenced account was deleted with rowCount=1. Both UPDATE and DELETE were executed inside rollback-only transactions, so the test database was restored after each probe.

### F-03 — Tenant roles can directly construct ledger records

Observed: Tenant A successfully inserted rows into financial_effects, ledger_journals, and ledger_lines, creating a one-sided journal without invoking post_journal. The test rolled back the transaction afterward.

Static explanation: V4 grants tenant roles INSERT on these financial tables. V2 immutability triggers cover UPDATE/DELETE, not INSERT. Tenant-login RLS policies authorize rows belonging to the authenticated tenant; they do not require financial records to originate from the balanced posting function.

Impact demonstrated: Direct database privileges permit bypassing the controlled posting path and constructing an unbalanced ledger journal in the disposable test transaction.

## Controls that passed

- Real tenant LOGIN identities were observed as session_user and current_user.
- Legitimate balanced Tenant A posting through post_journal succeeded.
- Direct forged-GUC SELECT by Tenant A did not expose Tenant B's accounts.
- The V1–V4 migration chain applied successfully to PostgreSQL 18.7.

## Remediation direction — proposal only

No migration or runtime change is approved or implemented by this report.

1. Separate trusted executor and tenant-authenticated posting paths. Do not expose a GUC-authoritative executor SECURITY DEFINER function to tenant LOGIN roles. A tenant-facing entrypoint should derive tenant/product from authenticated session_user mapping and ignore caller-controlled tenant GUCs. Keep any GUC-scoped executor entrypoint restricted to the trusted backend identity.
2. Remove direct tenant INSERT/UPDATE/DELETE grants on financial_effects, posting_requests, ledger_journals, ledger_lines, and ledger_accounts. Grant only justified read access; financial writes must pass through a narrowly scoped, audited posting capability.
3. Make authorization composition explicit. Do not infer policy intersection from comments or role non-membership. Prove the policy applicability matrix on PostgreSQL 18.
4. Preserve legitimate tenant posting, trusted worker posting, idempotency, balanced-per-currency validation, outbox atomicity, and tenant isolation.
5. Test forged GUC through SECURITY DEFINER, direct account UPDATE/DELETE, direct INSERT to every ledger table, role membership, function owner, permissive/restrictive policy modes, and independent before/after state counts.

## Limitations and release posture

- Evidence is from an isolated CI database, not Production.
- Production credentials, live tenant data, production network paths, and deployed Worker identity were not tested.
- This is not a claim that data was exfiltrated or that a production incident occurred.
- The proof was repeated successfully on test-source SHA 2607c09e18ab9644dc7a698ddcdb05e7e6a170d9. Subsequent branch commits only updated the bilingual findings, decision register and project-status documents; the tested migrations, workflow and test file did not change. No migration or runtime remediation has been implemented.
- Do not merge, deploy, or run production migrations based solely on this prototype proof.
- Treat the V1–V4 tenant/ledger authorization path as a release blocker until remediated and independently re-proven.
