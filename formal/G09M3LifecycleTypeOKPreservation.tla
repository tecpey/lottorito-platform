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
    ({NoToken} \cup TokenValues) \X (0..1) \X WorkStates \X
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

THEOREM VisibleTypeOKImpliesGroups ==
    ASSUME VisibleTypeOK
    PROVE
      /\ VisibleCoreTypeOK
      /\ VisibleWorkerMapsTypeOK
      /\ VisibleRequestTypeOK
      /\ VisibleLockTypeOK
      /\ VisibleMutationTypeOK
      /\ VisibleEventCollectionsTypeOK
<1>1. workState \in WorkStates
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>2. claimGeneration \in 0..MaxGeneration
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>3. generationHighWater \in 0..MaxGeneration
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>4. claimOwner \in {NoOwner, "worker-service"}
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>5. claimToken \in ({NoToken} \cup TokenValues)
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>6. leaseExpiry \in 0..(MaxTime + LeaseDuration)
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>7. lifecycleVersion \in 0..1
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>8. persistenceTime \in 0..MaxTime
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>9. workerGeneration \in [Workers -> (0..MaxGeneration)]
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>10. workerToken \in [Workers -> ({NoToken} \cup TokenValues)]
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>11. workerLifecycle \in [Workers -> (0..1)]
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>12. requestState \in RequestStates
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>13. requestWorker \in (Workers \cup {NoOwner})
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>14. requestOp \in Ops
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>15. requestGeneration \in 0..MaxGeneration
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>16. requestToken \in ({NoToken} \cup TokenValues)
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>17. requestLifecycle \in 0..1
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>18. requestExpectedState \in { "ready", "claimed" }
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>19. requestTenant \in { "tenant-A", "tenant-B" }
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>20. requestInstallation \in { "installation-A", "installation-B" }
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>21. requestStartTime \in 0..MaxTime
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>22. lockAcquireTime \in 0..MaxTime
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>23. lockOwner \in (Workers \cup {NoOwner, "external"})
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>24. blockerAvailable \in BOOLEAN
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>25. mutationCount \in 0..10
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>26. lastGuardFailed \in BOOLEAN
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>27. lastFailureMutationCount \in 0..10
    BY DEF VisibleTypeOK, NoOwner, NoToken
<1>28. acceptedHistory \subseteq ProtectedMutationDomain
    BY DEF VisibleTypeOK, ProtectedMutationDomain, NoOwner, NoToken
<1>29. claimEvents \subseteq ClaimEventDomain
    BY DEF VisibleTypeOK, ClaimEventDomain, NoOwner, NoToken
<1>30. /\ VisibleCoreTypeOK
      /\ VisibleWorkerMapsTypeOK
      /\ VisibleRequestTypeOK
      /\ VisibleLockTypeOK
      /\ VisibleMutationTypeOK
      /\ VisibleEventCollectionsTypeOK
    BY <1>1, <1>2, <1>3, <1>4, <1>5, <1>6, <1>7, <1>8, <1>9, <1>10, <1>11, <1>12, <1>13, <1>14, <1>15, <1>16, <1>17, <1>18, <1>19, <1>20, <1>21, <1>22, <1>23, <1>24, <1>25, <1>26, <1>27, <1>28, <1>29
       DEF VisibleCoreTypeOK, VisibleWorkerMapsTypeOK, VisibleRequestTypeOK,
           VisibleLockTypeOK, VisibleMutationTypeOK, VisibleEventCollectionsTypeOK
<1> QED
    BY <1>30
THEOREM TypeOKImpliesVisibleGroups ==
    ASSUME TypeOK
    PROVE
      /\ VisibleCoreTypeOK
      /\ VisibleWorkerMapsTypeOK
      /\ VisibleRequestTypeOK
      /\ VisibleLockTypeOK
      /\ VisibleMutationTypeOK
      /\ VisibleEventCollectionsTypeOK
<1>1. VisibleTypeOK
    BY TypeOKDecomposition, TypeOK
