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

(*
  Preserve the source-pinned 14-family relation while exposing the same
  three hidden-extension groups used by FactorizedNextAt.  The stutter
  group is factored only after the individual action factorizations.
*)
StartRequestFactorizedGroup ==
    \E w \in Workers : \E op \in Ops \ {"none"} :
      StartRequestProjected(w, op) /\ StartRequestHiddenExtension(w)

StutterFactorizedGroup ==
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
    \/ (AdvanceLifecycleVersionProjected /\ HiddenStutter)

ClockSkewFactorizedGroup ==
    \E w \in Workers : \E skew \in (-1)..1 :
      SetWorkerClockSkewProjected(w, skew)
      /\ SetWorkerClockSkewHiddenExtension(w, skew)

FactorizedNextGrouped ==
    \/ StartRequestFactorizedGroup
    \/ StutterFactorizedGroup
    \/ ClockSkewFactorizedGroup

THEOREM FactorizedNextGroupedCharacterization ==
    FactorizedNextGrouped = FactorizedNext
BY DEF FactorizedNextGrouped, FactorizedNext,
       StartRequestFactorizedGroup, StutterFactorizedGroup,
       ClockSkewFactorizedGroup

THEOREM TypeOKDecomposition ==
    TypeOK = (VisibleTypeOK /\ HiddenTypeOK)
BY DEF TypeOK, VisibleTypeOK, HiddenTypeOK

THEOREM InitHiddenProjection ==
    Init =>
      /\ workerClock = [w \in Workers |-> 0]
      /\ requestPreLockValid = FALSE
      /\ HiddenTypeOK
BY DEF Init, HiddenTypeOK

THEOREM InitTypeOK ==
    ASSUME LeaseDuration = 2
    PROVE Init => TypeOK
BY DEF Init, TypeOK, WorkStates, RequestStates, Ops, NoOwner, NoToken,
       TokenValues, MaxGeneration, MaxTime, LeaseDuration,
       TenantID, InstallationID, ProtectedOps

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
    \/ \E w \in Workers :
         (AcquireSerializationPointProjected(w)
          /\ HiddenStutterAt(clockNext, preLockNext))
    \/ \E w \in Workers :
         (ReleaseSerializationPointProjected(w)
          /\ HiddenStutterAt(clockNext, preLockNext))
    \/ \E w \in Workers : \E token \in FreshTokenValues :
         (InitialClaimProjected(w, token)
          /\ HiddenStutterAt(clockNext, preLockNext))
    \/ \E w \in Workers : \E token \in FreshTokenValues :
         (ReclaimProjected(w, token)
          /\ HiddenStutterAt(clockNext, preLockNext))
    \/ \E w \in Workers :
         (RejectClaimProjected(w)
          /\ HiddenStutterAt(clockNext, preLockNext))
    \/ \E w \in Workers : \E token \in FreshTokenValues :
         (CompetingReclaimProjected(w, token)
          /\ HiddenStutterAt(clockNext, preLockNext))
    \/ \E w \in Workers :
         (ApplyProtectedTransitionProjected(w)
          /\ HiddenStutterAt(clockNext, preLockNext))
    \/ \E w \in Workers :
         (RejectProtectedTransitionProjected(w)
          /\ HiddenStutterAt(clockNext, preLockNext))
    \/ (AcquireSerializationBlockerProjected
         /\ HiddenStutterAt(clockNext, preLockNext))
    \/ (ReleaseSerializationBlockerProjected
         /\ HiddenStutterAt(clockNext, preLockNext))
    \/ (AdvancePersistenceTimeProjected
         /\ HiddenStutterAt(clockNext, preLockNext))
    \/ (AdvanceLifecycleVersionProjected
         /\ HiddenStutterAt(clockNext, preLockNext))

ClockSkewNextAt(clockNext, preLockNext) ==
    \E w \in Workers : \E skew \in (-1)..1 :
      SetWorkerClockSkewProjected(w, skew)
      /\ SetWorkerClockSkewHiddenExtensionAt(w, skew, clockNext, preLockNext)

