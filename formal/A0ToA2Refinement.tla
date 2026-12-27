---------------- MODULE A0ToA2Refinement ----------------
EXTENDS G09M3WorkerLeaseGeneration

A2NoClaimEvent ==
    <<0, 0, "no-worker", "worker-service", "no-token", "no-token",
      0, 0, 0, 0, "ready", TenantID, InstallationID, "claim", 0>>

A2LastClaimEvent ==
    IF claimEvents = {}
    THEN A2NoClaimEvent
    ELSE CHOOSE e \in claimEvents : e[2] = claimGeneration

A2Abstract == INSTANCE A2WorkerLeaseGeneration
    WITH
        Workers <- Workers,
        LeaseDuration <- LeaseDuration,
        Mutation <- Mutation,
        workState <- workState,
        claimGeneration <- claimGeneration,
        generationHighWater <- generationHighWater,
        claimOwner <- claimOwner,
        claimToken <- claimToken,
        leaseExpiry <- leaseExpiry,
        lifecycleVersion <- lifecycleVersion,
        persistenceTime <- persistenceTime,
        workerClock <- workerClock,
        workerGeneration <- workerGeneration,
        workerToken <- workerToken,
        workerLifecycle <- workerLifecycle,
        requestState <- requestState,
        requestWorker <- requestWorker,
        requestOp <- requestOp,
        requestGeneration <- requestGeneration,
        requestToken <- requestToken,
        requestLifecycle <- requestLifecycle,
        requestExpectedState <- requestExpectedState,
        requestTenant <- requestTenant,
        requestInstallation <- requestInstallation,
        requestStartTime <- requestStartTime,
        requestPreLockValid <- requestPreLockValid,
        lockAcquireTime <- lockAcquireTime,
        lockOwner <- lockOwner,
        blockerAvailable <- blockerAvailable,
        mutationCount <- mutationCount,
        lastGuardFailed <- lastGuardFailed,
        lastFailureMutationCount <- lastFailureMutationCount,
        acceptedHistory <- acceptedHistory,
        claimEventCount <- Cardinality(claimEvents),
        consumedClaimTokens <- {e[6] : e \in claimEvents},
        claimEventSequences <- {e[15] : e \in claimEvents},
        lastClaimEvent <- A2LastClaimEvent

A0ToA2MappingWellDefined ==
    /\ (claimEvents = {} => claimGeneration = 0)
    /\ (claimEvents # {} =>
          \E e \in claimEvents : e[2] = claimGeneration)
    /\ \A e1, e2 \in claimEvents :
          (e1[2] = claimGeneration /\ e2[2] = claimGeneration)
              => e1 = e2

A2NoClaimEventMatches ==
    A2NoClaimEvent = A2Abstract!NoClaimEvent

A2TypeOK == A2Abstract!TypeOK
A2ClaimEventSummaryCoherence == A2Abstract!ClaimEventSummaryCoherence
A2ClaimEventWellFormed == A2Abstract!ClaimEventWellFormed
A2InitialClaimOnlyFromReady == A2Abstract!InitialClaimOnlyFromReady
A2ClaimTokenNeverReused == A2Abstract!ClaimTokenNeverReused
A2ClaimEventCountMatchesGeneration == A2Abstract!ClaimEventCountMatchesGeneration
A2LifecycleEventSequenceUnique == A2Abstract!LifecycleEventSequenceUnique
A2LifecycleEventSequenceComplete == A2Abstract!LifecycleEventSequenceComplete
A2ClaimTokenIsLatest == A2Abstract!ClaimTokenIsLatest

Refinement == A2Abstract!Spec

=============================================================================
