---------------- MODULE G09M3LifecycleInvariantAssembly ----------------
EXTENDS G09M3LifecycleTypeOKPreservation, TLAPS

(*
  Assemble the independently proved lifecycle accounting and TypeOK
  preservation obligations into one inductive invariant for the baseline
  Mutation = "none". No canonical model or TLC VIEW is changed here.
*)

LifecycleInvariant ==
    /\ TypeOK
    /\ LifecycleAccounting
    /\ LifecycleEventSequenceBound
    /\ LifecycleEventSequenceTyped
    /\ LifecycleEventSetsFinite

VisibleLifecycleInvariant ==
    /\ VisibleTypeOK
    /\ LifecycleAccounting
    /\ LifecycleEventSequenceBound
    /\ LifecycleEventSequenceTyped
    /\ LifecycleEventSetsFinite

THEOREM LifecycleNumericDomains ==
    ASSUME
        TypeOK,
        LifecycleAccounting
    PROVE
        /\ mutationCount \in Int
        /\ NextEventSequence \in Int
<1>1. mutationCount \in Int
    BY DEF TypeOK
<1>2. NextEventSequence = mutationCount + 1
    BY NextEventSequenceAboveMutation, LifecycleAccounting
<1>3. NextEventSequence \in Int
    BY <1>1, <1>2
<1> QED
    BY <1>1, <1>3

THEOREM NextPreservesVisibleTypeOK ==
    ASSUME
        Mutation = "none",
        LeaseDuration = 2,
        TypeOK,
        LifecycleAccounting,
        Next
    PROVE VisibleTypeOK'
BY StartRequestPreservesTypeOK,
   SetWorkerClockSkewPreservesTypeOK,
   AcquireSerializationPointPreservesVisibleTypeOK,
   ReleaseSerializationPointPreservesVisibleTypeOK,
   InitialClaimPreservesVisibleTypeOK,
   ReclaimPreservesVisibleTypeOK,
   RejectClaimPreservesVisibleTypeOK,
   CompetingReclaimPreservesVisibleTypeOK,
   ApplyProtectedTransitionPreservesVisibleTypeOK,
   RejectProtectedTransitionPreservesVisibleTypeOK,
   AcquireSerializationBlockerPreservesVisibleTypeOK,
   ReleaseSerializationBlockerPreservesVisibleTypeOK,
   AdvancePersistenceTimePreservesVisibleTypeOK,
   AdvanceLifecycleVersionPreservesVisibleTypeOK
   DEF Next, VisibleTypeOK, TypeOK

THEOREM NextPreservesTypeOK ==
    ASSUME
        Mutation = "none",
        LeaseDuration = 2,
        TypeOK,
        LifecycleAccounting,
        Next
    PROVE TypeOK'
<1>1. VisibleTypeOK'
    BY NextPreservesVisibleTypeOK, Mutation = "none",
       TypeOK, LifecycleAccounting, Next
<1>2. HiddenTypeOK'
    BY NextPreservesHiddenTypeOK, Mutation = "none", TypeOK, Next
<1>3. TypeOK'
    BY <1>1, <1>2 DEF TypeOK, VisibleTypeOK, HiddenTypeOK
<1> QED
    BY <1>3

THEOREM NextPreservesLifecycle ==
    ASSUME
        Mutation = "none",
        TypeOK,
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSequenceTyped,
        LifecycleEventSetsFinite,
        Next
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSequenceTyped'
        /\ LifecycleEventSetsFinite'
<1>1. /\ mutationCount \in Int
      /\ NextEventSequence \in Int
    BY LifecycleNumericDomains, TypeOK, LifecycleAccounting
<1>2. /\ LifecycleAccounting'
      /\ LifecycleEventSequenceBound'
      /\ LifecycleEventSequenceTyped'
      /\ LifecycleEventSetsFinite'
    BY InitialClaimPreservesLifecycle,
       ReclaimPreservesLifecycle,
       CompetingReclaimPreservesLifecycle,
       ApplyProtectedTransitionPreservesLifecycle,
       StartRequestPreservesLifecycle,
       AcquireSerializationPointPreservesLifecycle,
       ReleaseSerializationPointPreservesLifecycle,
       RejectClaimPreservesLifecycle,
       RejectProtectedTransitionPreservesLifecycle,
       AcquireSerializationBlockerPreservesLifecycle,
       ReleaseSerializationBlockerPreservesLifecycle,
       AdvancePersistenceTimePreservesLifecycle,
       SetWorkerClockSkewPreservesLifecycle,
       AdvanceLifecycleVersionPreservesLifecycle,
       <1>1,
       Mutation = "none",
       LifecycleAccounting,
       LifecycleEventSequenceBound,
       LifecycleEventSequenceTyped,
       LifecycleEventSetsFinite
       DEF Next
<1> QED
    BY <1>2

