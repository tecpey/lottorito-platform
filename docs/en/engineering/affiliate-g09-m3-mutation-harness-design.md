# G09 M3 Claim-Event Mutation Harness — Test Design

**Document ID:** LOT-AFFILIATE-G09-M3-MUTATION-HARNESS-DESIGN-001  
**Version:** 0.2.0  
**Status:** Design baseline with a CI-validated diagnostic implementation in PR #92; not an M3 acceptance change.  
**Parent context:** PR #90, based on A0/A2 claim-event representation ablation.

## 1. Decision and scope

The six NC labels are mutation families, not six individual test executions. A source review of `formal/A2WorkerLeaseGeneration.tla` confirms three distinct event-producing transitions:

- `InitialClaim(w, token)`
- `Reclaim(w, token)`
- `CompetingReclaim(w, token)`

The third action is not interchangeable with ordinary reclaim. It atomically permits a competing worker to commit a reclaim while a different worker's request remains in `waiting`; the waiting request is not cleared by this action. Its reachability requires a deliberately constructed lock-contention schedule.

The harness therefore uses **12 one-factor mutant variants across 15 path-specific executions**. These counts are design targets, not completed results. The same mutant may be executed against more than one path to demonstrate path coverage; each source mutation itself remains isolated.

The harness is diagnostic. It does not prove A0/A2 refinement, full audit reconstruction, production correctness, or M3 closure.

## 2. Mutation matrix

| Family | One-factor mutant | Target property | Required path executions |
|---|---|---|---:|
| NC-01 token reuse | Replace `FreshTokenValues == TokenValues \ UsedClaimTokens` with `FreshTokenValues == TokenValues` | `ClaimTokenNeverReused` | Reclaim; CompetingReclaim (2) |
| NC-02 sequence omission | In exactly one event-producing action, leave `claimEventSequences` unchanged instead of adding `NextEventSequence` | `ClaimEventSummaryCoherence` | InitialClaim; Reclaim; CompetingReclaim (3) |
| NC-03 sequence duplication | In a later-event action, write the previous `lastClaimEvent[15]` to both the sequence set and latest-event snapshot instead of using a fresh sequence | `LifecycleEventSequenceUnique` | Reclaim; CompetingReclaim (2) |
| NC-04 latest-token mismatch | In the shared `ClaimEventRecord`, write `WrongToken(token)` into field 6 instead of `token` | `ClaimTokenIsLatest` | InitialClaim; Reclaim; CompetingReclaim (3) |
| NC-05 rejected-operation mutation | In one rejection action, increment `claimEventCount` instead of preserving the summary | `RejectPreservesSummary` monitor invariant | RejectClaim; RejectProtectedTransition (2) |
| NC-06 event-count mismatch | In exactly one event-producing action, keep `claimEventCount` unchanged while generation advances | `ClaimEventCountMatchesGeneration` | InitialClaim; Reclaim; CompetingReclaim (3) |

**Totals:** 12 distinct source-mutant variants; 15 path-specific executions. NC-01 and NC-04 each use one source mutant exercised on multiple paths. NC-02, NC-03, NC-05 and NC-06 use separate one-factor variants at the indicated action sites.

### Mutation isolation

- Never mutate all three event-producing actions in one NC-02 or NC-06 run. That would be a multi-site mutant and would obscure which action is responsible.
- NC-03 applies only to later-event paths. The first event must retain `NextEventSequence`; in the mutated later action, both the sequence set and field 15 of the latest-event snapshot use the previous sequence. This injects one coherent sequence-reuse defect rather than merely omitting the latest sequence from the set.
- NC-04 changes one shared constructor field. Each path execution verifies that all three producers use that constructor and that the latest-token property detects the mismatch.
- NC-05 changes one summary variable in one rejection action per run. The monitor snapshots all four summary variables immediately before rejection, so the state invariant detects any change.

## 3. Reachability schedules

All schedules use the existing finite bounds unless a test-specific configuration explicitly records otherwise: `Workers = {W0, W1}`, `LeaseDuration = 2`, `MaxGeneration = 2`, `MaxTime = 2`, and the pinned TLA+ toolchain. Do not silently enlarge or reduce a bound to make a mutant pass.

