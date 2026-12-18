# G09 M3 HeartbeatGuard specialization proof

**Document ID:** LOT-AFFILIATE-G09-M3-HEARTBEAT-GUARD-PROOF-001  
**Version:** 0.1.10  
**Status:** Guard, four action-family factorizations and three full-state TypeOK-preservation results mechanically proved; global projection congruence remains open

## 1. Purpose and source boundary

This companion module isolates two local state-level proof obligations from G09 M3: under the pinned baseline constant Mutation = "none", HeartbeatGuard and ProtectedTransitionGuard are each equal to their visible-only specializations. It extends the exact A0 module and does not modify the canonical model.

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
- Factorization: `StartRequest(w,op) = StartRequestProjected(w,op) /\\ UNCHANGED workerClock /\\ requestPreLockValid' = (persistenceTime + workerClock[w] < leaseExpiry)`.
- Crucial distinction: the hidden extension is state-dependent on the current `workerClock`; the visible projected relation is independent of both hidden pre-state variables. The extension is not required to be independent of hidden state.
- A separate theorem proves the hidden extension's TypeOK components, and a third theorem proves full `TypeOK` preservation for `StartRequest` across the declared `Mutation` domain.
- Exact-head Run `50369208466` on commit `0cde148d8806338dd54a49083f8ce48657d899e1`: 3/3 obligations SMT-proved.
- Module SHA-256 `8188f82d0b4523f240bff94cde75daa1a86cdffb47f705f5be2b7a52386f1de1`.

**SetWorkerClockSkew**
- Factorization: `SetWorkerClockSkew(w,skew) = SetWorkerClockSkewProjected(w,skew) /\\ workerClock' = [workerClock EXCEPT ![w] = skew] /\\ UNCHANGED requestPreLockValid`.
- `SetWorkerClockSkewProjected` is exactly a stuttering action over the 29 visible variables.
- A separate theorem proves full `TypeOK` preservation, including the updated workerClock function's domain/range and the unchanged Boolean requestPreLockValid.
- The same exact-head Run `50369208466`: 2/2 obligations SMT-proved.
- Module SHA-256 `d6da89b1f1582085e564b9fbd5e14b4413b063a470fefd4e7c24acc8f13f7a4e`.

Shared artifact: `17259360822`; ZIP SHA-256 `4f67d071a2f6c0749f466aec6b58daefa7c1cf13280fe08c8543e07a3d1726fc`. Its manifest verifies exact checkout identity and the guard, Apply/Reject, StartRequest and SetWorkerClockSkew module hashes. The strict negative control remains pinned to exit `10`, one obligation and `reason:false`.

## 7. Proof scope and limitations

The accepted results establish the conditional state-level HeartbeatGuard and ProtectedTransitionGuard equalities, exact visible-relation/hidden-extension factorizations for ApplyProtectedTransition, RejectProtectedTransition and StartRequest, and visible stuttering plus full TypeOK preservation for SetWorkerClockSkew. They do not establish:
- factorization of the remaining ten A0 action families;
- full TypeOK preservation for ApplyProtectedTransition and RejectProtectedTransition;
- all-action projection congruence;
- A0-to-A2 refinement;
- safety of a real TLC VIEW;
- performance improvement or production readiness.

No canonical model, baseline TLC configuration, TypeOK invariant, A2TypeOK invariant, refinement relation, or clock-skew negative control is changed.

## 8. Next proof obligations

The next work is to close the ten remaining h'=h action families with source-pinned projected relations and exact hidden-stutter factorizations. In parallel, prove full TypeOK preservation for ApplyProtectedTransition and RejectProtectedTransition; their action factorization is already established, but that is not itself a TypeOK theorem. Then assemble the per-action congruence argument with source and target TypeOK predicates, retain TypeOK/A2TypeOK and A0-to-A2 refinement as full-state checks, and only then consider a real protocol VIEW.

## References

- https://proofs.tlapl.us/
- https://proofs.tlapl.us/doc/web/content/Documentation/Unsupported_features.html
- https://proofs.tlapl.us/doc/web/content/Download/Binaries/Linux.html
- https://github.com/tlaplus/tlapm/issues/287
