---------------- MODULE G09M3RemainingActionFactorizationProof ----------------
EXTENDS G09M3SetWorkerClockSkewFactorizationProof

(*
  Source-derived visible projections for the ten remaining A0 action families.
  Each projected body is copied from the exact A0 source with only the two
  hidden variables removed from its UNCHANGED tuple. The factorization
  theorems reconstruct the full action by adjoining the hidden stutter.
*)

AcquireSerializationBlockerProjected ==
    /\ lockOwner = NoOwner
    /\ blockerAvailable
    /\ lockOwner' = "external"
    /\ blockerAvailable' = FALSE
     /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner, claimToken, leaseExpiry, lifecycleVersion, persistenceTime, workerGeneration, workerToken, workerLifecycle, requestState, requestWorker, requestOp, requestGeneration, requestToken, requestLifecycle, requestExpectedState, requestTenant, requestInstallation, requestStartTime, lockAcquireTime, mutationCount, lastGuardFailed, lastFailureMutationCount, acceptedHistory, claimEvents>>

ReleaseSerializationBlockerProjected ==
    /\ lockOwner = "external"
    /\ lockOwner' = NoOwner
     /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner, claimToken, leaseExpiry, lifecycleVersion, persistenceTime, workerGeneration, workerToken, workerLifecycle, requestState, requestWorker, requestOp, requestGeneration, requestToken, requestLifecycle, requestExpectedState, requestTenant, requestInstallation, requestStartTime, lockAcquireTime, blockerAvailable, mutationCount, lastGuardFailed, lastFailureMutationCount, acceptedHistory, claimEvents>>

AcquireSerializationPointProjected(w) ==
    /\ w \in Workers
    /\ lockOwner = NoOwner
    /\ requestState = "waiting"
    /\ requestWorker = w
    /\ lockOwner' = w
    /\ requestState' = "locked"
    /\ lockAcquireTime' = persistenceTime
     /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner, claimToken, leaseExpiry, lifecycleVersion, persistenceTime, workerGeneration, workerToken, workerLifecycle, requestWorker, requestOp, requestGeneration, requestToken, requestLifecycle, requestExpectedState, requestTenant, requestInstallation, requestStartTime, blockerAvailable, mutationCount, lastGuardFailed, lastFailureMutationCount, acceptedHistory, claimEvents>>

ReleaseSerializationPointProjected(w) ==
    /\ w \in Workers
    /\ lockOwner = w
    /\ requestState = "locked"
    /\ requestWorker = w
    /\ lockOwner' = NoOwner
    /\ requestState' = "idle"
    /\ requestWorker' = NoOwner
    /\ requestOp' = "none"
     /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner, claimToken, leaseExpiry, lifecycleVersion, persistenceTime, workerGeneration, workerToken, workerLifecycle, requestGeneration, requestToken, requestLifecycle, requestExpectedState, requestTenant, requestInstallation, requestStartTime, lockAcquireTime, blockerAvailable, mutationCount, lastGuardFailed, lastFailureMutationCount, acceptedHistory, claimEvents>>

CompetingReclaimProjected(w, token) ==
    /\ w \in Workers
    /\ token \in FreshTokenValues
    /\ requestState = "waiting"
    /\ requestWorker \in Workers \ {w}
    /\ lockOwner = NoOwner
    /\ workState = "claimed"
    /\ persistenceTime >= leaseExpiry
    /\ claimGeneration < MaxGeneration
    /\ mutationCount < 10
    /\ claimGeneration' = claimGeneration + 1
    /\ generationHighWater' = claimGeneration + 1
    /\ claimOwner' = PrincipalOf(w)
    /\ claimToken' = token
    /\ leaseExpiry' = persistenceTime + LeaseDuration
    /\ workState' = "claimed"
    /\ workerGeneration' = [workerGeneration EXCEPT ![w] = claimGeneration + 1]
    /\ workerToken' = [workerToken EXCEPT ![w] = token]
    /\ workerLifecycle' = [workerLifecycle EXCEPT ![w] = lifecycleVersion]
    /\ mutationCount' = mutationCount + 1
    /\ claimEvents' = claimEvents \cup {ClaimEventRecord(w, "reclaim", token)}
    /\ lastGuardFailed' = FALSE
     /\ UNCHANGED <<lifecycleVersion, persistenceTime, requestState, requestWorker, requestOp, requestGeneration, requestToken, requestLifecycle, requestExpectedState, requestTenant, requestInstallation, requestStartTime, lockAcquireTime, lockOwner, blockerAvailable, lastFailureMutationCount, acceptedHistory>>