### 3.1 InitialClaim

1. `StartRequest(W0, "initial_claim")`
2. `AcquireSerializationPoint(W0)`
3. `InitialClaim(W0, token)`

### 3.2 Reclaim

1. Complete an initial claim.
2. Advance persistence time to the current lease expiry.
3. `StartRequest(W0, "reclaim")`
4. `AcquireSerializationPoint(W0)`
5. `Reclaim(W0, freshToken)`

### 3.3 CompetingReclaim — mandatory distinct schedule

1. Complete an initial claim by W0; the lease expiry is now 2.
2. `AcquireSerializationBlocker` while the lock is free.
3. `StartRequest(W0, "reclaim")`; the request remains `waiting` because the external blocker owns the lock.
4. Advance persistence time until it is at least the lease expiry.
5. `ReleaseSerializationBlocker`.
6. Execute `CompetingReclaim(W1, freshToken)` while W0's request is still waiting.

The expected witness must show W0 as the waiting request owner, W1 as the competing claimant, an expired lease at the transition, a new generation/token, and the Claim Event summary update. If this path is not reached, the execution is invalid/incomplete; it is not a surviving or killed mutant.

### 3.4 Rejection paths

- **RejectClaim:** after one successful initial claim, start a second `initial_claim` request, acquire the serialization point, and reject it because the work is no longer in the initial `ready` state.
- **RejectProtectedTransition:** after one successful claim, set `Mutation = "wrong_token"`, start a heartbeat request, acquire the serialization point, and reject it because the request token does not match the current claim token.

The reachability run for each rejection path is independent from the non-mutation property run.

## 4. NC-05: monitor-based rejection invariant

TLC 2.19 does not accept the arbitrary action-containing temporal formula originally considered for this control. Do not work around this by weakening the property or by treating an unsupported formula as a pass. Use a deterministic auxiliary history variable in the generated diagnostic module instead.

