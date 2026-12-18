# G09 M3 Transition-Relation Factorization Proof Obligations

**Document ID:** LOT-AFFILIATE-G09-M3-TRANSITION-FACTORIZATION-001 | **Version:** 0.1.3 | **Status:** Research proposal; not a proof

## 1. Purpose and authority

This document refines the candidate projection-congruence dossier in LOT-AFFILIATE-G09-M3-PROJECTION-CONGRUENCE-001. It defines a proof architecture for the exact A0 module identified below. It does not establish a mechanically checked theorem, authorize a TLC VIEW configuration, change the canonical model, or authorize merge, runtime, financial, or production activity.

The source inspected for this analysis is `formal/G09M3WorkerLeaseGeneration.tla` at blob SHA `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`. The two omitted variables are `workerClock` and `requestPreLockValid`; the proposed visible tuple contains the other 29 variables in the exact order recorded in the parent dossier.

## 2. Research conclusion

The preferred primary argument is **transition-relation factorization**, not a large synchronized two-copy model.

For each action family, separate:
1. its guard and parameter domain;
2. its assignments/constraints on visible primed variables;
3. its constraints on hidden primed variables.

Then establish that the visible guard, parameter domain, and visible successor relation depend only on the current visible state and fixed constants, and that every permitted visible step has at least one valid hidden-state extension from every well-typed hidden pre-state.

A paired-state harness remains useful as an independent counterexample search and proof-sensitivity check. It is not the primary theorem and a bounded run is not an unbounded proof.

## 3. Mathematical statement

Represent a state as s = (v, h), where v = pi(s) is the 29-variable visible projection and h is the pair of hidden variables. Let D(v,h) be the well-typed state predicate induced by A0 TypeOK. Let A_i(v,h,v',h',p) denote one A0 action family with explicit action parameters p.

For a fixed hidden pre-state h, define:

