---------------- MODULE G09M3LifecycleAccountingProof ----------------
EXTENDS G09M3WorkerLeaseGeneration

(*
  Proof candidate for the pinned baseline Mutation = "none".
  This module does not modify A0, TLC configurations, or VIEW settings.

  The strengthening is:
    LifecycleAccounting ==
      mutationCount = Cardinality(acceptedHistory) + Cardinality(claimEvents)

    LifecycleEventSequenceBound ==
      every stored event sequence is <= mutationCount.

  The freshness argument is deliberately decomposed: first establish that
  NextEventSequence is mutationCount + 1, then use the sequence-bound
  invariant to rule out membership of a newly constructed event record.
*)

LifecycleAccounting ==
    mutationCount =
      Cardinality(acceptedHistory) + Cardinality(claimEvents)

LifecycleEventSequenceBound ==
    /\ \A e \in claimEvents : e[15] <= mutationCount
    /\ \A e \in acceptedHistory : e[20] <= mutationCount

THEOREM LifecycleAccountingInitialization ==
    ASSUME Mutation = "none"
    PROVE Init => LifecycleAccounting /\ LifecycleEventSequenceBound
<1>1 Init => mutationCount = 0
    BY DEF Init
<1>2 Init => acceptedHistory = {}
    BY DEF Init
<1>3 Init => claimEvents = {}
    BY DEF Init
<1>4 Init => LifecycleAccounting
    BY <1>1, <1>2, <1>3
       DEF LifecycleAccounting, Cardinality
<1>5 Init => LifecycleEventSequenceBound
    BY <1>2, <1>3 DEF LifecycleEventSequenceBound
<1> QED
    BY <1>4, <1>5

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
<1>4 SUFFICES ASSUME
          ClaimEventRecord(w, kind, token) \in claimEvents
      PROVE FALSE
<2>1 (ClaimEventRecord(w, kind, token))[15] <= mutationCount
    BY <1>4, LifecycleEventSequenceBound
       DEF LifecycleEventSequenceBound
<2> QED
    BY <1>3, <2>1
<1> QED
    BY <1>4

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
<1>4 SUFFICES ASSUME ProtectedMutationRecord(w) \in acceptedHistory
      PROVE FALSE
<2>1 (ProtectedMutationRecord(w))[20] <= mutationCount
    BY <1>4, LifecycleEventSequenceBound
       DEF LifecycleEventSequenceBound
<2> QED
    BY <1>3, <2>1
<1> QED
    BY <1>4

=============================================================================
