# G09 M3 Projection Source Audit

**Document ID:** LOT-AFFILIATE-G09-M3-PROJECTION-SOURCE-AUDIT-001  
**Version:** 0.1.2  
**Status:** Proposed research control; static inventory only

## 1. Purpose

This work prepares a source-pinned, reviewable inventory before any attempt to use TLC `VIEW` on the G09 M3 worker-lease model. It does not enable VIEW on A0 or A2 and does not change the canonical transition system.

The two candidate hidden variables are:

- `workerClock`
- `requestPreLockValid`

The only permitted experiment at this stage is a conservative lexical dependency inventory over exact source and configuration blobs.

## 2. Pinned inputs

| Input | Git blob SHA |
|---|---|
| A0: `formal/G09M3WorkerLeaseGeneration.tla` | `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a` |
| A2: `formal/A2WorkerLeaseGeneration.tla` | `20144f914f725c4e40bd40d7e353604f9fa5a38d` |
| A0-to-A2 mapping | `ea14db8316a07203a81059d927f971c939fd4c22` |
| A0 invariant diagnostic config | `b50881e4e4b86dd0854a9c2f6c75d11bd6555570` |
| A2 invariant diagnostic config | `320e3cbd55ed71a15a5f529bc2028f77515dcead` |
| Refinement diagnostic config | `7fdd38823f08f34b8ad461e6403c77a08f77cba3` |

All three diagnostic configs pin `Mutation = "none"`. Any source/config blob drift must stop the audit until the change is reviewed and the expected identity is deliberately updated.

## 3. Canonical transition inventory

A0 `Next` contains exactly these 14 action families:

1. `StartRequest`
2. `AcquireSerializationPoint`
3. `ReleaseSerializationPoint`
4. `InitialClaim`
5. `Reclaim`
6. `RejectClaim`
7. `CompetingReclaim`
8. `ApplyProtectedTransition`
9. `RejectProtectedTransition`
10. `AcquireSerializationBlocker`
11. `ReleaseSerializationBlocker`
12. `AdvancePersistenceTime`
13. `SetWorkerClockSkew`
14. `AdvanceLifecycleVersion`

The audit script checks that the actual `Next` inventory equals this list. It computes a conservative same-module helper-reference closure for each action and records occurrences of the two candidate hidden variables, excluding their appearances solely inside `UNCHANGED <<...>>` tuples.

## 4. Source-level observations requiring proof

| Action family | Lexical observation | Semantic obligation |
|---|---|---|
| `StartRequest` | Reads `workerClock` to compute `requestPreLockValid'`; both are hidden by the proposed projection. | Show that this computation changes no visible successor and cannot affect future visible enabledness when `Mutation = "none"`. |
| `ApplyProtectedTransition` | Its helper closure reaches `HeartbeatGuard`, which syntactically mentions both hidden variables in conditional mutation branches. | Prove from the pinned constant that the `prelock_time` and `worker_clock` branches are disabled and the ordinary persistence-time lease guard is selected. |
| `RejectProtectedTransition` | Shares the protected-transition guard closure. | Prove the same branch simplification and visible-successor correspondence. |
| `SetWorkerClockSkew` | Writes `workerClock'`; all other state variables are unchanged. | Prove it is a stuttering step under the proposed visible projection. |
| Other ten actions | No hidden-variable reference is expected in the action/helper closure after `UNCHANGED` tuples are excluded. | Prove visible enabledness and visible successor behavior are independent of hidden state for each action. |

The audit is intentionally conservative: it reports syntactic references even when a branch may be disabled by a fixed constant. It does not perform symbolic simplification and must not be described as a semantic proof.

## 5. Invariants and refinement mapping

- A0 `TypeOK` and A2 `TypeOK` (exposed by the wrapper as `A2TypeOK`) both constrain `workerClock` and `requestPreLockValid`.
- These type invariants must remain checked in full-state TLC runs. They must not be silently removed from the verification strategy.
- The selected non-TypeOK A0/A2 diagnostic invariants are expected not to mention either hidden variable. The audit checks the local operator/helper closure and records any lexical dependency.
- `A0ToA2Refinement` currently maps both variables to themselves. The existing A0-to-A2 temporal refinement check therefore remains full-state; this source audit does not justify changing the refinement mapping.

## 6. Required mathematical proof before a protocol VIEW run

Let (V(s)) be the tuple of every A0 state variable except `workerClock` and `requestPreLockValid`. The intended obligation is not merely that the hidden variables are absent from selected invariants.

For all reachable states (s,t) such that (V(s)=V(t)), prove:

