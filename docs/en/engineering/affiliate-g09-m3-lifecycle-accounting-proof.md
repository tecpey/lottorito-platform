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

The generic fresh-singleton cardinality lemma also passed its exact-head CI check in run `50489601158`: 2/2 obligations proved (one SMT-proved, one trivial). The TLAPS library file was found inside the checksum-pinned TLAPS distribution at runtime; the workflow records that exact path and adds it to the proof search path.

The first source-level `InitialClaim` preservation theorem was then introduced. Its first integrated attempt exposed a module-instance mismatch between the model's `FiniteSets` operators and the theorem-library instance; the failure was preserved and diagnosed, not bypassed. The current candidate aligns the helper and source model in one module graph. Exact-head run `50489936639` is the validation run for that revision and must be checked before treating this action proof as established.

After `InitialClaim` is proved, the same structure must be applied independently to `Reclaim`, `CompetingReclaim`, and `ApplyProtectedTransition`, followed by the ten non-producing transition families.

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


### Exact-head induction attempt 50490123690 — failed and analyzed

The first `InitialClaim` induction integration completed with 4 of 62 obligations not proved. The exact checkout and canonical A0 blob checks passed; the generic freshness and cardinality proofs passed; the strict negative control retained its expected exit code 10. The four failed obligations were localized to:

- a weakening lemma expressed with implicit `NEW CONSTANT` assumptions, which TLAPS retained as an assume/prove context rather than instantiating as a universally quantified theorem;
- the local accounting arithmetic step, which timed out with an unnecessarily large proof context;
- the new claim-event sequence bound and the unchanged accepted-history sequence bound, both depending on the same non-instantiable weakening lemma.

The proof was not weakened. The candidate now extracts universally quantified arithmetic lemmas into `formal/G09M3LifecycleArithmeticLemma.tla`, splits the accounting identity into smaller equalities, and makes the new event's sequence equality explicit. Exact-head run `50490423701` validates this revision; its result must be inspected before claiming `InitialClaim` preservation.
