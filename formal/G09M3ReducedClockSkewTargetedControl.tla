---------------- MODULE G09M3ReducedClockSkewTargetedControl ----------------
EXTENDS G09M3ClockSkewReducedTLC

(* Same W0-only state constraint as the canonical targeted control. *)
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
