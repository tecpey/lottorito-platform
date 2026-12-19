---------------- MODULE G09M3LifecycleAccountingProof ----------------
EXTENDS G09M3WorkerLeaseGeneration

(*
  Proof candidate for the pinned baseline Mutation = "none".
  This module does not modify A0, TLC configurations, or VIEW settings.

  The intended strengthening is:
    LifecycleAccounting ==
      mutationCount = Cardinality(acceptedHistory) + Cardinality(claimEvents)

  LifecycleEventSequenceBound ties every already-recorded event sequence
  to the current mutationCount. Together, these facts make the next sequence
  (computed by NextEventSequence) strictly greater than every recorded one.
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
BY DEF Init, LifecycleAccounting, LifecycleEventSequenceBound

THEOREM ClaimEventRecordFresh ==
    ASSUME
        Mutation = "none",
        LifecycleAccounting,
        LifecycleEventSequenceBound
    PROVE \A w \in Workers :
          \A kind \in {"claim", "reclaim"} :
          \A token \in FreshTokenValues :
              ClaimEventRecord(w, kind, token) \notin claimEvents
BY LifecycleAccounting,
   LifecycleEventSequenceBound
   DEF ClaimEventRecord, NextEventSequence

THEOREM ProtectedMutationRecordFresh ==
    ASSUME
        Mutation = "none",
        LifecycleAccounting,
        LifecycleEventSequenceBound
    PROVE \A w \in Workers :
              ProtectedMutationRecord(w) \notin acceptedHistory
BY LifecycleAccounting,
   LifecycleEventSequenceBound
   DEF ProtectedMutationRecord, NextEventSequence

=============================================================================
