---------------- MODULE G09M3ClockSkewReducedTLC ----------------
EXTENDS G09M3LifecycleModelPredicates

(*
  TLC-safe experimental specification.
  This module is scoped to Mutation = "none" for acceptance runs.
  It intentionally leaves the canonical source Next untouched.
*)

ReducedNext ==
    \/ \E w \in Workers : \E op \in Ops \ {"none"} : StartRequest(w, op)
    \/ \E w \in Workers : AcquireSerializationPoint(w)
    \/ \E w \in Workers : ReleaseSerializationPoint(w)
    \/ \E w \in Workers : \E token \in FreshTokenValues : InitialClaim(w, token)
    \/ \E w \in Workers : \E token \in FreshTokenValues : Reclaim(w, token)
    \/ \E w \in Workers : RejectClaim(w)
    \/ \E w \in Workers : \E token \in FreshTokenValues : CompetingReclaim(w, token)
    \/ \E w \in Workers : ApplyProtectedTransition(w)
    \/ \E w \in Workers : RejectProtectedTransition(w)
    \/ AcquireSerializationBlocker
    \/ ReleaseSerializationBlocker
    \/ AdvancePersistenceTime
    \/ AdvanceLifecycleVersion

ReducedSpec == Init /\ [][ReducedNext]_vars

=============================================================================
