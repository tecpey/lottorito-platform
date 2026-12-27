---------------- MODULE G09M3SetWorkerClockSkewFactorizationProof ----------------
EXTENDS G09M3StartRequestFactorizationProof, G09M3LifecycleModelPredicates

(*
  SetWorkerClockSkew changes only the hidden workerClock component.
  Its projection over the 29 visible variables is a stuttering action.
*)

SetWorkerClockSkewProjected(w, skew) ==
    /\ w \in Workers
    /\ skew \in (-1)..1
    /\ UNCHANGED VisibleVars

THEOREM SetWorkerClockSkewFactorization ==
    \A w \in Workers : \A skew \in (-1)..1 :
        SetWorkerClockSkew(w, skew) =
          (SetWorkerClockSkewProjected(w, skew)
           /\ workerClock' = [workerClock EXCEPT ![w] = skew]
           /\ UNCHANGED requestPreLockValid)
BY DEF SetWorkerClockSkew, SetWorkerClockSkewProjected, VisibleVars

THEOREM SetWorkerClockSkewPreservesTypeOK ==
    \A w \in Workers : \A skew \in (-1)..1 :
        TypeOK /\ SetWorkerClockSkew(w, skew) => TypeOK'
BY DEF TypeOK, SetWorkerClockSkew, VisibleVars

=============================================================================
