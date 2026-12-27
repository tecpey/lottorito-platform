# Provider Rail-Event Intake + Run Reconciliation Control Totals — Slice 6 (g12)

**Document ID:** LOT-ENG-PAYOUT-020/021 | **Version:** 1.0.0 | **Status:** Implemented and verified (6/6 rail intake e2e + 5/5 bridge/recon e2e + full regression, fresh real-SCRAM DBs)

## 1. Rail-event intake — the durable provider inbox (LOT-ENG-PAYOUT-020)

Deep-research basis: seeitflow ("authenticate; durably persist the event and its provider delivery ID; ACK quickly; process idempotently"), CockroachDB payments cookbook (inbox keyed by (provider, provider_event_id); "always ack duplicates with success"; compare-and-set so a late event only moves FORWARD), unpay (dedupe on the EVENT id, never the transaction id; a database unique constraint, not a cache; contradictory evidence parks for review — never guessed), rzifi (scheduled sweep for in-transit silence), SIBS C.7 (monotonic state progression; never downgrade).

**V37 adds `payout_rail_events`:** provider + provider_event_id UNIQUE (dedupe arbiter), raw payload kept as audit evidence, `process_state` = pending/applied/stale/contradictory.

**Intake semantics (one transaction per delivery):**
| Delivery | Result |
|---|---|
| Valid forward transition | applied through `private.apply_payout_transition` (same guarded machine as the manual path — journals, approvals, trace_ref rules intact); settle passes rail `trace_ref` from the payload |
| Duplicate (same provider+event id) | ACK 200, `duplicate=true`, zero effect — the first delivery owns processing |
| Stale/regressive (e.g. a late second submit) | STORED as `stale`, payout untouched — audit keeps the evidence |
| Contradictory (e.g. settle from approved) | parked as `contradictory` (409 for ops routing), payout untouched |
| Unknown payout reference | clean 404 (pre-check before insert, not an FK error) |

**Route:** `POST /payout/rail-events`. **Sweep:** `GET /payout/sweep/stale-in-transit?windowMinutes=N` — read-only ops report of submitted/in_transit instructions past their window (silence is a normal case, not an exception).

## 2. Run reconciliation control totals (LOT-ENG-PAYOUT-021)

Deep-research basis: elikalinn file passport (control totals computed independently by the sender, checked by the receiver before matching), syntaqx ("verify the input is complete BEFORE matching"), dkharlanau ("compare membership before totals — a matching total can hide missing transactions"), allanninal (stored per-payout proof it balanced on the day).

**Route:** `GET /commission/payout-runs/:runId/recon` — read-only, compares two independent sides of a run:
- **sender side** = commission_payout_links (payees, event count, sum per currency)
- **receiver side** = payout_instructions produced by the run (count, sum, state distribution)
- **membership check first:** every link's instruction exists AND instruction amount == sum of its links (a tampered amount is caught even when totals would still match)
- **breaks:** missing_instruction / amount_mismatch / total_mismatch / mixed_currency
- self-check equation recorded (`equationOk`)

**Evidence (G12-01..06, G10D-07):** forward apply with exactly-once hold journal; duplicate = successful no-op (one inbox row); stale stored-not-applied with payout intact; contradictory parked (409); full settle path (submit→ack→settle with the settlement journal); sweep read-only; recon clean-run verifies + tampered-instruction detected as amount_mismatch. Regression: 9 suites all green on fresh real-SCRAM DBs (V1–V37).
