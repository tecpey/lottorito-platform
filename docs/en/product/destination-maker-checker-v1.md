# Destination Maker-Checker v1 (V42)

**Document ID:** LOT-ENG-PAYOUT-024 | **Version:** 1.0.0 | **Status:** Implemented | **Migration:** V42

## Purpose

Stage-51 step-3 deep-dive (roadmap step 7) found a REAL actor-separation gap: the maker-checker invariant existed ONLY for payout instructions (V6: requester ≠ approver). At the DESTINATION level the same actor could verify AND approve the same bank details — a single compromised account could push its own destination through unchallenged. V42 closes the gap at the DATABASE boundary (the layer that cannot be bypassed by any client or future route).

## Contract (V42)

- The `approve` event on a payout destination requires an actor DIFFERENT from the actor of the most recent successful `verify` recorded in `payout_destination_transitions` — an immutable audit source (V6 triggers forbid UPDATE/DELETE), so the check cannot be gamed by editing history.
- The LAST verify actor always governs: a re-verify by another actor rebinds the separation to them.
- Verification reset semantics preserved: `update_details` clears `verified_at` and returns the destination to `pending_verification` (per the V6 rule table). **V42 additionally fixes a V6 defect: `update_details` now actually SETS the status to the rule-table target** — previously the row kept its old status while the rule table claimed otherwise.
- History untouched: no retroactive rewriting; applies to fresh approvals.
- Fail-closed: approve without any prior verify is already rejected (V6 `verified_at IS NULL`); V42 adds the actor separation WITHOUT weakening any existing rule.

## Evidence (G25, real PostgreSQL, fresh DB, full V1..V42 chain, 5/5)

- G25-01 same actor verify→approve REJECTED (maker-checker violation)
- G25-02 different actor accepted; approval recorded with the approver in the immutable transitions log
- G25-03 the LAST verify actor governs — re-verify by v2 blocks v2, v3 approves
- G25-04 invariant survives revoke → update_details → verify → approve round-trip
- G25-05 audit trail immutability still enforced (UPDATE rejected)

## Regression impact

Unified runner (LOT-OPS-010) extended to 14 suites; ALL GREEN: 71 tests / 0 failures.
