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
    Workers \X {"none", "worker-service"} \X (0..MaxGeneration) \X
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
       ClaimEventDomain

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
        requestOp \in ProtectedOps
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
<1>1. VisibleTypeOK
    BY TypeOKDecomposition, TypeOK
<1>2. ReleaseSerializationPointProjected(w)
    BY ReleaseSerializationPointFactorization, ReleaseSerializationPoint(w)
<1>3. VisibleTypeOK'
    BY <1>1, <1>2
       DEF VisibleTypeOK, ReleaseSerializationPointProjected,
           RequestStates, NoOwner
<1> QED
    BY <1>3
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
<1>1. ClaimEventRecord(w, "claim", token) \in ClaimEventDomain
    BY ClaimEventRecordWellTyped,
       InitialClaim(w, token),
       LeaseDuration = 2,
       Mutation = "none",
       TypeOK,
       LifecycleAccounting,
       w \in Workers,
       token \in FreshTokenValues
<1>2. VisibleTypeOK
    BY TypeOKDecomposition, TypeOK
<1>3. VisibleTypeOK'
    BY <1>1, <1>2, InitialClaim(w, token)
       DEF VisibleTypeOK, InitialClaim, ClaimEventDomain,
           RequestStates, WorkStates, Ops, NoOwner, NoToken,
           PrincipalOf, TenantID, InstallationID, MaxGeneration, MaxTime
<1> QED
    BY <1>3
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
<1>1. ClaimEventRecord(w, "reclaim", token) \in ClaimEventDomain
    BY ClaimEventRecordWellTyped,
       Reclaim(w, token),
       LeaseDuration = 2,
       Mutation = "none",
       TypeOK,
       LifecycleAccounting,
       w \in Workers,
       token \in FreshTokenValues
<1>2. VisibleTypeOK
    BY TypeOKDecomposition, TypeOK
<1>3. VisibleTypeOK'
    BY <1>1, <1>2, Reclaim(w, token)
       DEF VisibleTypeOK, TypeOK, Reclaim, ClaimEventDomain,
           RequestStates, WorkStates, Ops, NoOwner, NoToken,
           PrincipalOf, TenantID, InstallationID, MaxGeneration, MaxTime
<1> QED
    BY <1>3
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
<1>1. ClaimEventRecord(w, "reclaim", token) \in ClaimEventDomain
    BY ClaimEventRecordWellTyped,
       CompetingReclaim(w, token),
       LeaseDuration = 2,
       Mutation = "none",
       TypeOK,
       LifecycleAccounting,
       w \in Workers,
       token \in FreshTokenValues
<1>2. VisibleTypeOK
    BY TypeOKDecomposition, TypeOK
<1>3. VisibleTypeOK'
    BY <1>1, <1>2, CompetingReclaim(w, token)
       DEF VisibleTypeOK, TypeOK, CompetingReclaim, ClaimEventDomain,
           RequestStates, WorkStates, Ops, NoOwner, NoToken,
           PrincipalOf, TenantID, InstallationID, MaxGeneration, MaxTime
<1> QED
    BY <1>3
THEOREM ApplyProtectedTransitionPreservesVisibleTypeOK ==
    ASSUME
        NEW CONSTANT w \in Workers,
        LeaseDuration = 2,
        Mutation = "none",
        TypeOK,
        LifecycleAccounting,
        ApplyProtectedTransition(w)
    PROVE VisibleTypeOK'
<1>1. ProtectedMutationRecord(w) \in ProtectedMutationDomain
    BY ProtectedMutationRecordWellTyped,
       ApplyProtectedTransition(w),
       LeaseDuration = 2,
       Mutation = "none",
       TypeOK,
       LifecycleAccounting,
       w \in Workers
<1>2. VisibleTypeOK
    BY TypeOKDecomposition, TypeOK
<1>3. VisibleTypeOK'
    BY <1>1, <1>2, ApplyProtectedTransition(w)
       DEF VisibleTypeOK, TypeOK, ApplyProtectedTransition,
           ProtectedMutationDomain, RequestStates, WorkStates, Ops,
           NoOwner, NoToken, PrincipalOf, TenantID, InstallationID,
           MaxGeneration, MaxTime, ProtectedOps
<1> QED
    BY <1>3

=============================================================================
