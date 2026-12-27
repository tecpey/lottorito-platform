---------------- MODULE G09M3LifecycleAccountingInduction ----------------
EXTENDS G09M3LifecycleAccountingProof,
        G09M3LifecycleSetCardinalityLemma,
        G09M3LifecycleArithmeticLemma

LifecycleEventSetsFinite ==
    /\ IsFiniteSet(acceptedHistory)
    /\ IsFiniteSet(claimEvents)

ClaimEventAppend(w, kind, token) ==
    /\ claimEvents' = claimEvents \cup {ClaimEventRecord(w, kind, token)}
    /\ acceptedHistory' = acceptedHistory
    /\ mutationCount' = mutationCount + 1

ProtectedMutationAppend(w) ==
    /\ acceptedHistory' = acceptedHistory \cup {ProtectedMutationRecord(w)}
    /\ claimEvents' = claimEvents
    /\ mutationCount' = mutationCount + 1

THEOREM LifecycleEventSetsFiniteInitialization ==
    ASSUME Mutation = "none"
    PROVE Init => LifecycleEventSetsFinite
<1>1. Init => acceptedHistory = {}
    BY DEF Init
<1>2. Init => claimEvents = {}
    BY DEF Init
<1>3. Init => IsFiniteSet(acceptedHistory)
    BY <1>1, EmptySetIsFinite
<1>4. Init => IsFiniteSet(claimEvents)
    BY <1>2, EmptySetIsFinite
<1>5. Init => LifecycleEventSetsFinite
    BY <1>3, <1>4 DEF LifecycleEventSetsFinite
<1> QED
    BY <1>5

THEOREM LifecycleEventSequenceTypedInitialization ==
    ASSUME Mutation = "none"
    PROVE Init => LifecycleEventSequenceTyped
BY DEF Init, LifecycleEventSequenceTyped

THEOREM ClaimEventAppendPreservesLifecycle ==
    ASSUME
        NEW CONSTANT w \in Workers,
        NEW CONSTANT kind \in {"claim", "reclaim"},
        NEW CONSTANT token \in FreshTokenValues,
        Mutation = "none",
        mutationCount \in Int,
        NextEventSequence \in Int,
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSequenceTyped,
        LifecycleEventSetsFinite,
        ClaimEventAppend(w, kind, token)
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSequenceTyped'
        /\ LifecycleEventSetsFinite'
<1>1. ClaimEventRecord(w, kind, token) \notin claimEvents
    BY ClaimEventRecordFresh
<1>2. claimEvents' = claimEvents \cup {ClaimEventRecord(w, kind, token)}
    BY DEF ClaimEventAppend
<1>3. acceptedHistory' = acceptedHistory
    BY DEF ClaimEventAppend
<1>4. mutationCount' = mutationCount + 1
    BY DEF ClaimEventAppend
