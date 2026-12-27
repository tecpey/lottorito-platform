# G09 M3 Projection Congruence — Action-by-Action Proof Dossier

**Document ID:** LOT-AFFILIATE-G09-M3-PROJECTION-CONGRUENCE-001  
**Version:** 0.1.1  
**Status:** Candidate mathematical argument; not mechanically proved; no protocol VIEW authorization  
**Parent evidence:** PR #101, source-audit head `b28cb69e74164b4df0d3d4866b62f7571eee00ed`

## 1. Decision boundary

This dossier is the next proof-design step after the source-pinned lexical inventory. It records a candidate action-by-action congruence argument for the exact finite diagnostic baseline:

- A0 source blob: `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`
- A2 source blob: `20144f914f725c4e40bd40d7e353604f9fa5a38d`
- A0-to-A2 mapping blob: `ea14db8316a07203a81059d927f971c939fd4c22`
- A0/A2/refinement diagnostic configurations pin `Mutation = "none"`.
- Workers = `{W0, W1}`; LeaseDuration = 2; source-defined MaxGeneration = 2 and MaxTime = 2.

This is not a general theorem for other Mutation modes, larger/unbounded models, runtime code or production. No TLC VIEW configuration is introduced by this work.

## 2. Projection and equivalence relation

A0 declares 31 state variables. The proposed visible projection contains the following 29 variables, in the same order as the canonical `vars` tuple except for the two omitted variables:

```tla
VisibleState ==
    <<workState, claimGeneration, generationHighWater, claimOwner, claimToken,
      leaseExpiry, lifecycleVersion, persistenceTime,
      workerGeneration, workerToken, workerLifecycle,
      requestState, requestWorker, requestOp, requestGeneration, requestToken,
      requestLifecycle, requestExpectedState, requestTenant, requestInstallation,
      requestStartTime, lockAcquireTime, lockOwner, blockerAvailable,
      mutationCount, lastGuardFailed, lastFailureMutationCount,
      acceptedHistory, claimEvents>>
```

The proposed hidden variables are exactly:

- `workerClock`
- `requestPreLockValid`

Define (s \sim_V t) iff (V(s)=V(t)). The required result is stronger than “selected invariants do not mention hidden variables”: the equivalence classes induced by (V) must be stable under the transition relation.

For every A0 action family (A_i), and every pair of states (s,t) with (V(s)=V(t)), the target is:

[
\{V(s') \mid A_i(s,s')\}
=
\{V(t') \mid A_i(t,t')\}.
]

This equality includes enabledness: an action is enabled exactly when its projected successor set is non-empty. It also gives matching successors in both directions. With the initial-view condition and invariant observability below, this is the relevant bisimulation-style condition for the quotient transition system. Action-family matching is retained as a stronger review discipline even though TLC's `Next` is the disjunction of those families.

## 3. Initial-state obligation

A0 `Init` (source line 80) assigns every state variable, including:

- `workerClock = [w \in Workers |-> 0]`
- `requestPreLockValid = FALSE`

All other visible variables are also initialized by explicit equalities or fixed expressions. Thus all initial states agree on the same visible projection, for the fixed constants in this diagnostic model.

**PCC-INIT-01 — candidate argument:** `Init(s) /\ Init(t) => V(s)=V(t)`.

This is a source-derived argument; a mechanically checked proof obligation remains outstanding.

## 4. Action-by-action congruence ledger

The 14 action families are the exact A0 `Next` disjuncts. The source-pinned audit on PR #101 found no hidden-variable references in the ten ordinary action/helper closures listed below, after excluding `UNCHANGED` tuples. The two protected-transition actions reach `HeartbeatGuard`; the remaining special cases are `StartRequest` and `SetWorkerClockSkew`.

