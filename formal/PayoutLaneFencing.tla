-------------------- MODULE PayoutLaneFencing --------------------
EXTENDS Naturals, FiniteSets

CONSTANTS Workers, Dates, Attempts, EffectKinds,
          LeaseDuration, MaxTime, FenceLimit, FenceGuardEnabled, PriorBatchGuardEnabled, SameBatchRecoveryGuardEnabled, DueDateGuardEnabled

EmptyWorker == "empty-worker"
EmptyDate == 0
EmptyAttempt == "empty-attempt"

ASSUME /\ Workers # {}
       /\ Dates \subseteq Nat
       /\ Dates # {}
       /\ Attempts # {}
       /\ EffectKinds # {}
       /\ EmptyWorker \notin Workers
       /\ EmptyDate \notin Dates
       /\ EmptyAttempt \notin Attempts
       /\ LeaseDuration \in Nat \ {0}
       /\ MaxTime \in Nat
       /\ FenceLimit \in Nat \ {0}
       /\ FenceGuardEnabled \in BOOLEAN
       /\ PriorBatchGuardEnabled \in BOOLEAN
       /\ SameBatchRecoveryGuardEnabled \in BOOLEAN
       /\ DueDateGuardEnabled \in BOOLEAN

AttemptStates == {"unused", "running", "expired", "failed", "succeeded"}
BatchStates == {"idle", "running", "failed", "succeeded", "waived"}

VARIABLE s
vars == <<s>>

Init ==
  s =
    [ now             |-> 0,
      laneDate        |-> EmptyDate,
      batchStatus     |-> "idle",
      laneOwner       |-> EmptyWorker,
      laneAttempt     |-> EmptyAttempt,
      fence           |-> 0,
      leaseUntil      |-> 0,
      attemptStatus   |-> [a \in Attempts |-> "unused"],
      attemptWorker   |-> [a \in Attempts |-> EmptyWorker],
      attemptToken    |-> [a \in Attempts |-> 0],
      startedDates    |-> {},
      resolvedDates   |-> {},
      effects         |-> {} ]

NextDueDate ==
  IF Dates \ s.resolvedDates = {}
  THEN EmptyDate
  ELSE CHOOSE d \in (Dates \ s.resolvedDates) :
         \A other \in (Dates \ s.resolvedDates) : d <= other

StartBatch(d, w, a) ==
  /\ (PriorBatchGuardEnabled => s.batchStatus \in {"idle", "succeeded", "waived"})
  /\ d \in Dates
  /\ (DueDateGuardEnabled => d = NextDueDate)
  /\ (s.laneDate = EmptyDate \/ d > s.laneDate)
  /\ w \in Workers
  /\ a \in Attempts
  /\ s.attemptStatus[a] = "unused"
  /\ s.fence < FenceLimit
  /\ s' =
       [s EXCEPT
          !.laneDate = d,
          !.batchStatus = "running",
          !.laneOwner = w,
          !.laneAttempt = a,
          !.fence = @ + 1,
          !.leaseUntil = s.now + LeaseDuration,
          !.attemptStatus = [s.attemptStatus EXCEPT ![a] = "running"],
          !.attemptWorker = [s.attemptWorker EXCEPT ![a] = w],
          !.attemptToken = [s.attemptToken EXCEPT ![a] = s.fence + 1],
          !.startedDates = s.startedDates \cup {d} ]

Heartbeat(w, a, tok) ==
  /\ s.batchStatus = "running"
  /\ s.laneOwner = w
  /\ s.laneAttempt = a
  /\ s.fence = tok
  /\ s.attemptWorker[a] = w
  /\ s.attemptToken[a] = tok
  /\ s.now < s.leaseUntil
  /\ s' = [s EXCEPT !.leaseUntil = s.now + LeaseDuration]

AdvanceTime ==
  /\ s.now < MaxTime
  /\ s' = [s EXCEPT !.now = @ + 1]

ReclaimExpired(w, a, d) ==
  /\ s.batchStatus = "running"
  /\ s.now >= s.leaseUntil
  /\ d \in Dates
  /\ (SameBatchRecoveryGuardEnabled => d = s.laneDate)
  /\ w \in Workers
  /\ a \in Attempts
  /\ s.attemptStatus[a] = "unused"
  /\ s.fence < FenceLimit
  /\ s' =
       [s EXCEPT
          !.laneDate = d,
          !.laneOwner = w,
          !.laneAttempt = a,
          !.fence = @ + 1,
          !.leaseUntil = s.now + LeaseDuration,
          !.attemptStatus =
             [s.attemptStatus EXCEPT
                ![s.laneAttempt] = "expired",
                ![a] = "running"],
          !.attemptWorker = [s.attemptWorker EXCEPT ![a] = w],
          !.attemptToken = [s.attemptToken EXCEPT ![a] = s.fence + 1],
          !.startedDates = s.startedDates \cup {d} ]

\* Immutable capability: (worker, attempt, token).
\* The same worker identity may reclaim the lane; the token must still fence
\* its old execution after lease expiry and recovery.
CommitEffect(w, a, tok, kind) ==
  /\ s.batchStatus = "running"
  /\ s.laneOwner = w
  /\ s.attemptWorker[a] = w
  /\ s.attemptToken[a] = tok
  /\ s.now < s.leaseUntil
  /\ kind \in EffectKinds
  /\ (FenceGuardEnabled => tok = s.fence)
  /\ s' =
       [s EXCEPT
          !.effects = @ \cup {<<a, w, tok, s.fence, kind>>}]