THEOREM LifecycleInvariantInitialization ==
    ASSUME
        Mutation = "none",
        LeaseDuration = 2
    PROVE Init => LifecycleInvariant
<1>1. Init => TypeOK
    BY InitTypeOK, LeaseDuration = 2
<1>2. Init => LifecycleAccounting /\ LifecycleEventSequenceBound
    BY LifecycleAccountingInitialization, Mutation = "none"
<1>3. Init => LifecycleEventSequenceTyped
    BY LifecycleEventSequenceTypedInitialization, Mutation = "none"
<1>4. Init => LifecycleEventSetsFinite
    BY LifecycleEventSetsFiniteInitialization, Mutation = "none"
<1>5. Init => LifecycleInvariant
    BY <1>1, <1>2, <1>3, <1>4 DEF LifecycleInvariant
<1> QED
    BY <1>5

THEOREM LifecycleInvariantPreservation ==
    ASSUME
        Mutation = "none",
        LeaseDuration = 2,
        LifecycleInvariant,
        Next
    PROVE LifecycleInvariant'
<1>1. TypeOK
    BY DEF LifecycleInvariant
<1>2. LifecycleAccounting
    BY DEF LifecycleInvariant
<1>3. LifecycleEventSequenceBound
    BY DEF LifecycleInvariant
<1>4. LifecycleEventSequenceTyped
    BY DEF LifecycleInvariant
<1>5. LifecycleEventSetsFinite
    BY DEF LifecycleInvariant
<1>6. TypeOK'
    BY NextPreservesTypeOK, Mutation = "none",
       <1>1, <1>2, Next
<1>7. /\ LifecycleAccounting'
      /\ LifecycleEventSequenceBound'
      /\ LifecycleEventSequenceTyped'
      /\ LifecycleEventSetsFinite'
    BY NextPreservesLifecycle, Mutation = "none",
       <1>1, <1>2, <1>3, <1>4, <1>5, Next
<1>8. LifecycleInvariant'
    BY <1>6, <1>7 DEF LifecycleInvariant
<1> QED
    BY <1>8


THEOREM LifecycleInvariantImpliesVisibleLifecycleInvariant ==
    LifecycleInvariant => VisibleLifecycleInvariant
<1>1. TypeOK => VisibleTypeOK
    BY TypeOKDecomposition DEF TypeOK, VisibleTypeOK, HiddenTypeOK
<1>2. LifecycleInvariant => VisibleLifecycleInvariant
    BY <1>1 DEF LifecycleInvariant, VisibleLifecycleInvariant
<1> QED
    BY <1>2

THEOREM LifecycleInvariantIsInvariant ==
    ASSUME
        Mutation = "none",
        LeaseDuration = 2
    PROVE Spec => []LifecycleInvariant
<1>1. Init => LifecycleInvariant
    BY LifecycleInvariantInitialization, Mutation = "none", LeaseDuration = 2
<1>2. LifecycleInvariant /\ [Next]_vars => LifecycleInvariant'
<2> SUFFICES ASSUME LifecycleInvariant, [Next]_vars
        PROVE LifecycleInvariant'
    OBVIOUS
<2>1. CASE Next
    BY LifecycleInvariantPreservation, LifecycleInvariant, Next,
       Mutation = "none", LeaseDuration = 2
<2>2. CASE UNCHANGED vars
    <3>1. TypeOK
        BY LifecycleInvariant DEF LifecycleInvariant
    <3>2. LifecycleAccounting
        BY LifecycleInvariant DEF LifecycleInvariant
    <3>3. LifecycleEventSequenceBound
        BY LifecycleInvariant DEF LifecycleInvariant
    <3>4. LifecycleEventSequenceTyped
        BY LifecycleInvariant DEF LifecycleInvariant
    <3>5. LifecycleEventSetsFinite
        BY LifecycleInvariant DEF LifecycleInvariant
    <3>6. TypeOK'
        BY <3>1, <2>2 DEF TypeOK, vars
    <3>7. LifecycleAccounting'
        BY <3>2, <2>2 DEF LifecycleAccounting, vars
    <3>8. LifecycleEventSequenceBound'
        BY <3>3, <2>2 DEF LifecycleEventSequenceBound, vars
    <3>9. LifecycleEventSequenceTyped'
        BY <3>4, <2>2 DEF LifecycleEventSequenceTyped, vars
    <3>10. LifecycleEventSetsFinite'
        BY <3>5, <2>2 DEF LifecycleEventSetsFinite, vars
    <3>11. LifecycleInvariant'
        BY <3>6, <3>7, <3>8, <3>9, <3>10 DEF LifecycleInvariant
    <3> QED
        BY <3>11
<2> QED
    BY <2>1, <2>2 DEF Next
<1> QED
    BY PTL, <1>1, <1>2 DEF Spec

=============================================================================