<1>5. Cardinality(claimEvents') = Cardinality(claimEvents) + 1
    BY FreshSingletonUnionCardinality, <1>1, <1>2, LifecycleEventSetsFinite DEF LifecycleEventSetsFinite
<1>6. IsFiniteSet(claimEvents')
    BY FreshSingletonUnionCardinality, <1>1, <1>2, LifecycleEventSetsFinite DEF LifecycleEventSetsFinite
<1>7. IsFiniteSet(acceptedHistory')
    BY <1>3, LifecycleEventSetsFinite DEF LifecycleEventSetsFinite
<1>8. Cardinality(acceptedHistory') = Cardinality(acceptedHistory)
    BY <1>3
<1>9a. mutationCount' = mutationCount + 1
    BY <1>4
<1>9b. Cardinality(acceptedHistory') = Cardinality(acceptedHistory)
    BY <1>8
<1>9c. Cardinality(claimEvents') = Cardinality(claimEvents) + 1
    BY <1>5
<1>9d. mutationCount = Cardinality(acceptedHistory) + Cardinality(claimEvents)
    BY LifecycleAccounting DEF LifecycleAccounting
<1>9e. Cardinality(acceptedHistory) \in Nat
    BY FS_CardinalityType, LifecycleEventSetsFinite DEF LifecycleEventSetsFinite
<1>9f. Cardinality(claimEvents) \in Nat
    BY FS_CardinalityType, LifecycleEventSetsFinite DEF LifecycleEventSetsFinite
<1>9g. mutationCount \in Int
    BY mutationCount \in Int
<1>9. mutationCount' = Cardinality(acceptedHistory') + Cardinality(claimEvents')
    BY ONLY IncrementedSumIdentity, <1>9a, <1>9b, <1>9c, <1>9d, <1>9e, <1>9f, <1>9g
<1>10. LifecycleAccounting'
    BY <1>9 DEF LifecycleAccounting
<1>11a. NextEventSequence = mutationCount + 1
    BY NextEventSequenceAboveMutation
<1>11b. ClaimEventRecord(w, kind, token)[15] = NextEventSequence
    BY DEF ClaimEventRecord
<1>11c. ClaimEventRecord(w, kind, token)[15] = mutationCount'
    BY <1>4, <1>11a, <1>11b
<1>11old. \A e \in claimEvents : e[15] <= mutationCount'
<2>1. SUFFICES ASSUME NEW e \in claimEvents PROVE e[15] <= mutationCount'
    OBVIOUS
<2>2. e[15] \in Int
    BY LifecycleEventSequenceTyped DEF LifecycleEventSequenceTyped
<2>3. e[15] <= mutationCount
    BY LifecycleEventSequenceBound DEF LifecycleEventSequenceBound
<2>4. e[15] <= mutationCount'
    BY ONLY LeqAfterIncrement, <2>2, <2>3, <1>4, mutationCount \in Int
<2> QED
    BY <2>4
<1>11new. /\ ClaimEventRecord(w, kind, token)[15] \in Int
         /\ ClaimEventRecord(w, kind, token)[15] <= mutationCount'
<2>1. ClaimEventRecord(w, kind, token)[15] = NextEventSequence
    BY <1>11b
<2>2. NextEventSequence = mutationCount'
    BY <1>11a, <1>4
<2>3. ClaimEventRecord(w, kind, token)[15] \in Int
    BY <2>1, NextEventSequence \in Int
<2>4. ClaimEventRecord(w, kind, token)[15] <= mutationCount'
    BY <2>1, <2>2, <2>3
<2> QED
    BY <2>3, <2>4
<1>11. \A e \in claimEvents' : e[15] <= mutationCount'
    BY <1>2, <1>11old, <1>11new DEF ClaimEventAppend
<1>12. \A e \in acceptedHistory' : e[20] <= mutationCount'
<2>1. SUFFICES ASSUME NEW e \in acceptedHistory' PROVE e[20] <= mutationCount'
    OBVIOUS
<2>2. e \in acceptedHistory
    BY <1>3
<2>3. e[20] \in Int
    BY <2>2, LifecycleEventSequenceTyped DEF LifecycleEventSequenceTyped
<2>4. e[20] <= mutationCount
    BY <2>2, LifecycleEventSequenceBound DEF LifecycleEventSequenceBound
<2>5. e[20] <= mutationCount'
    BY ONLY LeqAfterIncrement, <2>3, <2>4, <1>4, mutationCount \in Int
<2> QED
    BY <2>2, <2>5
<1>13. LifecycleEventSequenceBound'
    BY <1>11, <1>12 DEF LifecycleEventSequenceBound
<1>14. \A e \in claimEvents' : e[15] \in Int
<2>1. SUFFICES ASSUME NEW e \in claimEvents' PROVE e[15] \in Int
    OBVIOUS
<2>2. e \in claimEvents \/ e = ClaimEventRecord(w, kind, token)
    BY <1>2
<2>3. CASE e \in claimEvents
<3>1. e[15] \in Int
    BY <2>3, LifecycleEventSequenceTyped DEF LifecycleEventSequenceTyped
<3> QED
    BY <3>1
<2>4. CASE e = ClaimEventRecord(w, kind, token)
<3>1. e[15] = NextEventSequence
    BY <2>4 DEF ClaimEventRecord
<3>2. NextEventSequence \in Int
    BY NextEventSequence \in Int
<3>3. e[15] \in Int
    BY <3>1, <3>2
<3> QED
    BY <3>3
<2> QED
    BY <2>2, <2>3, <2>4
<1>15. \A e \in acceptedHistory' : e[20] \in Int
<2>1. TAKE e \in acceptedHistory'
<2>2. e \in acceptedHistory
    BY <1>3
<2>3. e[20] \in Int
    BY ONLY <2>2, LifecycleEventSequenceTyped DEF LifecycleEventSequenceTyped
<2> QED
    BY <2>3
<1>16. LifecycleEventSequenceTyped'
    BY <1>14, <1>15 DEF LifecycleEventSequenceTyped
<1>17. LifecycleEventSetsFinite'
    BY <1>6, <1>7 DEF LifecycleEventSetsFinite
<1> QED
    BY <1>10, <1>13, <1>16, <1>17

THEOREM InitialClaimPreservesLifecycle ==
    ASSUME
        NEW CONSTANT w \in Workers,
        NEW CONSTANT token \in FreshTokenValues,
        Mutation = "none",
        mutationCount \in Int,
        NextEventSequence \in Int,
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSequenceTyped,
        LifecycleEventSetsFinite,
        InitialClaim(w, token)
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSequenceTyped'
        /\ LifecycleEventSetsFinite'
<1>1. ClaimEventAppend(w, "claim", token)
    BY DEF InitialClaim, ClaimEventAppend
<1>2. /\ LifecycleAccounting'
      /\ LifecycleEventSequenceBound'
      /\ LifecycleEventSequenceTyped'
      /\ LifecycleEventSetsFinite'
    BY ClaimEventAppendPreservesLifecycle,
       <1>1,
       Mutation = "none",
       mutationCount \in Int,
       NextEventSequence \in Int,
       LifecycleAccounting,
       LifecycleEventSequenceBound,
       LifecycleEventSequenceTyped,
       LifecycleEventSetsFinite
<1> QED
    BY <1>2

THEOREM ReclaimPreservesLifecycle ==
    ASSUME
        NEW CONSTANT w \in Workers,
        NEW CONSTANT token \in FreshTokenValues,
        Mutation = "none",
        mutationCount \in Int,
        NextEventSequence \in Int,
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSequenceTyped,
        LifecycleEventSetsFinite,
        Reclaim(w, token)
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSequenceTyped'
        /\ LifecycleEventSetsFinite'
<1>1. ClaimEventAppend(w, "reclaim", token)
    BY DEF Reclaim, ClaimEventAppend
<1>2. /\ LifecycleAccounting'
      /\ LifecycleEventSequenceBound'
      /\ LifecycleEventSequenceTyped'
      /\ LifecycleEventSetsFinite'
    BY ClaimEventAppendPreservesLifecycle,
       <1>1,
       Mutation = "none",
       mutationCount \in Int,
       NextEventSequence \in Int,
       LifecycleAccounting,
       LifecycleEventSequenceBound,
       LifecycleEventSequenceTyped,
       LifecycleEventSetsFinite
<1> QED
    BY <1>2

THEOREM CompetingReclaimPreservesLifecycle ==
    ASSUME
        NEW CONSTANT w \in Workers,
        NEW CONSTANT token \in FreshTokenValues,
        Mutation = "none",
        mutationCount \in Int,
        NextEventSequence \in Int,
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSequenceTyped,
        LifecycleEventSetsFinite,
        CompetingReclaim(w, token)
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSequenceTyped'
        /\ LifecycleEventSetsFinite'
<1>1. ClaimEventAppend(w, "reclaim", token)
    BY DEF CompetingReclaim, ClaimEventAppend
<1>2. /\ LifecycleAccounting'
      /\ LifecycleEventSequenceBound'
      /\ LifecycleEventSequenceTyped'
      /\ LifecycleEventSetsFinite'
    BY ClaimEventAppendPreservesLifecycle,
       <1>1,
       Mutation = "none",
       mutationCount \in Int,
       NextEventSequence \in Int,
       LifecycleAccounting,
       LifecycleEventSequenceBound,
       LifecycleEventSequenceTyped,
       LifecycleEventSetsFinite
<1> QED
    BY <1>2


THEOREM ProtectedMutationAppendPreservesLifecycle ==
    ASSUME
        NEW CONSTANT w \in Workers,
        Mutation = "none",
        mutationCount \in Int,
        NextEventSequence \in Int,
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSequenceTyped,
        LifecycleEventSetsFinite,
        ProtectedMutationAppend(w)
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSequenceTyped'
        /\ LifecycleEventSetsFinite'
<1>1. ProtectedMutationRecord(w) \notin acceptedHistory
    BY ProtectedMutationRecordFresh
<1>2. acceptedHistory' = acceptedHistory \cup {ProtectedMutationRecord(w)}
    BY DEF ProtectedMutationAppend
<1>3. claimEvents' = claimEvents
    BY DEF ProtectedMutationAppend
<1>4. mutationCount' = mutationCount + 1
    BY DEF ProtectedMutationAppend
<1>5. Cardinality(acceptedHistory') = Cardinality(acceptedHistory) + 1
    BY FreshSingletonUnionCardinality, <1>1, <1>2, LifecycleEventSetsFinite DEF LifecycleEventSetsFinite
<1>6. IsFiniteSet(acceptedHistory')
    BY FreshSingletonUnionCardinality, <1>1, <1>2, LifecycleEventSetsFinite DEF LifecycleEventSetsFinite
<1>7. IsFiniteSet(claimEvents')
    BY <1>3, LifecycleEventSetsFinite DEF LifecycleEventSetsFinite
<1>8. Cardinality(claimEvents') = Cardinality(claimEvents)
    BY <1>3
<1>9a. mutationCount' = mutationCount + 1
    BY <1>4
<1>9b. Cardinality(acceptedHistory') = Cardinality(acceptedHistory) + 1
    BY <1>5
<1>9c. Cardinality(claimEvents') = Cardinality(claimEvents)
    BY <1>8
<1>9d. mutationCount = Cardinality(acceptedHistory) + Cardinality(claimEvents)
    BY LifecycleAccounting DEF LifecycleAccounting
<1>9e. Cardinality(acceptedHistory) \in Nat
    BY FS_CardinalityType, LifecycleEventSetsFinite DEF LifecycleEventSetsFinite
<1>9f. Cardinality(claimEvents) \in Nat
    BY FS_CardinalityType, LifecycleEventSetsFinite DEF LifecycleEventSetsFinite
<1>9g. mutationCount \in Int
    BY mutationCount \in Int
<1>9. mutationCount' = Cardinality(acceptedHistory') + Cardinality(claimEvents')
    BY ONLY IncrementedSumIdentityLeft, <1>9a, <1>9b, <1>9c, <1>9d, <1>9e, <1>9f, <1>9g
<1>10. LifecycleAccounting'
    BY <1>9 DEF LifecycleAccounting
<1>11a. NextEventSequence = mutationCount + 1
    BY NextEventSequenceAboveMutation
<1>11b. ProtectedMutationRecord(w)[20] = NextEventSequence
    BY DEF ProtectedMutationRecord
<1>11c. ProtectedMutationRecord(w)[20] = mutationCount'
    BY <1>4, <1>11a, <1>11b
<1>11old. \A e \in acceptedHistory : e[20] <= mutationCount'
<2>1. SUFFICES ASSUME NEW e \in acceptedHistory PROVE e[20] <= mutationCount'
    OBVIOUS
<2>2. e[20] \in Int
    BY LifecycleEventSequenceTyped DEF LifecycleEventSequenceTyped
<2>3. e[20] <= mutationCount
    BY LifecycleEventSequenceBound DEF LifecycleEventSequenceBound
<2>4. e[20] <= mutationCount'
    BY ONLY LeqAfterIncrement, <2>2, <2>3, <1>4, mutationCount \in Int
<2> QED
    BY <2>4
<1>11new. /\ ProtectedMutationRecord(w)[20] \in Int
         /\ ProtectedMutationRecord(w)[20] <= mutationCount'
<2>1. ProtectedMutationRecord(w)[20] = NextEventSequence
    BY <1>11b
<2>2. NextEventSequence = mutationCount'
    BY <1>11a, <1>4
<2>3. ProtectedMutationRecord(w)[20] \in Int
    BY <2>1, NextEventSequence \in Int
<2>4. ProtectedMutationRecord(w)[20] <= mutationCount'
    BY <2>1, <2>2, <2>3
<2> QED
    BY <2>3, <2>4
<1>11. \A e \in acceptedHistory' : e[20] <= mutationCount'
    BY <1>2, <1>11old, <1>11new DEF ProtectedMutationAppend
<1>12. \A e \in claimEvents' : e[15] <= mutationCount'
<2>1. TAKE e \in claimEvents'
<2>2. e \in claimEvents
    BY <1>3
<2>3. e[15] \in Int
    BY ONLY <2>2, LifecycleEventSequenceTyped DEF LifecycleEventSequenceTyped
<2>4. e[15] <= mutationCount
    BY ONLY <2>2, LifecycleEventSequenceBound DEF LifecycleEventSequenceBound
<2>5. e[15] <= mutationCount'
    BY ONLY LeqAfterIncrement, <2>3, <2>4, <1>4, mutationCount \in Int
<2> QED
    BY <2>5
<1>13. LifecycleEventSequenceBound'
    BY <1>11, <1>12 DEF LifecycleEventSequenceBound
<1>14. \A e \in acceptedHistory' : e[20] \in Int
<2>1. SUFFICES ASSUME NEW e \in acceptedHistory' PROVE e[20] \in Int
    OBVIOUS
<2>2. e \in acceptedHistory \/ e = ProtectedMutationRecord(w)
    BY <1>2
<2>3. CASE e \in acceptedHistory
<3>1. e[20] \in Int
    BY <2>3, LifecycleEventSequenceTyped DEF LifecycleEventSequenceTyped
<3> QED
    BY <3>1
<2>4. CASE e = ProtectedMutationRecord(w)
<3>1. e[20] = NextEventSequence
    BY <2>4 DEF ProtectedMutationRecord
<3>2. NextEventSequence \in Int
    BY NextEventSequence \in Int
<3>3. e[20] \in Int
    BY <3>1, <3>2
<3> QED
    BY <3>3
<2> QED
    BY <2>2, <2>3, <2>4
<1>15. \A e \in claimEvents' : e[15] \in Int
<2>1. TAKE e \in claimEvents'
<2>2. e \in claimEvents
    BY <1>3
<2>3. e[15] \in Int
    BY ONLY <2>2, LifecycleEventSequenceTyped DEF LifecycleEventSequenceTyped
<2> QED
    BY <2>3
<1>16. LifecycleEventSequenceTyped'
    BY <1>14, <1>15 DEF LifecycleEventSequenceTyped
<1>17. LifecycleEventSetsFinite'
    BY <1>6, <1>7 DEF LifecycleEventSetsFinite
<1> QED
    BY <1>10, <1>13, <1>16, <1>17

THEOREM ApplyProtectedTransitionPreservesLifecycle ==
    ASSUME
        NEW CONSTANT w \in Workers,
        Mutation = "none",
        mutationCount \in Int,
        NextEventSequence \in Int,
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSequenceTyped,
        LifecycleEventSetsFinite,
        ApplyProtectedTransition(w)
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSequenceTyped'
        /\ LifecycleEventSetsFinite'
<1>1. ProtectedMutationAppend(w)
    BY DEF ApplyProtectedTransition, ProtectedMutationAppend
<1>2. /\ LifecycleAccounting'
      /\ LifecycleEventSequenceBound'
      /\ LifecycleEventSequenceTyped'
      /\ LifecycleEventSetsFinite'
    BY ProtectedMutationAppendPreservesLifecycle,
       <1>1,
       Mutation = "none",
       mutationCount \in Int,
       NextEventSequence \in Int,
       LifecycleAccounting,
       LifecycleEventSequenceBound,
       LifecycleEventSequenceTyped,
       LifecycleEventSetsFinite
<1> QED
    BY <1>2


LifecycleStutter ==
    /\ acceptedHistory' = acceptedHistory
    /\ claimEvents' = claimEvents
    /\ mutationCount' = mutationCount

THEOREM LifecycleStutterPreservesLifecycle ==
    (LifecycleAccounting
     /\ LifecycleEventSequenceBound
     /\ LifecycleEventSequenceTyped
     /\ LifecycleEventSetsFinite
     /\ LifecycleStutter)
    =>
    (LifecycleAccounting'
     /\ LifecycleEventSequenceBound'
     /\ LifecycleEventSequenceTyped'
     /\ LifecycleEventSetsFinite')
BY DEF LifecycleAccounting, LifecycleEventSequenceBound,
       LifecycleEventSequenceTyped, LifecycleEventSetsFinite,
       LifecycleStutter

THEOREM StartRequestPreservesLifecycle ==
    ASSUME
        NEW CONSTANT w \in Workers,
        NEW CONSTANT op \in Ops \ {"none"},
        Mutation = "none",
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSequenceTyped,
        LifecycleEventSetsFinite,
        StartRequest(w, op)
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSequenceTyped'
        /\ LifecycleEventSetsFinite'
<1>1. LifecycleStutter
    BY DEF StartRequest, LifecycleStutter
<1>2. /\ LifecycleAccounting'
      /\ LifecycleEventSequenceBound'
      /\ LifecycleEventSequenceTyped'
      /\ LifecycleEventSetsFinite'
    BY LifecycleStutterPreservesLifecycle, <1>1,
       LifecycleAccounting, LifecycleEventSequenceBound,
       LifecycleEventSequenceTyped, LifecycleEventSetsFinite
<1> QED
    BY <1>2

THEOREM AcquireSerializationPointPreservesLifecycle ==
    ASSUME
        NEW CONSTANT w \in Workers,
        Mutation = "none",
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSequenceTyped,
        LifecycleEventSetsFinite,
        AcquireSerializationPoint(w)
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSequenceTyped'
        /\ LifecycleEventSetsFinite'
<1>1. LifecycleStutter
    BY DEF AcquireSerializationPoint, LifecycleStutter
<1>2. /\ LifecycleAccounting'
      /\ LifecycleEventSequenceBound'
      /\ LifecycleEventSequenceTyped'
      /\ LifecycleEventSetsFinite'
    BY LifecycleStutterPreservesLifecycle, <1>1,
       LifecycleAccounting, LifecycleEventSequenceBound,
       LifecycleEventSequenceTyped, LifecycleEventSetsFinite
<1> QED
    BY <1>2

THEOREM ReleaseSerializationPointPreservesLifecycle ==
    ASSUME
        NEW CONSTANT w \in Workers,
        Mutation = "none",
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSequenceTyped,
        LifecycleEventSetsFinite,
        ReleaseSerializationPoint(w)
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSequenceTyped'
        /\ LifecycleEventSetsFinite'
<1>1. LifecycleStutter
    BY DEF ReleaseSerializationPoint, LifecycleStutter
<1>2. /\ LifecycleAccounting'
      /\ LifecycleEventSequenceBound'
      /\ LifecycleEventSequenceTyped'
      /\ LifecycleEventSetsFinite'
    BY LifecycleStutterPreservesLifecycle, <1>1,
       LifecycleAccounting, LifecycleEventSequenceBound,
       LifecycleEventSequenceTyped, LifecycleEventSetsFinite
<1> QED
    BY <1>2

THEOREM RejectClaimPreservesLifecycle ==
    ASSUME
        NEW CONSTANT w \in Workers,
        Mutation = "none",
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSequenceTyped,
        LifecycleEventSetsFinite,
        RejectClaim(w)
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSequenceTyped'
        /\ LifecycleEventSetsFinite'
<1>1. LifecycleStutter
    BY DEF RejectClaim, LifecycleStutter
<1>2. /\ LifecycleAccounting'
      /\ LifecycleEventSequenceBound'
      /\ LifecycleEventSequenceTyped'
      /\ LifecycleEventSetsFinite'
    BY LifecycleStutterPreservesLifecycle, <1>1,
       LifecycleAccounting, LifecycleEventSequenceBound,
       LifecycleEventSequenceTyped, LifecycleEventSetsFinite
<1> QED
    BY <1>2

THEOREM RejectProtectedTransitionPreservesLifecycle ==
    ASSUME
        NEW CONSTANT w \in Workers,
        Mutation = "none",
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSequenceTyped,
        LifecycleEventSetsFinite,
        RejectProtectedTransition(w)
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSequenceTyped'
        /\ LifecycleEventSetsFinite'
<1>1. LifecycleStutter
    BY DEF RejectProtectedTransition, LifecycleStutter
<1>2. /\ LifecycleAccounting'
      /\ LifecycleEventSequenceBound'
      /\ LifecycleEventSequenceTyped'
      /\ LifecycleEventSetsFinite'
    BY LifecycleStutterPreservesLifecycle, <1>1,
       LifecycleAccounting, LifecycleEventSequenceBound,
       LifecycleEventSequenceTyped, LifecycleEventSetsFinite
<1> QED
    BY <1>2

THEOREM AcquireSerializationBlockerPreservesLifecycle ==
    ASSUME
        Mutation = "none",
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSequenceTyped,
        LifecycleEventSetsFinite,
        AcquireSerializationBlocker
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSequenceTyped'
        /\ LifecycleEventSetsFinite'
<1>1. LifecycleStutter
    BY DEF AcquireSerializationBlocker, LifecycleStutter
<1>2. /\ LifecycleAccounting'
      /\ LifecycleEventSequenceBound'
      /\ LifecycleEventSequenceTyped'
      /\ LifecycleEventSetsFinite'
    BY LifecycleStutterPreservesLifecycle, <1>1,
       LifecycleAccounting, LifecycleEventSequenceBound,
       LifecycleEventSequenceTyped, LifecycleEventSetsFinite
<1> QED
    BY <1>2

THEOREM ReleaseSerializationBlockerPreservesLifecycle ==
    ASSUME
        Mutation = "none",
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSequenceTyped,
        LifecycleEventSetsFinite,
        ReleaseSerializationBlocker
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSequenceTyped'
        /\ LifecycleEventSetsFinite'
<1>1. LifecycleStutter
    BY DEF ReleaseSerializationBlocker, LifecycleStutter
<1>2. /\ LifecycleAccounting'
      /\ LifecycleEventSequenceBound'
      /\ LifecycleEventSequenceTyped'
      /\ LifecycleEventSetsFinite'
    BY LifecycleStutterPreservesLifecycle, <1>1,
       LifecycleAccounting, LifecycleEventSequenceBound,
       LifecycleEventSequenceTyped, LifecycleEventSetsFinite
<1> QED
    BY <1>2

THEOREM AdvancePersistenceTimePreservesLifecycle ==
    ASSUME
        Mutation = "none",
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSequenceTyped,
        LifecycleEventSetsFinite,
        AdvancePersistenceTime
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSequenceTyped'
        /\ LifecycleEventSetsFinite'
<1>1. LifecycleStutter
    BY DEF AdvancePersistenceTime, LifecycleStutter
<1>2. /\ LifecycleAccounting'
      /\ LifecycleEventSequenceBound'
      /\ LifecycleEventSequenceTyped'
      /\ LifecycleEventSetsFinite'
    BY LifecycleStutterPreservesLifecycle, <1>1,
       LifecycleAccounting, LifecycleEventSequenceBound,
       LifecycleEventSequenceTyped, LifecycleEventSetsFinite
<1> QED
    BY <1>2

THEOREM SetWorkerClockSkewPreservesLifecycle ==
    ASSUME
        NEW CONSTANT w \in Workers,
        NEW CONSTANT skew \in (-1)..1,
        Mutation = "none",
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSequenceTyped,
        LifecycleEventSetsFinite,
        SetWorkerClockSkew(w, skew)
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSequenceTyped'
        /\ LifecycleEventSetsFinite'
<1>1. LifecycleStutter
    BY DEF SetWorkerClockSkew, LifecycleStutter
<1>2. /\ LifecycleAccounting'
      /\ LifecycleEventSequenceBound'
      /\ LifecycleEventSequenceTyped'
      /\ LifecycleEventSetsFinite'
    BY LifecycleStutterPreservesLifecycle, <1>1,
       LifecycleAccounting, LifecycleEventSequenceBound,
       LifecycleEventSequenceTyped, LifecycleEventSetsFinite
<1> QED
    BY <1>2

THEOREM AdvanceLifecycleVersionPreservesLifecycle ==
    ASSUME
        Mutation = "none",
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSequenceTyped,
        LifecycleEventSetsFinite,
        AdvanceLifecycleVersion
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSequenceTyped'
        /\ LifecycleEventSetsFinite'
<1>1. LifecycleStutter
    BY DEF AdvanceLifecycleVersion, LifecycleStutter
<1>2. /\ LifecycleAccounting'
      /\ LifecycleEventSequenceBound'
      /\ LifecycleEventSequenceTyped'
      /\ LifecycleEventSetsFinite'
    BY LifecycleStutterPreservesLifecycle, <1>1,
       LifecycleAccounting, LifecycleEventSequenceBound,
       LifecycleEventSequenceTyped, LifecycleEventSetsFinite
<1> QED
    BY <1>2

=============================================================================
