# G09 M3 HeartbeatGuard specialization proof

**Document ID:** LOT-AFFILIATE-G09-M3-HEARTBEAT-GUARD-PROOF-001  
**Version:** 0.1.12  
**Status:** Guard specialization, all 14 action factorizations and the core projected-step characterization mechanically proved under Mutation=none and source TypeOK; full TypeOK preservation, A0-to-A2 refinement and protocol VIEW remain open

## 1. Purpose and source boundary

This proof dossier now covers the local HeartbeatGuard specializations, all 14 source-pinned action factorizations, hidden-extension typing, and the core projected-step characterization for G09 M3. The projection result is conditional on the pinned baseline constant Mutation = "none" and a well-typed source state. It extends the exact A0 module and does not modify the canonical model.

Source module: formal/G09M3WorkerLeaseGeneration.tla  
A0 source blob: 6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a  
Proof module: formal/G09M3HeartbeatGuardSpecializationProof.tla

## 2. Theorem

The companion module assumes Mutation = "none" and defines:

\[
\begin{aligned}
HeartbeatGuardVisible(w) \equiv {}&
OwnerGuard(w) \land ExpectedStateGuard("claimed") \\
&\land workState = "claimed" \\
&\land GenerationGuard(requestGeneration) \\
&\land TokenGuard(requestToken) \\
&\land LifecycleGuard(requestLifecycle) \\
&\land TenantGuard(requestTenant) \\
&\land InstallationGuard(requestInstallation) \\
&\land LeaseGuard(persistenceTime)
\end{aligned}
\]

The first theorem is:

\[
\forall w \in Workers:\quad
HeartbeatGuard(w)=HeartbeatGuardVisible(w)
\]

The companion module also defines ProtectedTransitionGuardVisible by replacing only the heartbeat branch with HeartbeatGuardVisible and retaining the complete/retry/park/OTHER branches from A0. The second theorem is:

\[
\forall w \in Workers:\quad
ProtectedTransitionGuard(w)=ProtectedTransitionGuardVisible(w)
\]

Both are state-level equalities for every state valuation and every worker in Workers, conditional only on the exact baseline constant. They are not limited to states reachable from Init.

## 3. Why the specialization is valid

The source definition of HeartbeatGuard has three mutation-specific branches:

- Mutation = "prelock_time" selects requestPreLockValid.
- Mutation = "worker_clock" selects LeaseGuard(persistenceTime + workerClock[w]).
- Mutation = "expired_heartbeat" selects TRUE.

Under Mutation = "none", all three tests are false. The final branch is therefore LeaseGuard(persistenceTime). The remaining conjuncts are preserved verbatim from the source definition.

The first theorem makes hidden-state independence of HeartbeatGuard explicit: neither workerClock nor requestPreLockValid occurs in HeartbeatGuardVisible. The second lifts that specialization through the requestOp dispatch operator; all non-heartbeat branches are preserved unchanged.

## 4. Mechanical verification gate

The dedicated workflow uses:

- TLA+ Tools v1.7.4 / TLC 2.19 JAR, SHA-256 936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88, solely to extract the matching TLC.tla standard module.
- TLAPS rolling build 1.6.0-pre, Linux x86-64 archive SHA-256 69f4850885ec9bbdb99c2e0947d945d2defccc0a26aef2d66ee73500188a37a7.
- tlapm --strict --toolbox 0 0 so unproved obligations fail the job.
- A deliberately false theorem as a negative control: CI requires TLAPS strict mode to return the pinned exit code `10`, report exactly one generated obligation with a false result, and include a failed status.
- The positive proof must exit zero and report exactly three generated obligations: two `proved` by SMT and one `trivial`; no obligation may be failed.

The strict flag is important. The TLAPS issue tracker documents that ordinary invocations of older and rolling builds could return exit code zero despite failed proof obligations; the rolling build's --strict mode addresses this automation hazard. The negative control checks that the gate itself behaves as intended. The original exact-head artifact recorded exit `10` and `reason:false`; a follow-up CI hardening now requires both exact values rather than accepting any non-zero exit. That stricter gate is being rerun on the updated workflow and is not counted as passed until its new exact-head run completes.

The official Linux installation page describes the 1.6.0 rolling archive as relocatable and notes its bundled Z3 runtime requirements. CI uses Ubuntu 24.04 and verifies the archive digest before execution.

