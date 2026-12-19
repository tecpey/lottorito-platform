---------------- MODULE G09M3HeartbeatGuardSpecializationProof ----------------
EXTENDS G09M3WorkerLeaseGeneration

(*
  This companion proof is deliberately scoped to the pinned baseline
  configuration. It does not alter the canonical A0 model.
*)
HeartbeatGuardVisible(w) ==
    /\ OwnerGuard(w)
    /\ ExpectedStateGuard("claimed")
    /\ workState = "claimed"
    /\ GenerationGuard(requestGeneration)
    /\ TokenGuard(requestToken)
    /\ LifecycleGuard(requestLifecycle)
    /\ TenantGuard(requestTenant)
    /\ InstallationGuard(requestInstallation)
    /\ LeaseGuard(persistenceTime)

(* The local assumption is part of the theorem context, not a module-level axiom. *)
THEOREM HeartbeatGuardSpecialization ==
    ASSUME Mutation = "none"
    PROVE \A w \in Workers :
        HeartbeatGuard(w) = HeartbeatGuardVisible(w)
BY DEF HeartbeatGuard, HeartbeatGuardVisible


ProtectedTransitionGuardVisible(w) ==
    CASE requestOp = "heartbeat" -> HeartbeatGuardVisible(w)
      [] requestOp = "complete" -> CompleteGuard(w)
      [] requestOp = "retry" -> ScheduleRetryGuard(w)
      [] requestOp = "park" -> WorkerParkGuard(w)
      [] OTHER -> FALSE

(* Reuse the proved heartbeat lemma at the dispatch-guard boundary. *)
THEOREM ProtectedTransitionGuardSpecialization ==
    ASSUME Mutation = "none"
    PROVE \A w \in Workers :
        ProtectedTransitionGuard(w) = ProtectedTransitionGuardVisible(w)
BY HeartbeatGuardSpecialization
   DEF ProtectedTransitionGuard, ProtectedTransitionGuardVisible


=============================================================================