| ID | A0 action family | Source-level dependency | Candidate visible-successor argument | Status |
|---|---|---|---|---|
| PCC-A01 | `StartRequest` (line 135) | Reads `workerClock` only in the RHS of `requestPreLockValid'`; that target is hidden. | All guards and visible primed assignments depend only on constants and visible state. For any current worker-clock value, the hidden RHS evaluates to a Boolean, so it imposes no extra restriction on the visible successor. Same `w, op` choices yield the same visible successor. | Candidate reasoning; not mechanically proved |
| PCC-A02 | `AcquireSerializationPoint` (line 194) | No hidden reference outside `UNCHANGED`. | Guard and visible updates depend only on visible state and the fixed worker set. | Candidate reasoning |
| PCC-A03 | `ReleaseSerializationPoint` (line 210) | No hidden reference outside `UNCHANGED`. | Guard and visible updates depend only on visible state and the fixed worker set. | Candidate reasoning |
| PCC-A04 | `InitialClaim` (line 276) | No hidden reference outside `UNCHANGED`. | Claim guards, token choice and visible updates depend on visible state/constants. `FreshTokenValues` is based on visible claim data. | Candidate reasoning |
| PCC-A05 | `Reclaim` (line 306) | No hidden reference outside `UNCHANGED`. | Same dependency argument as InitialClaim; same visible token choices are available. | Candidate reasoning |
| PCC-A06 | `RejectClaim` (line 336) | No hidden reference outside `UNCHANGED`. | Rejection guard and visible updates depend only on visible state/constants. | Candidate reasoning |
| PCC-A07 | `CompetingReclaim` (line 230) | No hidden reference outside `UNCHANGED`. | Its guards, fresh-token choice and visible updates depend only on visible state/constants. | Candidate reasoning |
| PCC-A08 | `ApplyProtectedTransition` (line 467) | Reaches `HeartbeatGuard` through `ProtectedTransitionGuard`. | Under the pinned `Mutation = "none"`, the heartbeat guard specializes to the ordinary persistence-time lease check (Section 5). Other protected-operation guards are also independent of the two hidden variables. | Guard simplification needs independent mechanical check |
| PCC-A09 | `RejectProtectedTransition` (line 506) | Uses the negation of the same `ProtectedTransitionGuard`. | The same specialization removes both hidden variables from the guard; the rejection successor updates visible request/lock/failure fields only. | Guard simplification needs independent mechanical check |
| PCC-A10 | `AcquireSerializationBlocker` (line 170) | No hidden reference outside `UNCHANGED`. | Guard and visible updates depend only on visible state. | Candidate reasoning |
| PCC-A11 | `ReleaseSerializationBlocker` (line 183) | No hidden reference outside `UNCHANGED`. | Guard and visible updates depend only on visible state. | Candidate reasoning |
| PCC-A12 | `AdvancePersistenceTime` (line 358) | No hidden reference outside `UNCHANGED`. | Guard and visible update depend only on visible persistence time. | Candidate reasoning |
| PCC-A13 | `SetWorkerClockSkew` (line 369) | Writes `workerClock'`; every variable in (V) is explicitly unchanged. | Every step of this action is a self-step under (V), regardless of the old hidden clock value. Its parameter guard is independent of the current hidden value. | Candidate reasoning; stuttering case |
| PCC-A14 | `AdvanceLifecycleVersion` (line 381) | No hidden reference outside `UNCHANGED`. | Guard and visible update depend only on visible lifecycle version. | Candidate reasoning |

### 4.1. Why `UNCHANGED` matters

An `UNCHANGED` constraint on a hidden variable does not make its old value observable to the visible transition relation: it only requires that hidden next value equal that state's own hidden old value. Under (V), the two successor hidden values may remain different while their visible projections match. Conversely, an action that updates only a hidden variable, as `SetWorkerClockSkew` does, becomes a visible self-step.

The audit's exclusion of `UNCHANGED` mentions is therefore a dependency-inventory convention, not a claim that those constraints disappear from the actual TLA+ action.

## 5. Critical guard specialization

A0 `HeartbeatGuard(w)` (source line 401) contains the following nested conditional:

```tla
IF Mutation = "prelock_time"
THEN requestPreLockValid
ELSE IF Mutation = "worker_clock"
THEN LeaseGuard(persistenceTime + workerClock[w])
ELSE IF Mutation = "expired_heartbeat"
THEN TRUE
ELSE LeaseGuard(persistenceTime)
```

All three diagnostic configurations pin `Mutation = "none"`. Therefore, for this baseline:

- `Mutation = "prelock_time"` is FALSE;
- `Mutation = "worker_clock"` is FALSE;
- `Mutation = "expired_heartbeat"` is FALSE;
- the selected branch is `LeaseGuard(persistenceTime)`.

The specialized candidate is:

```tla
HeartbeatGuardNone(w) ==
    /\ OwnerGuard(w)
    /\ ExpectedStateGuard("claimed")
    /\ workState = "claimed"
    /\ GenerationGuard(requestGeneration)
    /\ TokenGuard(requestToken)
    /\ LifecycleGuard(requestLifecycle)
    /\ TenantGuard(requestTenant)
    /\ InstallationGuard(requestInstallation)
    /\ LeaseGuard(persistenceTime)
```

**PCC-GUARD-01:** Prove `HeartbeatGuard(w) = HeartbeatGuardNone(w)` under `Mutation = "none"`.

This is a local state/action formula simplification and is a good first mechanical proof target. It is not yet a checked theorem. Do not silently generalize it to the `worker_clock` or `prelock_time` mutation controls.

## 6. The actual congruence obligations

The action ledger is a proof sketch, not the proof. The following obligations remain required:

