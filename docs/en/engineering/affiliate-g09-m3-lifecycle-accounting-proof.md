# G09 M3 Lifecycle Accounting Proof — Candidate

**Document ID:** LOT-ENG-G09-M3-LIFECYCLE-ACCOUNTING  
**Version:** 0.2.0  
**Status:** Research candidate. The pre-temporal inductive-invariant assembly passed exact-head TLAPS CI; the final temporal theorem added in the current head is awaiting exact-head validation. This is not M3 acceptance.

## Scope and source boundary

PR [#107](https://github.com/tecpey/lottorito-platform/pull/107) is Draft and stacked on PR #106, branch `research/g09-m3-heartbeat-guard-proof`. This proof workstream is pinned to canonical `formal/G09M3WorkerLeaseGeneration.tla`, Git blob `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`.

All lifecycle claims are scoped to `Mutation = "none"` and `LeaseDuration = 2`. Negative mutation modes remain separate controls. No canonical model, canonical TLC configuration, refinement mapping, or VIEW setting is changed.

## Candidate invariant

The lifecycle invariant is assembled from `TypeOK`, `LifecycleAccounting`, `LifecycleEventSequenceBound`, `LifecycleEventSequenceTyped`, and `LifecycleEventSetsFinite`.

```tla
LifecycleAccounting ==
  mutationCount =
    Cardinality(acceptedHistory) + Cardinality(claimEvents)

LifecycleEventSequenceBound ==
  /\ \A e \in claimEvents : e[15] <= mutationCount
  /\ \A e \in acceptedHistory : e[20] <= mutationCount
```

The sequence fields are 15 for claim-event records and 20 for protected-mutation records. Freshness follows from `NextEventSequence = mutationCount + 1`, derived from the accounting relation. The four event-producing actions are `InitialClaim`, `Reclaim`, `CompetingReclaim`, and `ApplyProtectedTransition`; the other ten Next action families preserve the lifecycle sets and counter under the baseline mutation mode.

## Exact-head proof evidence

Exact-head workflow run **50591048861**, commit `e8e3ca12cf66cd26cfa0e451b81d752c1bdb84e0`, completed successfully. Its preserved artifact is `g09-m3-lifecycle-accounting-50591048861-1` (artifact ID `17351543642`).

| Proof unit | Result |
|---|---:|
| Generic sequence freshness | 1/1 |
| Fresh-singleton cardinality and empty-set facts | 4/4 |
| Lifecycle initialization and record freshness | 30/30 |
| Standalone arithmetic lemmas | 3/3 |
| Lifecycle action induction | 463/463 |
| Visible TypeOK and record well-typedness | 578/578 |
| Inductive-invariant initialization/preservation assembly | 112/112 |

The action induction comprises 158 SMT-proved and 305 trivial obligations. TypeOK comprises 179 SMT-proved and 399 trivial obligations. The invariant assembly comprises 27 SMT-proved and 85 trivial obligations. Exact checkout identity and the canonical A0 source blob were verified.

The strict negative control is expected to fail: its single obligation fails, the process exits with code 10, and the false-result marker is present. This is a required sensitivity check, not a workflow failure.

## Important proof corrections

- The protected accepted-history tuple domain matches the canonical TypeOK product exactly. Its owner component is `{"worker-service"}`; both request-expected-state and work-state tuple positions use the canonical `WorkStates` domain.
- `ProtectedMutationRecordWellTyped` retains the real guard premise `claimOwner = PrincipalOf(w)`; it is not established by broadening the canonical type domain.
- Producer map updates use a generic function-override range lemma. The worker-generation update also uses a bounded-successor lemma derived from the source guard `claimGeneration < MaxGeneration`.
- `LeaseDuration = 2` is explicit wherever the source TypeOK/init proof requires it.
- Earlier failed runs and artifacts remain preserved. The corrected exact-head run above, not the failed attempts, is the current evidence.

## Current final-validation step

After run 50591048861, the assembly module was extended with `LifecycleInvariantIsInvariant`, intended to prove:

```tla
Spec => []LifecycleInvariant
```

It uses the initialization theorem, one-step preservation including stuttering, and TLAPS's PTL backend. The theorem is in current branch head `1b9835439a1020ef24856ed8946576342b316d5c`; it was **not** part of run 50591048861 and must not be reported as proven until the new exact-head workflow completes.

## Remaining gates

1. Validate `LifecycleInvariantIsInvariant` on the exact current head.
2. Run independent TLC validation using a separately identified candidate configuration; do not modify the canonical configuration.
3. Keep VIEW disabled until the saved per-action projection-congruence criterion is explicitly satisfied. The base factorization work contains source-pinned factorizations for all 14 Next action families and a projected-step characterization, but this candidate does not treat that alone as authorization to activate VIEW.
4. Obtain independent review of the complete proof and artifacts.

## Explicit non-claims

This candidate does not establish production/runtime correctness, A0-to-A2 refinement, real financial settlement correctness, or M3 acceptance. It does not authorize merge, deployment, canonical-model changes, or VIEW activation. PR #107 remains Draft/Open.
