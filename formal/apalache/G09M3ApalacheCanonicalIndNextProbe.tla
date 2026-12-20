---------------- MODULE G09M3ApalacheCanonicalIndNextProbe ----------------
EXTENDS G09M3ApalacheCanonicalPreflight

(* Apalache's IndNext check uses the invariant as --init. For set-valued
   variables, SUBSET is semantically correct but is not an assignment
   candidate for TransitionFinder. These two equivalent membership forms
   precede the original invariant so Apalache can extract initial assignments.
   No canonical state predicate, transition, or invariant is changed. *)
ApalacheSetInitAssignments ==
    /\ acceptedHistory \in SUBSET
       (Workers \X {"worker-service"} \X (0..MaxGeneration) \X
        ({NoToken} \cup TokenValues) \X (0..MaxTime) \X (0..(MaxTime + LeaseDuration)) \X
        (0..1) \X (0..MaxGeneration) \X ({NoToken} \cup TokenValues) \X
        (0..1) \X WorkStates \X WorkStates \X {"tenant-A", "tenant-B"} \X
        {"installation-A", "installation-B"} \X (0..MaxTime) \X
        (0..MaxTime) \X ProtectedOps \X (0..MaxGeneration) \X (1..10) \X (1..12))
    /\ claimEvents \in SUBSET
       ((0..MaxGeneration) \X (1..MaxGeneration) \X Workers \X
        {"worker-service"} \X ({NoToken} \cup TokenValues) \X TokenValues \X
        (0..MaxTime) \X (0..(MaxTime + LeaseDuration)) \X
        (1..(MaxTime + LeaseDuration)) \X (0..1) \X WorkStates \X
        {"tenant-A"} \X {"installation-A"} \X {"claim", "reclaim"} \X (1..12))

ApalacheInvariantInitProbe ==
    ApalacheSetInitAssignments /\ ApalacheInvariant

=============================================================================
