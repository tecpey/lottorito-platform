---------------- MODULE G09M3ApalacheCanonicalPreflight ----------------
EXTENDS G09M3LifecycleAccountingTLC

(* Explicit constant initialization is required: Apalache parses ASSUME,
   but does not propagate ASSUME constraints to the SMT solver. *)
ApalacheConstInit ==
    /\ Workers = {"W0", "W1"}
    /\ LeaseDuration = 2
    /\ Mutation = "none"
    /\ Cardinality(Workers) = 2
    /\ LeaseDuration = 2
    /\ Mutation \in Mutations

ApalacheWorkerClockConstInit ==
    /\ Workers = {"W0", "W1"}
    /\ LeaseDuration = 2
    /\ Mutation = "worker_clock"
    /\ Cardinality(Workers) = 2
    /\ LeaseDuration = 2
    /\ Mutation \in Mutations

(* Equivalent bounded-check form of LifecycleEventSequenceComplete.
   Avoids Apalache's unsupported dynamic integer range 1..N. *)
LifecycleEventSequenceCompleteApalache ==
    LET n == Cardinality(claimEvents) + Cardinality(acceptedHistory)
    IN
        /\ Cardinality(LifecycleEventSequences) = n
        /\ \A s \in LifecycleEventSequences : s >= 1 /\ s <= n

ApalacheInvariant ==
    /\ TypeOK
    /\ VisibleLifecycleInvariant
    /\ RequestLockCoherence
    /\ SingleClaimOwner
    /\ HeartbeatDoesNotAdvanceGeneration
    /\ EveryAcceptedMutationWasAuthorized
    /\ GuardFailureHasZeroMutation
    /\ LeaseNeverRenewedAfterExpiry
    /\ GenerationHighWaterNeverRegresses
    /\ ClaimAdvancesExactlyOnce
    /\ ClaimEventWellFormed
    /\ InitialClaimOnlyFromReady
    /\ ClaimTokenNeverReused
    /\ ClaimEventCountMatchesGeneration
    /\ LifecycleEventSequenceUnique
    /\ LifecycleEventSequenceCompleteApalache
    /\ ClaimTokenIsLatest
    /\ NewClaimHasCurrentOwnerAndToken

=============================================================================
