# G09 M3 A0-to-A2 Refinement Check

**Version:** 0.1.0  
**Status:** Diagnostic refinement check; Draft; not an M3 acceptance change  
**Canonical sources:** \`formal/G09M3WorkerLeaseGeneration.tla\` (A0), \`formal/A2WorkerLeaseGeneration.tla\` (A2)  
**Wrapper:** \`formal/A0ToA2Refinement.tla\`

## 1. Purpose and direction

A0 stores the full \`claimEvents\` set. A2 stores a compact summary. This check evaluates one explicit direction:

> **A0 is the concrete behavior; A2 is the abstract behavior. Check whether every A0 behavior maps to a behavior permitted by A2.**

In TLA+ terms, the wrapper instantiates A2 under a refinement mapping and checks \`A2Abstract!Spec\` as a property of the A0 \`Spec\`. The reverse direction, A2-to-A0, is not claimed: A2 does not retain all historical event payloads needed to reconstruct A0's full state.

## 2. Candidate abstraction function

The shared operational variables map identically. The four A2 summary variables are derived from A0's full event set:

\`\`\`tla
claimEventCount      <- Cardinality(claimEvents)
consumedClaimTokens  <- {e[6] : e \in claimEvents}
claimEventSequences  <- {e[15] : e \in claimEvents}
lastClaimEvent       <- IF claimEvents = {}
                        THEN A2NoClaimEvent
                        ELSE CHOOSE e \in claimEvents :
                               e[2] = claimGeneration
\`\`\`

\`A2NoClaimEvent\` is the exact A2 empty-event tuple. The wrapper checks that it equals \`A2Abstract!NoClaimEvent\`.

The \`CHOOSE\` expression is valid only if every non-empty reachable A0 state has exactly one event whose new-generation field (\`e[2]\`) equals the current \`claimGeneration\`. \`A0ToA2MappingWellDefined\` checks existence and uniqueness; A0's generation/count invariants are also checked.

## 3. Refinement obligations

The TLC property is:

\`\`\`tla
Refinement == A2Abstract!Spec
\`\`\`

The model config selects A0's \`Spec\` as the behavior and \`Refinement\` as the property. This follows the standard TLA+ refinement-checking pattern: an implementation spec is checked against an instantiated abstract spec under a state mapping.

The run also checks:
- A0's existing type, lease, ownership, authorization, generation, and history invariants.
- Mapping well-definedness and empty-event tuple identity.
- Mapped A2 type correctness and all summary-specific invariants.
- Worker symmetry via the same \`WorkerPermutations\` relation used by the A0/A2 diagnostic models.

The central step obligations are:
1. Initialization maps A0's empty history to A2's zero-count, empty-set, \`NoClaimEvent\` state.
2. Each of the 14 A0 actions maps to an A2 step or abstract stuttering step.
3. Claim-producing actions add one A0 event and update A2 count/token/sequence/latest-event summaries consistently.
4. Protected transitions update \`acceptedHistory\` in both models; the mapped event count keeps \`NextEventSequence\` aligned.
5. Rejected operations and unrelated actions preserve the mapping.
6. Stuttering in A0 remains stuttering in the mapped A2 state.

A TLC pass is finite-model evidence for the declared constants and bounds. It is not an unbounded TLAPS proof.

## 4. Execution controls

- Pinned TLA+ Tools v1.7.4 / TLC 2.19; JAR SHA-256 is verified by the runner.
- A0 and A2 source Git blob SHAs are pinned and checked before execution.
- Constants: \`Workers={W0,W1}\`, \`LeaseDuration=2\`, \`Mutation="none"\`; \`MaxGeneration=2\`, \`MaxTime=2\` remain source-defined.
- \`SYMMETRY WorkerPermutations\` is retained from the canonical configs.
- The refinement pilot uses four TLC workers with a 1 GiB heap and a 30-minute budget. The prior A0/A2 paired run used one worker and a 10-minute budget; results are not directly comparable as performance measurements.
- Raw TLC output, source/config copies, metadir, manifest, and final outcome are preserved as an artifact.
- Timeout, parser/configuration error, or unclassified output is incomplete/invalid, never PASS.

## 5. Outcome interpretation

| Outcome | Meaning |
|---|---|
| \`REFINEMENT_PASS\` | TLC completed the finite A0-to-A2 refinement check and found no violation |
| \`REFINEMENT_OR_INVARIANT_VIOLATION\` | TLC produced a counterexample; inspect whether it violates the mapping, an A2 invariant, or an A0 invariant |
| \`TIME_BUDGET_EXHAUSTED_INCOMPLETE_NOT_A_PASS\` | Exploration did not complete; no refinement conclusion |
| \`INVALID_OR_INCOMPLETE\` | Runtime, parser, configuration, or evidence failure; no refinement conclusion |

A successful run does not prove that A2 can reconstruct A0's historical payloads, does not establish the reverse refinement direction, and does not authorize M3 closure, A3, merge, or deployment.

## 6. Research basis

- [TLA+ Spec Refinement — official VS Code TLA+ guide](https://github.com/tlaplus/vscode-tlaplus/blob/master/resources/knowledgebase/tla-refinement.md): refinement checking by instantiating an abstract spec under a mapping and checking it as a property of the implementation spec.
- [Lamport and Merz, Auxiliary Variables in TLA+](https://arxiv.org/abs/1703.05121): history variables and behavior-preserving extensions.
- [Abadi and Lamport, The Existence of Refinement Mappings](https://lamport.azurewebsites.net/pubs/refinement.pdf): refinement mappings and when auxiliary history is required.

## 7. Current status

This wrapper and workflow are diagnostic and Draft. The refinement result is pending CI and independent review. A0/A2 mutation sensitivity passing does not substitute for this refinement check. M3 remains open until the formal obligations and all required evidence are reviewed.
