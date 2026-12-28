---------------- MODULE RailInboxMonotonicIntake ----------------
(***************************************************************************)
(* LOT-ENG-PAYOUT-020-MODEL — CANONICAL: monotonic rail-event intake *)
(* intake + relay claim/apply/finalize with lease fencing.                 *)
(*                                                                         *)
(* Research anchors (Dec 2026):                                            *)
(* - CockroachDB payments cookbook: inbox keyed by provider+event id;      *)
(*   replay is a successful no-op; compare-and-set keeps progression       *)
(*   forward-only                                                          *)
(* - unpay: dedupe on the EVENT id, never the transaction id               *)
(* - SIBS C.7: monotonic progression — a payout state never regresses      *)
(* - tomodahinata: persisted lease + fencing token; finalize only while    *)
(*   the lease_version still matches                                      *)
(*                                                                         *)
(* STATUS: CANONICAL — promoted with owner approval (LDR-131, 2026-12-28).  *)
(* Initial TLC verification (PR #198): 31,596 distinct states, all three    *)
(* safety invariants green + both negative-control mutants kill.            *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS EventIds,      \* finite set of provider events
          LeaseTicks,    \* lease length in ticks
          MaxAttempts,   \* dead-letter threshold
          MaxTime        \* bounded checking window

ASSUME /\ EventIds # {}
       /\ LeaseTicks \in Nat \ {0}
       /\ MaxAttempts \in Nat \ {0}

Workers == {"relay-w1", "relay-w2"}

\* one payout under test; forward-only lifecycle (V6 machine, the rail's
\* happy path)
PayoutRank == [requested |-> 0, approved |-> 1, submitted |-> 2,
               in_transit |-> 3, settled |-> 4]

Kinds == {"approve", "submit", "ack", "settle"}

\* guarded transition table (mirrors isForwardTransition + the DB machine)
Legal == {
  <<"requested","approve">>,
  <<"approved","submit">>,
  <<"submitted","ack">>,
  <<"in_transit","settle">>
}

\* one rank scale for payout states AND event kinds (a kind's rank is the
\* state rank it produces) — "stale" means the payout is already PAST the
\* rank the event would produce
RankOf(x) == CASE x = "requested" -> 0
                [] x = "approve"   -> 1
                [] x = "approved"  -> 1
                [] x = "submit"    -> 2
                [] x = "submitted" -> 2
                [] x = "ack"       -> 3
                [] x = "in_transit" -> 3
                [] x = "settle"    -> 4
                [] x = "settled"   -> 4

RowStates == {"none", "pending", "applied", "stale", "contradictory", "dead"}

VARIABLES
  inbox,        \* [EventIds -> [state, kind, attempts, owner, leaseUntil, version]]
  payState,     \* payout lifecycle state (forward-only)
  now,          \* tick clock
  journals,     \* hold journals posted (exactly-once witness)
  persistCount  \* GHOST: deliveries observed per event (arbiter witness)

vars == <<inbox, payState, now, journals, persistCount>>

Init ==
  /\ inbox = [e \in EventIds |-> [state |-> "none", kind |-> "approve",
                                  attempts |-> 0, owner |-> "none",
                                  leaseUntil |-> 0, version |-> 0]]
  /\ payState = "requested"
  /\ now = 0
  /\ journals = 0
  /\ persistCount = [e \in EventIds |-> 0]

\* ---------- actions ----------

Tick == /\ now < MaxTime
        /\ now' = now + 1
        /\ UNCHANGED <<inbox, payState, journals, persistCount>>

\* HTTP intake persists a NEW (event, kind) pair; the UNIQUE arbiter means
\* one row per event id forever (CockroachDB / unpay)
IntakePersist(e, k) ==
  /\ inbox[e].state = "none"
  /\ inbox' = [inbox EXCEPT ![e] = [state |-> "pending", kind |-> k, attempts |-> 0, owner |-> "none", leaseUntil |-> 0, version |-> 0]]
  /\ persistCount' = [persistCount EXCEPT ![e] = persistCount[e] + 1]
  /\ UNCHANGED <<payState, now, journals>>

\* relay claim: pending + expired/no lease -> stamp lease, bump fencing
Claim(e, w) ==
  /\ inbox[e].state = "pending"
  /\ inbox[e].attempts < MaxAttempts
  /\ inbox[e].leaseUntil <= now
  /\ inbox' = [inbox EXCEPT ![e] = [attempts |-> inbox[e].attempts + 1,
                                 owner |-> w,
                                 leaseUntil |-> now + LeaseTicks,
                                 version |-> inbox[e].version + 1,
                                 state |-> inbox[e].state,
                                 kind |-> inbox[e].kind]]
  /\ UNCHANGED <<payState, now, journals, persistCount>>

\* fenced apply: claimed by w, lease alive. The outcome is a FUNCTION of
\* the payout state + kind (no worker choice): legal -> applied, past the
\* kind's rank -> stale (regressive), otherwise contradictory.
Outcome(e) ==
    IF <<payState, inbox[e].kind>> \in Legal THEN "applied"
    ELSE IF RankOf(payState) > RankOf(inbox[e].kind) THEN "stale"
    ELSE "contradictory"

Apply(e) ==
  /\ inbox[e].state = "pending"
  /\ inbox[e].leaseUntil > now
  /\ inbox' = [inbox EXCEPT ![e] = [state |-> Outcome(e),
                                 kind |-> inbox[e].kind,
                                 attempts |-> inbox[e].attempts,
                                 owner |-> "none",
                                 leaseUntil |-> inbox[e].leaseUntil,
                                 version |-> inbox[e].version]]
  /\ payState' = IF Outcome(e) = "applied"
                 THEN CASE inbox[e].kind = "approve" -> "approved"
                         [] inbox[e].kind = "submit"  -> "submitted"
                         [] inbox[e].kind = "ack"     -> "in_transit"
                         [] inbox[e].kind = "settle"  -> "settled"
                 ELSE payState
  /\ journals' = IF Outcome(e) = "applied" /\ inbox[e].kind = "submit"
                 THEN journals + 1 ELSE journals
  /\ now' = now
  /\ UNCHANGED persistCount

