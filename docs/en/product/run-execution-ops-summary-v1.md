# Run Execution (auto policy) + Ops Summary — Slice 5 (g10/g11)

**Document ID:** LOT-ENG-COMM-007/008 | **Version:** 1.0.0 | **Status:** Implemented and verified (3/3 runexec e2e + full 10-suite regression, fresh real-SCRAM DBs)
**Implements:** LOT-ENG-COMM-001 v1 (closing the loop to the rail under explicit policy)

## 1. Run execution — auto approve/submit within explicit policy boundaries (LOT-ENG-COMM-007)

Deep-research basis: gizmolab treasury controls ("Permit automatic approval only within explicit policy boundaries"); volanea hybrid model ("automated validation and risk checks + a human-readable review and approval screen"; phased submission); gruv.ai payout states ("an accepted request is not proof of beneficiary credit" — submitted ≠ settled); Proper ("distinguish an instruction accepted for processing from a completed transfer").

**Design:**
- **Policy source** = the ACTIVE attribution rule's `definition.payout_auto_policy` (`maxAutoApproveMinor`, `currencyCodes`) — governed by the V35 four-eyes lifecycle like every other rule config. No config outside governance.
- **Boundary rule:** a payout auto-approves AND auto-submits ONLY when instruction amount ≤ cap AND currency in the policy list. Above cap or without a policy → `policyDecision: "human-approval-required"`, the payout stays `requested`, and the engine NEVER submits it (the auto boundary held when re-executed after a human approve — G11-01).
- **Submit ≠ settle:** submit posts the hold journal (Dr payable / Cr clearing) through the V5 sufficiency gate and takes the instruction to `submitted` — the settle path stays with the existing rail lifecycle.
- Idempotent re-execution: an already-approved/above-cap payout is reported, never double-transitioned.

**Route:** `POST /commission/payout-runs/:runId/execute`.

## 2. Ops summary — one glanceable heartbeat (LOT-ENG-COMM-008)

Deep-research basis: DAR OrbitPayout command center (glanceable headline metrics; exceptions queue; "reconciliation on track or quietly falling behind"); horizon-labs control surface (separate values for eligible, submitted, in-transit, paid, returned; exception queues with owners and aging); 21st.dev Settle ("live variance banner", integer minor units everywhere).

**Route:** `GET /commission/ops-summary` (read-only, RLS-scoped):
- `variance` buckets (draft_unapproved / held_open with counts and totals per currency)
- `openHolds` (the fraud-hold triage queue with evidence reasons)
- `payoutReadyCount` + `payoutReadyTotalByCurrency` (the eligibility backlog)
- `runs`: recent payout runs with payee count, total and per-run payout-state distribution (submitted/requested/...) — tenant-isolated (G11-03 proves no cross-tenant leak)

**Engineering notes (probe-proven):** reads are sequential on the tenant runner — concurrent reads hit PostgreSQL's "tuple concurrently updated" during catalog-dependent operations; the ops heartbeat aggregates state distribution with two provably-correct sequential reads rather than one fragile join.

**Evidence:** G11-01 (cap boundary + human-approval-required + boundary holds after human approve), G11-02 (within-cap auto approve+submit with exactly-once hold journal via posting_requests), G11-03 (heartbeat structure + tenant isolation). Regression (fresh DBs): commission 5/5, holds 7/7, governance 5/5, bridge 4/4, consumer 4/4, runexec 3/3, payout 5/5, membership 5/5, credential pool 5/5, ledger 4/4.