<1>2. /\ VisibleCoreTypeOK
      /\ VisibleWorkerMapsTypeOK
      /\ VisibleRequestTypeOK
      /\ VisibleLockTypeOK
      /\ VisibleMutationTypeOK
      /\ VisibleEventCollectionsTypeOK
    BY VisibleTypeOKImpliesGroups, <1>1
<1> QED
    BY <1>2
THEOREM VisibleGroupsPrimeImpliesTypeOKPrime ==
    ASSUME
        VisibleCoreTypeOK',
        VisibleWorkerMapsTypeOK',
        VisibleRequestTypeOK',
        VisibleLockTypeOK',
        VisibleMutationTypeOK',
        VisibleEventCollectionsTypeOK'
    PROVE VisibleTypeOK'
<1>1. workState' \in WorkStates
    BY VisibleCoreTypeOK' DEF VisibleCoreTypeOK
<1>2. claimGeneration' \in 0..MaxGeneration
    BY VisibleCoreTypeOK' DEF VisibleCoreTypeOK
<1>3. generationHighWater' \in 0..MaxGeneration
    BY VisibleCoreTypeOK' DEF VisibleCoreTypeOK
<1>4. claimOwner' \in {NoOwner, "worker-service"}
    BY VisibleCoreTypeOK' DEF VisibleCoreTypeOK
<1>5. claimToken' \in ({NoToken} \cup TokenValues)
    BY VisibleCoreTypeOK' DEF VisibleCoreTypeOK
<1>6. leaseExpiry' \in 0..(MaxTime + LeaseDuration)
    BY VisibleCoreTypeOK' DEF VisibleCoreTypeOK
<1>7. lifecycleVersion' \in 0..1
    BY VisibleCoreTypeOK' DEF VisibleCoreTypeOK
<1>8. persistenceTime' \in 0..MaxTime
    BY VisibleCoreTypeOK' DEF VisibleCoreTypeOK
<1>9. workerGeneration' \in [Workers -> (0..MaxGeneration)]
    BY VisibleWorkerMapsTypeOK' DEF VisibleWorkerMapsTypeOK
<1>10. workerToken' \in [Workers -> ({NoToken} \cup TokenValues)]
    BY VisibleWorkerMapsTypeOK' DEF VisibleWorkerMapsTypeOK
<1>11. workerLifecycle' \in [Workers -> (0..1)]
    BY VisibleWorkerMapsTypeOK' DEF VisibleWorkerMapsTypeOK
<1>12. requestState' \in RequestStates
    BY VisibleRequestTypeOK' DEF VisibleRequestTypeOK
<1>13. requestWorker' \in (Workers \cup {NoOwner})
    BY VisibleRequestTypeOK' DEF VisibleRequestTypeOK
<1>14. requestOp' \in Ops
    BY VisibleRequestTypeOK' DEF VisibleRequestTypeOK
<1>15. requestGeneration' \in 0..MaxGeneration
    BY VisibleRequestTypeOK' DEF VisibleRequestTypeOK
<1>16. requestToken' \in ({NoToken} \cup TokenValues)
    BY VisibleRequestTypeOK' DEF VisibleRequestTypeOK
<1>17. requestLifecycle' \in 0..1
    BY VisibleRequestTypeOK' DEF VisibleRequestTypeOK
<1>18. requestExpectedState' \in { "ready", "claimed" }
    BY VisibleRequestTypeOK' DEF VisibleRequestTypeOK
<1>19. requestTenant' \in { "tenant-A", "tenant-B" }
    BY VisibleRequestTypeOK' DEF VisibleRequestTypeOK
<1>20. requestInstallation' \in { "installation-A", "installation-B" }
    BY VisibleRequestTypeOK' DEF VisibleRequestTypeOK
<1>21. requestStartTime' \in 0..MaxTime
    BY VisibleRequestTypeOK' DEF VisibleRequestTypeOK
<1>22. lockAcquireTime' \in 0..MaxTime
    BY VisibleLockTypeOK' DEF VisibleLockTypeOK
<1>23. lockOwner' \in (Workers \cup {NoOwner, "external"})
    BY VisibleLockTypeOK' DEF VisibleLockTypeOK
<1>24. blockerAvailable' \in BOOLEAN
    BY VisibleLockTypeOK' DEF VisibleLockTypeOK
