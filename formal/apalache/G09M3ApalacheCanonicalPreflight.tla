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
    /\ LifecycleEventSequenceComplete
    /\ ClaimTokenIsLatest
    /\ NewClaimHasCurrentOwnerAndToken

=============================================================================
