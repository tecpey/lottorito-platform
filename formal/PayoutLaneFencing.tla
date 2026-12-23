-------------------- MODULE PayoutLaneFencing --------------------
EXTENDS Naturals, FiniteSets

CONSTANTS Workers, Dates, Attempts, EffectKinds,
          LeaseDuration, MaxTime, FenceLimit

EmptyWorker == "empty-worker"
EmptyDate == "empty-date"
EmptyAttempt == "empty-attempt"

ASSUME /\ Workers # {}
       /\ Dates \subseteq Nat
       /\ Attempts # {}
       /\ EffectKinds # {}
       /\ EmptyWorker \notin Workers
       /\ EmptyDate \notin Dates
       /\ EmptyAttempt \notin Attempts
       /\ LeaseDuration \in Nat \ {0}
       /\ MaxTime \in Nat
       /\ FenceLimit \in Nat \ {0}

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
      workerAttempt   |-> [w \in Workers |-> EmptyAttempt],
      workerToken     |-> [w \in Workers |-> 0],
      startedDates    |-> {},
      resolvedDates   |-> {},
      effects         |-> {},
      rejectedEffects |-> {} ]

StartBatch(d, w, a) ==
  /\ s.batchStatus \in {"idle", "succeeded", "waived"}
  /\ d \in Dates
  /\ (s.laneDate = EmptyDate \/ d > s.laneDate)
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
          !.workerAttempt = [s.workerAttempt EXCEPT ![w] = a],
          !.workerToken = [s.workerToken EXCEPT ![w] = s.fence + 1],
          !.startedDates = s.startedDates \cup {d} ]

Heartbeat(w) ==
  /\ s.batchStatus = "running"
  /\ s.laneOwner = w
  /\ s.workerAttempt[w] = s.laneAttempt
  /\ s.workerToken[w] = s.fence
  /\ s.now < s.leaseUntil
  /\ s' = [s EXCEPT !.leaseUntil = s.now + LeaseDuration]

AdvanceTime ==
  /\ s.now < MaxTime
  /\ s' = [s EXCEPT !.now = @ + 1]

ReclaimExpired(w, a) ==
  /\ s.batchStatus = "running"
  /\ s.now >= s.leaseUntil
  /\ w \in Workers
  /\ a \in Attempts
  /\ s.attemptStatus[a] = "unused"
  /\ s.fence < FenceLimit
  /\ s' =
       [s EXCEPT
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
          !.workerAttempt = [s.workerAttempt EXCEPT ![w] = a],
          !.workerToken = [s.workerToken EXCEPT ![w] = s.fence + 1] ]

CommitEffect(w, kind) ==
  /\ s.batchStatus = "running"
  /\ s.laneOwner = w
  /\ s.laneAttempt = s.workerAttempt[w]
  /\ s.fence = s.workerToken[w]
  /\ s.now < s.leaseUntil
  /\ kind \in EffectKinds
  /\ s' =
       [s EXCEPT
          !.effects =
            @ \cup
              {<<s.laneDate, s.laneAttempt, w,
                 s.workerToken[w], s.fence, kind>>}]

RejectStaleEffect(w, kind) ==
  /\ s.workerAttempt[w] # EmptyAttempt
  /\ kind \in EffectKinds
  /\ (s.batchStatus # "running"
      \/ s.laneOwner # w
      \/ s.laneAttempt # s.workerAttempt[w]
      \/ s.fence # s.workerToken[w]
      \/ s.now >= s.leaseUntil)
  /\ s' =
       [s EXCEPT
          !.rejectedEffects =
            @ \cup
              {<<s.workerAttempt[w], w, s.workerToken[w], kind>>}]

FinishBatch(w) ==
  /\ s.batchStatus = "running"
  /\ s.laneOwner = w
  /\ s.laneAttempt = s.workerAttempt[w]
  /\ s.fence = s.workerToken[w]
  /\ s.now < s.leaseUntil
  /\ s' =
       [s EXCEPT
          !.batchStatus = "succeeded",
          !.laneOwner = EmptyWorker,
          !.leaseUntil = s.now,
          !.attemptStatus =
            [s.attemptStatus EXCEPT ![s.laneAttempt] = "succeeded"],
          !.resolvedDates = s.resolvedDates \cup {s.laneDate}]

FailBatch(w) ==
  /\ s.batchStatus = "running"
  /\ s.laneOwner = w
  /\ s.laneAttempt = s.workerAttempt[w]
  /\ s.fence = s.workerToken[w]
  /\ s.now < s.leaseUntil
  /\ s' =
       [s EXCEPT
          !.batchStatus = "failed",
          !.laneOwner = EmptyWorker,
          !.leaseUntil = s.now,
          !.attemptStatus =
            [s.attemptStatus EXCEPT ![s.laneAttempt] = "failed"]]

OperatorRetry(w, a) ==
  /\ s.batchStatus = "failed"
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
          !.attemptToken = [s.attemptToken EXCEPT ![a] = s.fence + 1],
          !.workerAttempt = [s.workerAttempt EXCEPT ![w] = a],
          !.workerToken = [s.workerToken EXCEPT ![w] = s.fence + 1] ]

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
  \/ \E w \in Workers : Heartbeat(w)
  \/ AdvanceTime
  \/ \E w \in Workers : \E a \in Attempts : ReclaimExpired(w, a)
  \/ \E w \in Workers : \E k \in EffectKinds : CommitEffect(w, k)
  \/ \E w \in Workers : \E k \in EffectKinds : RejectStaleEffect(w, k)
  \/ \E w \in Workers : FinishBatch(w)
  \/ \E w \in Workers : FailBatch(w)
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
  /\ s.workerAttempt \in [Workers -> (Attempts \cup {EmptyAttempt})]
  /\ s.workerToken \in [Workers -> (0..FenceLimit)]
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

NoStaleEffectAccepted ==
  \A e \in s.effects : e[4] = e[5]

Spec == Init /\ [][Next]_vars

=============================================================================