<1>25. mutationCount' \in 0..10
    BY VisibleMutationTypeOK' DEF VisibleMutationTypeOK
<1>26. lastGuardFailed' \in BOOLEAN
    BY VisibleMutationTypeOK' DEF VisibleMutationTypeOK
<1>27. lastFailureMutationCount' \in 0..10
    BY VisibleMutationTypeOK' DEF VisibleMutationTypeOK
<1>28. acceptedHistory' \subseteq ProtectedMutationDomain
    BY VisibleEventCollectionsTypeOK' DEF VisibleEventCollectionsTypeOK, ProtectedMutationDomain
<1>29. claimEvents' \subseteq ClaimEventDomain
    BY VisibleEventCollectionsTypeOK' DEF VisibleEventCollectionsTypeOK, ClaimEventDomain
<1>30. VisibleTypeOK'
    BY <1>1, <1>2, <1>3, <1>4, <1>5, <1>6, <1>7, <1>8, <1>9, <1>10, <1>11, <1>12, <1>13, <1>14, <1>15, <1>16, <1>17, <1>18, <1>19, <1>20, <1>21, <1>22, <1>23, <1>24, <1>25, <1>26, <1>27, <1>28, <1>29
       DEF VisibleTypeOK, NoOwner, NoToken, ClaimEventDomain, ProtectedMutationDomain
<1> QED
    BY <1>30

THEOREM FunctionOverridePreservesRange ==
    ASSUME
        NEW CONSTANT D,
        NEW CONSTANT R,
        NEW CONSTANT f \in [D -> R],
        NEW CONSTANT x \in D,
        NEW CONSTANT y \in R
    PROVE [f EXCEPT ![x] = y] \in [D -> R]
OBVIOUS

THEOREM SuccessorWithinGenerationBound ==
    ASSUME
        NEW CONSTANT n \in 0..MaxGeneration,
        n < MaxGeneration
    PROVE n + 1 \in 0..MaxGeneration
OBVIOUS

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
    BY VisibleGroupsPrimeImpliesTypeOKPrime,
       <1>3, <1>4, <1>5, <1>6, <1>7, <1>8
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
<2>1. workState' \in WorkStates
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, InitialClaimProjected, WorkStates
<2>2. claimGeneration' \in 0..MaxGeneration
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, InitialClaimProjected, InitialClaimGuard, MaxGeneration
<2>3. generationHighWater' \in 0..MaxGeneration
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, InitialClaimProjected, InitialClaimGuard, MaxGeneration
<2>4. claimOwner' \in {NoOwner, "worker-service"}
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, InitialClaimProjected, PrincipalOf, NoOwner
<2>5. claimToken' \in ({NoToken} \cup TokenValues)
       BY <1>1, <1>3, token \in FreshTokenValues DEF VisibleCoreTypeOK, InitialClaimProjected, FreshTokenValues, UsedClaimTokens, NoToken
<2>6. leaseExpiry' \in 0..(MaxTime + LeaseDuration)
       BY <1>1, <1>3, LeaseDuration = 2 DEF VisibleCoreTypeOK, InitialClaimProjected, MaxTime
<2>7. lifecycleVersion' \in 0..1
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, InitialClaimProjected
<2>8. persistenceTime' \in 0..MaxTime
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, InitialClaimProjected, MaxTime
    <2> QED
        BY <2>1, <2>2, <2>3, <2>4, <2>5, <2>6, <2>7, <2>8
<1>5. VisibleWorkerMapsTypeOK'
<2>1. claimGeneration + 1 \in 0..MaxGeneration
        BY SuccessorWithinGenerationBound, <1>1, <1>3
           DEF VisibleCoreTypeOK, InitialClaimProjected, InitialClaimGuard, MaxGeneration
<2>2. workerGeneration' \in [Workers -> (0..MaxGeneration)]
        BY FunctionOverridePreservesRange, <1>1, <1>3, <2>1
           DEF VisibleWorkerMapsTypeOK, InitialClaimProjected
