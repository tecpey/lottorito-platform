---------------- MODULE G09M3ProjectionCongruenceAssemblyProof ----------------
EXTENDS G09M3RemainingActionFactorizationProof

(*
  Assembly of the 14 source-pinned action factorizations.
  The visible relation is a disjunction of projected action families.
  Hidden extensions are explicit: stutter for 12 families, the
  StartRequest boolean witness, and the SetWorkerClockSkew function update.
*)

HiddenStutter ==
    UNCHANGED <<workerClock, requestPreLockValid>>

StartRequestHiddenExtension(w) ==
    /\ UNCHANGED workerClock
    /\ requestPreLockValid' =
         (persistenceTime + workerClock[w] < leaseExpiry)

SetWorkerClockSkewHiddenExtension(w, skew) ==
    /\ workerClock' = [workerClock EXCEPT ![w] = skew]
    /\ UNCHANGED requestPreLockValid

ProjectedNext ==
    \/ \E w \in Workers : \E op \in Ops \ {"none"} : StartRequestProjected(w, op)
    \/ \E w \in Workers : AcquireSerializationPointProjected(w)
    \/ \E w \in Workers : ReleaseSerializationPointProjected(w)
    \/ \E w \in Workers : \E token \in FreshTokenValues : InitialClaimProjected(w, token)
    \/ \E w \in Workers : \E token \in FreshTokenValues : ReclaimProjected(w, token)
    \/ \E w \in Workers : RejectClaimProjected(w)
    \/ \E w \in Workers : \E token \in FreshTokenValues : CompetingReclaimProjected(w, token)
    \/ \E w \in Workers : ApplyProtectedTransitionProjected(w)
    \/ \E w \in Workers : RejectProtectedTransitionProjected(w)
    \/ AcquireSerializationBlockerProjected
    \/ ReleaseSerializationBlockerProjected
    \/ AdvancePersistenceTimeProjected
    \/ \E w \in Workers : \E skew \in (-1)..1 : SetWorkerClockSkewProjected(w, skew)
    \/ AdvanceLifecycleVersionProjected

FactorizedNext ==
    \/ \E w \in Workers : \E op \in Ops \ {"none"} :
         (StartRequestProjected(w, op) /\ StartRequestHiddenExtension(w))
    \/ \E w \in Workers :
         (AcquireSerializationPointProjected(w) /\ HiddenStutter)
    \/ \E w \in Workers :
         (ReleaseSerializationPointProjected(w) /\ HiddenStutter)
    \/ \E w \in Workers : \E token \in FreshTokenValues :
         (InitialClaimProjected(w, token) /\ HiddenStutter)
    \/ \E w \in Workers : \E token \in FreshTokenValues :
         (ReclaimProjected(w, token) /\ HiddenStutter)
    \/ \E w \in Workers :
         (RejectClaimProjected(w) /\ HiddenStutter)
    \/ \E w \in Workers : \E token \in FreshTokenValues :
         (CompetingReclaimProjected(w, token) /\ HiddenStutter)
    \/ \E w \in Workers :
         (ApplyProtectedTransitionProjected(w) /\ HiddenStutter)
    \/ \E w \in Workers :
         (RejectProtectedTransitionProjected(w) /\ HiddenStutter)
    \/ (AcquireSerializationBlockerProjected /\ HiddenStutter)
    \/ (ReleaseSerializationBlockerProjected /\ HiddenStutter)
    \/ (AdvancePersistenceTimeProjected /\ HiddenStutter)
    \/ \E w \in Workers : \E skew \in (-1)..1 :
         (SetWorkerClockSkewProjected(w, skew)
          /\ SetWorkerClockSkewHiddenExtension(w, skew))
    \/ (AdvanceLifecycleVersionProjected /\ HiddenStutter)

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

THEOREM TypeOKDecomposition ==
    TypeOK = (VisibleTypeOK /\ HiddenTypeOK)
BY DEF TypeOK, VisibleTypeOK, HiddenTypeOK

THEOREM NextFactorization ==
    ASSUME Mutation = "none"
    PROVE Next = FactorizedNext
BY StartRequestFactorization,
   AcquireSerializationPointFactorization,
   ReleaseSerializationPointFactorization,
   InitialClaimFactorization,
   ReclaimFactorization,
   RejectClaimFactorization,
   CompetingReclaimFactorization,
   ApplyProtectedTransitionFactorization,
   RejectProtectedTransitionFactorization,
   AcquireSerializationBlockerFactorization,
   ReleaseSerializationBlockerFactorization,
   AdvancePersistenceTimeFactorization,
   SetWorkerClockSkewFactorization,
   AdvanceLifecycleVersionFactorization
   DEF Next, FactorizedNext, HiddenStutter,
       StartRequestHiddenExtension, SetWorkerClockSkewHiddenExtension

THEOREM NextPreservesHiddenTypeOK ==
    ASSUME Mutation = "none",
           TypeOK,
           Next
    PROVE HiddenTypeOK'
BY NextFactorization,
   StartRequestHiddenExtensionTypeOK,
   SetWorkerClockSkewPreservesTypeOK,
   SetWorkerClockSkewFactorization
   DEF TypeOK, HiddenTypeOK, FactorizedNext, HiddenStutter,
       StartRequestHiddenExtension, SetWorkerClockSkewHiddenExtension


