---------------- MODULE A1WorkerLeaseGeneration ----------------
EXTENDS Naturals, Integers, FiniteSets, TLC

CONSTANTS
    Workers,
    LeaseDuration,
    Mutation

Ops == {"none", "initial_claim", "reclaim", "heartbeat",
        "complete", "retry", "park"}
RequestStates == {"idle", "waiting", "locked"}
WorkStates == {"ready", "claimed", "completed", "quarantined"}
Mutations == {"none", "prelock_time", "worker_clock", "stale_generation",
              "wrong_token", "wrong_tenant", "wrong_installation",
              "stale_lifecycle", "stale_state", "expired_heartbeat",
              "heartbeat_generation", "guard_mutates"}

ASSUME
    /\ Cardinality(Workers) = 2
    /\ LeaseDuration = 2
    /\ Mutation \in Mutations

TenantID == "tenant-A"
InstallationID == "installation-A"
PrincipalOf(w) == "worker-service"
NoOwner == "none"
NoWorker == "no-worker"
NoToken == "no-token"
TokenValues == {"claim-token-alpha", "claim-token-beta", "claim-token-gamma"}
NoAcceptedMutation ==
    <<NoWorker, "worker-service", 0, NoToken,
      0, 0, 0, 0, NoToken, 0, "ready", "ready", TenantID,
      InstallationID, 0, 0, "heartbeat", 0, 1, 1>>
WrongToken(t) ==
    IF t = "claim-token-alpha" THEN "claim-token-beta"
    ELSE "claim-token-alpha"
MaxGeneration == 2
MaxTime == 2
ProtectedOps == {"heartbeat", "complete", "retry", "park"}
WorkerPermutations == Permutations(Workers)

VARIABLES
    workState,
    claimGeneration,
    generationHighWater,
    claimOwner,
    claimToken,
    leaseExpiry,
    lifecycleVersion,
    persistenceTime,
    workerClock,
    workerGeneration,
    workerToken,
    workerLifecycle,
    requestState,
    requestWorker,
    requestOp,
    requestGeneration,
    requestToken,
    requestLifecycle,
    requestExpectedState,
    requestTenant,
    requestInstallation,
    requestStartTime,
    requestPreLockValid,
    lockAcquireTime,
    lockOwner,
    blockerAvailable,
    mutationCount,
    lastGuardFailed,
    lastFailureMutationCount,
    acceptedMutationCount,
    lastAcceptedMutation,
    claimEvents

vars ==
    <<workState, claimGeneration, generationHighWater, claimOwner, claimToken,
      leaseExpiry, lifecycleVersion, persistenceTime, workerClock,
      workerGeneration, workerToken, workerLifecycle, requestState, requestWorker,
      requestOp, requestGeneration, requestToken, requestLifecycle,
      requestExpectedState, requestTenant, requestInstallation, requestStartTime,
      requestPreLockValid, lockAcquireTime, lockOwner, blockerAvailable,
      mutationCount, lastGuardFailed, lastFailureMutationCount,
      acceptedMutationCount, lastAcceptedMutation, claimEvents>>

Init ==
    /\ workState = "ready"
    /\ claimGeneration = 0
    /\ generationHighWater = 0
    /\ claimOwner = NoOwner
    /\ claimToken = NoToken
    /\ leaseExpiry = 0
    /\ lifecycleVersion = 0
    /\ persistenceTime = 0
    /\ workerClock = [w \in Workers |-> 0]
    /\ workerGeneration = [w \in Workers |-> 0]
    /\ workerToken = [w \in Workers |-> NoToken]
    /\ workerLifecycle = [w \in Workers |-> 0]
    /\ requestState = "idle"
    /\ requestWorker = NoOwner
    /\ requestOp = "none"
    /\ requestGeneration = 0
    /\ requestToken = NoToken
    /\ requestLifecycle = 0
    /\ requestExpectedState = "ready"
    /\ requestTenant = TenantID
    /\ requestInstallation = InstallationID
    /\ requestStartTime = 0
    /\ requestPreLockValid = FALSE
    /\ lockAcquireTime = 0
    /\ lockOwner = NoOwner
    /\ blockerAvailable = TRUE
    /\ mutationCount = 0
    /\ lastGuardFailed = FALSE
    /\ lastFailureMutationCount = 0
    /\ acceptedMutationCount = 0
    /\ lastAcceptedMutation = NoAcceptedMutation
    /\ claimEvents = {}

