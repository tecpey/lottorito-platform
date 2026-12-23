# Payout Lane Fencing — Bounded Formal Model

**Document ID:** LOT-PAYOUT-001-FORMAL-001 | **Version:** 0.5.0 | **Status:** Experimental bounded model; not a production proof

## Purpose and boundary

This TLA+/TLC model abstracts one payout execution lane, two workers, a finite non-empty set of ordered due-date slots supplied by an authoritative schedule, and three bounded attempt identities. The due-date set is an explicit input; this model does not calculate weekends, holidays, local cutoffs, or time zones. It checks that only the earliest unstarted due-date slot can start; the separate prior-batch guard prevents it from leapfrogging an earlier unresolved slot, an expired lease is recovered for the same logical date with a strictly higher fencing token, and a stale attempt cannot commit an effect after recovery.

It is not a refinement proof of PostgreSQL, the V10 schema, a future V11 migration, TypeScript workers, provider APIs, or the financial ledger. It does not establish liveness, production safety, authorization policy, calendar semantics, or external-effect idempotency.

## State and transitions

Each attempt receives an immutable capability tuple: worker identity, attempt identity, and fencing token. The model deliberately permits the same worker identity to reclaim an expired lane. This is important: owner identity alone must not make an old execution valid after recovery.

The modeled transitions are:
- start only the earliest unstarted due-date slot supplied by the abstract schedule; the separate prior-batch guard requires every earlier started slot to be succeeded or explicitly waived;
- heartbeat only for the current attempt and fencing token before lease expiry;
- advance abstract time;
- reclaim an expired lease for the same logical date, mark the previous attempt expired, and increment the fence; a parameterized guard lets a negative control attempt to replace that logical date;
- accept a representative side effect only if the worker/attempt capability is recorded, the lease is live, and the presented token equals the current lane fence;
- finish or fail the current attempt;
- model operator retry and waiver as abstract control transitions.

`EffectKinds` is intentionally a singleton (`write`). It abstracts the common authorization boundary that every database side effect must pass; it does not prove that payout, journal, outbox, reconciliation, escalation, and finalization code paths all invoke that boundary. Each of those paths needs separate runtime/SQL tests.

## Invariants

- `TypeOK`: modeled state remains in its finite domains.
- `LeaseOwnerConsistency`: a running lane has a current running attempt whose owner and attempt token match the lane owner and fence; non-running lanes have no owner.
- `NoUnresolvedBatchOverlap`: at most one business date is unresolved, and it is the current lane date.
- `NoDueDateSkipped`: every started due-date slot has every earlier slot in the supplied schedule already started; the start guard additionally requires the exact earliest unstarted slot.
- `NoStaleEffectAccepted`: every accepted effect records the presented token equal to the lane fence observed at commit.

## Projection and state-space discipline

No TLC `VIEW` or state projection is used. No projection-congruence claim is made. State-space size is reduced by semantic abstraction (one representative effect kind and a bounded two-date/three-attempt model), not by hiding state. Any future `VIEW` use requires action-family factorization into guard, parameter domain, and observable-state update, followed by a projection-congruence proof.

## Negative control

The CI workflow runs the correct model with all four guards enabled. It then runs four one-factor mutants: (1) token equality disabled, which must violate `NoStaleEffectAccepted`; (2) prior-batch serialization disabled, which must violate `NoUnresolvedBatchOverlap`; (3) same-logical-batch recovery disabled, which must violate `NoUnresolvedBatchOverlap`; and (4) earliest-due-date enforcement disabled, which must violate `NoDueDateSkipped`. The workflow fails if the baseline times out, any mutant times out, or any mutant fails to produce its exact expected invariant violation.

A baseline PASS is only a bounded result for this exact model, configuration, toolchain, and commit. A timeout is INCONCLUSIVE, never PASS. These negative controls check sensitivity to removal of the token guard, prior-batch serialization guard, same-logical-batch recovery guard, and due-date sequencing guard; they do not prove completeness of the abstraction or correctness of any real calendar generator.

## Reproducibility

The workflow checks out the exact tested commit, verifies the TLA+ Tools 1.7.4 JAR SHA-256, records model/config hashes and Java version, and preserves the baseline and all four mutant TLC logs plus an outcome manifest.

## Remaining proof and implementation obligations

Before production V11 SQL/runtime integration and cutover:
1. independently review transition coverage and map each abstract action to exact SQL transaction boundaries;
2. compare the abstract actions with the V11 SQL functions and test the actual PostgreSQL lane lock, attempt creation, fencing checks, and side effects under two concurrent sessions;
3. prove that every side-effecting path validates the fence in the same transaction as its mutation;
4. add separate tests for stale-token rejection on payout state, journal, outbox, reconciliation, escalation, and finalization;
5. define and test operator authorization, retry/waiver audit evidence, worker-drain cutover, and lease timing from measured workload data;
6. define the owner-approved business calendar/time-zone policy and make due-date materialization authoritative; this bounded model verifies sequencing only over an explicit finite due-date set.

This model alone does not authorize migration, runtime changes, merge, or deployment.