InitialClaimProjected(w, token) ==
    /\ w \in Workers
    /\ token \in FreshTokenValues
    /\ lockOwner = w
    /\ requestState = "locked"
    /\ requestWorker = w
    /\ requestOp = "initial_claim"
    /\ InitialClaimGuard(w)
    /\ mutationCount < 10
    /\ claimGeneration' = claimGeneration + 1
    /\ generationHighWater' = claimGeneration + 1
    /\ claimOwner' = PrincipalOf(w)
    /\ claimToken' = token
    /\ leaseExpiry' = persistenceTime + LeaseDuration
    /\ workState' = "claimed"
    /\ workerGeneration' = [workerGeneration EXCEPT ![w] = claimGeneration + 1]
    /\ workerToken' = [workerToken EXCEPT ![w] = token]
    /\ workerLifecycle' = [workerLifecycle EXCEPT ![w] = lifecycleVersion]
    /\ mutationCount' = mutationCount + 1
    /\ claimEvents' = claimEvents \cup {ClaimEventRecord(w, "claim", token)}
    /\ requestState' = "idle"
    /\ requestWorker' = NoOwner
    /\ requestOp' = "none"
    /\ lockOwner' = NoOwner
    /\ lastGuardFailed' = FALSE
     /\ UNCHANGED <<lifecycleVersion, persistenceTime, requestGeneration, requestToken, requestLifecycle, requestExpectedState, requestTenant, requestInstallation, requestStartTime, lockAcquireTime, blockerAvailable, lastFailureMutationCount, acceptedHistory>>

ReclaimProjected(w, token) ==
    /\ w \in Workers
    /\ token \in FreshTokenValues
    /\ lockOwner = w
    /\ requestState = "locked"
    /\ requestWorker = w
    /\ requestOp = "reclaim"
    /\ ReclaimGuard(w)
    /\ mutationCount < 10
    /\ claimGeneration' = claimGeneration + 1
    /\ generationHighWater' = claimGeneration + 1
    /\ claimOwner' = PrincipalOf(w)
    /\ claimToken' = token
    /\ leaseExpiry' = persistenceTime + LeaseDuration
    /\ workState' = "claimed"
    /\ workerGeneration' = [workerGeneration EXCEPT ![w] = claimGeneration + 1]
    /\ workerToken' = [workerToken EXCEPT ![w] = token]
    /\ workerLifecycle' = [workerLifecycle EXCEPT ![w] = lifecycleVersion]
    /\ mutationCount' = mutationCount + 1
    /\ claimEvents' = claimEvents \cup {ClaimEventRecord(w, "reclaim", token)}
    /\ requestState' = "idle"
    /\ requestWorker' = NoOwner
    /\ requestOp' = "none"
    /\ lockOwner' = NoOwner
    /\ lastGuardFailed' = FALSE
     /\ UNCHANGED <<lifecycleVersion, persistenceTime, requestGeneration, requestToken, requestLifecycle, requestExpectedState, requestTenant, requestInstallation, requestStartTime, lockAcquireTime, blockerAvailable, lastFailureMutationCount, acceptedHistory>>

RejectClaimProjected(w) ==
    /\ w \in Workers
    /\ lockOwner = w
    /\ requestState = "locked"
    /\ requestWorker = w
    /\ requestOp \in {"initial_claim", "reclaim"}
    /\ IF requestOp = "initial_claim"
          THEN ~InitialClaimGuard(w)
          ELSE ~ReclaimGuard(w)
    /\ requestState' = "idle"
    /\ requestWorker' = NoOwner
    /\ requestOp' = "none"
    /\ lockOwner' = NoOwner
    /\ lastGuardFailed' = TRUE
    /\ lastFailureMutationCount' = mutationCount
     /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner, claimToken, leaseExpiry, lifecycleVersion, persistenceTime, workerGeneration, workerToken, workerLifecycle, requestGeneration, requestToken, requestLifecycle, requestExpectedState, requestTenant, requestInstallation, requestStartTime, lockAcquireTime, blockerAvailable, mutationCount, acceptedHistory, claimEvents>>

