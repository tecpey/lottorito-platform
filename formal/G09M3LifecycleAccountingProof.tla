---------------- MODULE G09M3LifecycleAccountingProof ----------------
EXTENDS G09M3WorkerLeaseGeneration, G09M3SequenceFreshnessLemma

(*
  Proof candidate for the pinned baseline Mutation = "none".
  This module does not modify A0, TLC configurations, or VIEW settings.

  LifecycleAccounting relates the source mutation counter to the two
  independently recorded event sets. LifecycleEventSequenceBound captures
  the ordering needed to prove freshness of the next event record.
*)

LifecycleAccounting ==
    mutationCount =
      Cardinality(acceptedHistory) + Cardinality(claimEvents)

LifecycleEventSequenceBound ==
    /\ \A e \in claimEvents : e[15] <= mutationCount
    /\ \A e \in acceptedHistory : e[20] <= mutationCount

LifecycleEventSequenceTyped ==
    /\ \A e \in claimEvents : e[15] \in Int
    /\ \A e \in acceptedHistory : e[20] \in Int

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
    BY <1>2, <1>3 DEF LifecycleEventSequenceBound
<1> QED
    BY <1>6, <1>7

THEOREM NextEventSequenceAboveMutation ==
    ASSUME LifecycleAccounting
    PROVE NextEventSequence = mutationCount + 1
BY LifecycleAccounting DEF LifecycleAccounting, NextEventSequence

THEOREM ClaimEventRecordFresh ==
    ASSUME
        Mutation = "none",
        mutationCount \in Int,
        NextEventSequence \in Int,
        LifecycleAccounting,
        LifecycleEventSequenceBound
    PROVE \A w \in Workers :
          \A kind \in {"claim", "reclaim"} :
          \A token \in FreshTokenValues :
              ClaimEventRecord(w, kind, token) \notin claimEvents
BY FreshBySequenceBound,
   LifecycleEventSequenceBound,
   NextEventSequenceAboveMutation
   DEF ClaimEventRecord, NextEventSequence, LifecycleEventSequenceBound

THEOREM ProtectedMutationRecordFresh ==
    ASSUME
        Mutation = "none",
        mutationCount \in Int,
        NextEventSequence \in Int,
        LifecycleAccounting,
        LifecycleEventSequenceBound
    PROVE \A w \in Workers :
              ProtectedMutationRecord(w) \notin acceptedHistory
BY FreshBySequenceBound,
   LifecycleEventSequenceBound,
   NextEventSequenceAboveMutation
   DEF ProtectedMutationRecord, NextEventSequence, LifecycleEventSequenceBound

=============================================================================
