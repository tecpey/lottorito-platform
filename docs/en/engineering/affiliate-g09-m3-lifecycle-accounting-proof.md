# G09 M3 Lifecycle Accounting Proof — Candidate

**Status:** Research candidate; not accepted as an inductive invariant or M3 evidence.

## Scope and source boundary

This workstream is stacked on the G09 M3 factorization work and is pinned to the canonical source module `formal/G09M3WorkerLeaseGeneration.tla` at Git blob `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`.

It does not modify the canonical A0 model, TLC configuration, refinement mapping, or VIEW settings. The current proof obligations are scoped to the baseline configuration `Mutation = "none"`. Negative mutation modes remain separate controls and are not covered by this baseline invariant.

## Candidate strengthening

```tla
LifecycleAccounting ==
  mutationCount =
    Cardinality(acceptedHistory) + Cardinality(claimEvents)

LifecycleEventSequenceBound ==
  /\ \A e \in claimEvents : e[15] <= mutationCount
  /\ \A e \in acceptedHistory : e[20] <= mutationCount
```

The accounting relation is intended to connect the mutation counter to the number of accepted lifecycle records. The sequence bound states that every already-recorded event sequence is no greater than the current mutation count.

Given both relations:

```
NextEventSequence
  = Cardinality(acceptedHistory)
  + Cardinality(claimEvents) + 1
  = mutationCount + 1
```

A newly constructed record therefore has a sequence strictly greater than all records already present. A generic arithmetic/set-membership lemma is kept in a separate module so its proof can be reviewed independently of the worker model.

## Transition classification to verify

The model has four event-producing transitions:

- `InitialClaim`
- `Reclaim`
- `CompetingReclaim`
- `ApplyProtectedTransition`

The other transition families must preserve both relations without appending an accepted lifecycle event or incrementing `mutationCount`. In particular, under `Mutation = "none"`, `RejectProtectedTransition` must leave the counter and both event sets unchanged.

This classification is a proof plan, not yet a completed preservation proof.

## Verified proof stage — exact-head run 50489470982

The exact pushed commit `7d8be8edc8517cec14fbdcc7c4f3cff86ffb4d7c` completed successfully. Its artifact records:

- Generic sequence freshness: 1/1 obligation proved.
- Lifecycle initialization and record freshness: 30/30 obligations proved (12 SMT-proved, 18 trivial).
- Strict negative control: expected failure, exit code 10, false-result marker present.
- Exact checkout SHA matched; canonical A0 source blob remained `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`.

This is a bounded proof milestone only. It is not a proof of action preservation or an inductive invariant.

The next preservation step introduces the generic finite-set fact that adding a fresh singleton increases cardinality by exactly one. The source-specific accounting proof must then use it separately for each event-producing transition and prove stuttering preservation for every other transition family.

## Required proof obligations

1. Initialization of both strengthening predicates.
2. Freshness of claim-event records and protected-mutation records.
3. Preservation of accounting and sequence bounds by each of the four event-producing transitions.
4. Preservation by every non-producing transition under the baseline mutation mode.
5. Assembly of the full inductive invariant:
   `Init => Inv` and `Inv /\ Next => Inv'`.
6. Exact-head TLAPS execution, strict negative control, and independently reviewable artifacts.
7. TLC checking of the strengthened invariant on a separately identified candidate configuration.

## Explicit non-claims

Passing the initialization and freshness lemmas does not prove LifecycleAccounting preservation. It does not prove TypeOK preservation, A0-to-A2 refinement, full-state correctness, or eligibility for TLC VIEW. M3 remains unaccepted until the complete action-by-action induction and its independent verification pass.

No merge, deployment, canonical-model change, or VIEW activation is authorized by this candidate.