FinishBatch(w, a, tok) ==
  /\ s.batchStatus = "running"
  /\ s.laneOwner = w
  /\ s.laneAttempt = a
  /\ s.fence = tok
  /\ s.attemptToken[a] = tok
  /\ s.now < s.leaseUntil
  /\ s' =
       [s EXCEPT
          !.batchStatus = "succeeded",
          !.laneOwner = EmptyWorker,
          !.leaseUntil = s.now,
          !.attemptStatus = [s.attemptStatus EXCEPT ![a] = "succeeded"],
          !.resolvedDates = s.resolvedDates \cup {s.laneDate}]

FailBatch(w, a, tok) ==
  /\ s.batchStatus = "running"
  /\ s.laneOwner = w
  /\ s.laneAttempt = a
  /\ s.fence = tok
  /\ s.attemptToken[a] = tok
  /\ s.now < s.leaseUntil
  /\ s' =
       [s EXCEPT
          !.batchStatus = "failed",
          !.laneOwner = EmptyWorker,
          !.leaseUntil = s.now,
          !.attemptStatus = [s.attemptStatus EXCEPT ![a] = "failed"]]

OperatorRetry(w, a) ==
  /\ s.batchStatus = "failed"
  /\ w \in Workers
  /\ a \in Attempts
  /\ s.attemptStatus[a] = "unused"
  /\ s.fence < FenceLimit
  /\ s' =
       [s EXCEPT
          !.batchStatus = "running",
          !.laneOwner = w,
          !.laneAttempt = a,
          !.fence = @ + 1,
          !.leaseUntil = s.now + LeaseDuration,
          !.attemptStatus = [s.attemptStatus EXCEPT ![a] = "running"],
          !.attemptWorker = [s.attemptWorker EXCEPT ![a] = w],
          !.attemptToken = [s.attemptToken EXCEPT ![a] = s.fence + 1] ]

OperatorWaive ==
  /\ s.batchStatus = "failed"
  /\ s' =
       [s EXCEPT
          !.batchStatus = "waived",
          !.laneOwner = EmptyWorker,
          !.leaseUntil = s.now,
          !.resolvedDates = s.resolvedDates \cup {s.laneDate}]

Next ==
  \/ \E d \in Dates : \E w \in Workers : \E a \in Attempts : StartBatch(d, w, a)
  \/ \E w \in Workers : \E a \in Attempts : \E tok \in 0..FenceLimit : Heartbeat(w, a, tok)
  \/ AdvanceTime
  \/ \E d \in Dates : \E w \in Workers : \E a \in Attempts : ReclaimExpired(w, a, d)
  \/ \E w \in Workers : \E a \in Attempts : \E tok \in 0..FenceLimit :
       \E k \in EffectKinds : CommitEffect(w, a, tok, k)
  \/ \E w \in Workers : \E a \in Attempts : \E tok \in 0..FenceLimit : FinishBatch(w, a, tok)
  \/ \E w \in Workers : \E a \in Attempts : \E tok \in 0..FenceLimit : FailBatch(w, a, tok)
  \/ \E w \in Workers : \E a \in Attempts : OperatorRetry(w, a)
  \/ OperatorWaive

TypeOK ==
  /\ s.now \in 0..MaxTime
  /\ s.laneDate \in (Dates \cup {EmptyDate})
  /\ s.batchStatus \in BatchStates
  /\ s.laneOwner \in (Workers \cup {EmptyWorker})
  /\ s.laneAttempt \in (Attempts \cup {EmptyAttempt})
  /\ s.fence \in 0..FenceLimit
  /\ s.leaseUntil \in 0..(MaxTime + LeaseDuration)
  /\ s.attemptStatus \in [Attempts -> AttemptStates]
  /\ s.attemptWorker \in [Attempts -> (Workers \cup {EmptyWorker})]
  /\ s.attemptToken \in [Attempts -> (0..FenceLimit)]
  /\ s.startedDates \subseteq Dates
  /\ s.resolvedDates \subseteq s.startedDates

LeaseOwnerConsistency ==
  IF s.batchStatus = "running"
  THEN
    /\ s.laneOwner \in Workers
    /\ s.laneAttempt \in Attempts
    /\ s.attemptStatus[s.laneAttempt] = "running"
    /\ s.attemptWorker[s.laneAttempt] = s.laneOwner
    /\ s.attemptToken[s.laneAttempt] = s.fence
  ELSE s.laneOwner = EmptyWorker

NoUnresolvedBatchOverlap ==
  /\ Cardinality(s.startedDates \ s.resolvedDates) <= 1
  /\ (s.startedDates \ s.resolvedDates =
       IF s.batchStatus \in {"running", "failed"}
       THEN {s.laneDate}
       ELSE {})

NoDueDateSkipped ==
  \A d \in s.startedDates :
    \A earlier \in Dates :
      earlier < d => earlier \in s.startedDates

NoStaleEffectAccepted ==
  \A e \in s.effects : e[3] = e[4]

Spec == Init /\ [][Next]_vars

=============================================================================
