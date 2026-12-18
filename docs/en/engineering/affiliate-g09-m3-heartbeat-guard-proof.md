# G09 M3 HeartbeatGuard specialization proof

**Document ID:** LOT-AFFILIATE-G09-M3-HEARTBEAT-GUARD-PROOF-001  
**Version:** 0.1.5  
**Status:** Two local guard specializations mechanically proved on exact PR head; action-level proof remains open

## 1. Purpose and source boundary

This companion module isolates one small proof obligation from G09 M3: under the pinned baseline constant Mutation = "none", the HeartbeatGuard operator is equal to a visible-only guard expression. It extends the exact A0 module and does not modify the canonical model.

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
- A deliberately false theorem as a negative control: CI requires the strict invocation to exit non-zero and report one failed obligation.
- The positive proof must exit zero, report exactly one generated obligation, include a proved status, and contain no failed status.

The strict flag is important. The TLAPS issue tracker documents that ordinary invocations of older and rolling builds could return exit code zero despite failed proof obligations; the rolling build's --strict mode addresses this automation hazard. The negative control checks that the gate itself behaves as intended.

The official Linux installation page describes the 1.6.0 rolling archive as relocatable and notes its bundled Z3 runtime requirements. CI uses Ubuntu 24.04 and verifies the archive digest before execution.

## 5. Exact-head proof evidence

The exact-head PR workflow passed on 2026-12-18:

- PR: #106; exact proof-run head SHA `d8eeda1da2bf2ea2cc7da0fa66347e33a991eae1`.
- Workflow Run `50364938363` (push-triggered, exact branch commit): success; job `TLAPS local proof and strict-gate negative control` completed successfully.
- Artifact `17257650681`; ZIP SHA-256 `06f2487b79c7fdb0112a93ae9c749d980222f3088ad1ad70768b1cf7ce8bdc2e`.
- Checkout identity: expected SHA equals actual SHA `d8eeda1da2bf2ea2cc7da0fa66347e33a991eae1`.
- Documentation Governance Run `50364950764`: success on the same head.
- Positive theorems: 3 generated obligations total; 2 were `proved` by SMT and 1 was `trivial`; TLAPS reports `All 3 obligations proved`.
- Strict negative control: exactly 1 generated obligation failed as expected; strict exit code `10`.
- TLAPS build `342a744`; pinned release archive SHA-256 `69f4850885ec9bbdb99c2e0947d945d2defccc0a26aef2d66ee73500188a37a7`.
- A0 source blob remains `6aef3090e7a428c4e3bffa82a8ce9ebea1639a3a`; source file SHA-256 `590d754b68aae5584127a280cd85810e7675614457d7a7ce734abaa1b97b1535`; proof module SHA-256 `38a74f731ec091b79f9115f876f065da1f6ae1de97120e177b8ad138ce39d8d9`.

The first proof attempt correctly failed because the baseline assumption was declared at module scope rather than inside the theorem's ASSUME/PROVE context. Moving the assumption into the theorem made it explicit in the proof obligation. A subsequent run exposed a missing job-level checkout-SHA environment binding; the workflow was corrected, then rerun with exact checkout identity verified. A further CI attempt initially expected two total obligations; the proof manager correctly emitted three (two SMT-proved obligations and one trivial dependency obligation). The gate was corrected to assert that exact status distribution. None of these failed workflow attempts were counted as passes.

## 6. Proof scope and limitations

The accepted result establishes the conditional state-level HeartbeatGuard equality and its propagation through ProtectedTransitionGuard. It does not establish:
- full ApplyProtectedTransition or RejectProtectedTransition factorization;
- hidden-extension totality for StartRequest;
- SetWorkerClockSkew TypeOK preservation;
- all-action projection congruence;
- A0-to-A2 refinement;
- safety of a real TLC VIEW;
- performance improvement or production readiness.

No canonical model, baseline TLC configuration, TypeOK invariant, A2TypeOK invariant, refinement relation, or clock-skew negative control is changed.

## 7. Next proof obligation

Use these guard lemmas as premises in the separate action-factorization proofs for ApplyProtectedTransition and RejectProtectedTransition. The exact-head logs and artifact for Run 50364938363 have been reviewed; both positive theorems and the strict-mode negative control behaved as required. The source and proof module hashes in the artifact match the recorded values above. The next step is to prove the visible-only specialization of ProtectedTransitionGuard and then use the source-pinned hidden read/write inventory to derive action-level factorization.

## References

- https://proofs.tlapl.us/
- https://proofs.tlapl.us/doc/web/content/Documentation/Unsupported_features.html
- https://proofs.tlapl.us/doc/web/content/Download/Binaries/Linux.html
- https://github.com/tlaplus/tlapm/issues/287