The monitor captures the four Claim Event summary variables immediately before a transition changes \`lastGuardFailed\` from FALSE to TRUE:

\`\`\`tla
ClaimEventSummaryVars ==
    <<claimEventCount,
      consumedClaimTokens,
      claimEventSequences,
      lastClaimEvent>>

MonitoredNext ==
    /\ Next
    /\ rejectionSummarySnapshot' =
         IF lastGuardFailed' /\ ~lastGuardFailed
         THEN <<claimEventCount, consumedClaimTokens,
                 claimEventSequences, lastClaimEvent>>
         ELSE rejectionSummarySnapshot

monitoredVars == <<vars, rejectionSummarySnapshot>>
Spec == Init /\ [][MonitoredNext]_monitoredVars

RejectPreservesSummary ==
    lastGuardFailed =>
        rejectionSummarySnapshot = ClaimEventSummaryVars
\`\`\`

In the generated module only:
- Add \`rejectionSummarySnapshot\` as an auxiliary variable.
- Initialize it to \`<<0, {}, {}, NoClaimEvent>>\`.
- Include it in \`monitoredVars\`, and use \`MonitoredNext\` as the spec's next-state action.
- Check \`RejectSnapshotTypeOK\` to validate the monitor's summary domains.
- Keep the original A2 variables and transitions unchanged. The monitor is a deterministic history variable; it does not constrain or alter the behavior of the original variables.

For each rejection family, run two independent checks:

1. **Reachability witness:** use invariant \`NoRejectedOperationReached == ~lastGuardFailed\`. TLC is expected to produce a counterexample reaching the intended rejection family. Validate the pre-state operation (\`initial_claim\` for \`RejectClaim\`, \`heartbeat\` for \`RejectProtectedTransition\`) and the post-state reset.
2. **Summary-preservation check:** use \`INVARIANTS TypeOK RejectSnapshotTypeOK RejectPreservesSummary\`. The baseline must complete without violating the invariant. The mutant increments \`claimEventCount\` in exactly one rejection action; the invariant must fail and the trace must show both the intended rejection and the summary delta.

This is a state-invariant check, not a TLC temporal-property check. The monitor is added only to the generated temporary module; the canonical A2 source remains unchanged. The history-variable technique is grounded in Lamport and Merz's rules for auxiliary variables, which preserve the behavior of the original variables.

## 5. Harness execution contract

For every mutant/path pair:

1. Verify the exact base model SHA and the TLA+ JAR SHA-256.
2. Apply one source transformation to a temporary generated module. Each anchor must match exactly the expected number of times; otherwise fail closed.
3. Record the mutation ID, action, target property, scenario, anchor count, source SHA, generated module SHA, config SHA, tool SHA, Java version, TLC command, seed, and time budget.
4. Generate baseline and mutant configurations from the same focused `Next` slice and constants. The only semantic difference must be the one declared mutation.
5. Run each case in its own TLC metadir and output directory.
6. For invariant cases, configure `TypeOK` and the named target property only. This prevents an unrelated invariant from being misreported as the intended kill.
7. For NC-05, use the generated monitor and `INVARIANTS TypeOK RejectSnapshotTypeOK RejectPreservesSummary`; do not use an action-containing temporal property.
8. Preserve raw stdout/stderr, TLC trace, generated source/config, manifest, exit status, and artifact hashes.

### Outcome vocabulary

| Outcome | Meaning |
|---|---|
| `BASELINE_COMPLETED` | Baseline completed and target property held within the exact finite model |
| `MUTANT_KILLED` | The named target property was violated and the trace validator confirmed the intended mutation/path |
| `SURVIVED` | Mutant completed without violating the target property |
| `INVALID_OR_INCOMPLETE` | Timeout, parser/configuration error, missing reachability, unrelated violation, malformed trace, or missing evidence |
| `EQUIVALENT_CANDIDATE` | No distinguishing behavior found in the declared finite model; requires analysis, never automatic acceptance |

A non-zero exit code alone is not a kill. A timeout is never PASS or kill. A counterexample against an unrelated property is not a kill. Do not aggregate `INVALID_OR_INCOMPLETE` into the mutation score denominator as if it were a survivor or a kill.

## 6. CI architecture

Keep four separate gates:

1. **Source and model integrity:** parser, constants, source anchors, tool pin, generated-file hashes.
2. **Baseline checks:** target properties hold for the unmutated focused model.
3. **Mutation sensitivity:** reachability, baseline and mutant runs per matrix row.
4. **Evidence validation:** trace parsing, manifests, raw logs, hashes, bilingual report and independent review.

The mutation job must not be coupled to the A0/A2 performance job. Do not change the active PR #90 branch while its paired diagnostic is running; the workflow uses cancel-in-progress concurrency for that PR.

## 7. Acceptance criteria for this harness (not M3)

- All 15 path-specific executions are accounted for.
- All 12 one-factor source-mutant variants are generated with exact anchor validation.
- Every baseline completes and satisfies its target property within the declared bound.
- Every intended mutant is killed by its named target property, with a validated trace.
- NC-05 has separate reachability witnesses and monitor-invariant checks for both rejection families.
- No timeout, parser error, unrelated violation, or missing artifact is counted as success.
- Results are independently reviewed before the mutation harness is described as passing.

Even a complete 15/15 path result would establish only the adequacy of this declared mutation set against these target properties and finite bounds. It would not prove that the invariant set is complete, that A2 refines A0, or that M3 is closed.

## 8. Research basis

- Black, Okun and Yesha, **Mutation Operators for Specifications**, ASE 2000, DOI: [10.1109/ASE.2000.873653](https://doi.org/10.1109/ASE.2000.873653). Supports selecting mutation operators by fault class and effectiveness rather than maximizing raw mutant count.
- Fellner, Tabaei Befrouei and Weissenbacher, **Mutation testing with hyperproperties**, *Software and Systems Modeling* 20 (2021), 405–427, DOI: [10.1007/s10270-020-00850-1](https://doi.org/10.1007/s10270-020-00850-1). Distinguishes potential and definite killability in nondeterministic models.
- Lamport and Merz, **Auxiliary Variables in TLA+**, arXiv:1703.05121. Explains history, prophecy and stuttering variables and their role in refinement.
- The TLA+ VS Code configuration guide documents the `PROPERTIES` field, but that generic documentation was not treated as proof that the pinned TLC 2.19 runtime accepts every action-containing temporal form. The exact runtime rejected the first NC-05 box-action formulation; the validated implementation therefore uses the deterministic monitor invariant described above: [TLC configuration guide](https://github.com/tlaplus/vscode-tlaplus/blob/master/resources/knowledgebase/tlc-config-files.md).
- NASA-STD-7009B (2024), **Standard for Models and Simulations**. Provides a disciplined framework for model verification evidence, validation, assumptions and limitations.

## 9. Refinement direction and candidate abstraction map

The statement that A2 cannot reconstruct older event payloads is true, but it is not by itself enough to conclude that no refinement mapping exists. **The direction of refinement matters.**

A0 stores the full \`claimEvents\` set; A2 stores a compact summary. If A0 is treated as the concrete model and A2 as the abstract model, a candidate abstraction function from A0 to A2 is:

\`\`\`tla
claimEventCount      <- Cardinality(claimEvents)
consumedClaimTokens  <- {e[6] : e \\in claimEvents}
claimEventSequences  <- {e[15] : e \\in claimEvents}
lastClaimEvent       <- IF claimEvents = {}
                        THEN NoClaimEvent
                        ELSE CHOOSE e \\in claimEvents :
                               e[2] = claimGeneration
\`\`\`

All shared operational variables map identically. The \`CHOOSE\` expression requires a proof that exactly one claim event has the current generation in every reachable non-empty A0 state.

This is the potentially useful direction for model-checking abstraction: establish \`A0Spec => A2Spec\` by proving initialization, step simulation for all 14 corresponding actions, and stuttering preservation. The existing source-level action correspondence review is supporting evidence only; it is not that proof.

The reverse claim, \`A2Spec => A0Spec\`, is different. If A0 is the higher-level specification and its full event history is observable/required, A2 has forgotten information needed to reconstruct A0's state. A direct reverse refinement mapping is then unavailable without adding a suitable history variable or changing the observable contract. This distinction follows the refinement-mapping and auxiliary-variable treatment of Lamport, Merz, and Abadi–Lamport.

Neither direction has been proven yet. The next formal work after this mutation harness is a dedicated A0-to-A2 refinement wrapper and bounded TLC check, followed by a proof-level review of the mapping obligations.

## 10. Observed A0/A2 paired diagnostic

Workflow run \`47122600055\`, head \`7f604b4f985f0ab0328c3295bb535702a25312c2\`, completed at the workflow level. **Both internal TLC variants exhausted their 600-second budgets; neither completed model checking.** The workflow success means the runner correctly preserved the incomplete outcomes, not that A0 or A2 passed.

| TLC progress metric at timeout | A0 | A2 |
|---|---:|---:|
| States generated | 64,836,606 | 63,785,158 |
| Distinct states found | 10,231,597 | 10,078,886 |
| States left on queue | 4,207,856 | 4,154,948 |
| Maximum depth reached | 19 | 19 |
| Internal outcome | \`TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS\` | \`TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS\` |

A2 had fewer generated states, distinct states, and queued states at this cutoff, but this is one sequential paired run with both variants incomplete. It is not a statistically supported performance improvement and must not be used to claim that A2 is faster or that its state space is smaller after completion.

- Artifact ID: \`15733910407\`
- Artifact SHA-256: \`77e0337feb1e719d9cf30c60ba83d2c571b499e5e6bd25768bd1c8e618f4d0e5\`

## 11. Current status

- The design is documented here; the implementation is in PR #92 and remains Draft pending independent review.
- Mutation Harness workflow run \`47128057933\` completed with \`MUTATION_SENSITIVITY_PASS\`: 12 declared one-factor mutant variants, 15 path-specific executions, 15/15 mutants killed, 15/15 baselines completed, two rejection reachability witnesses, zero invalid/incomplete runs, and zero survivors.
- PR #90's A0/A2 paired diagnostic remains incomplete because both TLC variants timed out.
- A2 remains diagnostic. M3 is open; no merge-to-main, deployment, A3 authorization, or M3 closure follows from these results.
