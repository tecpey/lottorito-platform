# G09 M3 — TLC VIEW Abstraction Sanity Gate

**Document ID:** LOT-AFFILIATE-G09-M3-VIEW-SANITY-001  
**Version:** 0.1.2  
**Status:** Proposed research control; synthetic-only; no M3 model projection approved

## 1. Purpose

Before using TLC VIEW to reduce the G09 M3 state space, validate tool semantics and the danger of a non-congruent abstraction with a deliberately small, reproducible model.

This experiment is limited to a synthetic two-variable state machine. It does not modify A0, A2, A0-to-A2 refinement, canonical Next, or any negative-control model. It does not apply VIEW to G09 M3.

## 2. Why this gate is required

TLC VIEW changes state identity: states with the same view are treated as equivalent for exploration. This can reduce the explored graph, but an abstraction that merges states with different enabled actions or different visible successor sets can hide reachable behavior and invariant violations.

The synthetic model has two modes:

- **Congruent baseline:** the hidden variable does not affect enabledness or the visible effect of the visible transition. Full-state and VIEW runs should both complete without violating the visible invariant.
- **Non-congruent negative control:** the visible transition is enabled only after the hidden variable changes and produces an out-of-range visible value. The full-state model must find the invariant violation; VIEW intentionally merges the hidden-only successor with the initial state and is expected to miss it.

The second result is a deliberate false-negative demonstration, not a successful verification result.

## 3. Formal acceptance logic

The test passes only if all four expected outcomes occur:

1. Congruent model, full-state: complete with no invariant violation.
2. Congruent model, VIEW: complete with no invariant violation.
3. Non-congruent mutant, full-state: find the expected VisibleBounded invariant violation.
4. Non-congruent mutant, VIEW: complete without finding that violation, demonstrating why VIEW cannot be trusted without a congruence argument.

The fourth outcome is explicitly classified as an expected abstraction-unsoundness demonstration, not as a PASS for the mutant.

## 4. Implications for G09 M3

The current source audit suggests that workerClock and requestPreLockValid may be hidden from A0/A2 state-invariant checks only under Mutation = none. This is not yet proven.

Before any actual G09 M3 VIEW run, all of the following must be established:

- Every invariant in the projected config is a predicate only of variables retained by the view. TypeOK and A2TypeOK are excluded from projected runs because they include hidden variables; they must remain checked in separate full-state runs.
- For every one of the 14 canonical action families, states with equal visible projection have equivalent action enabledness and identical sets of visible successor projections.
- StartRequest may read workerClock only to compute hidden requestPreLockValid'; this must not influence visible guards or updates.
- SetWorkerClockSkew must be a stuttering transition under the proposed visible projection.
- HeartbeatGuard may read hidden values only in prelock_time and worker_clock mutation modes. Projection must be disabled for both modes.
- The A0-to-A2 temporal refinement check remains full-state because its current mapping carries workerClock and requestPreLockValid by identity.
- Existing negative controls remain unchanged and continue to run without VIEW.

The action-by-action source matrix in the verification strategy is a review aid, not a mechanically checked proof. A successful synthetic sanity gate does not discharge these protocol-specific obligations.

### 4.1. Source-pinned 14-action review matrix

Canonical source blob identities: A0 `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`; A2 `20144f914f725c4e40bd40d7e353604f9fa5a38d`; A0-to-A2 wrapper `ea14db8316a07203a81059d927f971c939fd4c22`.

| Action family | Hidden-variable interaction in Mutation = none | Required projection argument |
|---|---|---|
| StartRequest | Reads workerClock only to derive hidden requestPreLockValid'; visible request fields and guard do not depend on it. | Equal visible input states yield equal visible enabledness and visible updates. |
| AcquireSerializationPoint | No hidden read/write outside UNCHANGED. | Identical visible enabledness and successors. |
| ReleaseSerializationPoint | No hidden read/write outside UNCHANGED. | Identical visible enabledness and successors. |
| InitialClaim | No hidden read/write outside UNCHANGED. | Identical visible enabledness and successors. |
| Reclaim | No hidden read/write outside UNCHANGED. | Identical visible enabledness and successors. |
| RejectClaim | No hidden read/write outside UNCHANGED. | Identical visible enabledness and successors. |
| CompetingReclaim | No hidden read/write outside UNCHANGED. | Identical visible enabledness and successors. |
| ApplyProtectedTransition | Uses HeartbeatGuard; in Mutation = none the worker-clock/pre-lock branches are not selected. | Identical visible guard and successor set. |
| RejectProtectedTransition | Uses HeartbeatGuard; in Mutation = none the worker-clock/pre-lock branches are not selected. | Identical visible guard and successor set. |
| AcquireSerializationBlocker | No hidden read/write outside UNCHANGED. | Identical visible enabledness and successors. |
| ReleaseSerializationBlocker | No hidden read/write outside UNCHANGED. | Identical visible enabledness and successors. |
| AdvancePersistenceTime | No hidden read/write outside UNCHANGED. | Identical visible enabledness and successors. |
| SetWorkerClockSkew | Changes only hidden workerClock. | A stuttering step under the visible projection. |
| AdvanceLifecycleVersion | No hidden read/write outside UNCHANGED. | Identical visible enabledness and successors. |