1. **Initial-view consistency:** all initial states agree on the projected initial view.
2. **Enabledness congruence:** each canonical action family has the same visible enabledness from (s) and (t).
3. **Visible-successor congruence:** every visible successor from (s) has a matching visible successor from (t), and conversely.
4. **Stuttering:** any transition that changes only hidden variables maps to a self-step under (V).
5. **Invariant observability:** every invariant checked in the VIEW run is a predicate of (V) alone.
6. **Full-state type safety:** A0 `TypeOK` and mapped A2 `A2TypeOK` are checked separately without VIEW.
7. **Negative-control sensitivity:** the `worker_clock` and `prelock_time` mutation controls remain unprojected and continue to produce their expected counterexamples.

These obligations are intended to establish that the quotient by (V) does not suppress reachable visible behavior relevant to the selected safety properties. The synthetic VIEW sanity experiment demonstrated why this congruence gate is mandatory; it did not prove these G09-specific obligations.

## 7. Audit implementation and limits

- `scripts/formal/audit_g09_m3_projection_source.py` is a standard-library Python lexical inventory, not a complete TLA+ parser.
- Unit tests cover nested comments/string masking, `UNCHANGED` handling, transitive helper references and prime writes.
- The workflow verifies exact Git blob identities, action inventory, configuration constants, TypeOK hidden-variable coverage, selected invariant dependencies and identity mapping of hidden variables.
- The report classification is `STATIC_INVENTORY_ONLY_NOT_CONGRUENCE_PROOF`.
- A clean audit does not prove enabledness equivalence, successor-set congruence, bisimulation, refinement or TLC VIEW soundness.

## 8. Acceptance gates

Do not add a G09 M3 VIEW config until all of the following are complete:

- Human-reviewed action-by-action proof obligations, including all helper operators and constant-guard simplifications.
- A mechanically checked safety proof for applicable state invariants, using TLAPS where supported; TLC remains responsible for finite-model exploration.
- Full-state A0/A2 TypeOK checks and unchanged negative controls.
- A separately reviewed projected-invariant config whose properties are all functions of (V).
- Exact-head CI evidence and a controlled performance experiment only after semantic acceptance.

PRs #94, #96, #97 and #100 remain research drafts. No merge, runtime, financial or production authority is granted by this document.


## 9. Exact-head CI result

- Workflow run: https://github.com/tecpey/lottorito-platform/actions/runs/50355081142
- PR head: `ba891efada3196b3711d5d1b1cf15d8b3e4a6c80`
- Checkout merge SHA: `f8d6a940ef4e50763b7d13b471242938065344bb`
- Artifact ID: `17253365379`; ZIP SHA-256: `7aa92d8d3ffe0423f56057ae362b1382bb6d68ec094ba34da2b347894b87363e`
- Python: 3.12.3; parser unit tests: 5 passed; source audit job: success; Documentation Governance: success.
- Implementation blobs: audit script `a37e475d2d31175c6bd681844f66d2f70283567c`; tests `fc33833c6c1caac09fa7364cde7d3563594bfe92`; workflow `137f97f4db76c51eb6cc4f52d6b1ce562a59ec66`.
- Report status: `STATIC_INVENTORY_COMPLETE_REQUIRES_FORMAL_PROOF`; failures: none.

### 9.1. Observed dependency inventory

The exact report identifies:
- `StartRequest`: reads `workerClock` and writes `requestPreLockValid'`.
- `ApplyProtectedTransition` and `RejectProtectedTransition`: both reach `HeartbeatGuard`, where both hidden variables occur syntactically in the conditional mutation branches.
- `SetWorkerClockSkew`: writes `workerClock'`.
- The other ten action/helper closures contain no lexical reference to either hidden variable after `UNCHANGED` tuples are excluded.
- Among selected A0/A2 invariants, only `TypeOK` and `A2TypeOK` lexically depend on the hidden variables.
- The A0-to-A2 mapping preserves both hidden variables by identity, and all three diagnostic configs pin `Mutation = "none"`.

This confirms the source inventory and narrows the manual proof surface. It does **not** prove that the two conditional guard branches are semantically disabled, nor does it prove enabledness or visible-successor congruence. Those obligations remain open.

## 10. Exact-head rerun after evidence documentation update

- Workflow run: https://github.com/tecpey/lottorito-platform/actions/runs/50355261167
- PR head: `e245a10995a2070d85d402f681d2f62ed2fd5355`
- Checkout merge SHA: `d7578591d8dd9c0eb80018a0d102e9a4d44bf013`
- Artifact ID: `17251708537`; ZIP SHA-256: `b76e8a304da6bda1c1b8d5a1e166f44c266b9308aac6b829b4e48a252bc5ec15`
- The rerun reproduced the same 14-action inventory, same hidden-reference classification, same selected-invariant classification, exact pinned blobs and zero audit failures. The implementation script, tests and workflow blobs matched the identities recorded above.
- Documentation Governance also passed on this PR head (Run `50355261211`).

This rerun validates reproducibility after the bilingual evidence update. It does not upgrade the classification beyond a static lexical inventory.