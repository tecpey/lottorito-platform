---------------- MODULE G09M3ClockSkewEliminationProof ----------------
EXTENDS G09M3ProjectionCongruenceAssemblyProof, G09M3ClockSkewReducedTLC

(*
  Research-only reduction proof.
  Scope is deliberately fixed to Mutation = "none".
  The canonical A0 module and its Next action remain unchanged.

  The reduced relation removes only SetWorkerClockSkew. The proof
  establishes that its visible projection is exactly stuttering, and
  that the remaining action families still factor through the same
  visible relation and admit hidden extensions.
*)

ReducedFactorizedNext ==
    \/ StartRequestFactorizedGroup
    \/ StutterFactorizedGroup

ProjectedNextWithoutClockSkew ==
    \/ ProjectedStartRequestNext
    \/ ProjectedStutterNext

ReducedNextAt(clockNext, preLockNext) ==
    \/ StartRequestNextAt(clockNext, preLockNext)
    \/ StutterNextAt(clockNext, preLockNext)

THEOREM ReducedNextFactorization ==
    ASSUME Mutation = "none"
    PROVE ReducedNext = ReducedFactorizedNext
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
   AdvanceLifecycleVersionFactorization
   DEF ReducedNext, ReducedFactorizedNext,
       StartRequestFactorizedGroup, StutterFactorizedGroup,
       StartRequestHiddenExtension, HiddenStutter

THEOREM ReducedNextImpliesCanonicalNext ==
    ReducedNext => Next
BY DEF ReducedNext, Next

THEOREM ReducedNextPreservesHiddenTypeOK ==
    ASSUME Mutation = "none", TypeOK, ReducedNext
    PROVE HiddenTypeOK'
BY ReducedNextImpliesCanonicalNext,
   NextPreservesHiddenTypeOK

THEOREM ProjectedClockSkewIsVisibleStutter ==
    ProjectedClockSkewNext => UNCHANGED VisibleVars
BY DEF ProjectedClockSkewNext, SetWorkerClockSkewProjected,
       VisibleVars

THEOREM ProjectedNextWithClockSkewStutteringClosure ==
    (ProjectedNext \/ UNCHANGED VisibleVars) =
      (ProjectedNextWithoutClockSkew \/ UNCHANGED VisibleVars)
BY ProjectedClockSkewIsVisibleStutter
   DEF ProjectedNext, ProjectedNextWithoutClockSkew

THEOREM ProjectedStutteringClosureIsUnchanged ==
    [ProjectedNext]_VisibleVars =
      [ProjectedNextWithoutClockSkew]_VisibleVars
BY ProjectedNextWithClockSkewStutteringClosure
   DEF ProjectedNext, ProjectedNextWithoutClockSkew

THEOREM ReducedNextFactorizedAtIdentity ==
    ReducedFactorizedNext =
      ReducedNextAt(workerClock', requestPreLockValid')
BY DEF ReducedFactorizedNext, ReducedNextAt,
       StartRequestFactorizedGroup, StutterFactorizedGroup,
       StartRequestNextAt, StutterNextAt,
       StartRequestHiddenExtensionAt, HiddenStutterAt,
       StartRequestHiddenExtension, HiddenStutter

THEOREM ReducedNextExistentialProjection ==
    ASSUME Mutation = "none", TypeOK
    PROVE
      (\E clockNext \in [Workers -> ((-1)..1)] :
         \E preLockNext \in BOOLEAN :
           ReducedNextAt(clockNext, preLockNext))
        = ProjectedNextWithoutClockSkew
BY StartRequestExistentialProjection,
   StutterExistentialProjection
   DEF ReducedNextAt, ProjectedNextWithoutClockSkew

=============================================================================
