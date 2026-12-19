---------------- MODULE G09M3LifecycleTypeOKPreservation ----------------
EXTENDS G09M3LifecycleAccountingInduction,
        G09M3ProjectionCongruenceAssemblyProof

(*
  Visible TypeOK preservation for the lifecycle-producing transitions.
  This module reuses the base PR's TypeOK decomposition and exact A0 action
  factorizations. The hidden TypeOK conjunct is handled by
  NextPreservesHiddenTypeOK in G09M3ProjectionCongruenceAssemblyProof.
*)

ClaimEventDomain ==
    (0..MaxGeneration) \X (1..MaxGeneration) \X Workers \X
    {"worker-service"} \X ({NoToken} \cup TokenValues) \X TokenValues \X
    (0..MaxTime) \X (0..(MaxTime + LeaseDuration)) \X
    (1..(MaxTime + LeaseDuration)) \X (0..1) \X WorkStates \X
    {"tenant-A"} \X {"installation-A"} \X {"claim", "reclaim"} \X (1..12)

ProtectedMutationDomain ==
    Workers \X {"worker-service"} \X (0..MaxGeneration) \X
    ({NoToken} \cup TokenValues) \X (0..MaxTime) \X
    (0..(MaxTime + LeaseDuration)) \X (0..1) \X (0..MaxGeneration) \X
    ({NoToken} \cup TokenValues) \X (0..1) \X {"ready", "claimed"} \X
    WorkStates \X {"tenant-A", "tenant-B"} \X
    {"installation-A", "installation-B"} \X (0..MaxTime) \X
    (0..MaxTime) \X ProtectedOps \X (0..MaxGeneration) \X (1..10) \X
    (1..12)


VisibleCoreTypeOK ==
    /\ workState \in WorkStates
    /\ claimGeneration \in 0..MaxGeneration
    /\ generationHighWater \in 0..MaxGeneration
    /\ claimOwner \in {NoOwner, "worker-service"}
    /\ claimToken \in ({NoToken} \cup TokenValues)
    /\ leaseExpiry \in 0..(MaxTime + LeaseDuration)
    /\ lifecycleVersion \in 0..1
    /\ persistenceTime \in 0..MaxTime

VisibleWorkerMapsTypeOK ==
    /\ workerGeneration \in [Workers -> (0..MaxGeneration)]
    /\ workerToken \in [Workers -> ({NoToken} \cup TokenValues)]
    /\ workerLifecycle \in [Workers -> (0..1)]

VisibleRequestTypeOK ==
    /\ requestState \in RequestStates
    /\ requestWorker \in (Workers \cup {NoOwner})
    /\ requestOp \in Ops
    /\ requestGeneration \in 0..MaxGeneration
    /\ requestToken \in ({NoToken} \cup TokenValues)
    /\ requestLifecycle \in 0..1
    /\ requestExpectedState \in {"ready", "claimed"}
    /\ requestTenant \in {"tenant-A", "tenant-B"}
    /\ requestInstallation \in {"installation-A", "installation-B"}
    /\ requestStartTime \in 0..MaxTime

VisibleLockTypeOK ==
    /\ lockAcquireTime \in 0..MaxTime
    /\ lockOwner \in (Workers \cup {NoOwner, "external"})
    /\ blockerAvailable \in BOOLEAN

VisibleMutationTypeOK ==
    /\ mutationCount \in 0..10
    /\ lastGuardFailed \in BOOLEAN
    /\ lastFailureMutationCount \in 0..10

VisibleEventCollectionsTypeOK ==
    /\ acceptedHistory \subseteq ProtectedMutationDomain
    /\ claimEvents \subseteq ClaimEventDomain

THEOREM VisibleTypeOKGroupDecomposition ==
    VisibleTypeOK =
      (VisibleCoreTypeOK
       /\ VisibleWorkerMapsTypeOK
       /\ VisibleRequestTypeOK
       /\ VisibleLockTypeOK
       /\ VisibleMutationTypeOK
       /\ VisibleEventCollectionsTypeOK)
BY DEF VisibleTypeOK, VisibleCoreTypeOK, VisibleWorkerMapsTypeOK,
       VisibleRequestTypeOK, VisibleLockTypeOK, VisibleMutationTypeOK,
       VisibleEventCollectionsTypeOK, ProtectedMutationDomain,
       ClaimEventDomain, NoOwner, NoToken

