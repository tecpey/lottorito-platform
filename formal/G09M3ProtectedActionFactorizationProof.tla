---------------- MODULE G09M3ProtectedActionFactorizationProof ----------------
EXTENDS G09M3HeartbeatGuardSpecializationProof

(*
  Action-level factorization candidate for the exact A0 source.
  The projected actions mention only the 29 visible state variables.
  The full actions are reconstructed by adjoining the two hidden stutters.
  Scope: the pinned baseline constant Mutation = "none".
*)

ApplyProtectedTransitionProjected(w) ==
    /\ w \in Workers
    /\ lockOwner = w
    /\ requestState = "locked"
    /\ requestWorker = w
    /\ requestOp \in ProtectedOps
    /\ ProtectedTransitionGuardVisible(w)
    /\ mutationCount < 10
    /\ workState' =
         IF requestOp = "complete" THEN "completed"
         ELSE IF requestOp = "retry" THEN "ready"
         ELSE IF requestOp = "park" THEN "quarantined"
         ELSE workState
    /\ claimOwner' =
         IF requestOp \in {"retry", "park", "complete"} THEN NoOwner ELSE claimOwner
    /\ claimToken' =
         IF requestOp \in {"retry", "park", "complete"} THEN NoToken ELSE claimToken
    /\ leaseExpiry' =
         IF requestOp = "heartbeat" THEN persistenceTime + LeaseDuration
         ELSE IF requestOp \in {"retry", "park", "complete"} THEN 0 ELSE leaseExpiry
    /\ claimGeneration' =
         IF Mutation = "heartbeat_generation" /\ requestOp = "heartbeat"
         THEN claimGeneration + 1 ELSE claimGeneration
    /\ generationHighWater' = generationHighWater
    /\ mutationCount' = mutationCount + 1
    /\ acceptedHistory' = acceptedHistory \cup {ProtectedMutationRecord(w)}
    /\ workerGeneration' = workerGeneration
    /\ workerToken' = workerToken
    /\ workerLifecycle' = workerLifecycle
    /\ requestState' = "idle"
    /\ requestWorker' = NoOwner
    /\ requestOp' = "none"
    /\ lockOwner' = NoOwner
    /\ lastGuardFailed' = FALSE
    /\ UNCHANGED <<lifecycleVersion, persistenceTime,
       requestGeneration, requestToken, requestLifecycle, requestExpectedState,
       requestTenant, requestInstallation, requestStartTime,
       lockAcquireTime, blockerAvailable, lastFailureMutationCount, claimEvents>>

RejectProtectedTransitionProjected(w) ==
    /\ w \in Workers
    /\ lockOwner = w
    /\ requestState = "locked"
    /\ requestWorker = w
    /\ requestOp \in ProtectedOps
    /\ ~ProtectedTransitionGuardVisible(w)
    /\ requestState' = "idle"
    /\ requestWorker' = NoOwner
    /\ requestOp' = "none"
    /\ lockOwner' = NoOwner
    /\ mutationCount' =
         IF Mutation = "guard_mutates" THEN mutationCount + 1 ELSE mutationCount
    /\ lastGuardFailed' = TRUE
    /\ lastFailureMutationCount' = mutationCount
    /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner,
       claimToken, leaseExpiry, lifecycleVersion, persistenceTime,
       workerGeneration, workerToken, workerLifecycle, requestGeneration,
       requestToken, requestLifecycle, requestExpectedState, requestTenant,
       requestInstallation, requestStartTime, lockAcquireTime,
       blockerAvailable, acceptedHistory, claimEvents>>

THEOREM ApplyProtectedTransitionFactorization ==
    ASSUME Mutation = "none"
    PROVE \A w \in Workers :
        ApplyProtectedTransition(w) =
          (ApplyProtectedTransitionProjected(w)
           /\ UNCHANGED <<workerClock, requestPreLockValid>>)
BY ProtectedTransitionGuardSpecialization
   DEF ApplyProtectedTransition, ApplyProtectedTransitionProjected

THEOREM RejectProtectedTransitionFactorization ==
    ASSUME Mutation = "none"
    PROVE \A w \in Workers :
        RejectProtectedTransition(w) =
          (RejectProtectedTransitionProjected(w)
           /\ UNCHANGED <<workerClock, requestPreLockValid>>)
BY ProtectedTransitionGuardSpecialization
   DEF RejectProtectedTransition, RejectProtectedTransitionProjected

=============================================================================
