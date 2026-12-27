# G09 M3 Projection Guard Reduction

**Document ID:** LOT-AFFILIATE-G09-M3-PROJECTION-GUARD-REDUCTION-001  
**Version:** 0.1.0  
**Status:** Proposed research control; finite guard lemma only

## 1. Decision and boundary

This step isolates the only conditional guard dependency found by the source-pinned audit: `HeartbeatGuard` mentions `requestPreLockValid` and `workerClock` in two mutation-specific branches. All three source-audit configurations pin `Mutation = "none"`.

The intended reduction is:

```tla
HeartbeatGuard(w) =
    CommonHeartbeatGuards(w)
    /\ LeaseGuard(persistenceTime)
```

where `CommonHeartbeatGuards(w)` is the conjunction of the owner, expected-state, work-state, generation, token, lifecycle, tenant and installation checks.

This PR adds an isolated finite TLC check of that branch reduction. It does **not** add a VIEW configuration, alter A0/A2, weaken TypeOK, change refinement, or prove full projection congruence.

## 2. Source and toolchain pins

- A0 source blob: `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`
- TLC: 2.19, TLA+ Tools v1.7.4
- TLA+ Tools JAR SHA-256: `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`
- Workers: 1; seed: 1; heap: 1 GiB; symmetry: not enabled.

The workflow checks the exact A0 Git blob and JAR digest before execution.

## 3. Exhaustive finite check

`G09M3ProjectionGuardReduction.tla` extends the exact A0 module. It holds every non-guard input at a valid representative state, fixes the common heartbeat guard conjuncts to true, and ranges over:

- `workerClock`: all functions from the two workers to `{-1, 0, 1}` (9 values);
- `requestPreLockValid`: both Boolean values;
- `persistenceTime`: all values in `0..MaxTime` (3 values);
- `leaseExpiry`: all values in `0..(MaxTime + LeaseDuration)` (5 values).

The Cartesian product contains exactly `9 × 2 × 3 × 5 = 270` initial states. The model checks both `TypeOK` and `HeartbeatGuardNoneEquivalent` in every state. The transition relation is stuttering-only so no additional state-space dimensions are introduced.

This is an exhaustive check of the finite branch-reduction domain, not a proof over arbitrary TLA+ states. Because the common conjuncts are identical on both sides, checking the branch with those conjuncts true isolates the only possible source of inequivalence. The source pin prevents silent drift in the guard being checked.

## 4. Action-by-action projection argument

The candidate visible projection is the ordered tuple of all A0 variables except `workerClock` and `requestPreLockValid`. The module records the exact 29-variable tuple as `VisibleState`; it is not configured as TLC's `VIEW`.

| A0 action family | Hidden-state interaction in the pinned source | Visible projection argument |
|---|---|---|
| `StartRequest` | Reads `workerClock` only to compute next `requestPreLockValid`; preserves `workerClock`. | Guard and every visible next-state assignment are independent of both hidden variables. |
| `AcquireSerializationPoint` | No hidden read/write beyond explicit unchanged framing. | Same visible guard and visible updates for equal visible states. |
| `ReleaseSerializationPoint` | No hidden read/write beyond explicit unchanged framing. | Same visible guard and visible updates for equal visible states. |
| `InitialClaim` | No hidden read/write beyond explicit unchanged framing. | Same visible guard and visible updates for equal visible states. |
| `Reclaim` | No hidden read/write beyond explicit unchanged framing. | Same visible guard and visible updates for equal visible states. |
| `RejectClaim` | No hidden read/write beyond explicit unchanged framing. | Same visible guard and visible updates for equal visible states. |
| `CompetingReclaim` | No hidden read/write beyond explicit unchanged framing. | Same visible guard and visible updates for equal visible states. |
| `ApplyProtectedTransition` | Helper closure reaches `HeartbeatGuard`; hidden references are in conditional branches. | Under the pinned `Mutation = "none"`, the guard reduces to the persistence-time lease check; all visible updates then depend only on visible state and action parameters. |
| `RejectProtectedTransition` | Helper closure reaches `HeartbeatGuard`; hidden references are in conditional branches. | Same guard reduction; rejection and visible updates are independent of hidden state. |
| `AcquireSerializationBlocker` | No hidden read/write beyond explicit unchanged framing. | Same visible guard and visible updates for equal visible states. |
| `ReleaseSerializationBlocker` | No hidden read/write beyond explicit unchanged framing. | Same visible guard and visible updates for equal visible states. |
| `AdvancePersistenceTime` | No hidden read/write beyond explicit unchanged framing. | Persistence-time update is visible and independent of hidden state. |
| `SetWorkerClockSkew` | Writes only `workerClock'`; visible variables are unchanged. | Enabledness is independent of hidden state; every such step is a self-step under the projection. |
| `AdvanceLifecycleVersion` | No hidden read/write beyond explicit unchanged framing. | Lifecycle update is visible and independent of hidden state. |

The argument is conditional on the exact source blobs and `Mutation = "none"`. It is not valid for the mutation configurations that intentionally exercise `prelock_time` or `worker_clock`.

## 5. Congruence obligations and current evidence

For reachable states (s,t) with (V(s)=V(t)), the complete proof still requires:

1. Same initial projected state.
2. Same enabledness for each of the 14 action families.
3. Same set of visible successor projections, in both directions.
4. Preservation of stuttering.
5. Every invariant in the projected check is a predicate of (V).
6. A0 `TypeOK` and mapped A2 `A2TypeOK` remain checked in full-state TLC runs.
7. Clock-related negative controls remain full-state and unchanged.

Current evidence:

- The source-pinned lexical audit enumerates all 14 A0 action families and their helper closures.
- The finite guard check exhaustively checks the `HeartbeatGuard` branch reduction over 270 states.
- The action table is a source-reviewed proof argument; no TLAPS theorem or two-state simulation theorem has yet been checked.
- The A0-to-A2 temporal refinement remains full-state because its mapping retains both hidden variables by identity.

## 6. Acceptance and stop conditions

Do not add `VIEW VisibleState` to any G09 M3 config until the action-by-action enabledness and visible-successor obligations have an independently reviewed proof, not merely a clean lexical report or a finite guard check.

No canonical model changes, VIEW use, TypeOK reduction, mutation-control changes, merge, runtime, financial or production authority are introduced by this PR.