THEOREM TypeOKImpliesVisibleGroups ==
    TypeOK =>
      (VisibleCoreTypeOK
       /\ VisibleWorkerMapsTypeOK
       /\ VisibleRequestTypeOK
       /\ VisibleLockTypeOK
       /\ VisibleMutationTypeOK
       /\ VisibleEventCollectionsTypeOK)
BY TypeOKDecomposition, VisibleTypeOKGroupDecomposition

THEOREM ClaimEventRecordWellTyped ==
    ASSUME
        NEW CONSTANT w \in Workers,
        NEW CONSTANT kind \in {"claim", "reclaim"},
        NEW CONSTANT token \in FreshTokenValues,
        LeaseDuration = 2,
        Mutation = "none",
        TypeOK,
        LifecycleAccounting,
        mutationCount < 10,
        claimGeneration < MaxGeneration
    PROVE ClaimEventRecord(w, kind, token) \in ClaimEventDomain
BY NextEventSequenceAboveMutation
   DEF ClaimEventRecord, ClaimEventDomain, TypeOK, LifecycleAccounting,
      NextEventSequence, FreshTokenValues, UsedClaimTokens, TokenValues,
      PrincipalOf, TenantID, InstallationID, MaxGeneration, MaxTime,
      WorkStates, NoToken

THEOREM ProtectedMutationRecordWellTyped ==
    ASSUME
        NEW CONSTANT w \in Workers,
        LeaseDuration = 2,
        Mutation = "none",
        TypeOK,
        LifecycleAccounting,
        mutationCount < 10,
        requestOp \in ProtectedOps,
        claimOwner = PrincipalOf(w)
    PROVE ProtectedMutationRecord(w) \in ProtectedMutationDomain
BY NextEventSequenceAboveMutation
   DEF ProtectedMutationRecord, ProtectedMutationDomain, TypeOK,
      LifecycleAccounting, NextEventSequence, PrincipalOf, NoOwner,
      NoToken, MaxGeneration, MaxTime, WorkStates, RequestStates,
      TenantID, InstallationID, ProtectedOps


THEOREM AcquireSerializationPointPreservesVisibleTypeOK ==
    ASSUME
        NEW CONSTANT w \in Workers,
        TypeOK,
        AcquireSerializationPoint(w)
    PROVE VisibleTypeOK'
BY DEF VisibleTypeOK, TypeOK, AcquireSerializationPoint,
       RequestStates, NoOwner

THEOREM ReleaseSerializationPointPreservesVisibleTypeOK ==
    ASSUME
        NEW CONSTANT w \in Workers,
        TypeOK,
        ReleaseSerializationPoint(w)
    PROVE VisibleTypeOK'
<1>1. ReleaseSerializationPointProjected(w)
    BY ReleaseSerializationPointFactorization, ReleaseSerializationPoint(w)
<1>2. /\ VisibleCoreTypeOK
      /\ VisibleWorkerMapsTypeOK
      /\ VisibleRequestTypeOK
      /\ VisibleLockTypeOK
      /\ VisibleMutationTypeOK
      /\ VisibleEventCollectionsTypeOK
    BY TypeOKImpliesVisibleGroups, TypeOK
<1>3. VisibleCoreTypeOK'
    BY <1>1, <1>2 DEF VisibleCoreTypeOK, ReleaseSerializationPointProjected
<1>4. VisibleWorkerMapsTypeOK'
    BY <1>1, <1>2 DEF VisibleWorkerMapsTypeOK, ReleaseSerializationPointProjected
<1>5. VisibleRequestTypeOK'
    BY <1>1, <1>2 DEF VisibleRequestTypeOK, ReleaseSerializationPointProjected, RequestStates, Ops, NoOwner
<1>6. VisibleLockTypeOK'
    BY <1>1, <1>2 DEF VisibleLockTypeOK, ReleaseSerializationPointProjected, NoOwner
<1>7. VisibleMutationTypeOK'
    BY <1>1, <1>2 DEF VisibleMutationTypeOK, ReleaseSerializationPointProjected
<1>8. VisibleEventCollectionsTypeOK'
    BY <1>1, <1>2 DEF VisibleEventCollectionsTypeOK, ReleaseSerializationPointProjected, ClaimEventDomain, ProtectedMutationDomain
<1>9. VisibleTypeOK'
    BY <1>3, <1>4, <1>5, <1>6, <1>7, <1>8
       DEF VisibleTypeOKGroupDecomposition