## 5. Exact-head proof evidence

The exact-head PR workflow passed on 2026-12-18:

- PR: #106; exact proof-run head SHA `d8eeda1da2bf2ea2cc7da0fa66347e33a991eae1`.
- Workflow Run `50364938363` (push-triggered, exact branch commit): success; job `TLAPS local proof and strict-gate negative control` completed successfully.
- Artifact `17257650681`; ZIP SHA-256 `06f2487b79c7fdb0112a93ae9c749d980222f3088ad1ad70768b1cf7ce8bdc2e`.
- Checkout identity: expected SHA equals actual SHA `d8eeda1da2bf2ea2cc7da0fa66347e33a991eae1`.
- Documentation Governance Run `50364950764`: success on the same head.
- Positive theorems: 3 generated obligations total; 2 were `proved` by SMT and 1 was `trivial`; TLAPS reports `All 3 obligations proved`.
- Strict negative control: exactly 1 generated obligation failed as expected; strict exit code `10`, with an explicit `reason:false` marker (not merely a timeout).
- TLAPS build `342a744`; pinned release archive SHA-256 `69f4850885ec9bbdb99c2e0947d945d2defccc0a26aef2d66ee73500188a37a7`.
- A0 source blob remains `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`; source file SHA-256 `590d754b68aae5584127a280cd85810e7675614457d7a7ce734abaa1b97b1535`; proof module SHA-256 `d6b762057cdb5de54e36b612c81952a75fdfbe125b5aa60da15d9da4d2a12b92`.

The first proof attempt correctly failed because the baseline assumption was declared at module scope rather than inside the theorem's ASSUME/PROVE context. Moving the assumption into the theorem made it explicit in the proof obligation. A subsequent run exposed a missing job-level checkout-SHA environment binding; the workflow was corrected, then rerun with exact checkout identity verified. A further CI attempt initially expected two total obligations; the proof manager correctly emitted three (two SMT-proved obligations and one trivial dependency obligation). The gate was corrected to assert that exact status distribution. None of these failed workflow attempts were counted as passes.

## 6. Protected-action factorization evidence

A second companion module, `formal/G09M3ProtectedActionFactorizationProof.tla`, defines projected relations that contain only the 29 visible state variables. For both protected actions, TLAPS proves the exact decomposition:

- `ApplyProtectedTransition(w) = ApplyProtectedTransitionProjected(w) /\ UNCHANGED <<workerClock, requestPreLockValid>>`
- `RejectProtectedTransition(w) = RejectProtectedTransitionProjected(w) /\ UNCHANGED <<workerClock, requestPreLockValid>>`

The projected action bodies were independently compared with the source action bodies after normalizing the single Guard substitution and removing the `UNCHANGED` tuple; the remaining visible cores were text-identical, and neither projected body referenced either hidden variable. The machine proof then checks the exact action equality, rather than relying on that textual check alone.

Exact proof evidence:
- Commit `499d9efcee6fd4be73eed297d6bb07f3218001bc`; TLAPS Run `50367054270` succeeded with exact checkout identity.
- Artifact `17257962424`; ZIP SHA-256 `e1a9da9187807608552debe0cf2209292d81fb33aa465d546aaffa14d40acf68`.
- Action module SHA-256 `e9bbd370798afef56b748967e0e2597b4f5be22cb24dfc1d530446686c5084cb`.
- Four action-proof obligations closed: two SMT-proved and two trivial. The guard module in the same run retained its three-obligation result (two SMT-proved, one trivial).
- The negative control returned strict exit `10` and included `reason:false`.

The exact-count CI gate then passed on the updated head:
- Commit `7613cca98528d6cbaf5c3ee90b5af09c5e7d158e`; TLAPS Run `50367313297` succeeded with expected and actual checkout SHA equal.
- Artifact `17258341841`; ZIP SHA-256 `2c53716423510e9b305a64f568c148572778b70cb8ebe7a133de142c5631e512`.
- The gate enforced exactly 4 action obligations (2 SMT-proved, 2 trivial), exactly 3 guard obligations (2 SMT-proved, 1 trivial), and the strict negative control's exact exit `10`, one obligation, and `reason:false` witness. The artifact manifest records all counts and the three source/proof SHA-256 values.

## 7. StartRequest and SetWorkerClockSkew proofs

The next two hidden-state action families are now mechanically closed.

