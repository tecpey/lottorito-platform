# Rail-Inbox Intake — Canonical TLA+ Model

**Document ID:** LOT-ENG-PAYOUT-020-MODEL | **Version:** 1.0.0 | **Status:** CANONICAL — promoted with owner approval (LDR-131, 2026-12-28)

## 1. Purpose

The g12 intake and the g13 relay are now live code. This slice captures their concurrency semantics as a small state machine and machine-checks the three safety properties the implementation depends on. The model is now **CANONICAL** (owner approval recorded in LDR-131): it pins the intake/relay concurrency semantics and its three safety invariants are binding for future runtime changes (§9 — canonical models change only with owner approval).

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


## 7. Promotion record (v1.0.0)

- Initial verification (PR #198, hypothesis v0.1.0): 31,596 distinct states, TypeOK + MonotonicPayout (SIBS C.7) + AtMostOneSubmitJournal + PersistAtMostOnce all green; negative controls kill (no-forward-guard mutant violates AtMostOneSubmitJournal; no-arbiter mutant violates PersistAtMostOnce).
- Promotion re-verification (LDR-131, 2026-12-28, TLC 1.8.0): main model — 119,821 states generated / 31,596 distinct, no error; mutant 1 — AtMostOneSubmitJournal VIOLATED (kill confirmed); mutant 2 — PersistAtMostOnce VIOLATED (kill confirmed). No model edits between v0.1.0 and v1.0.0; only the STATUS header changed.
