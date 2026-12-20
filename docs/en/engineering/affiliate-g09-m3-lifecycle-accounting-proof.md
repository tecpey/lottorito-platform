# G09 M3 Lifecycle Accounting Proof — Candidate

**Document ID:** LOT-ENG-G09-M3-LIFECYCLE-ACCOUNTING-EN
**Version:** 0.1.0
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


## Verified action-preservation milestone — exact-head run 50491465166

The exact commit `9e617581266d21b9226028a34e8af0646e309d7d` passed the pinned CI workflow. Its preserved artifact records:

- Generic sequence freshness: 1/1 proved.
- Fresh-singleton cardinality and empty-set facts: 4/4 proved.
- Lifecycle initialization and record freshness: 30/30 proved (12 SMT, 18 trivial).
- Standalone arithmetic lemmas: 2/2 proved.
- Source-level lifecycle induction module: 162/162 obligations proved (61 SMT, 101 trivial), with no missing or omitted proof steps.
- Strict negative control: expected failure, exit code 10, false-result marker present.
- Exact checkout matched the requested head; canonical A0 source blob remained `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`.

The source-level result now proves `InitialClaim` preservation for the candidate lifecycle accounting, sequence-bound, sequence-typing, and finite-set properties under `Mutation = "none"`. It also proves initialization of the finite-set and sequence-typing properties. The proof uses the checksum-pinned TLAPS library's `FS_CardinalityType` rather than unfolding the recursive cardinality definition, and pointwise quantified proofs make the required domain assumptions explicit.

An earlier exact-head run produced 159 proved obligations but TLAPS correctly reported three missing proof steps: the `SUFFICES` steps had no explicit subproof. Those steps now have explicit `OBVIOUS` justifications. The subsequent exact-head run is complete, not merely a collection of proved leaf obligations.

This milestone is deliberately narrow. `InitialClaim` preservation is conditional on the stated strengthening assumptions; it does not establish that those assumptions are preserved by all actions. The other three event-producing transitions, every non-producing transition, and the relevant type-domain invariants remain to be proved. No full inductive invariant, TLC validation, A0-to-A2 refinement proof, or VIEW eligibility is claimed.

The proof structure follows the TLA+ proof rules for `SUFFICES`, `TAKE`, and `BY ONLY` in Lamport's [TLA+ Guide, Section 7](https://lamport.azurewebsites.net/tla/tla2-guide.pdf), particularly the quantified-proof and restricted-context rules.

## Next proof sequence

1. Prove `Reclaim` preservation with the same explicit decomposition.
2. Prove `CompetingReclaim` preservation.
3. Prove `ApplyProtectedTransition` preservation, including its protected mutation record.
4. Prove stuttering preservation for every non-producing action family under the baseline mutation mode.
5. Establish the required `TypeOK`/integer-domain preservation and prove the complete invariant from `Init` and `Next`.
6. Only then run TLC against a separately identified candidate configuration. Do not introduce VIEW until projection congruence has been established for every action family.

## Reusable claim-event append proof — exact-head run 50491874564

The proof was refactored to isolate the common state-update contract:

```tla
ClaimEventAppend(w, kind, token) ==
  /\ claimEvents' = claimEvents \cup {ClaimEventRecord(w, kind, token)}
  /\ acceptedHistory' = acceptedHistory
  /\ mutationCount' = mutationCount + 1
```

A single generic theorem now proves that this append shape preserves lifecycle accounting, sequence bounds, sequence typing, and finite-set properties. Three source-specific wrappers prove that the actual InitialClaim, Reclaim, and CompetingReclaim actions satisfy that exact append contract. The generic theorem constrains kind to the two source-defined values and uses the existing generic freshness theorem.

Exact-head run 50491874564, commit 1e4aa37ff709d57dc68538ddb7e42b5daef5afdb, passed with 201/201 induction obligations proved (70 SMT, 131 trivial). The artifact also records the earlier initialization/freshness, arithmetic, cardinality, exact-checkout, canonical-A0, and strict-negative-control results. The negative control remained an expected failure with exit code 10.

This proves the three claim-event action wrappers against the shared append lemma under the baseline assumptions; it does not prove preservation of those assumptions by every transition. The next distinct producer is ApplyProtectedTransition, which appends to acceptedHistory using the 20-field protected-mutation record. It requires a separate protected-mutation append lemma; it must not be forced into the claim-event contract.