**StartRequest**
- Factorization: `StartRequest(w,op) = StartRequestProjected(w,op) /\ UNCHANGED workerClock /\ requestPreLockValid' = (persistenceTime + workerClock[w] < leaseExpiry)`.
- Crucial distinction: the hidden extension is state-dependent on the current `workerClock`; the visible projected relation is independent of both hidden pre-state variables. The extension is not required to be independent of hidden state.
- A separate theorem proves the hidden extension's TypeOK components, and a third theorem proves full `TypeOK` preservation for `StartRequest` across the declared `Mutation` domain.
- Exact-head Run `50369208466` on commit `0cde148d8806338dd54a49083f8ce48657d899e1`: 3/3 obligations SMT-proved.
- Module SHA-256 `8188f82d0b4523f240bff94cde75daa1a86cdffb47f705f5be2b7a52386f1de1`.

**SetWorkerClockSkew**
- Factorization: `SetWorkerClockSkew(w,skew) = SetWorkerClockSkewProjected(w,skew) /\ workerClock' = [workerClock EXCEPT ![w] = skew] /\ UNCHANGED requestPreLockValid`.
- `SetWorkerClockSkewProjected` is exactly a stuttering action over the 29 visible variables.
- A separate theorem proves full `TypeOK` preservation, including the updated workerClock function's domain/range and the unchanged Boolean requestPreLockValid.
- The same exact-head Run `50369208466`: 2/2 obligations SMT-proved.
- Module SHA-256 `d6da89b1f1582085e564b9fbd5e14b4413b063a470fefd4e7c24acc8f13f7a4e`.

Shared artifact: `17259360822`; ZIP SHA-256 `4f67d071a2f6c0749f466aec6b58daefa7c1cf13280fe08c8543e07a3d1726fc`. Its manifest verifies exact checkout identity and the guard, Apply/Reject, StartRequest and SetWorkerClockSkew module hashes. The strict negative control remains pinned to exit `10`, one obligation and `reason:false`.

## 8. All-action projection assembly evidence

The assembly module `formal/G09M3ProjectionCongruenceAssemblyProof.tla` composes the 14 source-pinned action factorizations and constructs the hidden successor witnesses explicitly:

