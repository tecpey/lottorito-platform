# Commission → Payout Bridge + Velocity Auto-Hold — Slice 4 (g10)

**Document ID:** LOT-ENG-COMM-005/006 | **Version:** 1.0.0 | **Status:** Implemented and verified (4/4 bridge+velocity e2e + full 9-suite regression, fresh real-SCRAM DBs)
**Implements:** LOT-ENG-COMM-001 v1 (payout readiness → payout instructions; D8 auto path)

## 1. Bridge — commission events become payout instructions (LOT-ENG-COMM-005)

Deep-research basis: Track360 ("every payout line traceable back to the commission event, the rule that priced it, the approval that released it and the rail that settled it"); Slemtech batch settlement ("the payout insert and the mark-settled happen in the same transaction"; DB unique constraint as the arbiter); Vobero ("replaying an accounting export must not resend payment"); Introw (payees without payout setup stay in the batch).

**V36 adds `commission_payout_links`:** event FK, payout_id, run_id, payee_key, audit-copy amount, claimed actor + real session_user. Invariants:

| Invariant | Enforcement |
|---|---|
| An event pays at most once | PRIMARY KEY (tenant, product, event_id) + link insert guard |
| Same run+payee = same instruction | deterministic key sha256("cp"\|tenant\|product\|payee\|currency\|run) + payout_instructions UNIQUE |
| Links + instruction atomic | ONE transaction per payee (blast radius = one payee) |
| Linked events never re-pay | payout-ready excludes linked events (JOIN NOT EXISTS) |
| Corrections never rewrite history | clawback of a linked event is 409 — the payout lifecycle (cancel/return) owns corrections |
| Rerun of a run is a read-and-keep | rerun reports existing links duplicate=true, no second instruction |
| No-destination payee | skipped for a later run (not failed), events stay payout-ready |

**Routes:** `POST /commission/payout-runs` (runId + actor). Per-payee aggregation by (payee, currency); destination resolved via holderRef (exact match, approved state).

### Probe-proven corrections during this slice
1. The first draft added a UNIQUE (run, payee) index on links — it wrongly FORBADE multi-event aggregation (the second link of the same payee violated it). Removed: the one-payout-per-payee-per-run invariant is enforced by the deterministic payout key, not by an extra index.
2. The link INSERT missed `created_sess` (NOT NULL audit contract) — now populated with the real session_user.
3. `payoutReady` did not exclude linked events — fixed with a NOT EXISTS join.
4. Clawback of a linked event returned 500 instead of 409 — error mapping added.

## 2. Velocity auto-hold — the D8 auto path (LOT-ENG-COMM-006)

Deep-research basis: AffiliateTracking ("commission and hold commit together" — rules run in the same transaction as the credit); iRev (auto-hold before approval, on the same event stream); Track360 velocity guide (sliding-window semantics, identifier+event+window+threshold, dedupe of duplicate deliveries); Vobero ("review does not pause a payment by itself" — the hold IS the money gate).

**Design:** rules live in the ACTIVE attribution rule's `definition.fraud_velocity` array (governed by the V35 four-eyes lifecycle — no config outside governance). On every NEW ingest, inside the SAME transaction:

- count the payee's non-clawed events in the trailing window (current event INCLUDED; idempotent duplicates never count — read-and-keep returns before the rules run);
- when count > threshold: `place_hold` on the NEW event only (never the payee's whole balance), evidence-first reason `velocity:<rule-id>:<window>h:<count>><threshold>`, actor `velocity-engine`;
- one hold per event per ingest; no rules configured = read-only (zero behavior change).

**Evidence (G10D-01..04):** aggregation + traceable links + rerun no-op + linked-exclusion; no-destination skip; clawback 409; four-eyes velocity rule promotion, third ingest over threshold → exactly one hold on the NEW event with the evidence reason, re-delivery does not re-hold, held payee is payout-gated, release restores the path. Regression (fresh DBs): commission 5/5, holds 7/7, governance 5/5, consumer 4/4, bridge 4/4, payout 5/5, membership 5/5, credential pool 5/5, ledger 4/4.