InitialClaimSourceState == "ready"
ReclaimSourceState == "claimed"

ReclaimEligible ==
    /\ workState = ReclaimSourceState
    /\ persistenceTime >= leaseExpiry

UsedClaimTokens ==
    {e[6] : e \in claimEvents}

FreshTokenValues ==
    TokenValues \ UsedClaimTokens

NextEventSequence ==
    acceptedMutationCount + Cardinality(claimEvents) + 1

ClaimEventRecord(w, kind, token) ==
    <<claimGeneration, claimGeneration + 1, w, PrincipalOf(w),
      claimToken, token, persistenceTime, leaseExpiry,
      persistenceTime + LeaseDuration, lifecycleVersion, workState,
      TenantID, InstallationID, kind, NextEventSequence>>

StartRequest(w, op) ==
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
    /\ requestPreLockValid' = (persistenceTime + workerClock[w] < leaseExpiry)
    /\ lastGuardFailed' = FALSE
    /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner,
       claimToken, leaseExpiry, lifecycleVersion, persistenceTime, workerClock,
       workerGeneration, workerToken, workerLifecycle, lockAcquireTime, lockOwner,
       blockerAvailable, mutationCount, lastFailureMutationCount, acceptedMutationCount,
       claimEvents, lastAcceptedMutation>>

AcquireSerializationBlocker ==
    /\ lockOwner = NoOwner
    /\ blockerAvailable
    /\ lockOwner' = "external"
    /\ blockerAvailable' = FALSE
    /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner,
       claimToken, leaseExpiry, lifecycleVersion, persistenceTime, workerClock,
       workerGeneration, workerToken, workerLifecycle, requestState, requestWorker,
       requestOp, requestGeneration, requestToken, requestLifecycle,
       requestExpectedState, requestTenant, requestInstallation, requestStartTime,
       requestPreLockValid, lockAcquireTime, mutationCount, lastGuardFailed,
       lastFailureMutationCount, acceptedMutationCount, claimEvents, lastAcceptedMutation>>

ReleaseSerializationBlocker ==
    /\ lockOwner = "external"
    /\ lockOwner' = NoOwner
    /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner,
       claimToken, leaseExpiry, lifecycleVersion, persistenceTime, workerClock,
       workerGeneration, workerToken, workerLifecycle, requestState, requestWorker,
       requestOp, requestGeneration, requestToken, requestLifecycle,
       requestExpectedState, requestTenant, requestInstallation, requestStartTime,
       requestPreLockValid, lockAcquireTime, blockerAvailable, mutationCount,
       lastGuardFailed, lastFailureMutationCount, acceptedMutationCount, claimEvents, lastAcceptedMutation>>

AcquireSerializationPoint(w) ==
    /\ w \in Workers
    /\ lockOwner = NoOwner
    /\ requestState = "waiting"
    /\ requestWorker = w
    /\ lockOwner' = w
    /\ requestState' = "locked"
    /\ lockAcquireTime' = persistenceTime
    /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner,
       claimToken, leaseExpiry, lifecycleVersion, persistenceTime, workerClock,
       workerGeneration, workerToken, workerLifecycle, requestWorker, requestOp,
       requestGeneration, requestToken, requestLifecycle, requestExpectedState,
       requestTenant, requestInstallation, requestStartTime, requestPreLockValid,
       blockerAvailable, mutationCount, lastGuardFailed, lastFailureMutationCount,
       acceptedMutationCount, claimEvents, lastAcceptedMutation>>