AdvancePersistenceTimeProjected ==
    /\ persistenceTime < MaxTime
    /\ persistenceTime' = persistenceTime + 1
     /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner, claimToken, leaseExpiry, lifecycleVersion, workerGeneration, workerToken, workerLifecycle, requestState, requestWorker, requestOp, requestGeneration, requestToken, requestLifecycle, requestExpectedState, requestTenant, requestInstallation, requestStartTime, lockAcquireTime, lockOwner, blockerAvailable, mutationCount, lastGuardFailed, lastFailureMutationCount, acceptedHistory, claimEvents>>

AdvanceLifecycleVersionProjected ==
    /\ lifecycleVersion < 1
    /\ lifecycleVersion' = lifecycleVersion + 1
     /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner, claimToken, leaseExpiry, persistenceTime, workerGeneration, workerToken, workerLifecycle, requestState, requestWorker, requestOp, requestGeneration, requestToken, requestLifecycle, requestExpectedState, requestTenant, requestInstallation, requestStartTime, lockAcquireTime, lockOwner, blockerAvailable, mutationCount, lastGuardFailed, lastFailureMutationCount, acceptedHistory, claimEvents>>

THEOREM AcquireSerializationBlockerFactorization ==
    AcquireSerializationBlocker = (AcquireSerializationBlockerProjected /\ UNCHANGED <<workerClock, requestPreLockValid>>)
BY DEF AcquireSerializationBlocker, AcquireSerializationBlockerProjected

THEOREM ReleaseSerializationBlockerFactorization ==
    ReleaseSerializationBlocker = (ReleaseSerializationBlockerProjected /\ UNCHANGED <<workerClock, requestPreLockValid>>)
BY DEF ReleaseSerializationBlocker, ReleaseSerializationBlockerProjected

THEOREM AcquireSerializationPointFactorization ==
    \A w \in Workers : AcquireSerializationPoint(w) = (AcquireSerializationPointProjected(w) /\ UNCHANGED <<workerClock, requestPreLockValid>>)
BY DEF AcquireSerializationPoint, AcquireSerializationPointProjected

THEOREM ReleaseSerializationPointFactorization ==
    \A w \in Workers : ReleaseSerializationPoint(w) = (ReleaseSerializationPointProjected(w) /\ UNCHANGED <<workerClock, requestPreLockValid>>)
BY DEF ReleaseSerializationPoint, ReleaseSerializationPointProjected

THEOREM CompetingReclaimFactorization ==
    \A w \in Workers : \A token \in FreshTokenValues : CompetingReclaim(w, token) = (CompetingReclaimProjected(w, token) /\ UNCHANGED <<workerClock, requestPreLockValid>>)
BY DEF CompetingReclaim, CompetingReclaimProjected

THEOREM InitialClaimFactorization ==
    \A w \in Workers : \A token \in FreshTokenValues : InitialClaim(w, token) = (InitialClaimProjected(w, token) /\ UNCHANGED <<workerClock, requestPreLockValid>>)
BY DEF InitialClaim, InitialClaimProjected

THEOREM ReclaimFactorization ==
    \A w \in Workers : \A token \in FreshTokenValues : Reclaim(w, token) = (ReclaimProjected(w, token) /\ UNCHANGED <<workerClock, requestPreLockValid>>)
BY DEF Reclaim, ReclaimProjected

THEOREM RejectClaimFactorization ==
    \A w \in Workers : RejectClaim(w) = (RejectClaimProjected(w) /\ UNCHANGED <<workerClock, requestPreLockValid>>)
BY DEF RejectClaim, RejectClaimProjected

THEOREM AdvancePersistenceTimeFactorization ==
    AdvancePersistenceTime = (AdvancePersistenceTimeProjected /\ UNCHANGED <<workerClock, requestPreLockValid>>)
BY DEF AdvancePersistenceTime, AdvancePersistenceTimeProjected

THEOREM AdvanceLifecycleVersionFactorization ==
    AdvanceLifecycleVersion = (AdvanceLifecycleVersionProjected /\ UNCHANGED <<workerClock, requestPreLockValid>>)
BY DEF AdvanceLifecycleVersion, AdvanceLifecycleVersionProjected

=============================================================================
