---------------- MODULE G09M3ProjectionView ----------------
EXTENDS A0ToA2Refinement

(*
  Safety-only state quotient diagnostic.
  This view omits exactly the two internal clock-derived variables.
  It does not replace the canonical Spec or the full-state Refinement check.
*)
ProjectionView ==
    <<workState, claimGeneration, generationHighWater, claimOwner, claimToken,
      leaseExpiry, lifecycleVersion, persistenceTime, workerGeneration,
      workerToken, workerLifecycle, requestState, requestWorker, requestOp,
      requestGeneration, requestToken, requestLifecycle, requestExpectedState,
      requestTenant, requestInstallation, requestStartTime, lockAcquireTime,
      lockOwner, blockerAvailable, mutationCount, lastGuardFailed,
      lastFailureMutationCount, acceptedHistory, claimEvents>>

ProjectionHiddenTypeOK ==
    /\ workerClock \in [Workers -> ((-1)..1)]
    /\ requestPreLockValid \in BOOLEAN

ProjectionSpec == Spec

=============================================================================