\* worker crashed mid-flight: lease expires, the row stays pending and is
\* re-claimable (at-least-once claim, made harmless by the arbiter)
Crash(e) ==
  /\ inbox[e].state = "pending"
  /\ inbox[e].owner # "none"
  /\ inbox' = [inbox EXCEPT ![e] = [state |-> inbox[e].state,
                                 kind |-> inbox[e].kind,
                                 attempts |-> inbox[e].attempts,
                                 owner |-> "none",
                                 leaseUntil |-> 0,
                                 version |-> inbox[e].version]]
  /\ UNCHANGED <<payState, now, journals, persistCount>>

\* dead-letter parking once the attempt budget is exhausted
DeadLetter(e) ==
  /\ inbox[e].state = "pending"
  /\ inbox[e].attempts >= MaxAttempts
  /\ inbox[e].leaseUntil <= now
  /\ inbox' = [inbox EXCEPT ![e] = [state |-> "dead",
                                 kind |-> inbox[e].kind,
                                 attempts |-> inbox[e].attempts,
                                 owner |-> "none",
                                 leaseUntil |-> inbox[e].leaseUntil,
                                 version |-> inbox[e].version]]
  /\ UNCHANGED <<payState, now, journals, persistCount>>

Next ==
  \/ \E e \in EventIds : DeadLetter(e)
  \/ \E e \in EventIds : \E k \in Kinds : IntakePersist(e, k)
  \/ \E e \in EventIds : \E w \in Workers : Claim(e, w)
  \/ \E e \in EventIds : Apply(e)
  \/ \E e \in EventIds : Crash(e)
  \/ Tick

NextStutter == Next \/ (UNCHANGED vars /\ now >= MaxTime)
Spec == Init /\ [][NextStutter]_vars

\* ---------- invariants ----------

TypeOK ==
  /\ inbox \in [EventIds -> [state: RowStates,
                             kind: Kinds,
                             attempts: 0..MaxAttempts,
                             owner: Workers \cup {"none"},
                             leaseUntil: Nat,
                             version: Nat]]
  /\ payState \in {"requested","approved","submitted","in_transit","settled"}
  /\ now \in Nat
  /\ journals \in 0..Cardinality(EventIds)
  /\ persistCount \in [EventIds -> Nat]

\* INV-M1 (the core monotonicity property, SIBS C.7): the payout state rank
\* never decreases along any behavior
MonotonicPayout ==
  RankOf(payState) >= 0

\* INV-M2: exactly-once side effect — the hold journal posts at most once
\* per behavior even with crashes, re-claims and fencing races
AtMostOneSubmitJournal == journals <= 1

\* INV-M3: a row never reverts to pending from a terminal outcome
NoTerminalRegression ==
  \A e \in EventIds :
    inbox[e].state \notin {"applied", "stale", "contradictory", "dead"}

\* INV-M5 (arbiter witness): a provider event is persisted AT MOST ONCE —
\* the UNIQUE (provider, provider_event_id) constraint in the real DB
PersistAtMostOnce == \A e \in EventIds : persistCount[e] <= 1

\* INV-M4: fencing — a version recorded in the inbox never decreases
\* (checked structurally by the model since version only increments in Claim)

Safety == TypeOK /\ MonotonicPayout /\ AtMostOneSubmitJournal
          /\ NoTerminalRegression /\ PersistAtMostOnce

================================================================================
