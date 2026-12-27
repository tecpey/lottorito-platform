---------------------- MODULE G09M3ProjectionGuardReduction ----------------------
EXTENDS G09M3WorkerLeaseGeneration

(*
This is a finite, isolated guard-reduction check.
It does not configure TLC VIEW and does not change the canonical model.
*)

VisibleState ==
    <<workState, claimGeneration, generationHighWater, claimOwner, claimToken,
      leaseExpiry, lifecycleVersion, persistenceTime, workerGeneration,
      workerToken, workerLifecycle, requestState, requestWorker, requestOp,
      requestGeneration, requestToken, requestLifecycle, requestExpectedState,
      requestTenant, requestInstallation, requestStartTime, lockAcquireTime,
      lockOwner, blockerAvailable, mutationCount, lastGuardFailed,
      lastFailureMutationCount, acceptedHistory, claimEvents>>

HeartbeatGuardReduced(w) ==
    /\ OwnerGuard(w)
    /\ ExpectedStateGuard("claimed")
    /\ workState = "claimed"
    /\ GenerationGuard(requestGeneration)
    /\ TokenGuard(requestToken)
    /\ LifecycleGuard(requestLifecycle)
    /\ TenantGuard(requestTenant)
    /\ InstallationGuard(requestInstallation)
    /\ LeaseGuard(persistenceTime)

HeartbeatGuardNoneEquivalent ==
    \A w \in Workers : HeartbeatGuard(w) = HeartbeatGuardReduced(w)

GuardCheckInit ==
    /\ workState = "claimed"
    /\ claimGeneration = 1
    /\ generationHighWater = 1
    /\ claimOwner = "worker-service"
    /\ claimToken = "claim-token-alpha"
    /\ leaseExpiry \in 0..(MaxTime + LeaseDuration)
    /\ lifecycleVersion = 0
    /\ persistenceTime \in 0..MaxTime
    /\ workerClock \in [Workers -> ((-1)..1)]
    /\ workerGeneration = [w \in Workers |-> 0]
    /\ workerToken = [w \in Workers |-> NoToken]
    /\ workerLifecycle = [w \in Workers |-> 0]
    /\ requestState = "locked"
    /\ requestWorker = W0
    /\ requestOp = "heartbeat"
    /\ requestGeneration = 1
    /\ requestToken = "claim-token-alpha"
    /\ requestLifecycle = 0
    /\ requestExpectedState = "claimed"
    /\ requestTenant = TenantID
    /\ requestInstallation = InstallationID
    /\ requestStartTime = 0
    /\ requestPreLockValid \in BOOLEAN
    /\ lockAcquireTime = 0
    /\ lockOwner = W0
    /\ blockerAvailable = TRUE
    /\ mutationCount = 0
    /\ lastGuardFailed = FALSE
    /\ lastFailureMutationCount = 0
    /\ acceptedHistory = {}
    /\ claimEvents = {}

GuardCheckNext == UNCHANGED vars
GuardCheckSpec == GuardCheckInit /\ [][GuardCheckNext]_vars

=============================================================================
