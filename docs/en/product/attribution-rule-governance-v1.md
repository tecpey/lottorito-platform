# Attribution Rule Governance + Four-Eyes Earned — Slice 3 (g10)

**Document ID:** LOT-ENG-COMM-004 | **Version:** 1.0.0 | **Status:** Implemented and verified (5/5 governance e2e + full regression 8 suites, fresh real-SCRAM DBs)
**Implements:** LOT-ENG-COMM-001 v1 (versioned attribution rules + full maker-checker on the earned path)

## 1. Design (research basis)

Deep-research sources: rule-engine lifecycle practice (Nected, ezrules, DecisionRules, RuleCraft, ruleengine.ai). Adopted principles: **rule versions are immutable records**; activation is a **promotion** (draft → active) gated by **four-eyes** — the creator cannot promote their own version; **exactly one active version** per (tenant, product) at any moment; every governance decision records the claimed actor and the real session_user.

## 2. What V35 adds

| Component | Behavior |
|---|---|
| Rule metadata | `created_by` / `promoted_by` / `promoted_at` on `attribution_rules`; invoker-rights immutability trigger (V33 lesson) — rule rows are never edited or deleted in place; promotion runs through the SECURITY DEFINER path |
| `private_commission.create_rule` | New version per call (MAX+1), always a DRAFT (inactive) |
| `private_commission.promote_rule` | FOUR-EYES in the DB (promoter ≠ creator, P0004); retires the previous active version; exactly one active per (tenant, product) |
| `commission_earned_proposals` | One open proposal per event (partial UNIQUE index); proposed/approved with both actors + both session_users |
| `private_commission.propose_earned` | Maker path: draft event required, cross-tenant fail-closed guard |
| `private_commission.approve_earned` | Checker path: approver ≠ proposer (P0004), event must still be a draft, atomic flip via `set_status` |
| Service/routes | `markEarned(maker, checker, reason)` — self-approval rejected at the boundary AND in the DB; `POST/GET /commission/rules`, `POST /commission/rules/:v/promote` |
| Provision/backfill | Exact V34 body + governance surface for future AND existing roles |

## 3. Breaking change (documented, coordinated)

`POST /commission/events/:id/earned` now requires `makerActor` + `checkerActor` (previously a single `actor`). The old single-actor call was an unguarded self-approval path — the exact defect four-eyes exists to remove. All commission suites were updated together in this PR.

## 4. Evidence

G10C-01 lifecycle (drafts, self-promote 409, promote → exactly one active, re-promotion retires the old version, re-promote of active 409) · G10C-02 rule immutability (direct UPDATE rejected by the trigger; DELETE by the trigger AND the fail-closed privilege model) · G10C-03 earned maker-checker (self 409, different actors flip, proposal records both actors) · G10C-04 double-earned 409 · G10C-05 cross-tenant 404 isolation. Regression (fresh DBs): commission e2e 5/5, holds 7/7, governance 5/5, consumer 4/4, payout 5/5, membership 5/5, credential pool 5/5, ledger 4/4.
