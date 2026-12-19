---------------- MODULE G09M3LifecycleAccountingInduction ----------------
EXTENDS G09M3LifecycleAccountingProof,
        G09M3LifecycleSetCardinalityLemma

LifecycleEventSetsFinite ==
    /\ IsFiniteSet(acceptedHistory)
    /\ IsFiniteSet(claimEvents)

THEOREM LifecycleEventSetsFiniteInitialization ==
    ASSUME Mutation = "none"
    PROVE Init => LifecycleEventSetsFinite
BY DEF Init, LifecycleEventSetsFinite, EmptySetIsFinite

THEOREM InitialClaimPreservesLifecycle ==
    ASSUME
        NEW CONSTANT w \in Workers,
        NEW CONSTANT token \in FreshTokenValues,
        Mutation = "none",
        mutationCount \in Int,
        NextEventSequence \in Int,
        LifecycleAccounting,
        LifecycleEventSequenceBound,
        LifecycleEventSetsFinite,
        InitialClaim(w, token)
    PROVE
        /\ LifecycleAccounting'
        /\ LifecycleEventSequenceBound'
        /\ LifecycleEventSetsFinite'
<1>1. ClaimEventRecord(w, "claim", token) \notin claimEvents
    BY ClaimEventRecordFresh
<1>2. claimEvents' = claimEvents \cup {ClaimEventRecord(w, "claim", token)}
    BY DEF InitialClaim
<1>3. acceptedHistory' = acceptedHistory
    BY DEF InitialClaim
<1>4. mutationCount' = mutationCount + 1
    BY DEF InitialClaim
<1>5. Cardinality(claimEvents') = Cardinality(claimEvents) + 1
    BY FreshSingletonUnionCardinality, <1>1, <1>2, LifecycleEventSetsFinite DEF LifecycleEventSetsFinite
<1>6. IsFiniteSet(claimEvents')
    BY FreshSingletonUnionCardinality, <1>1, <1>2, LifecycleEventSetsFinite
<1>7. IsFiniteSet(acceptedHistory')
    BY <1>3, LifecycleEventSetsFinite DEF LifecycleEventSetsFinite
<1>8. Cardinality(acceptedHistory') = Cardinality(acceptedHistory)
    BY <1>3
<1>9. LifecycleAccounting'
    BY <1>4, <1>5, <1>8, LifecycleAccounting DEF LifecycleAccounting
<1>10. \A e \in claimEvents' : e[15] <= mutationCount'
    BY <1>1, <1>2, <1>4, LifecycleEventSequenceBound,
       NextEventSequenceAboveMutation
       DEF ClaimEventRecord, NextEventSequence, LifecycleEventSequenceBound
<1>11. \A e \in acceptedHistory' : e[20] <= mutationCount'
    BY <1>3, <1>4, LifecycleEventSequenceBound
       DEF LifecycleEventSequenceBound
<1>12. LifecycleEventSequenceBound'
    BY <1>10, <1>11 DEF LifecycleEventSequenceBound
<1>13. LifecycleEventSetsFinite'
    BY <1>6, <1>7 DEF LifecycleEventSetsFinite
<1> QED
    BY <1>9, <1>12, <1>13

=============================================================================
