---------------- MODULE G09M3StartRequestFactorizationProof ----------------
EXTENDS G09M3ProtectedActionFactorizationProof

(*
  StartRequest has a distinct hidden-state extension:
  workerClock is preserved, while requestPreLockValid' is computed from
  the current workerClock value. The projected visible relation must not
  mention either hidden variable.
*)

StartRequestProjected(w, op) ==
    /\ w \in Workers
    /\ op \in Ops \ {"none"}
    /\ requestState = "idle"
    /\ requestWorker = NoOwner
    /\ (op = "initial_claim" \/ op = "reclaim" \/ workerGeneration[w] > 0)
    /\ requestState' = "waiting"
    /\ requestWorker' = w
    /\ requestOp' = op
    /\ requestGeneration' =
         IF Mutation = "stale_generation" /\ op \in ProtectedOps
         THEN workerGeneration[w] - 1 ELSE workerGeneration[w]
    /\ requestToken' =
         IF Mutation = "wrong_token" /\ op \in ProtectedOps
         THEN WrongToken(workerToken[w]) ELSE workerToken[w]
    /\ requestLifecycle' = workerLifecycle[w]
    /\ requestExpectedState' =
         CASE op = "initial_claim" -> InitialClaimSourceState
           [] op = "reclaim" -> ReclaimSourceState
           [] OTHER -> "claimed"
    /\ requestTenant' =
         IF Mutation = "wrong_tenant" /\ op \in ProtectedOps
         THEN "tenant-B" ELSE TenantID
    /\ requestInstallation' =
         IF Mutation = "wrong_installation" /\ op \in ProtectedOps
         THEN "installation-B" ELSE InstallationID
    /\ requestStartTime' = persistenceTime
    /\ lastGuardFailed' = FALSE
    /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner,
       claimToken, leaseExpiry, lifecycleVersion, persistenceTime,
       workerGeneration, workerToken, workerLifecycle, lockAcquireTime, lockOwner,
       blockerAvailable, mutationCount, lastFailureMutationCount, acceptedHistory,
       claimEvents>>

THEOREM StartRequestFactorization ==
    \A w \in Workers : \A op \in (Ops \ {"none"}) :
        StartRequest(w, op) =
          (StartRequestProjected(w, op)
           /\ UNCHANGED workerClock
           /\ requestPreLockValid' =
                (persistenceTime + workerClock[w] < leaseExpiry))
BY DEF StartRequest, StartRequestProjected

THEOREM StartRequestHiddenExtensionTypeOK ==
    \A w \in Workers :
      TypeOK =>
        ((UNCHANGED workerClock
          /\ requestPreLockValid' =
               (persistenceTime + workerClock[w] < leaseExpiry))
         =>
         (workerClock' \in [Workers -> ((-1)..1)]
          /\ requestPreLockValid' \in BOOLEAN))
BY DEF TypeOK

THEOREM StartRequestPreservesTypeOK ==
    \A w \in Workers : \A op \in (Ops \ {"none"}) :
        TypeOK /\ StartRequest(w, op) => TypeOK'
BY DEF TypeOK, StartRequest, WrongToken, Ops, ProtectedOps,
       RequestStates, WorkStates, TokenValues, Mutations,
       InitialClaimSourceState, ReclaimSourceState, TenantID,
       InstallationID, NoOwner, NoToken, MaxTime, MaxGeneration

=============================================================================
