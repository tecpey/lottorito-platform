# Payout Lane Fencing — Bounded Formal Model

**Document ID:** LOT-PAYOUT-001-FORMAL-001 | **Version:** 0.1.0 | **Status:** Experimental model; not a production proof

## Purpose and boundary

This model is a bounded TLA+/TLC abstraction of the V11 payout execution-lane policy. It is intentionally separate from the SQL migration and runtime implementation. It checks a small state space for lane serialization, same-logical-batch recovery, lease ownership, fencing-token advancement, and stale-worker write rejection.

The model is not a refinement proof of PostgreSQL, the V10 schema, a future V11 migration, the TypeScript worker, provider APIs, or the financial ledger. It does not establish liveness, production safety, authorization policy, calendar semantics, or external-effect idempotency.

## State and actions

The model contains one execution lane, two workers, two ordered business dates, and three bounded attempt identities. A logical batch remains associated with its date while a lease expires and a new attempt takes ownership. Reclaim increments the fencing token and marks the prior attempt expired; the old worker retains its local attempt/token until it explicitly acts.

The modeled transitions are:
- start a new date only after the previous date is resolved;
- heartbeat only while the current worker, attempt, token and lease are valid;
- advance abstract time;
- reclaim an expired lease for the same logical date with a higher token;
- accept an effect only when the worker/attempt/token match the current lane and the lease is unexpired;
- record a rejected stale effect attempt;
- finish or fail the current batch;
- model an authorized operator retry or waiver as abstract control actions.

The operator actions are abstractions only. This model does not specify identity, role grants, four-eyes approval, evidence requirements, or audit persistence.

## Invariants checked

- TypeOK: all modeled state remains in its finite domains.
- LeaseOwnerConsistency: a running lane has exactly one current attempt/owner whose token equals the lane fence; a non-running lane has no lease owner.
- NoUnresolvedBatchOverlap: at most one logical date is unresolved, and it is the current lane date.
- NoStaleEffectAccepted: each accepted effect records the worker token and lane fence observed at commit, and those values must match.

The finite TLC configuration is a counterexample-finding exercise, not an unbounded theorem. A passing run means only that TLC found no invariant violation in this exact bounded model/configuration/toolchain.

## Projection and reduction discipline

No TLC VIEW or state projection is used. The model is checked without a projection, so no projection-congruence claim is being made. Any later state-space reduction must first factor each action family into guard, parameter domain, and observable-state update, then prove projection congruence before using VIEW.

## Reproducibility

The workflow checks out the exact tested commit, downloads TLA+ Tools 1.7.4, verifies its SHA-256 digest, records model/config hashes and Java version, and preserves TLC output. A timeout is INCONCLUSIVE, not PASS. A model failure or tool error fails the workflow.

## Next proof obligations

Before treating this model as a basis for implementation, independently review its transition coverage and add negative controls that deliberately remove:
1. the token equality from the write guard;
2. the unresolved-prior-date guard from StartBatch;
3. same-logical-date preservation from ReclaimExpired.

Then compare the model's abstract actions against the proposed V11 SQL transaction boundaries and TypeScript worker paths. No SQL or runtime implementation is authorized by this model alone.