ReleaseSerializationPoint(w) ==
    /\ w \in Workers
    /\ lockOwner = w
    /\ requestState = "locked"
    /\ requestWorker = w
    /\ lockOwner' = NoOwner
    /\ requestState' = "idle"
    /\ requestWorker' = NoOwner
    /\ requestOp' = "none"
    /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner,
       claimToken, leaseExpiry, lifecycleVersion, persistenceTime, workerClock,
       workerGeneration, workerToken, workerLifecycle, requestGeneration,
       requestToken, requestLifecycle, requestExpectedState, requestTenant,
       requestInstallation, requestStartTime, requestPreLockValid, lockAcquireTime,
       blockerAvailable, mutationCount, lastGuardFailed, lastFailureMutationCount,
       acceptedMutationCount, claimEvents, lastAcceptedMutation>>

(* The competing claimant can win the serialization point while the old
   request is still waiting. This atomic action models lock acquisition,
   reclaim commit and lock release as one linearized transition. *)
CompetingReclaim(w, token) ==
    /\ w \in Workers
    /\ token \in FreshTokenValues
    /\ requestState = "waiting"
    /\ requestWorker \in Workers \ {w}
    /\ lockOwner = NoOwner
    /\ workState = "claimed"
    /\ persistenceTime >= leaseExpiry
    /\ claimGeneration < MaxGeneration
    /\ mutationCount < 10
    /\ claimGeneration' = claimGeneration + 1
    /\ generationHighWater' = claimGeneration + 1
    /\ claimOwner' = PrincipalOf(w)
    /\ claimToken' = token
    /\ leaseExpiry' = persistenceTime + LeaseDuration
    /\ workState' = "claimed"
    /\ workerGeneration' = [workerGeneration EXCEPT ![w] = claimGeneration + 1]
    /\ workerToken' = [workerToken EXCEPT ![w] = token]
    /\ workerLifecycle' = [workerLifecycle EXCEPT ![w] = lifecycleVersion]
    /\ mutationCount' = mutationCount + 1
    /\ claimEvents' = claimEvents \cup {ClaimEventRecord(w, "reclaim", token)}
    /\ lastGuardFailed' = FALSE
    /\ UNCHANGED <<lifecycleVersion, persistenceTime, workerClock, requestState,
       requestWorker, requestOp, requestGeneration, requestToken, requestLifecycle,
       requestExpectedState, requestTenant, requestInstallation, requestStartTime,
       requestPreLockValid, lockAcquireTime, lockOwner, blockerAvailable,
       lastFailureMutationCount, acceptedMutationCount, lastAcceptedMutation>>

InitialClaimGuard(w) ==
    /\ (Mutation = "stale_state" \/ requestExpectedState = workState)
    /\ claimOwner = NoOwner
    /\ claimToken = NoToken
    /\ leaseExpiry = 0
    /\ claimGeneration < MaxGeneration
    /\ requestTenant = TenantID
    /\ requestInstallation = InstallationID

ReclaimGuard(w) ==
    /\ requestExpectedState = workState
    /\ ReclaimEligible
    /\ claimOwner # NoOwner
    /\ claimToken \in TokenValues
    /\ claimGeneration < MaxGeneration
    /\ requestTenant = TenantID
    /\ requestInstallation = InstallationID

InitialClaim(w, token) ==
    /\ w \in Workers
    /\ token \in FreshTokenValues
    /\ lockOwner = w
    /\ requestState = "locked"
    /\ requestWorker = w
    /\ requestOp = "initial_claim"
    /\ InitialClaimGuard(w)
    /\ mutationCount < 10
    /\ claimGeneration' = claimGeneration + 1
    /\ generationHighWater' = claimGeneration + 1
    /\ claimOwner' = PrincipalOf(w)
    /\ claimToken' = token
    /\ leaseExpiry' = persistenceTime + LeaseDuration
    /\ workState' = "claimed"
    /\ workerGeneration' = [workerGeneration EXCEPT ![w] = claimGeneration + 1]
    /\ workerToken' = [workerToken EXCEPT ![w] = token]
    /\ workerLifecycle' = [workerLifecycle EXCEPT ![w] = lifecycleVersion]
    /\ mutationCount' = mutationCount + 1
    /\ claimEvents' = claimEvents \cup {ClaimEventRecord(w, "claim", token)}
    /\ requestState' = "idle"
    /\ requestWorker' = NoOwner
    /\ requestOp' = "none"
    /\ lockOwner' = NoOwner
    /\ lastGuardFailed' = FALSE
    /\ UNCHANGED <<lifecycleVersion, persistenceTime, workerClock,
       requestGeneration, requestToken, requestLifecycle, requestExpectedState,
       requestTenant, requestInstallation, requestStartTime, requestPreLockValid,
       lockAcquireTime, blockerAvailable, lastFailureMutationCount, acceptedMutationCount, lastAcceptedMutation>>

