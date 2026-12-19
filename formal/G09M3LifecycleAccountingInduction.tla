---------------- MODULE G09M3LifecycleAccountingInduction ----------------
EXTENDS G09M3LifecycleAccountingProof,
        G09M3LifecycleSetCardinalityLemma

LifecycleEventSetsFinite ==
    /\ IsFiniteSet(acceptedHistory)
    /\ IsFiniteSet(claimEvents)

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

THEOREM SequenceBoundWeakening ==
    ASSUME
        NEW S,
        NEW k \in Nat,
        NEW n \in Int,
        NEW m \in Int,
        n <= m,
        \A e \in S : e[k] <= n
    PROVE \A e \in S : e[k] <= m
OBVIOUS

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
    BY FreshSingletonUnionCardinality, <1>1, <1>2, LifecycleEventSetsFinite DEF LifecycleEventSetsFinite
<1>7. IsFiniteSet(acceptedHistory')
    BY <1>3, LifecycleEventSetsFinite DEF LifecycleEventSetsFinite
<1>8. Cardinality(acceptedHistory') = Cardinality(acceptedHistory)
    BY <1>3
<1>9. mutationCount' = Cardinality(acceptedHistory') + Cardinality(claimEvents')
    BY <1>4, <1>5, <1>8, LifecycleAccounting DEF LifecycleAccounting
<1>10. LifecycleAccounting'
    BY <1>9 DEF LifecycleAccounting
<1>11. \A e \in claimEvents' : e[15] <= mutationCount'
    BY <1>1, <1>2, <1>4, LifecycleEventSequenceBound,
       NextEventSequenceAboveMutation
       DEF ClaimEventRecord, NextEventSequence, LifecycleEventSequenceBound
<1>12. \A e \in acceptedHistory' : e[20] <= mutationCount'
    BY SequenceBoundWeakening, <1>3, <1>4, LifecycleEventSequenceBound
       DEF LifecycleEventSequenceBound
<1>13. LifecycleEventSequenceBound'
    BY <1>11, <1>12 DEF LifecycleEventSequenceBound
<1>14. LifecycleEventSetsFinite'
    BY <1>6, <1>7 DEF LifecycleEventSetsFinite
<1> QED
    BY <1>10, <1>13, <1>14

=============================================================================