FactorizedNextAt(clockNext, preLockNext) ==
    \/ StartRequestNextAt(clockNext, preLockNext)
    \/ StutterNextAt(clockNext, preLockNext)
    \/ ClockSkewNextAt(clockNext, preLockNext)

StartRequestLiftedNext ==
    \E w \in Workers : \E op \in Ops \ {"none"} :
      StartRequestProjected(w, op)
      /\ StartRequestHiddenExtensionAt(
           w, workerClock,
           (persistenceTime + workerClock[w] < leaseExpiry))

StutterLiftedNext == ProjectedStutterNext

ClockSkewLiftedNext ==
    \E w \in Workers : \E skew \in (-1)..1 :
      SetWorkerClockSkewProjected(w, skew)
      /\ SetWorkerClockSkewHiddenExtensionAt(
           w, skew, [workerClock EXCEPT ![w] = skew], requestPreLockValid)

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

THEOREM StartRequestGroupCharacterization ==
    StartRequestLiftedNext = ProjectedStartRequestNext
BY DEF StartRequestLiftedNext, ProjectedStartRequestNext,
       StartRequestHiddenExtensionAt

THEOREM StutterGroupCharacterization ==
    StutterLiftedNext = ProjectedStutterNext
BY DEF StutterLiftedNext

THEOREM ClockSkewGroupCharacterization ==
    ClockSkewLiftedNext = ProjectedClockSkewNext
BY DEF ClockSkewLiftedNext, ProjectedClockSkewNext,
       SetWorkerClockSkewHiddenExtensionAt

THEOREM StartRequestDeterministicWitnessTyped ==
    \A w \in Workers :
      TypeOK =>
        /\ workerClock \in [Workers -> ((-1)..1)]
        /\ (persistenceTime + workerClock[w] < leaseExpiry) \in BOOLEAN
BY StartRequestHiddenExtensionTotal
   DEF StartRequestHiddenExtensionAt

THEOREM StutterDeterministicWitnessTyped ==
    TypeOK =>
      /\ workerClock \in [Workers -> ((-1)..1)]
      /\ requestPreLockValid \in BOOLEAN
BY TypeOKImpliesHiddenTypeOK, HiddenStutterExtensionTotal
   DEF HiddenTypeOK

THEOREM ClockSkewDeterministicWitnessTyped ==
    \A w \in Workers : \A skew \in (-1)..1 :
      TypeOK =>
        /\ [workerClock EXCEPT ![w] = skew] \in [Workers -> ((-1)..1)]
        /\ requestPreLockValid \in BOOLEAN
BY SetWorkerClockSkewHiddenExtensionTotal
   DEF SetWorkerClockSkewHiddenExtensionAt

THEOREM ProjectedNextGroupAssembly ==
    ProjectedNextFromFull =
      (ProjectedStartRequestNext \/ ProjectedStutterNext \/ ProjectedClockSkewNext)
BY StartRequestGroupCharacterization,
   StutterGroupCharacterization,
   ClockSkewGroupCharacterization
   DEF ProjectedNextFromFull

THEOREM ProjectedNextCharacterization ==
    TypeOK => (ProjectedNextFromFull = ProjectedNext)
BY ProjectedNextGroupAssembly,
   StartRequestGroupCharacterization,
   StutterGroupCharacterization,
   ClockSkewGroupCharacterization
   DEF ProjectedNextFromFull, ProjectedNext

THEOREM FactorizedNextAtPrimedGroupedIdentity ==
    FactorizedNextAt(workerClock', requestPreLockValid') = FactorizedNextGrouped
BY DEF FactorizedNextAt, FactorizedNextGrouped,
       StartRequestNextAt, StutterNextAt, ClockSkewNextAt,
       StartRequestFactorizedGroup, StutterFactorizedGroup,
       ClockSkewFactorizedGroup, StartRequestHiddenExtensionAt,
       HiddenStutterAt, SetWorkerClockSkewHiddenExtensionAt,
       StartRequestHiddenExtension, HiddenStutter,
       SetWorkerClockSkewHiddenExtension

THEOREM FactorizedNextAtPrimedIdentity ==
    FactorizedNextAt(workerClock', requestPreLockValid') = FactorizedNext
BY FactorizedNextAtPrimedGroupedIdentity,
   FactorizedNextGroupedCharacterization