<2>3. workerToken' \in [Workers -> ({NoToken} \cup TokenValues)]
       BY <1>1, <1>3, token \in FreshTokenValues DEF VisibleWorkerMapsTypeOK, InitialClaimProjected, FreshTokenValues, UsedClaimTokens, NoToken
<2>4. workerLifecycle' \in [Workers -> (0..1)]
        BY FunctionOverridePreservesRange, <1>1, <1>3
           DEF VisibleWorkerMapsTypeOK, InitialClaimProjected, VisibleCoreTypeOK
     <2> QED
        BY <2>1, <2>2, <2>3
<1>6. VisibleRequestTypeOK'
    BY <1>1, <1>3 DEF VisibleRequestTypeOK, InitialClaimProjected, RequestStates, Ops, NoOwner, NoToken
<1>7. VisibleLockTypeOK'
    BY <1>1, <1>3 DEF VisibleLockTypeOK, InitialClaimProjected, NoOwner
<1>8. VisibleMutationTypeOK'
    BY <1>1, <1>3 DEF VisibleMutationTypeOK, InitialClaimProjected
<1>9. VisibleEventCollectionsTypeOK'
    BY <1>1, <1>2, <1>3 DEF VisibleEventCollectionsTypeOK,
       InitialClaimProjected, ClaimEventDomain, ProtectedMutationDomain
<1>10. VisibleTypeOK'
    BY VisibleGroupsPrimeImpliesTypeOKPrime,
       <1>4, <1>5, <1>6, <1>7, <1>8, <1>9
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
<2>1. workState' \in WorkStates
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, ReclaimProjected, WorkStates
<2>2. claimGeneration' \in 0..MaxGeneration
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, ReclaimProjected, ReclaimGuard, MaxGeneration
<2>3. generationHighWater' \in 0..MaxGeneration
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, ReclaimProjected, ReclaimGuard, MaxGeneration
<2>4. claimOwner' \in {NoOwner, "worker-service"}
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, ReclaimProjected, PrincipalOf, NoOwner
<2>5. claimToken' \in ({NoToken} \cup TokenValues)
       BY <1>1, <1>3, token \in FreshTokenValues DEF VisibleCoreTypeOK, ReclaimProjected, FreshTokenValues, UsedClaimTokens, NoToken
<2>6. leaseExpiry' \in 0..(MaxTime + LeaseDuration)
       BY <1>1, <1>3, LeaseDuration = 2 DEF VisibleCoreTypeOK, ReclaimProjected, MaxTime
<2>7. lifecycleVersion' \in 0..1
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, ReclaimProjected
<2>8. persistenceTime' \in 0..MaxTime
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, ReclaimProjected, MaxTime
    <2> QED
        BY <2>1, <2>2, <2>3, <2>4, <2>5, <2>6, <2>7, <2>8
<1>5. VisibleWorkerMapsTypeOK'
<2>1. claimGeneration + 1 \in 0..MaxGeneration
        BY SuccessorWithinGenerationBound, <1>1, <1>3
           DEF VisibleCoreTypeOK, ReclaimProjected, ReclaimGuard, MaxGeneration
<2>2. workerGeneration' \in [Workers -> (0..MaxGeneration)]
        BY FunctionOverridePreservesRange, <1>1, <1>3, <2>1
           DEF VisibleWorkerMapsTypeOK, ReclaimProjected
<2>2. workerToken' \in [Workers -> ({NoToken} \cup TokenValues)]
       BY <1>1, <1>3, token \in FreshTokenValues DEF VisibleWorkerMapsTypeOK, ReclaimProjected, FreshTokenValues, UsedClaimTokens, NoToken
<2>3. workerLifecycle' \in [Workers -> (0..1)]
        BY FunctionOverridePreservesRange, <1>1, <1>3
           DEF VisibleWorkerMapsTypeOK, ReclaimProjected, VisibleCoreTypeOK
    <2> QED
        BY <2>1, <2>2, <2>3
<1>6. VisibleRequestTypeOK'
    BY <1>1, <1>3 DEF VisibleRequestTypeOK, ReclaimProjected, RequestStates, Ops, NoOwner, NoToken
<1>7. VisibleLockTypeOK'
    BY <1>1, <1>3 DEF VisibleLockTypeOK, ReclaimProjected, NoOwner
