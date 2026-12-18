# G09 M3 HeartbeatGuard specialization proof

**Document ID:** LOT-AFFILIATE-G09-M3-HEARTBEAT-GUARD-PROOF-001  
**Version:** 0.1.8  
**Status:** Two local guard specializations and two protected-action factorizations mechanically proved; global projection congruence remains open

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

- `ApplyProtectedTransition(w) = ApplyProtectedTransitionProjected(w) /\\ UNCHANGED <<workerClock, requestPreLockValid>>`
- `RejectProtectedTransition(w) = RejectProtectedTransitionProjected(w) /\\ UNCHANGED <<workerClock, requestPreLockValid>>`

The projected action bodies were independently compared with the source action bodies after normalizing the single Guard substitution and removing the `UNCHANGED` tuple; the remaining visible cores were text-identical, and neither projected body referenced either hidden variable. The machine proof then checks the exact action equality, rather than relying on that textual check alone.

Exact proof evidence:
- Commit `499d9efcee6fd4be73eed297d6bb07f3218001bc`; TLAPS Run `50367054270` succeeded with exact checkout identity.
- Artifact `17257962424`; ZIP SHA-256 `e1a9da9187807608552debe0cf2209292d81fb33aa465d546aaffa14d40acf68`.
- Action module SHA-256 `e9bbd370798afef56b748967e0e2597b4f5be22cb24dfc1d530446686c5084cb`.
- Four action-proof obligations closed: two SMT-proved and two trivial. The guard module in the same run retained its three-obligation result (two SMT-proved, one trivial).
- The negative control returned strict exit `10` and included `reason:false`.

The current CI gate has since been tightened to require the exact action-proof distribution (4 total: 2 proved, 2 trivial), as well as the exact strict negative-control exit and false witness. That exact-count gate is being rerun on the latest head; the earlier successful run is evidence for the proof result, not for the later count-pinning edit.

## 7. Proof scope and limitations

The accepted results establish the conditional state-level HeartbeatGuard and ProtectedTransitionGuard equalities, plus exact visible-relation/hidden-stutter factorizations for ApplyProtectedTransition and RejectProtectedTransition under Mutation=none. They do not establish:
- StartRequest hidden-extension totality and projected relation;
- SetWorkerClockSkew projected stuttering and TypeOK preservation;
- factorization of the remaining ten A0 action families;
- SetWorkerClockSkew TypeOK preservation;
- all-action projection congruence;
- A0-to-A2 refinement;
- safety of a real TLC VIEW;
- performance improvement or production readiness.

No canonical model, baseline TLC configuration, TypeOK invariant, A2TypeOK invariant, refinement relation, or clock-skew negative control is changed.

## 8. Next proof obligations

The next highest-risk action is `StartRequest`: its source dependency inventory identifies a hidden `workerClock` read and a hidden `requestPreLockValid'` write. Under the pinned `Mutation=none` baseline, prove that the hidden update is independent of the prior hidden state, construct an explicit well-typed hidden successor, and prove the projected action relation is independent of both hidden pre-state values. Then prove `SetWorkerClockSkew` projects to visible stuttering and preserves the full-state TypeOK domain. Only after these are discharged should the ten remaining h'=h action families be closed and the all-action congruence argument assembled. Keep TypeOK/A2TypeOK and A0-to-A2 refinement checks full-state.

## References

- https://proofs.tlapl.us/
- https://proofs.tlapl.us/doc/web/content/Documentation/Unsupported_features.html
- https://proofs.tlapl.us/doc/web/content/Download/Binaries/Linux.html
- https://github.com/tlaplus/tlapm/issues/287