<1> QED
    BY <1>9
THEOREM RejectClaimPreservesVisibleTypeOK ==
    ASSUME
        NEW CONSTANT w \in Workers,
        TypeOK,
        RejectClaim(w)
    PROVE VisibleTypeOK'
BY DEF VisibleTypeOK, TypeOK, RejectClaim,
       RequestStates, NoOwner, NoToken, Ops

THEOREM RejectProtectedTransitionPreservesVisibleTypeOK ==
    ASSUME
        NEW CONSTANT w \in Workers,
        Mutation = "none",
        TypeOK,
        RejectProtectedTransition(w)
    PROVE VisibleTypeOK'
BY DEF VisibleTypeOK, TypeOK, RejectProtectedTransition,
       RequestStates, NoOwner, NoToken, Ops

THEOREM AcquireSerializationBlockerPreservesVisibleTypeOK ==
    ASSUME
        TypeOK,
        AcquireSerializationBlocker
    PROVE VisibleTypeOK'
BY DEF VisibleTypeOK, TypeOK, AcquireSerializationBlocker

THEOREM ReleaseSerializationBlockerPreservesVisibleTypeOK ==
    ASSUME
        TypeOK,
        ReleaseSerializationBlocker
    PROVE VisibleTypeOK'
BY DEF VisibleTypeOK, TypeOK, ReleaseSerializationBlocker, NoOwner

THEOREM AdvancePersistenceTimePreservesVisibleTypeOK ==
    ASSUME
        TypeOK,
        AdvancePersistenceTime
    PROVE VisibleTypeOK'
BY DEF VisibleTypeOK, TypeOK, AdvancePersistenceTime, MaxTime

THEOREM AdvanceLifecycleVersionPreservesVisibleTypeOK ==
    ASSUME
        TypeOK,
        AdvanceLifecycleVersion
    PROVE VisibleTypeOK'
BY DEF VisibleTypeOK, TypeOK, AdvanceLifecycleVersion


THEOREM InitialClaimPreservesVisibleTypeOK ==
    ASSUME
        NEW CONSTANT w \in Workers,
        NEW CONSTANT token \in FreshTokenValues,
        LeaseDuration = 2,
        Mutation = "none",
        TypeOK,
        LifecycleAccounting,
        InitialClaim(w, token)
    PROVE VisibleTypeOK'
<1>1. InitialClaimProjected(w, token)
    BY InitialClaimFactorization, InitialClaim(w, token)
<1>2. ClaimEventRecord(w, "claim", token) \in ClaimEventDomain
    BY ClaimEventRecordWellTyped, <1>1,
       LeaseDuration = 2, Mutation = "none", TypeOK, LifecycleAccounting,
       w \in Workers, token \in FreshTokenValues
       DEF InitialClaimProjected, InitialClaimGuard
<1>3. /\ VisibleCoreTypeOK
      /\ VisibleWorkerMapsTypeOK
      /\ VisibleRequestTypeOK
      /\ VisibleLockTypeOK
      /\ VisibleMutationTypeOK
      /\ VisibleEventCollectionsTypeOK
    BY TypeOKImpliesVisibleGroups, TypeOK
<1>4. VisibleCoreTypeOK'
    BY <1>1, <1>3 DEF VisibleCoreTypeOK, InitialClaimProjected(w, token),
       PrincipalOf, NoOwner, NoToken, WorkStates, MaxGeneration, MaxTime
<1>5. VisibleWorkerMapsTypeOK'
    BY <1>1, <1>3 DEF VisibleWorkerMapsTypeOK, InitialClaimProjected(w, token),
       MaxGeneration, NoToken
<1>6. VisibleRequestTypeOK'
    BY <1>1, <1>3 DEF VisibleRequestTypeOK, InitialClaimProjected(w, token),
       RequestStates, Ops, NoOwner, NoToken
<1>7. VisibleLockTypeOK'
    BY <1>1, <1>3 DEF VisibleLockTypeOK, InitialClaimProjected(w, token), NoOwner
<1>8. VisibleMutationTypeOK'
    BY <1>1, <1>3 DEF VisibleMutationTypeOK, InitialClaimProjected(w, token)
<1>9. VisibleEventCollectionsTypeOK'
    BY <1>1, <1>2, <1>3 DEF VisibleEventCollectionsTypeOK,
       InitialClaimProjected(w, token), ClaimEventDomain, ProtectedMutationDomain
