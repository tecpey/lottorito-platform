# G09 M3: Proof of Experimental SetWorkerClockSkew Elimination from the Projection

## Status

- Type: research and formal proof; canonical model unchanged
- Scope: only \`Mutation = "none"\`
- Reference model: \`G09M3WorkerLeaseGeneration.tla\`
- Expected canonical source SHA: \`6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a\`
- Acceptance status: pending TLAPS, negative control, and paired benchmark

## Question

Can the action that changes \`workerClock\` be removed from an experimental VIEW model without changing its observable behaviors?

This decision is restricted to \`Mutation = "none"\`. In \`prelock_time\` and \`worker_clock\` modes, hidden variables may affect guards of later transitions; eliminating the action in those modes is not permitted.

## Source evidence

- \`VisibleVars\` excludes \`workerClock\` and \`requestPreLockValid\`.
- \`SetWorkerClockSkew\` changes only \`workerClock\`.
- \`SetWorkerClockSkewProjected\` is exactly \`UNCHANGED VisibleVars\`.
- Under \`Mutation = "none"\`, the guard branches depending on \`workerClock\` and \`requestPreLockValid\` are inactive.
- \`StartRequest\` computes \`requestPreLockValid\` from \`workerClock\`, but this value is not consumed by a visible transition guard in this Mutation mode.

## Formalization

The reduced relation retains only the 13 remaining source action families and removes \`SetWorkerClockSkew\` from the experimental full-state relation.

At the projection level:

\`ProjectedClockSkewNext = UNCHANGED VisibleVars\`

Therefore, prove:

\`[ProjectedNext]_VisibleVars = [ProjectedNextWithoutClockSkew]_VisibleVars\`

Also prove that \`ReducedNext\` factors exactly into the remaining source action families and that every permitted transition has a valid hidden extension.

## Proof obligations

1. Factorization of all 13 remaining actions.
2. \`ReducedNext => Next\` with respect to the canonical model.
3. Preservation of \`HiddenTypeOK\` in the restricted configuration.
4. Projection of the reduced relation equals \`ProjectedNextWithoutClockSkew\`.
5. Equality of the full and reduced observable stuttering closures.
6. Negative controls for clock- and pre-lock-dependent Mutation modes, demonstrating that the result cannot be generalized to other modes.

## Acceptance criteria

This research becomes an accepted optimization only after all of the following:

- TLAPS proves every new obligation using pinned tool and library versions.
- Negative controls demonstrate method sensitivity.
- TLC checks the experimental reduced model with the same invariants.
- Paired benchmarks are repeated with controlled source, tool version, resources, seed, configuration, and runner.
- Real throughput and elapsed-time improvement is demonstrated; fewer states alone is insufficient.

## Non-negotiable boundaries

- The canonical file, constants, source actions, and invariants remain unchanged at this stage.
- \`Mutation = "worker_clock"\` and \`Mutation = "prelock_time"\` are outside the elimination scope.
- TLAPS success is not TLC PASS.
- A TLC timeout is INCONCLUSIVE.
- This research does not establish production readiness.

## Expected outputs

- Isolated \`G09M3ClockSkewEliminationProof.tla\` module
- Independently traceable TLAPS run
- Synchronized Persian and English documents
- After proof: experimental TLC model/configuration and A/B benchmark

## Next diagnostic run

The paired workflow runs canonical VIEW and reduced VIEW sequentially on the same runner, using the same TLA+ Tools, two workers, 4 GiB heap, fixed seed, and a 10-minute budget per case. A timeout is recorded as INCONCLUSIVE; this initial diagnostic is not final performance acceptance evidence.

## Scope negative controls

Separate configurations now cover `Mutation = "worker_clock"` and `Mutation = "prelock_time"`. For each mode, the canonical run must reproduce the expected invariant violation; the reduced run records whether it still detects that violation. If Reduced misses it, that is evidence the action elimination must not be generalized to that Mutation mode. If a run times out, the control is INCONCLUSIVE and no safety conclusion is inferred.