HiddenStutterAt(clockNext, preLockNext) ==
    /\ clockNext = workerClock
    /\ preLockNext = requestPreLockValid

StartRequestHiddenExtensionAt(w, clockNext, preLockNext) ==
    /\ clockNext = workerClock
    /\ preLockNext = (persistenceTime + workerClock[w] < leaseExpiry)

SetWorkerClockSkewHiddenExtensionAt(w, skew, clockNext, preLockNext) ==
    /\ clockNext = [workerClock EXCEPT ![w] = skew]
    /\ preLockNext = requestPreLockValid

FactorizedNextAt(clockNext, preLockNext) ==
    \/ \E w \in Workers : \E op \in Ops \ {"none"} :
         (StartRequestProjected(w, op) /\ StartRequestHiddenExtensionAt(w, clockNext, preLockNext))
    \/ \E w \in Workers :
         (AcquireSerializationPointProjected(w) /\ HiddenStutterAt(clockNext, preLockNext))
    \/ \E w \in Workers :
         (ReleaseSerializationPointProjected(w) /\ HiddenStutterAt(clockNext, preLockNext))
    \/ \E w \in Workers : \E token \in FreshTokenValues :
         (InitialClaimProjected(w, token) /\ HiddenStutterAt(clockNext, preLockNext))
    \/ \E w \in Workers : \E token \in FreshTokenValues :
         (ReclaimProjected(w, token) /\ HiddenStutterAt(clockNext, preLockNext))
    \/ \E w \in Workers :
         (RejectClaimProjected(w) /\ HiddenStutterAt(clockNext, preLockNext))
    \/ \E w \in Workers : \E token \in FreshTokenValues :
         (CompetingReclaimProjected(w, token) /\ HiddenStutterAt(clockNext, preLockNext))
    \/ \E w \in Workers :
         (ApplyProtectedTransitionProjected(w) /\ HiddenStutterAt(clockNext, preLockNext))
    \/ \E w \in Workers :
         (RejectProtectedTransitionProjected(w) /\ HiddenStutterAt(clockNext, preLockNext))
    \/ (AcquireSerializationBlockerProjected /\ HiddenStutterAt(clockNext, preLockNext))
    \/ (ReleaseSerializationBlockerProjected /\ HiddenStutterAt(clockNext, preLockNext))
    \/ (AdvancePersistenceTimeProjected /\ HiddenStutterAt(clockNext, preLockNext))
    \/ \E w \in Workers : \E skew \in (-1)..1 :
         (SetWorkerClockSkewProjected(w, skew)
          /\ SetWorkerClockSkewHiddenExtensionAt(w, skew, clockNext, preLockNext))
    \/ (AdvanceLifecycleVersionProjected /\ HiddenStutterAt(clockNext, preLockNext))

ProjectedNextFromFull ==
    \E clockNext \in [Workers -> ((-1)..1)] :
      \E preLockNext \in BOOLEAN :
        FactorizedNextAt(clockNext, preLockNext)

THEOREM HiddenStutterExtensionTotal ==
    HiddenTypeOK =>
      \E clockNext \in [Workers -> ((-1)..1)] :
        \E preLockNext \in BOOLEAN :
          HiddenStutterAt(clockNext, preLockNext)
BY DEF HiddenTypeOK, HiddenStutterAt

THEOREM StartRequestHiddenExtensionTotal ==
    \A w \in Workers :
      TypeOK =>
        \E clockNext \in [Workers -> ((-1)..1)] :
          \E preLockNext \in BOOLEAN :
            StartRequestHiddenExtensionAt(w, clockNext, preLockNext)
BY DEF TypeOK, StartRequestHiddenExtensionAt

THEOREM SetWorkerClockSkewHiddenExtensionTotal ==
    \A w \in Workers : \A skew \in (-1)..1 :
      TypeOK =>
        \E clockNext \in [Workers -> ((-1)..1)] :
          \E preLockNext \in BOOLEAN :
            SetWorkerClockSkewHiddenExtensionAt(w, skew, clockNext, preLockNext)
BY DEF TypeOK, SetWorkerClockSkewHiddenExtensionAt

THEOREM ProjectedNextCharacterization ==
    TypeOK => (ProjectedNextFromFull = ProjectedNext)
BY TypeOKDecomposition,
   HiddenStutterExtensionTotal,
   StartRequestHiddenExtensionTotal,
   SetWorkerClockSkewHiddenExtensionTotal
   DEF TypeOK, HiddenTypeOK, ProjectedNextFromFull, FactorizedNextAt, ProjectedNext,
       HiddenStutterAt, StartRequestHiddenExtensionAt,
       SetWorkerClockSkewHiddenExtensionAt

THEOREM ProjectedStepCharacterization ==
    TypeOK /\ VisibleTypeOK' /\ ProjectedNextFromFull
    =
    VisibleTypeOK /\ HiddenTypeOK /\ VisibleTypeOK' /\ ProjectedNext
BY TypeOKDecomposition, ProjectedNextCharacterization

=============================================================================