<1>8. VisibleMutationTypeOK'
    BY <1>1, <1>3 DEF VisibleMutationTypeOK, ReclaimProjected
<1>9. VisibleEventCollectionsTypeOK'
    BY <1>1, <1>2, <1>3 DEF VisibleEventCollectionsTypeOK,
       ReclaimProjected, ClaimEventDomain, ProtectedMutationDomain
<1>10. VisibleTypeOK'
    BY VisibleGroupsPrimeImpliesTypeOKPrime,
       <1>4, <1>5, <1>6, <1>7, <1>8, <1>9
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
       DEF CompetingReclaimProjected, CompetingReclaimProjected
<1>3. /\ VisibleCoreTypeOK
      /\ VisibleWorkerMapsTypeOK
      /\ VisibleRequestTypeOK
      /\ VisibleLockTypeOK
      /\ VisibleMutationTypeOK
      /\ VisibleEventCollectionsTypeOK
    BY TypeOKImpliesVisibleGroups, TypeOK
<1>4. VisibleCoreTypeOK'
<2>1. workState' \in WorkStates
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, CompetingReclaimProjected, WorkStates
<2>2. claimGeneration' \in 0..MaxGeneration
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, CompetingReclaimProjected, CompetingReclaimProjected, MaxGeneration
<2>3. generationHighWater' \in 0..MaxGeneration
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, CompetingReclaimProjected, CompetingReclaimProjected, MaxGeneration
<2>4. claimOwner' \in {NoOwner, "worker-service"}
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, CompetingReclaimProjected, PrincipalOf, NoOwner
<2>5. claimToken' \in ({NoToken} \cup TokenValues)
       BY <1>1, <1>3, token \in FreshTokenValues DEF VisibleCoreTypeOK, CompetingReclaimProjected, FreshTokenValues, UsedClaimTokens, NoToken
<2>6. leaseExpiry' \in 0..(MaxTime + LeaseDuration)
       BY <1>1, <1>3, LeaseDuration = 2 DEF VisibleCoreTypeOK, CompetingReclaimProjected, MaxTime
<2>7. lifecycleVersion' \in 0..1
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, CompetingReclaimProjected
<2>8. persistenceTime' \in 0..MaxTime
       BY <1>1, <1>3 DEF VisibleCoreTypeOK, CompetingReclaimProjected, MaxTime
    <2> QED
        BY <2>1, <2>2, <2>3, <2>4, <2>5, <2>6, <2>7, <2>8
<1>5. VisibleWorkerMapsTypeOK'
<2>1. claimGeneration + 1 \in 0..MaxGeneration
        BY SuccessorWithinGenerationBound, <1>1, <1>3
           DEF VisibleCoreTypeOK, CompetingReclaimProjected, CompetingReclaimGuard, MaxGeneration
<2>2. workerGeneration' \in [Workers -> (0..MaxGeneration)]
        BY FunctionOverridePreservesRange, <1>1, <1>3, <2>1
           DEF VisibleWorkerMapsTypeOK, CompetingReclaimProjected
<2>2. workerToken' \in [Workers -> ({NoToken} \cup TokenValues)]
       BY <1>1, <1>3, token \in FreshTokenValues DEF VisibleWorkerMapsTypeOK, CompetingReclaimProjected, FreshTokenValues, UsedClaimTokens, NoToken
<2>3. workerLifecycle' \in [Workers -> (0..1)]
        BY FunctionOverridePreservesRange, <1>1, <1>3
           DEF VisibleWorkerMapsTypeOK, CompetingReclaimProjected, VisibleCoreTypeOK
    <2> QED
        BY <2>1, <2>2, <2>3
<1>6. VisibleRequestTypeOK'
    BY <1>1, <1>3 DEF VisibleRequestTypeOK, CompetingReclaimProjected, RequestStates, Ops, NoOwner, NoToken
<1>7. VisibleLockTypeOK'
    BY <1>1, <1>3 DEF VisibleLockTypeOK, CompetingReclaimProjected, NoOwner
<1>8. VisibleMutationTypeOK'
    BY <1>1, <1>3 DEF VisibleMutationTypeOK, CompetingReclaimProjected
