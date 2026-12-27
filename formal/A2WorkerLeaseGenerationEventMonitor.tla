---------------- MODULE A2WorkerLeaseGenerationEventMonitor ----------------
EXTENDS A2WorkerLeaseGeneration

(*
  Compact proof-only monitors for historical Claim Event predicates.
  Unlike the full ghostClaimEvents set, these variables retain only whether
  every event observed so far satisfied each event-local safety predicate.
  They are auxiliary state and are not consulted by any operational A2 guard.
*)

VARIABLES
    ghostAllClaimEventsAdvanceExactlyOnce,
    ghostAllClaimEventsWellFormed,
    ghostAllInitialClaimsFromReady

monitorVars ==
    <<vars,
      ghostAllClaimEventsAdvanceExactlyOnce,
      ghostAllClaimEventsWellFormed,
      ghostAllInitialClaimsFromReady>>

InitMonitor ==
    /\ Init
    /\ ghostAllClaimEventsAdvanceExactlyOnce = TRUE
    /\ ghostAllClaimEventsWellFormed = TRUE
    /\ ghostAllInitialClaimsFromReady = TRUE

ClaimEventAdvancesExactlyOnceFor(e) ==
    e[2] = e[1] + 1

ClaimEventWellFormedFor(e) ==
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

InitialClaimOnlyFromReadyFor(e) ==
    e[14] = "claim" => e[11] = "ready"

(*
  A2's only event-producing transitions change lastClaimEvent. The
  normalized A0/A2 action comparison must remain a prerequisite for relying
  on this trigger. Each monitor is a sticky conjunction over all emitted
  events, which is the finite-state fold of the corresponding universal
  predicate over the event history.
*)
NextMonitor ==
    /\ Next
    /\ ghostAllClaimEventsAdvanceExactlyOnce' =
         IF lastClaimEvent' # lastClaimEvent
         THEN ghostAllClaimEventsAdvanceExactlyOnce
              /\ ClaimEventAdvancesExactlyOnceFor(lastClaimEvent')
         ELSE ghostAllClaimEventsAdvanceExactlyOnce
    /\ ghostAllClaimEventsWellFormed' =
         IF lastClaimEvent' # lastClaimEvent
         THEN ghostAllClaimEventsWellFormed
              /\ ClaimEventWellFormedFor(lastClaimEvent')
         ELSE ghostAllClaimEventsWellFormed
    /\ ghostAllInitialClaimsFromReady' =
         IF lastClaimEvent' # lastClaimEvent
         THEN ghostAllInitialClaimsFromReady
              /\ InitialClaimOnlyFromReadyFor(lastClaimEvent')
         ELSE ghostAllInitialClaimsFromReady

SpecMonitor ==
    InitMonitor /\ [][NextMonitor]_monitorVars

AllClaimEventsAdvanceExactlyOnce ==
    ghostAllClaimEventsAdvanceExactlyOnce

AllClaimEventsWellFormed ==
    ghostAllClaimEventsWellFormed

AllInitialClaimsFromReady ==
    ghostAllInitialClaimsFromReady

=============================================================================
