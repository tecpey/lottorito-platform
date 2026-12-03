---------------- MODULE A2WorkerLeaseGenerationHistory ----------------
EXTENDS A2WorkerLeaseGeneration

(*
  Proof-only augmentation of the compact A2 model.
  ghostClaimEvents is not operational state: no A2 guard or actual-state
  transition may depend on it. It records the full event payload solely
  to recover A0's historical predicates and establish the A0/A2 relation.
*)

VARIABLE ghostClaimEvents

varsH == <<vars, ghostClaimEvents>>

InitH ==
    /\ Init
    /\ ghostClaimEvents = {}

(*
  In A2, only InitialClaim, Reclaim, and CompetingReclaim may change
  lastClaimEvent. Each increments claimGeneration and emits a distinct
  record. All other actions leave lastClaimEvent unchanged.
  The history variable records the post-state event on exactly those steps.
*)
NextH ==
    /\ Next
    /\ ghostClaimEvents' =
         IF lastClaimEvent' # lastClaimEvent
         THEN ghostClaimEvents \cup {lastClaimEvent'}
         ELSE ghostClaimEvents

SpecH == InitH /\ [][NextH]_varsH

GhostHistoryTypeOK ==
    ghostClaimEvents \subseteq
       ((0..MaxGeneration) \X (1..MaxGeneration) \X Workers \X
        {"worker-service"} \X ({NoToken} \cup TokenValues) \X TokenValues \X
        (0..MaxTime) \X (0..(MaxTime + LeaseDuration)) \X
        (1..(MaxTime + LeaseDuration)) \X (0..1) \X WorkStates \X
        {"tenant-A"} \X {"installation-A"} \X {"claim", "reclaim"} \X
        (1..(MaxGeneration + 10)))

LatestGhostEvent ==
    IF ghostClaimEvents = {}
    THEN NoClaimEvent
    ELSE CHOOSE e \in ghostClaimEvents :
           \A other \in ghostClaimEvents : e[15] >= other[15]

(*
  This is the explicit projection relation between the proof-only history
  and A2's compact summaries. It is a checked invariant, not an assumption.
*)
GhostHistoryProjection ==
    /\ claimEventCount = Cardinality(ghostClaimEvents)
    /\ consumedClaimTokens = {e[6] : e \in ghostClaimEvents}
    /\ claimEventSequences = {e[15] : e \in ghostClaimEvents}
    /\ lastClaimEvent = LatestGhostEvent

(*
  Historical A0 predicates, evaluated over every full record in the
  auxiliary history, rather than only over A2's latest-event snapshot.
*)
A0ClaimAdvancesExactlyOnce ==
    \A e \in ghostClaimEvents : e[2] = e[1] + 1

A0ClaimEventWellFormed ==
    \A e \in ghostClaimEvents :
        /\ e[2] = e[1] + 1
        /\ e[4] = "worker-service"
        /\ e[5] # e[6]
        /\ e[6] \in TokenValues
        /\ e[7] < e[9]
        /\ e[12] = TenantID
        /\ e[13] = InstallationID
        /\ IF e[14] = "claim"
              THEN TRUE
              ELSE e[11] = "claimed" /\ e[7] >= e[8]

A0InitialClaimOnlyFromReady ==
    \A e \in ghostClaimEvents :
        e[14] = "claim" => e[11] = "ready"

A0ClaimTokenNeverReused ==
    \A e1, e2 \in ghostClaimEvents :
        e1[2] # e2[2] => e1[6] # e2[6]

A0ClaimEventCountMatchesGeneration ==
    Cardinality(ghostClaimEvents) = claimGeneration

A0LifecycleEventSequences ==
    {e[15] : e \in ghostClaimEvents}
      \cup {e[20] : e \in acceptedHistory}

A0LifecycleEventSequenceUnique ==
    /\ \A c1, c2 \in ghostClaimEvents :
          c1 # c2 => c1[15] # c2[15]
    /\ \A a1, a2 \in acceptedHistory :
          a1 # a2 => a1[20] # a2[20]
    /\ \A c \in ghostClaimEvents, a \in acceptedHistory :
          c[15] # a[20]

A0LifecycleEventSequenceComplete ==
    A0LifecycleEventSequences =
        1..(Cardinality(ghostClaimEvents) + Cardinality(acceptedHistory))

A0ClaimTokenIsLatest ==
    /\ (workState = "ready" /\ claimGeneration = 0 => claimToken = NoToken)
    /\ (workState = "claimed" =>
          \E e \in ghostClaimEvents :
              e[2] = claimGeneration /\ e[6] = claimToken)
    /\ (workState \in {"completed", "quarantined"} => claimToken = NoToken)

(*
  The following invariant states the intended action-local condition:
  event count, token summary, sequence summary, and latest snapshot must
  agree with the reconstructed full history at every reached state.
*)
A0A2HistoryCoherence ==
    /\ GhostHistoryTypeOK
    /\ GhostHistoryProjection
    /\ A0ClaimAdvancesExactlyOnce
    /\ A0ClaimEventWellFormed
    /\ A0InitialClaimOnlyFromReady
    /\ A0ClaimTokenNeverReused
    /\ A0ClaimEventCountMatchesGeneration
    /\ A0LifecycleEventSequenceUnique
    /\ A0LifecycleEventSequenceComplete
    /\ A0ClaimTokenIsLatest

=============================================================================