Reclaim(w, token) ==
    /\ w \in Workers
    /\ token \in FreshTokenValues
    /\ lockOwner = w
    /\ requestState = "locked"
    /\ requestWorker = w
    /\ requestOp = "reclaim"
    /\ ReclaimGuard(w)
    /\ mutationCount < 10
    /\ claimGeneration' = claimGeneration + 1
    /\ generationHighWater' = claimGeneration + 1
    /\ claimOwner' = PrincipalOf(w)
    /\ claimToken' = token
    /\ leaseExpiry' = persistenceTime + LeaseDuration
    /\ workState' = "claimed"
    /\ workerGeneration' = [workerGeneration EXCEPT ![w] = claimGeneration + 1]
    /\ workerToken' = [workerToken EXCEPT ![w] = token]
    /\ workerLifecycle' = [workerLifecycle EXCEPT ![w] = lifecycleVersion]
    /\ mutationCount' = mutationCount + 1
    /\ claimEvents' = claimEvents \cup {ClaimEventRecord(w, "reclaim", token)}
    /\ requestState' = "idle"
    /\ requestWorker' = NoOwner
    /\ requestOp' = "none"
    /\ lockOwner' = NoOwner
    /\ lastGuardFailed' = FALSE
    /\ UNCHANGED <<lifecycleVersion, persistenceTime, workerClock,
       requestGeneration, requestToken, requestLifecycle, requestExpectedState,
       requestTenant, requestInstallation, requestStartTime, requestPreLockValid,
       lockAcquireTime, blockerAvailable, lastFailureMutationCount, acceptedMutationCount, lastAcceptedMutation>>

RejectClaim(w) ==
    /\ w \in Workers
    /\ lockOwner = w
    /\ requestState = "locked"
    /\ requestWorker = w
    /\ requestOp \in {"initial_claim", "reclaim"}
    /\ IF requestOp = "initial_claim"
          THEN ~InitialClaimGuard(w)
          ELSE ~ReclaimGuard(w)
    /\ requestState' = "idle"
    /\ requestWorker' = NoOwner
    /\ requestOp' = "none"
    /\ lockOwner' = NoOwner
    /\ lastGuardFailed' = TRUE
    /\ lastFailureMutationCount' = mutationCount
    /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner,
       claimToken, leaseExpiry, lifecycleVersion, persistenceTime, workerClock,
       workerGeneration, workerToken, workerLifecycle, requestGeneration,
       requestToken, requestLifecycle, requestExpectedState, requestTenant,
       requestInstallation, requestStartTime, requestPreLockValid, lockAcquireTime,
       blockerAvailable, mutationCount, acceptedMutationCount, claimEvents, lastAcceptedMutation>>

AdvancePersistenceTime ==
    /\ persistenceTime < MaxTime
    /\ persistenceTime' = persistenceTime + 1
    /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner,
       claimToken, leaseExpiry, lifecycleVersion, workerClock, workerGeneration,
       workerToken, workerLifecycle, requestState, requestWorker, requestOp,
       requestGeneration, requestToken, requestLifecycle, requestExpectedState,
       requestTenant, requestInstallation, requestStartTime, requestPreLockValid,
       lockAcquireTime, lockOwner, blockerAvailable, mutationCount, lastGuardFailed,
       lastFailureMutationCount, acceptedMutationCount, claimEvents, lastAcceptedMutation>>

