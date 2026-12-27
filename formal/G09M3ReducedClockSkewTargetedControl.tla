---------------- MODULE G09M3ReducedClockSkewTargetedControl ----------------
EXTENDS G09M3ClockSkewReducedTLC

(* Identical state constraint to the canonical targeted control. *)
ActiveWorkers ==
    {w \in Workers :
        workerGeneration[w] > 0
        \/ workerToken[w] # NoToken
        \/ workerLifecycle[w] > 0
        \/ workerClock[w] # 0}
    \cup {e[3] : e \in claimEvents}
    \cup {e[1] : e \in acceptedHistory}

NoOtherWorkerActivity ==
    /\ Cardinality(ActiveWorkers) <= 1
    /\ (requestWorker = NoOwner \/ ActiveWorkers = {} \/ requestWorker \in ActiveWorkers)
    /\ (lockOwner \in {NoOwner, "external"} \/ ActiveWorkers = {} \/ lockOwner \in ActiveWorkers)

=============================================================================
