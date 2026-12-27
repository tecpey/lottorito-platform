# Rail-Inbox Intake — Hypothesis TLA+ Model (g13 task 2)

**Document ID:** LOT-ENG-PAYOUT-020-MODEL | **Version:** 0.1.0 (hypothesis) | **Status:** TLC-verified hypothesis model — NOT canonical (§9)

## 1. Purpose

The g12 intake and the g13 relay are now live code. This slice captures their concurrency semantics as a small state machine and machine-checks the three safety properties the implementation depends on. It is a **hypothesis model**: it pins the intended semantics, exposes what the runtime depends on, and gives the owner a formal artifact to review before any canonical promotion (§9 of the handoff protocol — canonical models change only with owner approval).

## 2. What the model captures

Actions: `IntakePersist` (one row per provider event — the UNIQUE arbiter), `Claim` (persisted lease + version bump = the fencing token), `Apply` (the outcome is a **pure function of payout state + kind**: legal → applied, past-rank → stale, else contradictory), `Crash` (lease expiry, row stays pending/re-claimable), `DeadLetter` (parked at the attempt budget). A ghost variable `persistCount` witnesses the arbiter.

## 3. Invariants (TLC, 31,596 distinct states; EventIds={e1,e2}, LeaseTicks=1, MaxAttempts=2, MaxTime=3)

| Invariant | Meaning |
|---|---|
| TypeOK | well-formed states |
| MonotonicPayout | the payout state rank never decreases (SIBS C.7) |
| AtMostOneSubmitJournal | the hold journal posts at most once — exactly-once survives crashes, re-claims and fencing races |
| PersistAtMostOnce | a provider event is persisted at most once (the arbiter) |

## 4. Negative controls — the model detects real defects, not tautologies

| Mutant | Defect simulated | Killed by |
|---|---|---|
| `RailInboxNoForwardGuardMutant` | forward-only guard removed | AtMostOneSubmitJournal |
| `RailInboxNoArbiterMutant` | UNIQUE arbiter removed (a delivered row re-persisted) | PersistAtMostOnce |

## 5. Canonical models untouched

`PayoutLaneFencing` re-verified unmodified as a regression gate (103,455 states, no error). No canonical TLA+ model was changed — §9 honored.

## 6. Toolchain evidence

TLC 2026.12.27 (tla2tools.jar v1.8.0) on Temurin JRE 17.0.21.1; commands: `java -cp tla2tools.jar tlc2.TLC -config RailInboxMonotonicIntake.cfg RailInboxMonotonicIntake.tla`; results PASS/PASS/FAIL-AS-EXPECTED for base/mutant-2/mutant-1 (NOT RUN for liveness — fairness not yet modeled; recorded honestly per the evidence standard).