| ID | Obligation | Acceptance evidence | Current status |
|---|---|---|---|
| PCC-INIT-01 | Initial visible projection is unique across all initial states. | Exact-source proof or mechanically checked theorem. | Source-derived candidate |
| PCC-EN-01..14 | For each action family and all same-view state pairs, enabledness is equal. | Two-way action matching / non-empty projected-successor-set equality. | Not mechanically proved |
| PCC-POST-01..14 | For each action family, the sets of visible successor projections are equal for same-view state pairs. | Two-way successor matching, including existential action parameters. | Not mechanically proved |
| PCC-STUTTER-01 | `SetWorkerClockSkew` and TLA stuttering steps preserve the visible view. | Explicit action proof. | Source-derived candidate |
| PCC-INV-01 | Every invariant selected in a VIEW run is a predicate of (V) alone, including transitive helper dependencies. | Exact-source dependency audit plus independent review. | Lexical audit passed; semantic review pending |
| PCC-TYPE-01 | A0 `TypeOK` and mapped A2 `A2TypeOK` remain full-state checks. | Separate canonical no-VIEW TLC runs. | Policy fixed; exact-head run evidence required |
| PCC-REF-01 | A0-to-A2 temporal refinement remains full-state because its mapping preserves both hidden variables by identity. | Existing full-state refinement config and unchanged mapping. | Policy fixed |
| PCC-NEG-01 | `worker_clock` and `prelock_time` negative controls remain unprojected and continue to detect their intended faults. | Exact-head negative-control runs. | Required; not part of this proof |

For existentially parameterized actions, the proof must also establish that the same parameter choices are available from states with equal (V). In this model, the worker domain is constant; token freshness is derived from visible `claimEvents` and visible claim-token data; and action guards must be shown not to depend on either hidden variable after the guard specialization.

## 7. Verification architecture and tool limits

Use complementary evidence rather than treating one tool as a universal proof engine:

1. **Exact-source inventory:** the PR #101 lexical audit establishes the pinned source/config identities and reports syntactic dependencies. It is an audit aid, not a complete TLA+ parser.
2. **Local algebraic proof:** prove the fixed-constant `HeartbeatGuard` specialization and other tractable state/action equalities with TLAPS where supported.
3. **Paired-state finite check:** build a separate finite harness that compares same-view state pairs and checks both directions of action matching. It must not be confused with the real-protocol VIEW run.
4. **Canonical TLC checks:** retain full-state A0/A2 TypeOK and refinement runs, plus unprojected negative controls.
5. **Only after semantic acceptance:** create a separate projected-invariant VIEW config and perform controlled, sequential performance experiments.

Important TLAPS limitation: the official documentation says the current proof system does not perform temporal reasoning and its unsupported-feature list includes `ENABLED` and temporal/action-composition constructs. Therefore do not write a purported TLAPS proof that depends on unsupported `ENABLED` reasoning. Express the obligation through explicit state/action relations or use the paired-state finite harness, and report precisely what each tool establishes.

TLC VIEW is a quotienting mechanism: TLC stores and queues views rather than full states, so states with equal views are merged. Lamport's *Specifying Systems*, §14.3.3, warns that a nonstandard view can omit states and should be used only when there is no need to distinguish states with the same view. The same section warns that temporal-property checking can be incorrect under a nonstandard view. Accordingly, any eventual protocol VIEW run is restricted to projected state invariants; temporal/refinement/liveness checks remain full-state.

## 8. Exact parent evidence and provenance

PR #101 exact-head run:

- PR head: `b28cb69e74164b4df0d3d4866b62f7571eee00ed`
- Source-audit workflow run: `50355451575` — success.
- Documentation Governance run: `50355451331` — success.
- Source-audit artifact: `17251374807`; ZIP SHA-256 `5bc10778787d8689220b3a61def48f92e05816a50f091d4e23b737c79f6b9fa2`.
- Report classification: `STATIC_INVENTORY_COMPLETE_REQUIRES_FORMAL_PROOF`; zero audit failures; five parser tests passed.

This evidence validates the static inventory on the parent source commit. It does not validate this dossier as a theorem and does not authorize VIEW.

## 9. Acceptance decision

**Current classification:** `CANDIDATE_ACTION_CONGRUENCE_ARGUMENT_NOT_MACHINE_PROVED`.

Do not add a real G09 M3 VIEW directive/config yet. Do not remove hidden variables from `TypeOK`, do not change the A0-to-A2 mapping, do not alter canonical actions, and do not weaken either clock-related negative control. No merge, runtime, financial or production authority is granted.


## 10. References

1. Leslie Lamport, *Specifying Systems: The TLA+ Language and Tools for Hardware and Software Engineers*, §14.3.3 “Views and Fingerprints”, especially the discussion of view-based state merging, omitted reachable states and temporal-property limitations: https://wcl.cs.rpi.edu/pilots/library/papers/fp/specifying_systems_lamport.pdf#page=243
2. TLA+ By Example, “View Abstraction”: https://learning.tlapl.us/blocking-queue/view/
3. TLA+ Proof System, capabilities and limitations: https://proofs.tlapl.us/
4. TLAPS, “Unsupported Features”: https://proofs.tlapl.us/doc/web/content/Documentation/Unsupported_features.html
5. TLAPS Toolbox documentation, “Running TLAPS” and proof-obligation generation: https://tla.msr-inria.inria.fr/tlatoolbox/doc/prover/runningTlaps.html
6. Christel Baier and Joost-Pieter Katoen, *Principles of Model Checking*, §7.1.1 “Bisimulation Quotient”, for the two-way successor-matching definition used as the mathematical basis of the quotient argument: https://is.ifmo.ru/books/_principles_of_model_checking.pdf#page=475