<1>9. VisibleEventCollectionsTypeOK'
    BY <1>1, <1>2, <1>3 DEF VisibleEventCollectionsTypeOK,
       CompetingReclaimProjected, ClaimEventDomain, ProtectedMutationDomain
<1>10. VisibleTypeOK'
    BY VisibleGroupsPrimeImpliesTypeOKPrime,
       <1>4, <1>5, <1>6, <1>7, <1>8, <1>9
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
    BY <1>2 DEF ProtectedTransitionGuardVisible, HeartbeatGuardVisible,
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
    <2>1. workState' \in WorkStates
        BY <1>1, <1>5 DEF VisibleCoreTypeOK, ApplyProtectedTransitionProjected, WorkStates
    <2>2. claimGeneration' \in 0..MaxGeneration
        BY <1>1, <1>5, Mutation = "none" DEF VisibleCoreTypeOK, ApplyProtectedTransitionProjected, MaxGeneration
    <2>3. generationHighWater' \in 0..MaxGeneration
        BY <1>1, <1>5 DEF VisibleCoreTypeOK, ApplyProtectedTransitionProjected, MaxGeneration
    <2>4. claimOwner' \in {NoOwner, "worker-service"}
        BY <1>1, <1>5 DEF VisibleCoreTypeOK, ApplyProtectedTransitionProjected, NoOwner
    <2>5. claimToken' \in ({NoToken} \cup TokenValues)
        BY <1>1, <1>5 DEF VisibleCoreTypeOK, ApplyProtectedTransitionProjected, NoToken
    <2>6. leaseExpiry' \in 0..(MaxTime + LeaseDuration)
        BY <1>1, <1>5, LeaseDuration = 2 DEF VisibleCoreTypeOK, ApplyProtectedTransitionProjected, MaxTime
    <2>7. lifecycleVersion' \in 0..1
        BY <1>1, <1>5 DEF VisibleCoreTypeOK, ApplyProtectedTransitionProjected
    <2>8. persistenceTime' \in 0..MaxTime
        BY <1>1, <1>5 DEF VisibleCoreTypeOK, ApplyProtectedTransitionProjected, MaxTime
    <2> QED
        BY <2>1, <2>2, <2>3, <2>4, <2>5, <2>6, <2>7, <2>8
<1>7. VisibleWorkerMapsTypeOK'
    <2>1. workerGeneration' \in [Workers -> (0..MaxGeneration)]
        BY <1>1, <1>5 DEF VisibleWorkerMapsTypeOK, ApplyProtectedTransitionProjected, MaxGeneration
    <2>2. workerToken' \in [Workers -> ({NoToken} \cup TokenValues)]
        BY <1>1, <1>5 DEF VisibleWorkerMapsTypeOK, ApplyProtectedTransitionProjected, NoToken
    <2>3. workerLifecycle' \in [Workers -> (0..1)]
        BY <1>1, <1>5 DEF VisibleWorkerMapsTypeOK, ApplyProtectedTransitionProjected
    <2> QED
        BY <2>1, <2>2, <2>3
<1>8. VisibleRequestTypeOK'
    BY <1>1, <1>5 DEF VisibleRequestTypeOK, ApplyProtectedTransitionProjected, RequestStates, Ops, NoOwner, NoToken
<1>9. VisibleLockTypeOK'
    BY <1>1, <1>5 DEF VisibleLockTypeOK, ApplyProtectedTransitionProjected, NoOwner
<1>10. VisibleMutationTypeOK'
    BY <1>1, <1>5 DEF VisibleMutationTypeOK, ApplyProtectedTransitionProjected
<1>11. VisibleEventCollectionsTypeOK'
    BY <1>1, <1>4, <1>5 DEF VisibleEventCollectionsTypeOK, ApplyProtectedTransitionProjected, ClaimEventDomain, ProtectedMutationDomain
<1>12. VisibleTypeOK'
    BY VisibleGroupsPrimeImpliesTypeOKPrime,
       <1>6, <1>7, <1>8, <1>9, <1>10, <1>11
<1> QED
    BY <1>12
=============================================================================