SetWorkerClockSkew(w, skew) ==
    /\ w \in Workers
    /\ skew \in (-1)..1
    /\ workerClock' = [workerClock EXCEPT ![w] = skew]
    /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner,
       claimToken, leaseExpiry, lifecycleVersion, persistenceTime, workerGeneration,
       workerToken, workerLifecycle, requestState, requestWorker, requestOp,
       requestGeneration, requestToken, requestLifecycle, requestExpectedState,
       requestTenant, requestInstallation, requestStartTime, requestPreLockValid,
       lockAcquireTime, lockOwner, blockerAvailable, mutationCount, lastGuardFailed,
       lastFailureMutationCount, acceptedMutationCount, claimEvents, lastAcceptedMutation>>

AdvanceLifecycleVersion ==
    /\ lifecycleVersion < 1
    /\ lifecycleVersion' = lifecycleVersion + 1
    /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner,
       claimToken, leaseExpiry, persistenceTime, workerClock, workerGeneration,
       workerToken, workerLifecycle, requestState, requestWorker, requestOp,
       requestGeneration, requestToken, requestLifecycle, requestExpectedState,
       requestTenant, requestInstallation, requestStartTime, requestPreLockValid,
       lockAcquireTime, lockOwner, blockerAvailable, mutationCount, lastGuardFailed,
       lastFailureMutationCount, acceptedMutationCount, claimEvents, lastAcceptedMutation>>

OwnerGuard(w) == claimOwner = PrincipalOf(w)
ExpectedStateGuard(expectedState) == expectedState = workState
GenerationGuard(generation) == generation = claimGeneration
TokenGuard(token) == token = claimToken
LifecycleGuard(version) == version = lifecycleVersion
TenantGuard(tenant) == tenant = TenantID
InstallationGuard(installation) == installation = InstallationID
LeaseGuard(observedTime) == observedTime < leaseExpiry

HeartbeatGuard(w) ==
    /\ OwnerGuard(w)
    /\ ExpectedStateGuard("claimed")
    /\ workState = "claimed"
    /\ GenerationGuard(requestGeneration)
    /\ TokenGuard(requestToken)
    /\ LifecycleGuard(requestLifecycle)
    /\ TenantGuard(requestTenant)
    /\ InstallationGuard(requestInstallation)
    /\ IF Mutation = "prelock_time"
          THEN requestPreLockValid
       ELSE IF Mutation = "worker_clock"
          THEN LeaseGuard(persistenceTime + workerClock[w])
       ELSE IF Mutation = "expired_heartbeat"
          THEN TRUE
       ELSE LeaseGuard(persistenceTime)

CompleteGuard(w) ==
    /\ OwnerGuard(w)
    /\ ExpectedStateGuard("claimed")
    /\ workState = "claimed"
    /\ GenerationGuard(requestGeneration)
    /\ TokenGuard(requestToken)
    /\ LifecycleGuard(requestLifecycle)
    /\ TenantGuard(requestTenant)
    /\ InstallationGuard(requestInstallation)
    /\ LeaseGuard(persistenceTime)

ScheduleRetryGuard(w) ==
    /\ OwnerGuard(w)
    /\ ExpectedStateGuard("claimed")
    /\ workState = "claimed"
    /\ GenerationGuard(requestGeneration)
    /\ TokenGuard(requestToken)
    /\ LifecycleGuard(requestLifecycle)
    /\ TenantGuard(requestTenant)
    /\ InstallationGuard(requestInstallation)
    /\ LeaseGuard(persistenceTime)

WorkerParkGuard(w) ==
    /\ OwnerGuard(w)
    /\ ExpectedStateGuard("claimed")
    /\ workState = "claimed"
    /\ GenerationGuard(requestGeneration)
    /\ TokenGuard(requestToken)
    /\ LifecycleGuard(requestLifecycle)
    /\ TenantGuard(requestTenant)
    /\ InstallationGuard(requestInstallation)
    /\ LeaseGuard(persistenceTime)

ProtectedTransitionGuard(w) ==
    CASE requestOp = "heartbeat" -> HeartbeatGuard(w)
      [] requestOp = "complete" -> CompleteGuard(w)
      [] requestOp = "retry" -> ScheduleRetryGuard(w)
      [] requestOp = "park" -> WorkerParkGuard(w)
      [] OTHER -> FALSE

