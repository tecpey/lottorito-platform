---------------- MODULE G09M3CanonicalClockSkewTargetedControl ----------------
EXTENDS G09M3LifecycleAccountingTLC

(* Restrict the diagnostic to the single-active-worker counterexample shape.
   Keep the source-required two-worker domain and preserve either worker's
   symmetric ability to realize the same witness. *)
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
