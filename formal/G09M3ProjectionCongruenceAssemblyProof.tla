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

ProjectedStartRequestNext ==
    \E w \in Workers : \E op \in Ops \ {"none"} : StartRequestProjected(w, op)

ProjectedStutterNext ==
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
    \/ AdvanceLifecycleVersionProjected

ProjectedClockSkewNext ==
    \E w \in Workers : \E skew \in (-1)..1 : SetWorkerClockSkewProjected(w, skew)

ProjectedNext ==
    \/ ProjectedStartRequestNext
    \/ ProjectedStutterNext
    \/ ProjectedClockSkewNext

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

StartRequestNextAt(clockNext, preLockNext) ==
    \E w \in Workers : \E op \in Ops \ {"none"} :
      StartRequestProjected(w, op)
      /\ StartRequestHiddenExtensionAt(w, clockNext, preLockNext)

StutterNextAt(clockNext, preLockNext) ==
    ProjectedStutterNext /\ HiddenStutterAt(clockNext, preLockNext)

ClockSkewNextAt(clockNext, preLockNext) ==
    \E w \in Workers : \E skew \in (-1)..1 :
      SetWorkerClockSkewProjected(w, skew)
      /\ SetWorkerClockSkewHiddenExtensionAt(w, skew, clockNext, preLockNext)

FactorizedNextAt(clockNext, preLockNext) ==
    \/ StartRequestNextAt(clockNext, preLockNext)
    \/ StutterNextAt(clockNext, preLockNext)
    \/ ClockSkewNextAt(clockNext, preLockNext)

ProjectedNextFromFullRaw ==
    \E clockNext \in [Workers -> ((-1)..1)] :
      \E preLockNext \in BOOLEAN :
        FactorizedNextAt(clockNext, preLockNext)

StartRequestLiftedNext ==
    \E w \in Workers : \E op \in Ops \ {"none"} :
      StartRequestProjected(w, op)
      /\ (\E clockNext \in [Workers -> ((-1)..1)] :
            \E preLockNext \in BOOLEAN :
              StartRequestHiddenExtensionAt(w, clockNext, preLockNext))

StutterLiftedNext ==
    ProjectedStutterNext
    /\ (\E clockNext \in [Workers -> ((-1)..1)] :
          \E preLockNext \in BOOLEAN :
            HiddenStutterAt(clockNext, preLockNext))

ClockSkewLiftedNext ==
    \E w \in Workers : \E skew \in (-1)..1 :
      SetWorkerClockSkewProjected(w, skew)
      /\ (\E clockNext \in [Workers -> ((-1)..1)] :
            \E preLockNext \in BOOLEAN :
              SetWorkerClockSkewHiddenExtensionAt(w, skew, clockNext, preLockNext))

ProjectedNextFromFull ==
    \/ StartRequestLiftedNext
    \/ StutterLiftedNext
    \/ ClockSkewLiftedNext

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

THEOREM TypeOKImpliesHiddenTypeOK ==
    TypeOK => HiddenTypeOK
BY TypeOKDecomposition

THEOREM HiddenStutterWitnessFromTypeOK ==
    TypeOK =>
      \E clockNext \in [Workers -> ((-1)..1)] :
        \E preLockNext \in BOOLEAN :
          HiddenStutterAt(clockNext, preLockNext)
BY TypeOKImpliesHiddenTypeOK, HiddenStutterExtensionTotal

THEOREM StartRequestGroupCharacterization ==
    TypeOK => (StartRequestLiftedNext = ProjectedStartRequestNext)
<1>1. ASSUME TypeOK
      PROVE StartRequestLiftedNext = ProjectedStartRequestNext
    <2>1. StartRequestLiftedNext => ProjectedStartRequestNext
      BY DEF StartRequestLiftedNext, ProjectedStartRequestNext
    <2>2. ProjectedStartRequestNext => StartRequestLiftedNext
      <3>1. ASSUME ProjectedStartRequestNext
            PROVE StartRequestLiftedNext
        <4>1. HAVE \E w \in Workers :
                     \E op \in Ops \ {"none"} : StartRequestProjected(w, op)
              BY DEF ProjectedStartRequestNext
        <4>2. PICK w \in Workers :
                  \E op \in Ops \ {"none"} : StartRequestProjected(w, op)
        <4>3. PICK op \in Ops \ {"none"} : StartRequestProjected(w, op)
        <4>4. HAVE \E clockNext \in [Workers -> ((-1)..1)] :
                     \E preLockNext \in BOOLEAN :
                       StartRequestHiddenExtensionAt(w, clockNext, preLockNext)
              BY StartRequestHiddenExtensionTotal
        <4>5. WITNESS w \in Workers
        <4>6. WITNESS op \in Ops \ {"none"}
        <4>7. QED BY <4>3, <4>4
      <3> QED
    <2> QED BY <2>1, <2>2
  <1> QED