ProtectedMutationRecord(w) ==
    <<w, claimOwner, claimGeneration, claimToken, persistenceTime, leaseExpiry,
      lifecycleVersion, requestGeneration, requestToken, requestLifecycle,
      requestExpectedState, workState, requestTenant, requestInstallation,
      lockAcquireTime, requestStartTime, requestOp,
      IF Mutation = "heartbeat_generation" /\ requestOp = "heartbeat"
      THEN claimGeneration + 1 ELSE claimGeneration, mutationCount + 1,
      NextEventSequence>>

ApplyProtectedTransition(w) ==
    /\ w \in Workers
    /\ lockOwner = w
    /\ requestState = "locked"
    /\ requestWorker = w
    /\ requestOp \in ProtectedOps
    /\ ProtectedTransitionGuard(w)
    /\ mutationCount < 10
    /\ workState' =
         IF requestOp = "complete" THEN "completed"
         ELSE IF requestOp = "retry" THEN "ready"
         ELSE IF requestOp = "park" THEN "quarantined"
         ELSE workState
    /\ claimOwner' =
         IF requestOp \in {"retry", "park", "complete"} THEN NoOwner ELSE claimOwner
    /\ claimToken' =
         IF requestOp \in {"retry", "park", "complete"} THEN NoToken ELSE claimToken
    /\ leaseExpiry' =
         IF requestOp = "heartbeat" THEN persistenceTime + LeaseDuration
         ELSE IF requestOp \in {"retry", "park", "complete"} THEN 0 ELSE leaseExpiry
    /\ claimGeneration' =
         IF Mutation = "heartbeat_generation" /\ requestOp = "heartbeat"
         THEN claimGeneration + 1 ELSE claimGeneration
    /\ generationHighWater' = generationHighWater
    /\ mutationCount' = mutationCount + 1
    /\ acceptedMutationCount' = acceptedMutationCount + 1
    /\ lastAcceptedMutation' = ProtectedMutationRecord(w)
    /\ workerGeneration' = workerGeneration
    /\ workerToken' = workerToken
    /\ workerLifecycle' = workerLifecycle
    /\ requestState' = "idle"
    /\ requestWorker' = NoOwner
    /\ requestOp' = "none"
    /\ lockOwner' = NoOwner
    /\ lastGuardFailed' = FALSE
    /\ UNCHANGED <<lifecycleVersion, persistenceTime, workerClock,
       requestGeneration, requestToken, requestLifecycle, requestExpectedState,
       requestTenant, requestInstallation, requestStartTime, requestPreLockValid,
       lockAcquireTime, blockerAvailable, lastFailureMutationCount, claimEvents>>

RejectProtectedTransition(w) ==
    /\ w \in Workers
    /\ lockOwner = w
    /\ requestState = "locked"
    /\ requestWorker = w
    /\ requestOp \in ProtectedOps
    /\ ~ProtectedTransitionGuard(w)
    /\ requestState' = "idle"
    /\ requestWorker' = NoOwner
    /\ requestOp' = "none"
    /\ lockOwner' = NoOwner
    /\ mutationCount' =
         IF Mutation = "guard_mutates" THEN mutationCount + 1 ELSE mutationCount
    /\ lastGuardFailed' = TRUE
    /\ lastFailureMutationCount' = mutationCount
    /\ UNCHANGED <<workState, claimGeneration, generationHighWater, claimOwner,
       claimToken, leaseExpiry, lifecycleVersion, persistenceTime, workerClock,
       workerGeneration, workerToken, workerLifecycle, requestGeneration,
       requestToken, requestLifecycle, requestExpectedState, requestTenant,
       requestInstallation, requestStartTime, requestPreLockValid, lockAcquireTime,
       blockerAvailable, acceptedMutationCount, claimEvents, lastAcceptedMutation>>

