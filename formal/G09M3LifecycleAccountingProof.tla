---------------- MODULE G09M3LifecycleAccountingProof ----------------
EXTENDS G09M3WorkerLeaseGeneration, G09M3SequenceFreshnessLemma

(*
  Proof candidate for the pinned baseline Mutation = "none".
  This module does not modify A0, TLC configurations, or VIEW settings.

  LifecycleAccounting relates the source mutation counter to the two
  independently recorded event sets. SequenceBound captures the ordering
  needed to show that a newly constructed event record cannot already exist.
*)

LifecycleAccounting ==
    mutationCount =
      Cardinality(acceptedHistory) + Cardinality(claimEvents)

LifecycleEventSequenceBound ==
    /\ SequenceBound(claimEvents, mutationCount, 15)
    /\ SequenceBound(acceptedHistory, mutationCount, 20)

THEOREM EmptySetCardinality ==
    Cardinality({}) = 0
BY DEF Cardinality

THEOREM LifecycleAccountingInitialization ==
    ASSUME Mutation = "none"
    PROVE Init => LifecycleAccounting /\ LifecycleEventSequenceBound
<1>1 Init => mutationCount = 0
    BY DEF Init
<1>2 Init => acceptedHistory = {}
    BY DEF Init
<1>3 Init => claimEvents = {}
    BY DEF Init
<1>4 Init => Cardinality(acceptedHistory) = 0
    BY <1>2, EmptySetCardinality
<1>5 Init => Cardinality(claimEvents) = 0
    BY <1>3, EmptySetCardinality
<1>6 Init => LifecycleAccounting
    BY <1>1, <1>4, <1>5 DEF LifecycleAccounting
<1>7 Init => LifecycleEventSequenceBound
    BY <1>2, <1>3 DEF LifecycleEventSequenceBound, SequenceBound
<1> QED
    BY <1>6, <1>7

THEOREM NextEventSequenceAboveMutation ==
    ASSUME LifecycleAccounting
    PROVE NextEventSequence = mutationCount + 1
BY LifecycleAccounting DEF LifecycleAccounting, NextEventSequence

THEOREM ClaimEventRecordFresh ==
    ASSUME
        Mutation = "none",
        LifecycleAccounting,
        LifecycleEventSequenceBound
    PROVE \A w \in Workers :
          \A kind \in {"claim", "reclaim"} :
          \A token \in FreshTokenValues :
              ClaimEventRecord(w, kind, token) \notin claimEvents
<1>1 SUFFICES ASSUME
          NEW w \in Workers,
          NEW kind \in {"claim", "reclaim"},
          NEW token \in FreshTokenValues
      PROVE ClaimEventRecord(w, kind, token) \notin claimEvents
<1>2 (ClaimEventRecord(w, kind, token))[15] = NextEventSequence
    BY DEF ClaimEventRecord
<1>3 (ClaimEventRecord(w, kind, token))[15] = mutationCount + 1
    BY <1>2, NextEventSequenceAboveMutation
<1>4 SequenceBound(claimEvents, mutationCount, 15)
    BY LifecycleEventSequenceBound DEF LifecycleEventSequenceBound
<1>5 ClaimEventRecord(w, kind, token) \notin claimEvents
    BY FreshBySequenceBound, <1>3, <1>4
<1> QED
    BY <1>5

THEOREM ProtectedMutationRecordFresh ==
    ASSUME
        Mutation = "none",
        LifecycleAccounting,
        LifecycleEventSequenceBound
    PROVE \A w \in Workers :
              ProtectedMutationRecord(w) \notin acceptedHistory
<1>1 SUFFICES ASSUME NEW w \in Workers
      PROVE ProtectedMutationRecord(w) \notin acceptedHistory
<1>2 (ProtectedMutationRecord(w))[20] = NextEventSequence
    BY DEF ProtectedMutationRecord
<1>3 (ProtectedMutationRecord(w))[20] = mutationCount + 1
    BY <1>2, NextEventSequenceAboveMutation
<1>4 SequenceBound(acceptedHistory, mutationCount, 20)
    BY LifecycleEventSequenceBound DEF LifecycleEventSequenceBound
<1>5 ProtectedMutationRecord(w) \notin acceptedHistory
    BY FreshBySequenceBound, <1>3, <1>4
<1> QED
    BY <1>5

=============================================================================
