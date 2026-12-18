---------------- MODULE G09M3SetWorkerClockSkewFactorizationProof ----------------
EXTENDS G09M3StartRequestFactorizationProof

(*
  SetWorkerClockSkew changes only the hidden workerClock component.
  Its projection over the 29 visible variables is a stuttering action.
*)

VisibleVars ==
    <<workState, claimGeneration, generationHighWater, claimOwner, claimToken,
      leaseExpiry, lifecycleVersion, persistenceTime, workerGeneration,
      workerToken, workerLifecycle, requestState, requestWorker, requestOp,
      requestGeneration, requestToken, requestLifecycle, requestExpectedState,
      requestTenant, requestInstallation, requestStartTime, lockAcquireTime,
      lockOwner, blockerAvailable, mutationCount, lastGuardFailed,
      lastFailureMutationCount, acceptedHistory, claimEvents>>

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