Next ==
    \/ \E w \in Workers : \E op \in Ops \ {"none"} : StartRequest(w, op)
    \/ \E w \in Workers : AcquireSerializationPoint(w)
    \/ \E w \in Workers : ReleaseSerializationPoint(w)
    \/ \E w \in Workers : \E token \in FreshTokenValues : InitialClaim(w, token)
    \/ \E w \in Workers : \E token \in FreshTokenValues : Reclaim(w, token)
    \/ \E w \in Workers : RejectClaim(w)
    \/ \E w \in Workers : \E token \in FreshTokenValues : CompetingReclaim(w, token)
    \/ \E w \in Workers : ApplyProtectedTransition(w)
    \/ \E w \in Workers : RejectProtectedTransition(w)
    \/ AcquireSerializationBlocker
    \/ ReleaseSerializationBlocker
    \/ AdvancePersistenceTime
    \/ \E w \in Workers : \E skew \in (-1)..1 : SetWorkerClockSkew(w, skew)
    \/ AdvanceLifecycleVersion

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ workState \in WorkStates
    /\ claimGeneration \in (0..MaxGeneration)
    /\ generationHighWater \in (0..MaxGeneration)
    /\ claimOwner \in {NoOwner, "worker-service"}
    /\ claimToken \in ({NoToken} \cup TokenValues)
    /\ leaseExpiry \in (0..(MaxTime + LeaseDuration))
    /\ lifecycleVersion \in (0..1)
    /\ persistenceTime \in (0..MaxTime)
    /\ workerClock \in [Workers -> ((-1)..1)]
    /\ workerGeneration \in [Workers -> (0..MaxGeneration)]
    /\ workerToken \in [Workers -> ({NoToken} \cup TokenValues)]
    /\ workerLifecycle \in [Workers -> (0..1)]
    /\ requestState \in RequestStates
    /\ requestWorker \in (Workers \cup {NoOwner})
    /\ requestOp \in Ops
    /\ requestGeneration \in (0..MaxGeneration)
    /\ requestToken \in ({NoToken} \cup TokenValues)
    /\ requestLifecycle \in (0..1)
    /\ requestExpectedState \in {"ready", "claimed"}
    /\ requestTenant \in {"tenant-A", "tenant-B"}
    /\ requestInstallation \in {"installation-A", "installation-B"}
    /\ requestStartTime \in (0..MaxTime)
    /\ requestPreLockValid \in BOOLEAN
    /\ lockAcquireTime \in (0..MaxTime)
    /\ lockOwner \in (Workers \cup {NoOwner, "external"})
    /\ blockerAvailable \in BOOLEAN
    /\ mutationCount \in (0..10)
    /\ lastGuardFailed \in BOOLEAN
    /\ lastFailureMutationCount \in (0..10)
    /\ acceptedMutationCount \in (0..10)
    /\ lastAcceptedMutation \in
       ((Workers \cup {NoWorker}) \X {"worker-service"} \X
        (0..MaxGeneration) \X ({NoToken} \cup TokenValues) \X
        (0..MaxTime) \X (0..(MaxTime + LeaseDuration)) \X
        (0..1) \X (0..MaxGeneration) \X ({NoToken} \cup TokenValues) \X
        (0..1) \X {"ready", "claimed"} \X WorkStates \X
        {"tenant-A", "tenant-B"} \X {"installation-A", "installation-B"} \X
        (0..MaxTime) \X (0..MaxTime) \X ProtectedOps \X
        (0..MaxGeneration) \X (1..10) \X (1..12))
    /\ claimEvents \subseteq
       ((0..MaxGeneration) \X (1..MaxGeneration) \X Workers \X
        {"worker-service"} \X ({NoToken} \cup TokenValues) \X TokenValues \X
        (0..MaxTime) \X (0..(MaxTime + LeaseDuration)) \X
        (1..(MaxTime + LeaseDuration)) \X (0..1) \X WorkStates \X
        {"tenant-A"} \X {"installation-A"} \X {"claim", "reclaim"} \X (1..12))

RequestLockCoherence ==
    /\ (requestState = "idle" => requestWorker = NoOwner /\ requestOp = "none")
    /\ (requestState = "waiting" => requestWorker \in Workers)
    /\ (requestState = "locked" => requestWorker \in Workers /\ lockOwner = requestWorker)

