# Commission Fraud Holds — Slice 2 (g10, D8)

**Document ID:** LOT-ENG-COMM-003 | **Version:** 1.0.0 | **Status:** Implemented and verified (7/7 e2e on a fresh real-SCRAM DB + full regression)
**Implements:** LOT-ENG-COMM-001 v1 §D8 + payout-readiness gate

## 1. Design (research basis)

Deep-research sources: World Bank FASTT ("allowing holds for further analysis… without losing the payment evidence"), FCA FG24/6 (objective, evidence-first grounds for a delay), payment-operations practice (maker-checker for financial release decisions, audit trail, SLA'd investigation queues). Key principle: **a fraud flag is a CONTROL-PLANE row — it never mutates the immutable commission event.**

## 2. What V34 adds

| Component | Behavior |
|---|---|
| `commission_holds` table | Control plane: event FK, `payee_scope` (role:ref), evidence-first reason, open/released status, claimed actor + real session_user on BOTH sides (created and decided) |
| `private_commission.place_hold` | SECURITY DEFINER with the explicit cross-tenant identity guard (V33 lesson); idempotent per (event, reason); reason required (evidence-first) |
| `private_commission.release_hold` | **Maker-checker (V23 pattern):** the releasing ACTOR must differ from the creating actor; payee recorded; append-only decision |
| Payout-ready query | `status='applied'` AND no open hold on the event AND no open hold on the payee (payee-scoped control) |
| Variance view | draft backlog + held exposure by currency (unmatched/flagged money stays visible) |
| Routes | `POST /commission/events/:id/hold`, `POST /commission/holds/:id/release`, `GET /commission/holds`, `GET /commission/payout-ready`, `GET /commission/variance` |
| Provision/backfill | Exact V33 body + hold surface for future AND existing tenant roles |

## 3. Design corrections made during the slice (probe-proven)

1. **Release deadlock removed:** the first draft blocked releasing ANY hold while another hold on the same payee was open — a deadlock (nothing could ever release). Corrected semantics: holds release independently; the PAYOUT GATE stays closed until no open hold remains for the payee (an investigation can never half-close into money movement). G10B-04 proves both properties.
2. **Maker-checker scope:** enforced on the server-bound ACTOR (V23 pattern); real session_users are recorded on both sides for audit — per-user identity wiring is slice 3.
3. Two PL/pgSQL compile defects (nested DECLARE variable scoping) found at migration time and fixed before any data existed.

## 4. Evidence (fresh real-SCRAM DB, full migration set V1–V34)

G10B-01 hold removes from payout-ready but stays visible/clawable · G10B-02 maker-checker (self-release 409, different actor releases, double release 409, payout restored) · G10B-03 payee-scope blocks ALL that payee's events · G10B-04 independent release + payout gated until fully resolved · G10B-05 variance totals · G10B-06 cross-tenant 404 isolation · G10B-07 negative (blank reason 422; same-reason re-flag idempotent). Regression: payout 5/5, membership 5/5, credential pool 5/5, ledger 4/4, commission e2e 5/5, consumer 4/4.