<1>10. VisibleTypeOK'
    BY <1>4, <1>5, <1>6, <1>7, <1>8, <1>9
       DEF VisibleTypeOKGroupDecomposition
<1> QED
    BY <1>10
THEOREM ReclaimPreservesVisibleTypeOK ==
    ASSUME
        NEW CONSTANT w \in Workers,
        NEW CONSTANT token \in FreshTokenValues,
        LeaseDuration = 2,
        Mutation = "none",
        TypeOK,
        LifecycleAccounting,
        Reclaim(w, token)
    PROVE VisibleTypeOK'
<1>1. ReclaimProjected(w, token)
    BY ReclaimFactorization, Reclaim(w, token)
<1>2. ClaimEventRecord(w, "reclaim", token) \in ClaimEventDomain
    BY ClaimEventRecordWellTyped, <1>1,
       LeaseDuration = 2, Mutation = "none", TypeOK, LifecycleAccounting,
       w \in Workers, token \in FreshTokenValues
       DEF ReclaimProjected, ReclaimGuard
<1>3. /\ VisibleCoreTypeOK
      /\ VisibleWorkerMapsTypeOK
      /\ VisibleRequestTypeOK
      /\ VisibleLockTypeOK
      /\ VisibleMutationTypeOK
      /\ VisibleEventCollectionsTypeOK
    BY TypeOKImpliesVisibleGroups, TypeOK
<1>4. VisibleCoreTypeOK'
    BY <1>1, <1>3 DEF VisibleCoreTypeOK, ReclaimProjected(w, token),
       PrincipalOf, NoOwner, NoToken, WorkStates, MaxGeneration, MaxTime
<1>5. VisibleWorkerMapsTypeOK'
    BY <1>1, <1>3 DEF VisibleWorkerMapsTypeOK, ReclaimProjected(w, token),
       MaxGeneration, NoToken
<1>6. VisibleRequestTypeOK'
    BY <1>1, <1>3 DEF VisibleRequestTypeOK, ReclaimProjected(w, token),
       RequestStates, Ops, NoOwner, NoToken
<1>7. VisibleLockTypeOK'
    BY <1>1, <1>3 DEF VisibleLockTypeOK, ReclaimProjected(w, token), NoOwner
<1>8. VisibleMutationTypeOK'
    BY <1>1, <1>3 DEF VisibleMutationTypeOK, ReclaimProjected(w, token)
<1>9. VisibleEventCollectionsTypeOK'
    BY <1>1, <1>2, <1>3 DEF VisibleEventCollectionsTypeOK,
       ReclaimProjected(w, token), ClaimEventDomain, ProtectedMutationDomain
<1>10. VisibleTypeOK'
    BY <1>4, <1>5, <1>6, <1>7, <1>8, <1>9
       DEF VisibleTypeOKGroupDecomposition
<1> QED
    BY <1>10
THEOREM CompetingReclaimPreservesVisibleTypeOK ==
    ASSUME
        NEW CONSTANT w \in Workers,
        NEW CONSTANT token \in FreshTokenValues,
        LeaseDuration = 2,
        Mutation = "none",
        TypeOK,
        LifecycleAccounting,
        CompetingReclaim(w, token)
    PROVE VisibleTypeOK'
<1>1. CompetingReclaimProjected(w, token)
    BY CompetingReclaimFactorization, CompetingReclaim(w, token)
<1>2. ClaimEventRecord(w, "reclaim", token) \in ClaimEventDomain
    BY ClaimEventRecordWellTyped, <1>1,
       LeaseDuration = 2, Mutation = "none", TypeOK, LifecycleAccounting,
       w \in Workers, token \in FreshTokenValues
       DEF CompetingReclaimProjected
<1>3. /\ VisibleCoreTypeOK
      /\ VisibleWorkerMapsTypeOK
      /\ VisibleRequestTypeOK
      /\ VisibleLockTypeOK
      /\ VisibleMutationTypeOK
      /\ VisibleEventCollectionsTypeOK
    BY TypeOKImpliesVisibleGroups, TypeOK
<1>4. VisibleCoreTypeOK'
    BY <1>1, <1>3 DEF VisibleCoreTypeOK, CompetingReclaimProjected(w, token),
       PrincipalOf, NoOwner, NoToken, WorkStates, MaxGeneration, MaxTime