Source audit also confirms that A0 TypeOK and mapped A2TypeOK mention both hidden variables; all other listed A0/A2 state invariants do not. The latter observation must be rechecked by the automated audit on the exact source SHA before a protocol VIEW run. This matrix is a proof plan and review record, not a mechanically discharged theorem.

## 5. Tool and evidence controls

- TLC JAR SHA-256 is pinned to 936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88.
- The runner uses one TLC worker for deterministic tiny-model exploration.
- Each config, source module, runner script, workflow and JAR identity is recorded.
- Raw logs and result classifications are uploaded as an immutable artifact.
- The workflow is expected to succeed only when the full/view and mutant/false-negative outcomes match the four-case oracle.

## 6. Non-goals and restrictions

This gate does not claim G09 M3 projection congruence, A0/A2 invariant completion, refinement or temporal equivalence, state-space reduction or performance improvement, production/runtime correctness, M3 acceptance, merge or deployment authority.

## 7. References

- [TLC configuration reference — VIEW](https://docs.tlapl.us/using:tlc:config_file): VIEW is a state abstraction option.
- [TLA+ By Example — View Abstraction](https://learning.tlapl.us/blocking-queue/view/): states with equal abstract views are treated as equivalent; the checked property must be preserved by the view.
- [Learn TLA+ — Optimizing Model Checking](https://learntla.com/topics/optimization.html): VIEW can reduce state-space size but can also remove valid states if chosen carelessly.
- [Lamport, Specifying Systems, Chapter 14](https://lamport.azurewebsites.net/tla/book-02-02-27.pdf): TLC model-checking semantics and supported property class.
- [TLAPS official site](https://proofs.tlapl.us/): TLAPS checks proofs and is suitable for safety properties, but does not perform temporal reasoning.

## 8. Current status

Proposed synthetic-only gate. No actual G09 M3 VIEW configuration is introduced. The next protocol-specific step is to formalize and independently review projection congruence against exact A0/A2 source blob SHAs, then run full-state TypeOK and matched visible-invariant diagnostics separately.

## 9. Run 50353094286 — synthetic VIEW sanity result (immutable)

- Workflow: https://github.com/tecpey/lottorito-platform/actions/runs/50353094286; artifact ID 17250164268; ZIP SHA-256 `baa1f1d0e227d28df28fa7977d746e75a2740f20a787d038c4de8917eaa1a7bf`. PR head: `1f153f841e1246e6a26726816f9bc8937b3cd51e`; checkout merge SHA: `97cf18cc5c04e38562d8554ea15810a993075007`. TLC JAR SHA-256 remained pinned to `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`.
- All four expected outcomes were observed: congruent full-state completed with 5 generated / 4 distinct states; congruent VIEW completed with 4 generated / 2 distinct states; non-congruent full-state found the expected `VisibleBounded` violation (exit 12); non-congruent VIEW completed without detecting it (2 generated / 1 distinct state).
- The harness correctly demonstrates that a non-congruent VIEW can suppress a reachable invariant violation. This is the intended negative-control outcome, not a verification PASS for the mutant.
- The run validates only the pinned TLC 2.19 VIEW behavior and the four-case harness. It does not prove the proposed G09 M3 projection is congruent or safe. No protocol VIEW configuration was run.


## 10. Exact-head rerun after bilingual documentation update

- Workflow: https://github.com/tecpey/lottorito-platform/actions/runs/50353343501; artifact ID 17252975075; ZIP SHA-256 22c88a22325f92f7c85808aeea01050abb4e0fa744f9e274c11bb28c762eebc7.
- PR head: 945739a91acc8da95ab652f72985df3a495c5300; checkout merge SHA: 40e5c047299c19f7bed0c5600ed359825e4ab81d.
- All four expected outcomes were reproduced: congruent full-state and VIEW completed; non-congruent full-state found the invariant violation (exit 12); non-congruent VIEW missed it as designed. The summary status is EXPECTED_OUTCOMES_OBSERVED.
- This confirms the harness remained stable after the bilingual documentation and decision-register update. It still provides no protocol-specific congruence proof and does not authorize VIEW on G09 M3.