THEOREM StutterGroupCharacterization ==
    TypeOK => (StutterLiftedNext = ProjectedStutterNext)
<1>1. ASSUME TypeOK
      PROVE StutterLiftedNext = ProjectedStutterNext
    <2>1. StutterLiftedNext => ProjectedStutterNext
      BY DEF StutterLiftedNext
    <2>2. ProjectedStutterNext => StutterLiftedNext
      <3>1. ASSUME ProjectedStutterNext
            PROVE StutterLiftedNext
        <4>1. HAVE \E clockNext \in [Workers -> ((-1)..1)] :
                     \E preLockNext \in BOOLEAN :
                       HiddenStutterAt(clockNext, preLockNext)
              BY HiddenStutterWitnessFromTypeOK
        <4>2. QED BY <3>1, <4>1 DEF StutterLiftedNext
      <3> QED
    <2> QED BY <2>1, <2>2
  <1> QED

THEOREM ClockSkewGroupCharacterization ==
    TypeOK => (ClockSkewLiftedNext = ProjectedClockSkewNext)
<1>1. ASSUME TypeOK
      PROVE ClockSkewLiftedNext = ProjectedClockSkewNext
    <2>1. ClockSkewLiftedNext => ProjectedClockSkewNext
      BY DEF ClockSkewLiftedNext, ProjectedClockSkewNext
    <2>2. ProjectedClockSkewNext => ClockSkewLiftedNext
      <3>1. ASSUME ProjectedClockSkewNext
            PROVE ClockSkewLiftedNext
        <4>1. HAVE \E w \in Workers :
                     \E skew \in (-1)..1 : SetWorkerClockSkewProjected(w, skew)
              BY DEF ProjectedClockSkewNext
        <4>2. PICK w \in Workers :
                  \E skew \in (-1)..1 : SetWorkerClockSkewProjected(w, skew)
        <4>3. PICK skew \in (-1)..1 : SetWorkerClockSkewProjected(w, skew)
        <4>4. HAVE \E clockNext \in [Workers -> ((-1)..1)] :
                     \E preLockNext \in BOOLEAN :
                       SetWorkerClockSkewHiddenExtensionAt(w, skew, clockNext, preLockNext)
              BY SetWorkerClockSkewHiddenExtensionTotal
        <4>5. WITNESS w \in Workers
        <4>6. WITNESS skew \in (-1)..1
        <4>7. QED BY <4>3, <4>4
      <3> QED
    <2> QED BY <2>1, <2>2
  <1> QED

THEOREM ProjectedNextExistentialDistribution ==
    ProjectedNextFromFullRaw = ProjectedNextFromFull
BY DEF ProjectedNextFromFullRaw, ProjectedNextFromFull,
       FactorizedNextAt, StartRequestNextAt, StutterNextAt,
       ClockSkewNextAt, StartRequestLiftedNext, StutterLiftedNext,
       ClockSkewLiftedNext

THEOREM ProjectedNextCharacterization ==
    TypeOK => (ProjectedNextFromFull = ProjectedNext)
BY ProjectedNextExistentialDistribution,
   StartRequestGroupCharacterization,
   StutterGroupCharacterization,
   ClockSkewGroupCharacterization
   DEF ProjectedNextFromFull, ProjectedNext

THEOREM ProjectedStepCharacterization ==
    (TypeOK /\ VisibleTypeOK' /\ ProjectedNextFromFull)
    =
    (VisibleTypeOK /\ HiddenTypeOK /\ VisibleTypeOK' /\ ProjectedNext)
BY TypeOKDecomposition, ProjectedNextCharacterization

=============================================================================
