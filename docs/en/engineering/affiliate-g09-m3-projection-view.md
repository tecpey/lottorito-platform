# G09 M3 Projection VIEW Safety Diagnostic

**Document ID:** LOT-AFFILIATE-G09-M3-PROJECTION-VIEW-001  
**Version:** 0.1.0  
**Status:** Proposed research diagnostic; Draft; not an M3 acceptance change

## 1. Purpose and decision boundary

This experiment asks whether TLC can safely quotient the finite G09 M3 state graph by omitting exactly two internal variables from a state view: `workerClock` and `requestPreLockValid`, under `Mutation = "none"`.

It compares the same A0 and A2 safety-invariant sets in two modes: full-state exploration and exploration with `VIEW ProjectionView`. It does not remove variables from the canonical specification, change `Next`, or check temporal Refinement through a view.

## 2. Exact source-level dependency audit

Pinned source identities:

- A0 `formal/G09M3WorkerLeaseGeneration.tla`: `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`.
- A2 `formal/A2WorkerLeaseGeneration.tla`: `20144f914f725c4e40bd40d7e353604f9fa5a38d`.
- Mapping `formal/A0ToA2Refinement.tla`: `ea14db8316a07203a81059d927f971c939fd4c22`.

The A0 source audit identifies the only operational reads/updates of the two omitted variables:

| Action / location | Use | Visible-state effect under `Mutation=none` |
|---|---|---|
| `StartRequest`, lines 135–168 | Reads `workerClock[w]` only to assign `requestPreLockValid'`; that target is hidden. | All visible next-state assignments are independent of both hidden values. |
| `SetWorkerClockSkew`, lines 369–379 | Changes `workerClock` only. | Every other variable is unchanged; the projected step is a self-loop. |
| `HeartbeatGuard`, lines 401–416 | Reads `requestPreLockValid` only in `prelock_time`, and `workerClock` only in `worker_clock`. | With `Mutation=none`, the selected branch is `LeaseGuard(persistenceTime)`. |
| Other action families | Preserve both variables; do not read them in guards or visible updates. | Their enabledness and visible successor values depend only on the visible state and constants. |

The same two-variable dependency pattern was checked in the pinned A2 module. The canonical `Next` still contains all 14 action families. This is a source-level argument for the proposed quotient, not yet a separately machine-checked bisimulation proof.

## 3. What TLC VIEW does — and does not do

A TLC `VIEW` maps each full state to a state-function value. TLC stores graph nodes by view rather than by the complete state. The official TLC reference warns that a nonstandard view can cause TLC not to check many full states; it correctly checks safety properties on the quotient states it explores, but may incorrectly check temporal properties.

Therefore:

- This experiment is limited to state invariants that are functions of `ProjectionView`.
- The first comparison disables symmetry to avoid combining two reductions and to avoid relying on a symmetry assumption around `CHOOSE`.
- `TypeOK` / `A2TypeOK` are excluded from VIEW configurations because they explicitly constrain `workerClock` and `requestPreLockValid`.
- `ProjectionHiddenTypeOK` is exposed as a proof target for the hidden type conjuncts; its induction proof is not claimed by this diagnostic.
- The A0-to-A2 temporal `Refinement` property is never checked with VIEW. The existing full-state refinement configuration remains unchanged.

TLA+ temporal existential quantification (`\EE`) is the mathematical hiding operator, but the official TLA+ tools cannot model-check specifications written using it. It is not used in these TLC configurations.

## 4. Required quotient-congruence argument

Before treating a VIEW run as sound evidence for the original safety properties, establish:

`ProjectionView(s_1) = ProjectionView(s_2)` implies that the sets of successor views from `s_1` and `s_2` are identical, for all reachable states under the fixed model constants.

The source-level case analysis is:

1. `StartRequest`: hidden values affect only the hidden `requestPreLockValid'` assignment; visible assignments and enabledness do not depend on them.
2. `SetWorkerClockSkew`: changes only `workerClock`, so it is a self-loop in the projected graph.
3. `HeartbeatGuard`: under the fixed `Mutation=none` configuration, neither hidden variable is read by the selected guard branch.
4. Every other action: hidden variables are preserved and do not affect guards or visible next-state assignments.

This case analysis must be checked against the exact source hashes above. Any future action that reads either hidden variable in a guard or a visible assignment invalidates the argument until re-reviewed.

## 5. Paired diagnostic configurations

Four configurations are added:

| Case | State identity | Invariant family |
|---|---|---|
| A0 full | All variables | A0 safety invariants |
| A0 VIEW | `ProjectionView` | Same A0 safety invariants |
| A2 full | All variables | Mapped A2 safety invariants |
| A2 VIEW | `ProjectionView` | Same mapped A2 safety invariants |

All four use `Workers={W0,W1}`, `LeaseDuration=2`, `Mutation="none"`, seed 1, fingerprint 0, four workers, 1 GiB heap and a 180-second per-run budget. Symmetry and profiling are disabled. `A0ToA2MappingWellDefined` is included in both invariant families so the latest-generation `CHOOSE` witness is unique in checked reachable states.

The runner records source/config/runner/workflow/JAR hashes, Java/runtime and host resource metadata, monotonic wall time, process CPU time, peak RSS, exit status, last TLC progress and raw-log digests. One paired sample is screening only. A timeout is incomplete, not PASS or a counterexample.

## 6. Acceptance gates

This diagnostic can be considered technically useful only after:

1. all four configurations parse and run on the exact PR head;
2. full-state and VIEW configurations check the same view-measurable invariant sets;
3. the quotient-congruence argument is independently reviewed and tied to the exact source hashes;
4. the hidden `TypeOK` conjuncts receive a separate inductive proof;
5. the full-state A0-to-A2 temporal Refinement run remains separate and unchanged;
6. Persian/English documentation parity is reviewed.

No performance conclusion, equivalence claim, canonical model edit, M3 closure, merge or deployment authorization follows automatically.

## 7. Research references

- [TLC Model Checking and VIEW](https://lamport.azurewebsites.net/tla/xmxx01-06-27.pdf#page=250), *Specifying Concurrent Systems with TLA+*, §14.3.3, pp. 239–240.
- [TLC Options](https://tla.msr-inria.inria.fr/tlatoolbox/doc/model/tlc-options-page.html): VIEW and the warning about profiling overhead.
- [Lamport and Merz, Auxiliary Variables in TLA+](https://arxiv.org/abs/1703.05121): hiding, refinement mappings and stuttering.
- [Lamport's temporal existential quantifier note](https://lamport.azurewebsites.net/tla/rhtml/EE.html).

## 8. Current status

Proposed safety-only diagnostic. No TLC result or completed quotient proof is claimed at document creation. Canonical A0/A2 modules, their `Next` operators, original negative controls and full-state Refinement configuration remain unchanged. PR #99 is Draft.