<1>5. VisibleWorkerMapsTypeOK'
    BY <1>1, <1>3 DEF VisibleWorkerMapsTypeOK, CompetingReclaimProjected(w, token),
       MaxGeneration, NoToken
<1>6. VisibleRequestTypeOK'
    BY <1>1, <1>3 DEF VisibleRequestTypeOK, CompetingReclaimProjected(w, token),
       RequestStates, Ops, NoOwner, NoToken
<1>7. VisibleLockTypeOK'
    BY <1>1, <1>3 DEF VisibleLockTypeOK, CompetingReclaimProjected(w, token), NoOwner
<1>8. VisibleMutationTypeOK'
    BY <1>1, <1>3 DEF VisibleMutationTypeOK, CompetingReclaimProjected(w, token)
<1>9. VisibleEventCollectionsTypeOK'
    BY <1>1, <1>2, <1>3 DEF VisibleEventCollectionsTypeOK,
       CompetingReclaimProjected(w, token), ClaimEventDomain, ProtectedMutationDomain
<1>10. VisibleTypeOK'
    BY <1>4, <1>5, <1>6, <1>7, <1>8, <1>9
       DEF VisibleTypeOKGroupDecomposition
<1> QED
    BY <1>10
THEOREM ApplyProtectedTransitionPreservesVisibleTypeOK ==
    ASSUME
        NEW CONSTANT w \in Workers,
        LeaseDuration = 2,
        Mutation = "none",
        TypeOK,
        LifecycleAccounting,
        ApplyProtectedTransition(w)
    PROVE VisibleTypeOK'
<1>1. ApplyProtectedTransitionProjected(w)
    BY ApplyProtectedTransitionFactorization, ApplyProtectedTransition(w)
<1>2. ProtectedTransitionGuardVisible(w)
    BY <1>1 DEF ApplyProtectedTransitionProjected
<1>3. claimOwner = PrincipalOf(w)
    BY <1>2
       DEF ProtectedTransitionGuardVisible, HeartbeatGuardVisible,
           CompleteGuard, ScheduleRetryGuard, WorkerParkGuard, OwnerGuard
<1>4. ProtectedMutationRecord(w) \in ProtectedMutationDomain
    BY ProtectedMutationRecordWellTyped, <1>1, <1>3,
       LeaseDuration = 2, Mutation = "none", TypeOK, LifecycleAccounting,
       w \in Workers
       DEF ApplyProtectedTransitionProjected
<1>5. /\ VisibleCoreTypeOK
      /\ VisibleWorkerMapsTypeOK
      /\ VisibleRequestTypeOK
      /\ VisibleLockTypeOK
      /\ VisibleMutationTypeOK
      /\ VisibleEventCollectionsTypeOK
    BY TypeOKImpliesVisibleGroups, TypeOK
<1>6. VisibleCoreTypeOK'
    BY <1>1, <1>5 DEF VisibleCoreTypeOK, ApplyProtectedTransitionProjected(w),
       PrincipalOf, NoOwner, NoToken, WorkStates, MaxGeneration, MaxTime
<1>7. VisibleWorkerMapsTypeOK'
    BY <1>1, <1>5 DEF VisibleWorkerMapsTypeOK, ApplyProtectedTransitionProjected(w),
       MaxGeneration, NoToken
<1>8. VisibleRequestTypeOK'
    BY <1>1, <1>5 DEF VisibleRequestTypeOK, ApplyProtectedTransitionProjected(w),
       RequestStates, Ops, NoOwner, NoToken
<1>9. VisibleLockTypeOK'
    BY <1>1, <1>5 DEF VisibleLockTypeOK, ApplyProtectedTransitionProjected(w), NoOwner
<1>10. VisibleMutationTypeOK'
    BY <1>1, <1>5 DEF VisibleMutationTypeOK, ApplyProtectedTransitionProjected(w)
<1>11. VisibleEventCollectionsTypeOK'
    BY <1>1, <1>4, <1>5 DEF VisibleEventCollectionsTypeOK,
       ApplyProtectedTransitionProjected(w), ClaimEventDomain, ProtectedMutationDomain
<1>12. VisibleTypeOK'
    BY <1>6, <1>7, <1>8, <1>9, <1>10, <1>11
       DEF VisibleTypeOKGroupDecomposition
<1> QED
    BY <1>12
=============================================================================