~~~text
R_i^h(v, v') ==
  EXISTS h', p :
    D(v, h) /\ A_i(v, h, v', h', p) /\ D(v', h')
~~~

The required congruence statement is:

~~~text
FOR ALL v, h1, h2, v' :
  D(v, h1) /\ D(v, h2)
    => (R_i^h1(v, v') <=> R_i^h2(v, v'))
~~~

The hidden pre-state remains fixed in each relation; only the next hidden state and action parameters are existentially quantified. Both the source and successor must satisfy the exact TypeOK predicate. This avoids silently reasoning about transitions that leave the declared state domain. The separate full-state TypeOK-preservation obligation must establish that canonical transitions from TypeOK states remain in that domain; until then, the target-side D conjunct is retained explicitly.

A sufficient factorization obligation for each action is:

~~~text
A_i(v, h, v', h', p)
  <=> G_i(v, p) /\ U_i(v, v', p) /\ K_i(v, h, h', p)
~~~

with:
- G_i independent of h;
- the parameter domain P_i independent of h;
- U_i independent of h and h';
- hidden-extension totality: for every well-typed source (v,h) and every permitted p,v' satisfying G_i /\ U_i, at least one h' exists such that both K_i and D(v',h') hold.

This yields a projected relation depending only on v and v', and therefore equal enabledness and equal projected successor sets for states sharing v.

The theorem must be scoped carefully: fixed constants, exact A0 source, the declared TypeOK domain, and the specific configuration Mutation = "none". It does not establish congruence for other Mutation configurations.

## 4. Source-grounded observations and obligations

### 4.1 Action parameter domains

The 14 disjuncts of A0 `Next` use these parameter domains:
- `w \in Workers`;
- `op \in Ops \ {"none"}`;
- `token \in FreshTokenValues`;
- `skew \in (-1)..1`.

`Workers`, `Ops`, and the skew range are fixed by constants/module definitions. `FreshTokenValues` is derived from `claimEvents`, which is part of the visible projection. Therefore the source-level parameter domains are candidates for visible-state dependence only. This must be confirmed by the mechanical dependency audit, including helper closure.

### 4.2 StartRequest

`StartRequest(w, op)` reads `workerClock[w]` only in the RHS of the hidden primed variable `requestPreLockValid'`. Its visible guards and visible assignments do not read either hidden variable.

The hidden extension obligation is straightforward but must be stated: for any well-typed pre-state and selected visible parameters, the expression `persistenceTime + workerClock[w] < leaseExpiry` evaluates to a Boolean, satisfying the Boolean type of `requestPreLockValid'`. The hidden value does not constrain any visible primed assignment.

### 4.3 HeartbeatGuard and protected transitions

A0 defines `HeartbeatGuard` with branches for `prelock_time`, `worker_clock`, and `expired_heartbeat`, followed by the default `LeaseGuard(persistenceTime)` branch.

Under the exact fixed configuration `Mutation = "none"`, all three equality tests are false. The candidate simplification is therefore `LeaseGuard(persistenceTime)`, which is visible-state-only.

This simplification must be mechanically checked against the exact source. It applies only to the baseline configuration. The `worker_clock` and `prelock_time` negative controls must remain unprojected and unchanged.

Both `ApplyProtectedTransition` and `RejectProtectedTransition` depend on `ProtectedTransitionGuard`; their factorization therefore depends on the guard proof and a separate review of all other expressions in each action, including `ProtectedMutationRecord`.

### 4.4 SetWorkerClockSkew

`SetWorkerClockSkew(w, skew)` changes only `workerClock'`; all 29 visible variables are constrained by `UNCHANGED`. Its projected step is a visible self-step. Its guard and parameter domain do not depend on the old hidden clock value. Hidden-extension totality follows from the finite skew domain and the action assignment, subject to the exact TypeOK range.

### 4.5 Other action families

The remaining ten action families have no hidden-state references in their guards or visible update expressions in the current static inventory. That observation is not yet a theorem. For each family, review:
- all called helper operators transitively;
- every existential parameter domain;
- every visible primed assignment;
- all hidden-variable constraints, including `UNCHANGED`;
- the hidden-extension totality condition.

A source inventory that ignores helper closure or treats `UNCHANGED` as irrelevant is insufficient.

## 5. The 14-family proof ledger

| ID | A0 action family | Primary proof obligation |
|---|---|---|
| PCC-A01 | StartRequest | Visible guard/update independence; Boolean hidden extension |
| PCC-A02 | AcquireSerializationPoint | Guard, parameter and visible-update independence; hidden extension |
| PCC-A03 | ReleaseSerializationPoint | Same |
| PCC-A04 | InitialClaim | Include FreshTokenValues/helper closure; hidden extension |
| PCC-A05 | Reclaim | Include ReclaimGuard and FreshTokenValues/helper closure |
| PCC-A06 | RejectClaim | Include InitialClaimGuard/ReclaimGuard closure |
| PCC-A07 | CompetingReclaim | Include FreshTokenValues and all visible history updates |
| PCC-A08 | ApplyProtectedTransition | Prove baseline HeartbeatGuard simplification and record closure |
| PCC-A09 | RejectProtectedTransition | Prove negated protected guard and visible rejection update |
| PCC-A10 | AcquireSerializationBlocker | Guard and visible-update independence |
| PCC-A11 | ReleaseSerializationBlocker | Guard and visible-update independence |
| PCC-A12 | AdvancePersistenceTime | Visible guard/update independence |
| PCC-A13 | SetWorkerClockSkew | Visible stuttering and hidden-extension totality |
| PCC-A14 | AdvanceLifecycleVersion | Visible guard/update independence |

The family-level proof is a conservative review discipline. The top-level `Next` is a disjunction of these actions; a proof must preserve the disjunction and its existential parameter domains exactly.

## 6. Type domain and hidden extension

The relation must be checked over well-typed pre-states, not arbitrary malformed assignments. A0 `TypeOK` constrains `workerClock` to functions from `Workers` to `(-1)..1` and `requestPreLockValid` to `BOOLEAN`.

For each action, explicitly show that the hidden next-state constraints admit a value in these domains:
- unchanged hidden variables: choose the same current value;
- `StartRequest`: choose the Boolean expression assigned to `requestPreLockValid'`;
- `SetWorkerClockSkew`: choose the updated clock function, whose selected value is in `(-1)..1`.

This document does not claim that `TypeOK` is inductive. Its preservation and all canonical A0/A2 TypeOK checks remain full-state obligations.

## 7. Proof and checking architecture

1. **Exact-source dependency extraction:** parse the actual module and compute transitive helper dependencies. A lexical grep is a screening tool, not a TLA+ parser or proof.
2. **Local algebraic lemmas:** use TLAPS only for supported state/action reasoning. In particular, prove the `Mutation = "none"` HeartbeatGuard simplification and the StartRequest hidden Boolean extension. Do not ask TLAPS to prove `ENABLED` or temporal properties.
3. **Action factorization:** establish the visible relation and hidden-extension lemmas for all 14 families. Keep action parameter existential quantification explicit.
4. **Paired-state harness:** use as a separate counterexample search. Align parameters where domains are equal; separately test enabledness mismatch and one-way successor matching. Do not infer an unbounded theorem from a bounded finite run.
5. **Optional symbolic corroboration:** evaluate Apalache only in an isolated pinned experiment. Its bounded model checking checks executions up to a bound; its inductiveness mode can check inductive invariants for fixed/bounded parameters. Report which mode ran. A bounded UNSAT result is not an unbounded proof.
6. **Canonical TLC:** preserve full-state TypeOK, A2TypeOK, A0-to-A2 refinement, and clock negative controls. Only after the projection theorem and invariant-observability obligations pass may a separate VIEW experiment be proposed.

## 8. Tool limitations and research basis

- TLAPS mechanically checks supported TLA+ proofs, but its current documentation states that it does not perform temporal reasoning. Its unsupported-feature list includes `ENABLED`, action composition, tuple quantification and some tuple-based set constructors. Do not write proof obligations that depend on unsupported constructs and then label them mechanically proved.
- TLC is an explicit-state model checker. Its VIEW mechanism is not a substitute for proving the abstraction safe; a coarse view can merge states that differ in a way relevant to an invariant.
- Apalache translates specifications to logical constraints for SMT solvers. Official documentation distinguishes bounded model checking from inductiveness checking and notes that its analysis assumes finite data structures and fixed finite parameters.
- Quotient/bisimulation reasoning requires preservation of the relevant transition structure; action-level proof obligations are used here as a conservative route to that result.

Primary references:
1. Leslie Lamport, *Specifying Systems*, §14.3.3, Views and Fingerprints: https://wcl.cs.rpi.edu/pilots/library/papers/fp/specifying_systems_lamport.pdf#page=243
2. TLAPS official overview: https://proofs.tlapl.us/
3. TLAPS unsupported features: https://proofs.tlapl.us/doc/web/content/Documentation/Unsupported_features.html
4. Apalache official documentation, Getting Started: https://apalache-mc.org/docs/apalache/index.html
5. Apalache, Five minutes of theory: https://apalache-mc.org/docs/apalache/theory.html
6. Apalache symbolic model checking tutorial: https://apalache-mc.org/docs/tutorials/symbmc.html
7. Christel Baier and Joost-Pieter Katoen, *Principles of Model Checking*, §7.1.1, Bisimulation Quotient.

## 9. Acceptance criteria and current status

Acceptance requires:
- exact source and constants/config hashes recorded;
- a complete transitive dependency and parameter-domain audit;
- checked factorization/hidden-extension proof obligations for all 14 actions;
- a reviewed argument that the disjunction `Next` preserves the projected relation;
- visible-dependency proofs for each proposed VIEW invariant;
- paired-state and/or symbolic counterexample checks with sensitivity mutants;
- unchanged full-state TypeOK, A2TypeOK, refinement and clock negative controls;
- bilingual semantic review and exact-head CI evidence.

**Current classification:** `PROOF_ARCHITECTURE_PROPOSED_NOT_MECHANICALLY_PROVED`. The companion source-audit workflow now runs the pinned SANY XML exporter with its documented offline `-o` mode (XML Schema validation is skipped) and separately checks XML well-formedness with Python ElementTree. This is parser evidence only; it is not AST dependency proof or a Schema-validation PASS.

No real G09 M3 VIEW configuration, canonical model edit, invariant reduction, merge, runtime, financial operation or production action is authorized by this document.

## 10. SANY-resolved dependency inventory (2026-12-18)

The source-audit workflow now exports the A0 semantic parse tree with the pinned TLA+ Tools v1.7.4 / TLC 2.19 JAR and resolves operator/declaration references by SANY UID. The analyzer computes transitive helper closure for all 14 A0 action families and the 17 invariants selected by the pinned A0 diagnostic configuration. It separately reports unprimed hidden-state reads, primed hidden-state writes, and hidden variables constrained by UNCHANGED.

Run 27 (50360178357) completed successfully. Artifact 17253893436, ZIP SHA-256 603e902471114511c7cadd93acbb49f2f157678f03a89d081c783d9e63324564.

Observed role inventory:
- StartRequest: reads workerClock; writes requestPreLockValid'; constrains workerClock as unchanged.
- ApplyProtectedTransition and RejectProtectedTransition: read both hidden variables through the protected-guard closure; write neither; constrain both as unchanged.
- SetWorkerClockSkew: reads and writes workerClock; constrains requestPreLockValid as unchanged.
- The other ten action families have no hidden-state reads or writes outside UNCHANGED; both hidden variables are constrained as unchanged.
- Of the 17 selected A0 invariants, TypeOK reads both hidden variables. The other 16 selected invariants have no hidden-state reads or writes.

This is materially stronger than lexical name matching because references are resolved to SANY symbol UIDs and helper dependencies are traversed semantically. It remains an inventory, not a proof: it does not establish hidden-extension totality, enabledness equivalence, successor-set matching, TypeOK preservation, or VIEW soundness. The Mutation = "none" specialization is still a separate proof obligation for the conditional HeartbeatGuard branches. SANY XML Schema validation is skipped in the documented offline exporter mode; XML well-formedness is checked separately.

## 11. Action-family factorization candidates (source review; not yet proved)

The SANY inventory narrows the proof work to three exceptional action patterns and ten straightforward stuttering extensions. The following is a source-grounded proof decomposition, not an accepted theorem.

1. **StartRequest (A01; A0 lines 135–164).** The only hidden-state write is requestPreLockValid'. Its right-hand side is the Boolean comparison persistenceTime + workerClock[w] < leaseExpiry; workerClock itself is UNCHANGED. The visible request-field updates and guards do not read either hidden variable. TypeOK gives persistenceTime and leaseExpiry integer domains, workerClock a function from Workers to -1..1, and requestPreLockValid a Boolean domain (lines 554–570). Candidate constructive extension: preserve workerClock and choose requestPreLockValid' to the comparison result. The remaining proof is to establish exact visible-update/guard independence and target TypeOK.

2. **Protected transitions (A08–A09; A0 lines 401–416, 451–456, 467–526).** The only source-level hidden reads are through HeartbeatGuard. Under the pinned baseline Mutation = "none", the three tests against prelock_time, worker_clock, and expired_heartbeat are false, so the nested IF selects LeaseGuard(persistenceTime). The other branches are inactive. Both protected actions leave workerClock and requestPreLockValid unchanged. Candidate extension: h' = h. The proof must still establish the conditional simplification under the exact configuration and show all other guards/updates are visible-only.

3. **SetWorkerClockSkew (A13; A0 lines 369–376).** The only updated state variable is hidden workerClock; requestPreLockValid is UNCHANGED and every visible variable is UNCHANGED. For w in Workers and skew in -1..1, the EXCEPT update preserves the TypeOK function domain. Candidate projection: a stuttering step, matched by TLA stuttering.

4. **Other ten action families.** The SANY-resolved inventory reports no hidden reads or primed writes outside UNCHANGED; both hidden variables are constrained unchanged. Candidate extension: h' = h. Their action-specific visible guards, parameter domains, and updates still need a reviewed factorization check.

The next proof implementation should formalize the local HeartbeatGuard specialization and the two hidden-extension lemmas for StartRequest and SetWorkerClockSkew. It should not yet create a real protocol VIEW configuration.
