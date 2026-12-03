# G09 M3 Claim-Event Mutation Harness — Test Design

**Document ID:** LOT-AFFILIATE-G09-M3-MUTATION-HARNESS-DESIGN-001  
**Version:** 0.1.0  
**Status:** Proposed verification design; diagnostic only; not an M3 acceptance change.  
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
| NC-03 sequence duplication | In a later-event action, use the previous `lastClaimEvent[15]` instead of a fresh sequence | `LifecycleEventSequenceUnique` | Reclaim; CompetingReclaim (2) |
| NC-04 latest-token mismatch | In the shared `ClaimEventRecord`, write `WrongToken(token)` into field 6 instead of `token` | `ClaimTokenIsLatest` | InitialClaim; Reclaim; CompetingReclaim (3) |
| NC-05 rejected-operation mutation | In one rejection action, increment `claimEventCount` instead of preserving the summary | Action/temporal non-mutation property | RejectClaim; RejectProtectedTransition (2) |
| NC-06 event-count mismatch | In exactly one event-producing action, keep `claimEventCount` unchanged while generation advances | `ClaimEventCountMatchesGeneration` | InitialClaim; Reclaim; CompetingReclaim (3) |

**Totals:** 12 distinct source-mutant variants; 15 path-specific executions. NC-01 and NC-04 each use one source mutant exercised on multiple paths. NC-02, NC-03, NC-05 and NC-06 use separate one-factor variants at the indicated action sites.

### Mutation isolation

- Never mutate all three event-producing actions in one NC-02 or NC-06 run. That would be a multi-site mutant and would obscure which action is responsible.
- NC-03 applies only to later-event paths. The first event must retain `NextEventSequence`; otherwise the mutation tests an invalid initial sequence rather than duplication.
- NC-04 changes one shared constructor field. Each path execution verifies that all three producers use that constructor and that the latest-token property detects the mismatch.
- NC-05 changes one summary variable in one rejection action per run. The temporal target checks all four summary variables, so it detects any of them changing.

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

## 4. NC-05: non-circular action property

Do not use `GuardFailureHasZeroMutation` as a substitute: it constrains `mutationCount`, not the four Claim Event summary variables.

Define:

```tla
ClaimEventSummaryVars ==
    <<claimEventCount,
      consumedClaimTokens,
      claimEventSequences,
      lastClaimEvent>>
```

Define `RejectClaimTrigger(w)` and `RejectProtectedTransitionTrigger(w)` as action predicates that repeat the relevant rejection guard and the non-summary post-state facts (request/lock release and `lastGuardFailed' = TRUE)), but do **not** refer to any current or primed Claim Event summary variable and do not call the original rejection action.

The trigger definitions must include every non-summary post-state assignment of the corresponding rejection action. In particular, both triggers include `lastFailureMutationCount' = mutationCount`; the `RejectClaimTrigger` also includes `mutationCount' = mutationCount`, while `RejectProtectedTransitionTrigger` includes the exact conditional assignment used by the source action: `mutationCount' = IF Mutation = "guard_mutates" THEN mutationCount + 1 ELSE mutationCount`. They must still omit all four summary variables.

The target properties are:

```tla
NC05a_Target ==
    \A w \in Workers :
        [] [RejectClaimTrigger(w) =>
            UNCHANGED ClaimEventSummaryVars]_vars

NC05b_Target ==
    \A w \in Workers :
        [] [RejectProtectedTransitionTrigger(w) =>
            UNCHANGED ClaimEventSummaryVars]_vars
```

For each target, use two independent checks:

1. **Reachability witness:** run the relevant focused model with invariant `~lastGuardFailed`; TLC is expected to produce a trace reaching a rejected operation. Validate the trace reaches the intended rejection family, not merely the other rejection action.
2. **Property check:** the unmutated baseline must complete without violating the temporal property. The mutant must violate that same property, and its trace must show the intended rejection trigger plus a change in at least one of the four summary variables.

A temporal-property violation is accepted as a kill only after the trace is parsed and the expected trigger and summary delta are confirmed.

## 5. Harness execution contract

For every mutant/path pair:

1. Verify the exact base model SHA and the TLA+ JAR SHA-256.
2. Apply one source transformation to a temporary generated module. Each anchor must match exactly the expected number of times; otherwise fail closed.
3. Record the mutation ID, action, target property, scenario, anchor count, source SHA, generated module SHA, config SHA, tool SHA, Java version, TLC command, seed, and time budget.
4. Generate baseline and mutant configurations from the same focused `Next` slice and constants. The only semantic difference must be the one declared mutation.
5. Run each case in its own TLC metadir and output directory.
6. For invariant cases, configure `TypeOK` and the named target property only. This prevents an unrelated invariant from being misreported as the intended kill.
7. For NC-05, use `PROPERTIES` for the temporal property; do not translate it into a state invariant or use an unrelated mutation counter.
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
- NC-05 has separate reachability witnesses and temporal-property checks for both rejection families.
- No timeout, parser error, unrelated violation, or missing artifact is counted as success.
- Results are independently reviewed before the mutation harness is described as passing.

Even a complete 12/12 mutant result would establish only the adequacy of this declared mutation set against these target properties and finite bounds. It would not prove that the invariant set is complete, that A2 refines A0, or that M3 is closed.

## 8. Research basis

- Black, Okun and Yesha, **Mutation Operators for Specifications**, ASE 2000, DOI: [10.1109/ASE.2000.873653](https://doi.org/10.1109/ASE.2000.873653). Supports selecting mutation operators by fault class and effectiveness rather than maximizing raw mutant count.
- Fellner, Tabaei Befrouei and Weissenbacher, **Mutation testing with hyperproperties**, *Software and Systems Modeling* 20 (2021), 405–427, DOI: [10.1007/s10270-020-00850-1](https://doi.org/10.1007/s10270-020-00850-1). Distinguishes potential and definite killability in nondeterministic models.
- Lamport and Merz, **Auxiliary Variables in TLA+**, arXiv:1703.05121. Explains history, prophecy and stuttering variables and their role in refinement.
- TLA+ VS Code extension, **TLC Configuration File User Manual**, `PROPERTIES` accepts action-level and temporal formulas; use a box-action property for the NC-05 all-step obligation: [TLC configuration guide](https://github.com/tlaplus/vscode-tlaplus/blob/master/resources/knowledgebase/tlc-config-files.md).
- NASA-STD-7009B (2024), **Standard for Models and Simulations**. Provides a disciplined framework for model verification evidence, validation, assumptions and limitations.

## 9. Current status

This document is a test-design proposal only. The mutation generator, focused models, runner, trace validator and CI job are not implemented by this document. PR #90's A0/A2 run remains independent and must be allowed to finish. A2 remains diagnostic; no merge, deployment, A3 authorization or M3 closure follows from this design.
