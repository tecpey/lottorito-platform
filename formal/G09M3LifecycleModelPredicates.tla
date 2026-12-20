---------------- MODULE G09M3LifecycleModelPredicates ----------------
EXTENDS G09M3WorkerLeaseGeneration

(* Shared, TLC-safe state predicates. No TLAPS or proof-only operators. *)

VisibleVars ==
    <<workState, claimGeneration, generationHighWater, claimOwner, claimToken,
      leaseExpiry, lifecycleVersion, persistenceTime, workerGeneration,
      workerToken, workerLifecycle, requestState, requestWorker, requestOp,
      requestGeneration, requestToken, requestLifecycle, requestExpectedState,
      requestTenant, requestInstallation, requestStartTime, lockAcquireTime,
      lockOwner, blockerAvailable, mutationCount, lastGuardFailed,
      lastFailureMutationCount, acceptedHistory, claimEvents>>

VisibleTypeOK ==
    /\ workState \in WorkStates
    /\ claimGeneration \in (0..MaxGeneration)
    /\ generationHighWater \in (0..MaxGeneration)
    /\ claimOwner \in {NoOwner, "worker-service"}
    /\ claimToken \in ({NoToken} \cup TokenValues)
    /\ leaseExpiry \in (0..(MaxTime + LeaseDuration))
    /\ lifecycleVersion \in (0..1)
    /\ persistenceTime \in (0..MaxTime)
    /\ workerGeneration \in [Workers -> (0..MaxGeneration)]
    /\ workerToken \in [Workers -> ({NoToken} \cup TokenValues)]
    /\ workerLifecycle \in [Workers -> (0..1)]
    /\ requestState \in RequestStates
    /\ requestWorker \in (Workers \cup {NoOwner})
    /\ requestOp \in Ops
    /\ requestGeneration \in (0..MaxGeneration)
    /\ requestToken \in ({NoToken} \cup TokenValues)
    /\ requestLifecycle \in (0..1)
    /\ requestExpectedState \in {"ready", "claimed"}
    /\ requestTenant \in {"tenant-A", "tenant-B"}
    /\ requestInstallation \in {"installation-A", "installation-B"}
    /\ requestStartTime \in (0..MaxTime)
    /\ lockAcquireTime \in (0..MaxTime)
    /\ lockOwner \in (Workers \cup {NoOwner, "external"})
    /\ blockerAvailable \in BOOLEAN
    /\ mutationCount \in (0..10)
    /\ lastGuardFailed \in BOOLEAN
    /\ lastFailureMutationCount \in (0..10)
    /\ acceptedHistory \subseteq
       (Workers \X {"worker-service"} \X (0..MaxGeneration) \X
        ({NoToken} \cup TokenValues) \X (0..MaxTime) \X (0..(MaxTime + LeaseDuration)) \X
        (0..1) \X (0..MaxGeneration) \X ({NoToken} \cup TokenValues) \X
        (0..1) \X WorkStates \X WorkStates \X {"tenant-A", "tenant-B"} \X
        {"installation-A", "installation-B"} \X (0..MaxTime) \X
        (0..MaxTime) \X ProtectedOps \X (0..MaxGeneration) \X (1..10) \X (1..12))
    /\ claimEvents \subseteq
       ((0..MaxGeneration) \X (1..MaxGeneration) \X Workers \X
        {"worker-service"} \X ({NoToken} \cup TokenValues) \X TokenValues \X
        (0..MaxTime) \X (0..(MaxTime + LeaseDuration)) \X
        (1..(MaxTime + LeaseDuration)) \X (0..1) \X WorkStates \X
        {"tenant-A"} \X {"installation-A"} \X {"claim", "reclaim"} \X (1..12))

HiddenTypeOK ==
    /\ workerClock \in [Workers -> ((-1)..1)]
    /\ requestPreLockValid \in BOOLEAN

LifecycleAccounting ==
    mutationCount =
      Cardinality(acceptedHistory) + Cardinality(claimEvents)

LifecycleEventSequenceBound ==
    /\ \A e \in claimEvents : e[15] <= mutationCount
    /\ \A e \in acceptedHistory : e[20] <= mutationCount

LifecycleEventSequenceTyped ==
    /\ \A e \in claimEvents : e[15] \in Int
    /\ \A e \in acceptedHistory : e[20] \in Int

VisibleLifecycleInvariant ==
    /\ VisibleTypeOK
    /\ LifecycleAccounting
    /\ LifecycleEventSequenceBound
    /\ LifecycleEventSequenceTyped

=============================================================================