SingleClaimOwner ==
    /\ (workState \in {"ready", "completed", "quarantined"}
        => claimOwner = NoOwner /\ claimToken = NoToken /\ leaseExpiry = 0)
    /\ (workState = "claimed"
        => claimOwner = "worker-service" /\ claimToken \in TokenValues)

GenerationHighWaterNeverRegresses ==
    claimGeneration = generationHighWater

ClaimAdvancesExactlyOnce ==
    \A e \in claimEvents : e[2] = e[1] + 1

ClaimEventWellFormed ==
    \A e \in claimEvents :
        /\ e[2] = e[1] + 1
        /\ e[4] = "worker-service"
        /\ e[5] # e[6]
        /\ e[6] \in TokenValues
        /\ e[7] < e[9]
        /\ e[12] = TenantID
        /\ e[13] = InstallationID
        /\ IF e[14] = "claim"
              THEN TRUE
              ELSE e[11] = "claimed" /\ e[7] >= e[8]

InitialClaimOnlyFromReady ==
    \A e \in claimEvents : e[14] = "claim" => e[11] = "ready"

ClaimTokenNeverReused ==
    \A e1, e2 \in claimEvents :
        e1[2] # e2[2] => e1[6] # e2[6]

ClaimEventCountMatchesGeneration ==
    Cardinality(claimEvents) = claimGeneration

ObservedEventSequencesWithinBounds ==
    /\ \A e \in claimEvents :
          e[15] <= acceptedMutationCount + Cardinality(claimEvents)
    /\ (acceptedMutationCount > 0 =>
          lastAcceptedMutation[20] <= acceptedMutationCount + Cardinality(claimEvents))

LifecycleEventSequenceUnique ==
    /\ \A c1, c2 \in claimEvents :
          c1 # c2 => c1[15] # c2[15]
    /\ (acceptedMutationCount > 0 =>
          \A c \in claimEvents : c[15] # lastAcceptedMutation[20])

ClaimTokenIsLatest ==
    /\ (workState = "ready" /\ claimGeneration = 0 => claimToken = NoToken)
    /\ (workState = "claimed" =>
          \E e \in claimEvents : e[2] = claimGeneration /\ e[6] = claimToken)
    /\ (workState \in {"completed", "quarantined"} => claimToken = NoToken)

HeartbeatDoesNotAdvanceGeneration ==
    acceptedMutationCount = 0
    \/ lastAcceptedMutation[17] # "heartbeat"
    \/ lastAcceptedMutation[3] = lastAcceptedMutation[18]

EveryAcceptedMutationWasAuthorized ==
    acceptedMutationCount = 0
    \/
    /\ lastAcceptedMutation[2] = "worker-service"
    /\ lastAcceptedMutation[3] = lastAcceptedMutation[8]
    /\ lastAcceptedMutation[4] = lastAcceptedMutation[9]
    /\ lastAcceptedMutation[7] = lastAcceptedMutation[10]
    /\ lastAcceptedMutation[11] = lastAcceptedMutation[12]
    /\ lastAcceptedMutation[5] < lastAcceptedMutation[6]
    /\ lastAcceptedMutation[13] = TenantID
    /\ lastAcceptedMutation[14] = InstallationID
    /\ lastAcceptedMutation[15] <= lastAcceptedMutation[5]
    /\ lastAcceptedMutation[16] <= lastAcceptedMutation[15]

GuardFailureHasZeroMutation ==
    ~lastGuardFailed \/ mutationCount = lastFailureMutationCount

LeaseNeverRenewedAfterExpiry ==
    acceptedMutationCount = 0
    \/ lastAcceptedMutation[17] # "heartbeat"
    \/ lastAcceptedMutation[5] < lastAcceptedMutation[6]

NewClaimHasCurrentOwnerAndToken ==
    /\ (claimGeneration = 0 => claimOwner = NoOwner)
    /\ (claimGeneration > 0 /\ workState = "claimed"
        => claimOwner = "worker-service" /\ claimToken \in TokenValues)

=============================================================================