## Protected-mutation append proof — exact-head run 50492184431

A second append contract now covers the distinct protected-mutation record:

```tla
ProtectedMutationAppend(w) ==
  /\ acceptedHistory' = acceptedHistory \cup {ProtectedMutationRecord(w)}
  /\ claimEvents' = claimEvents
  /\ mutationCount' = mutationCount + 1
```

The generic protected-mutation append theorem proves lifecycle accounting, sequence bounds, sequence typing, and finite-set preservation. The source-specific wrapper proves that ApplyProtectedTransition satisfies this contract. This proof deliberately keeps the 20-field protected record and its sequence field at index 20 separate from the 15-field claim event and index 15.

Exact-head run 50492184431, commit b4a97a4193ea97f1020ec7b10ae9b96be8cba9b3, passed with 362/362 induction obligations proved (127 SMT, 235 trivial). Its manifest explicitly records all four event-producing action wrappers: InitialClaim, Reclaim, CompetingReclaim, and ApplyProtectedTransition. The strict negative control remains an expected failure with exit code 10; the exact checkout and canonical A0 source blob checks passed.

The four producer actions are now covered by their two distinct append contracts, but the full inductive invariant is not yet established. The next proof unit is the common stuttering contract for all ten non-producing actions under Mutation = "none". After that, prove preservation of the required type/domain assumptions and assemble Init => Inv and Inv /\ Next => Inv'. TLC remains a later independent check; VIEW remains prohibited until action-family projection congruence is proved.

## All lifecycle action families covered — exact-head run 50492339036

The lifecycle proof now has two producer append contracts plus one common stuttering contract. The exact-head CI run for commit 782d9369214f9f08995dab8c6a0303f51c9be414 passed with 463/463 induction obligations proved (158 SMT, 305 trivial). The artifact manifest explicitly records:

- Claim-event append: InitialClaim, Reclaim, CompetingReclaim — 3/3.
- Protected-mutation append: ApplyProtectedTransition — 1/1.
- Non-producing stutter: all ten remaining Next action families — 10/10.
- Initialization/freshness 30/30; cardinality 4/4; arithmetic 3/3; generic sequence freshness 1/1.
- Strict negative control: expected failure, exit code 10.
- Exact checkout SHA matched; canonical A0 source blob remained unchanged.

This closes the lifecycle-specific preservation cases across all 14 action families under Mutation = "none". It does not yet close the full model invariant because the action proofs still consume type-domain premises, notably mutationCount in Int and NextEventSequence in Int.

The base PR #106 already contains reusable TypeOK decomposition and hidden-TypeOK preservation across Next, plus visible TypeOK preservation for StartRequest and SetWorkerClockSkew. Its InitTypeOK proof explicitly requires LeaseDuration = 2. Visible TypeOK preservation for the remaining action families is still open there. This workstream will reuse those exact-head proofs rather than duplicate them.

## Next gate: close TypeOK premises

1. Reuse TypeOKDecomposition and NextPreservesHiddenTypeOK from the base factorization proof.
2. Prove visible TypeOK preservation for the remaining 12 action families, starting with the event-record producers and then the eight visible stutter/administrative actions.
3. Connect TypeOK to the lifecycle proof premises, including finite event sets, integer counter domain, and integer next-event sequence.
4. Assemble the complete inductive invariant and independently verify it before TLC. VIEW remains blocked until projection congruence is established for every action family.


### TypeOK record-domain audit

The first isolated TypeOK record-shape experiment reported 4/4 obligations, but a subsequent source audit found that its provisional `ProtectedMutationDomain` over-approximated the canonical `VisibleTypeOK` domain by allowing `"none"` as the accepted-history owner. That result is **not accepted as evidence for the corrected theorem**.

The candidate now matches the canonical accepted-history product exactly: the owner component is `{"worker-service"}`. The protected-record typing lemma additionally requires `claimOwner = PrincipalOf(w)`, which must be derived from the protected-transition guard (`ProtectedTransitionGuardVisible` / `OwnerGuard`). This preserves the real guard precondition instead of weakening the model's type domain.

Exact-head validation of this stricter bridge and the field-level visible-TypeOK proofs is running in workflow `50495505551` against commit `46fe17503868b2daae93a5e54de65d21742eedcf`. Until that run completes and its artifact is inspected, no TypeOK action-preservation claim is accepted.
