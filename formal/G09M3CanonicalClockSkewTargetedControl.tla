---------------- MODULE G09M3CanonicalClockSkewTargetedControl ----------------
EXTENDS G09M3LifecycleAccountingTLC

(* Restrict the diagnostic to the W0-only counterexample shape while retaining
   the source model's required two-worker constant domain. *)
NoW1Activity ==
    /\ workerGeneration["W1"] = 0
    /\ workerToken["W1"] = NoToken
    /\ workerLifecycle["W1"] = 0
    /\ workerClock["W1"] = 0
    /\ requestWorker # "W1"
    /\ lockOwner # "W1"
    /\ \A e \in claimEvents : e[3] # "W1"
    /\ \A e \in acceptedHistory : e[1] # "W1"

=============================================================================
