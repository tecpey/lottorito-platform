---------------- MODULE G09M3ApalacheCanonicalAssignmentIsolation ----------------
EXTENDS G09M3ApalacheCanonicalPreflight

(* Diagnostic-only operators. Each exposes exactly one canonical action family
   under the same fixed constant initializer. No transition is rewritten. *)
ApalacheNoInvariant == TRUE
Diag_StartRequest == \E w \in Workers : \E op \in Ops \ {"none"} : StartRequest(w, op)
Diag_AcquireSerializationPoint == \E w \in Workers : AcquireSerializationPoint(w)
Diag_ReleaseSerializationPoint == \E w \in Workers : ReleaseSerializationPoint(w)
Diag_InitialClaim == \E w \in Workers : \E token \in FreshTokenValues : InitialClaim(w, token)
Diag_Reclaim == \E w \in Workers : \E token \in FreshTokenValues : Reclaim(w, token)
Diag_RejectClaim == \E w \in Workers : RejectClaim(w)
Diag_CompetingReclaim == \E w \in Workers : \E token \in FreshTokenValues : CompetingReclaim(w, token)
Diag_ApplyProtectedTransition == \E w \in Workers : ApplyProtectedTransition(w)
Diag_RejectProtectedTransition == \E w \in Workers : RejectProtectedTransition(w)
Diag_AcquireSerializationBlocker == AcquireSerializationBlocker
Diag_ReleaseSerializationBlocker == ReleaseSerializationBlocker
Diag_AdvancePersistenceTime == AdvancePersistenceTime
Diag_SetWorkerClockSkew == \E w \in Workers : \E skew \in (-1)..1 : SetWorkerClockSkew(w, skew)
Diag_AdvanceLifecycleVersion == AdvanceLifecycleVersion

=============================================================================