- 12 action families use the identity hidden extension (`workerClock' = workerClock` and `requestPreLockValid' = requestPreLockValid)).
- `StartRequest` preserves `workerClock` and computes `requestPreLockValid'` from the current worker clock and lease state.
- `SetWorkerClockSkew` updates the hidden worker-clock function and preserves the Boolean request flag.

The module separately proves that these deterministic hidden witnesses are well-typed under source `TypeOK`. Its final `ProjectedStepCharacterization` theorem, under `Mutation = "none"` and `TypeOK`, establishes both:
- `Next = FactorizedNextAt(workerClock', requestPreLockValid')`;
- `ProjectedNextFromFull = ProjectedNext`.

This is a mechanically checked one-step projection/factorization result for the pinned baseline. It is not a proof that every action preserves the complete visible `TypeOK` predicate, nor does it discharge the A0-to-A2 refinement or authorize TLC VIEW.

Exact-head evidence:
- PR #106; commit `7e4a3f2b4263a350bcb26605b173eebe2cc026ff`.
- TLAPS Run `50439601575`: success; expected and actual checkout SHA matched exactly.
- Artifact `17289887192`; ZIP SHA-256 `27ce718aced8d40806d6be3aa8f21e9cc6982f166753020b1f967702e39734a0`.
- Projection assembly: exactly 50 obligations, 17 SMT-proved and 33 trivial; TLAPS reports `All 50 obligations proved`.
- The same run's positive proof inventory: Guard 3 (2 SMT, 1 trivial); Apply/Reject 4 (2 SMT, 2 trivial); StartRequest 3 (3 SMT); SetWorkerClockSkew 2 (2 SMT); remaining ten actions 10 (10 SMT); projection assembly 52 (19 SMT, 33 trivial). Total positive obligations: 74.
- Strict negative control: one deliberately false obligation, strict exit code `10`, explicit `reason:false`; it is a successful negative-control outcome, not a positive theorem.
- Source pin: A0 Git blob `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`; source file SHA-256 `590d754b68aae5584127a280cd85810e7675614457d7a7ce734abaa1b97b1535`. The workflow checks the exact A0 blob before proving.
- Module SHA-256 values: Guard `d6b762057cdb5de54e36b612c81952a75fdfbe125b5aa60da15d9da4d2a12b92`; protected actions `e9bbd370798afef56b748967e0e2597b4f5be22cb24dfc1d530446686c5084cb`; StartRequest `8188f82d0b4523f240bff94cde75daa1a86cdffb47f705f5be2b7a52386f1de1`; SetWorkerClockSkew `d6da89b1f1582085e564b9fbd5e14b4413b063a470fefd4e7c24acc8f13f7a4e`; remaining ten actions `17cc083987215c76dbb4d6a4372eb358237dad14b8446f2d0e7b404566a48b6e`; assembly `50ab4d475018f56959d9d13e5b25dae81752bc836e5250eb15a1bd09f58065ab`.
- Toolchain: TLA+ Tools v1.7.4 / TLC 2.19 JAR SHA-256 `936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88`; TLAPS 1.6.0-pre archive SHA-256 `69f4850885ec9bbdb99c2e0947d945d2defccc0a26aef2d66ee73500188a37a7`.
- Documentation Governance Run `50440238092`: success on the same exact head.

The dedicated TLAPS run is not a TLC run. The prior full-state M3 TLC run `50365684250` ended as cancelled on the older head `7810ae28eaee7eaba2f4cabc9a858af3b2c5d3ef`; there is no full-state TLC PASS on the current head. Companion proof-module changes do not trigger the expensive full-state workflow because its push path filter is restricted to the canonical model, TLC configs, runner and workflow. No canonical model or TLC configuration was changed here.

## 9. Proof scope and limitations

The accepted results establish the conditional state-level Guard equalities, exact factorization of all 14 A0 action families, well-typed deterministic hidden extensions, and the core one-step projected relation equality under Mutation=none and source TypeOK. They do not establish:
- full visible-state TypeOK preservation for ApplyProtectedTransition and RejectProtectedTransition, or a complete all-action TypeOK preservation theorem;
- a TLC protocol VIEW or a proof that permits TypeOK/A2TypeOK reduction;
- A0-to-A2 refinement;
- safety of a real TLC VIEW or completion of the full-state TLC baseline/negative-control run on the current head;
- performance improvement or production readiness.

No canonical model, baseline TLC configuration, TypeOK invariant, A2TypeOK invariant, refinement relation, or clock-skew negative control is changed.

## 10. Next proof obligations

The next proof sequence is: (1) prove Init implies the unique pinned hidden initial values and full TypeOK; (2) prove full visible TypeOK preservation for ApplyProtectedTransition and RejectProtectedTransition, then close the remaining action-family TypeOK obligations; (3) retain TypeOK/A2TypeOK and A0-to-A2 refinement as full-state checks and prove the refinement separately; (4) rerun the full-state TLC baseline and all negative controls on a current canonical-model/config head; only then evaluate whether a real protocol VIEW is justified.

## References

- https://proofs.tlapl.us/
- https://proofs.tlapl.us/doc/web/content/Documentation/Unsupported_features.html
- https://proofs.tlapl.us/doc/web/content/Download/Binaries/Linux.html
- https://github.com/tlaplus/tlapm/issues/287


## 11. Exact-head initialization proof update — 2026-12-19

The earlier Run `50439993562` did not close `InitTypeOK`: its proof obligation was not valid in the theorem context without an explicit lease-duration premise. The theorem now states `ASSUME LeaseDuration = 2`, matching the source module's declared constant constraint. On exact commit `7e4a3f2b4263a350bcb26605b173eebe2cc026ff`, TLAPS Run `50440234704` passed: all 52 projection-assembly obligations closed (19 SMT-proved, 33 trivial), including `InitHiddenProjection` and `InitTypeOK`. The complete workflow closed 74 positive obligations across Guard, Apply/Reject, StartRequest, SetWorkerClockSkew, the remaining ten actions, and projection assembly. Artifact `17289887192`, ZIP SHA-256 `27ce718aced8d40806d6be3aa8f21e9cc6982f166753020b1f967702e39734a0`. Documentation Governance Run `50440238092` passed. This closes the initialization/type-correctness entry condition for the candidate projection, but not preservation of full visible TypeOK by every next-state action, A0-to-A2 refinement, current-head full-state TLC, or authorization for protocol VIEW.