THEOREM ProjectedStepCharacterization ==
    ASSUME Mutation = "none", TypeOK
    PROVE
      /\ Next = FactorizedNextAt(workerClock', requestPreLockValid')
      /\ ProjectedNextFromFull = ProjectedNext
BY NextFactorization, FactorizedNextAtPrimedIdentity,
   ProjectedNextCharacterization


(*
  Explicit existential elimination of the two hidden primed variables.
  This is the auditable action-level statement needed for the VIEW
  congruence argument: every visible step has a legal hidden extension,
  and no hidden current-state value changes the projected successor
  relation. Scope remains Mutation = "none".
*)
THEOREM StartRequestExistentialProjection ==
    ASSUME TypeOK
    PROVE
      (\E clockNext \in [Workers -> ((-1)..1)] :
         \E preLockNext \in BOOLEAN :
           StartRequestNextAt(clockNext, preLockNext))
        = ProjectedStartRequestNext
BY TypeOKImpliesHiddenTypeOK,
   StartRequestHiddenExtensionTotal
   DEF StartRequestNextAt, StartRequestHiddenExtensionAt,
       ProjectedStartRequestNext

THEOREM StutterExistentialProjection ==
    ASSUME TypeOK
    PROVE
      (\E clockNext \in [Workers -> ((-1)..1)] :
         \E preLockNext \in BOOLEAN :
           StutterNextAt(clockNext, preLockNext))
        = ProjectedStutterNext
BY TypeOKImpliesHiddenTypeOK,
   HiddenStutterExtensionTotal
   DEF StutterNextAt, HiddenStutterAt, ProjectedStutterNext

THEOREM ClockSkewExistentialProjection ==
    ASSUME TypeOK
    PROVE
      (\E clockNext \in [Workers -> ((-1)..1)] :
         \E preLockNext \in BOOLEAN :
           ClockSkewNextAt(clockNext, preLockNext))
        = ProjectedClockSkewNext
BY ClockSkewDeterministicWitnessTyped,
   SetWorkerClockSkewHiddenExtensionTotal
   DEF ClockSkewNextAt, SetWorkerClockSkewHiddenExtensionAt,
       ProjectedClockSkewNext

THEOREM FactorizedNextAtGroupCharacterization ==
    \A clockNext \in [Workers -> ((-1)..1)] :
      \A preLockNext \in BOOLEAN :
        FactorizedNextAt(clockNext, preLockNext) =
          (StartRequestNextAt(clockNext, preLockNext)
           \/ StutterNextAt(clockNext, preLockNext)
           \/ ClockSkewNextAt(clockNext, preLockNext))
BY DEF FactorizedNextAt

THEOREM ExistentialFactorizedNextAtDistribution ==
    (\E clockNext \in [Workers -> ((-1)..1)] :
       \E preLockNext \in BOOLEAN :
         FactorizedNextAt(clockNext, preLockNext))
      =
    ((\E clockNext \in [Workers -> ((-1)..1)] :
        \E preLockNext \in BOOLEAN :
          StartRequestNextAt(clockNext, preLockNext))
     \/ (\E clockNext \in [Workers -> ((-1)..1)] :
        \E preLockNext \in BOOLEAN :
          StutterNextAt(clockNext, preLockNext))
     \/ (\E clockNext \in [Workers -> ((-1)..1)] :
        \E preLockNext \in BOOLEAN :
          ClockSkewNextAt(clockNext, preLockNext)))
BY FactorizedNextAtGroupCharacterization
   DEF FactorizedNextAt

THEOREM VisibleNextExistentialProjection ==
    ASSUME Mutation = "none", TypeOK
    PROVE
      (\E clockNext \in [Workers -> ((-1)..1)] :
         \E preLockNext \in BOOLEAN :
           FactorizedNextAt(clockNext, preLockNext)) = ProjectedNext
BY ExistentialFactorizedNextAtDistribution,
   StartRequestExistentialProjection,
   StutterExistentialProjection,
   ClockSkewExistentialProjection,
   ProjectedNextCharacterization
   DEF ProjectedNext, ProjectedNextFromFull


=============================================================================
