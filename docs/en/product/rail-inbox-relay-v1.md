# Rail-Inbox Relay (lease + fencing) and Inbox Health — g13

**Document ID:** LOT-ENG-PAYOUT-022 | **Version:** 1.0.0 | **Status:** Implemented and verified (5/5 relay e2e + 11-suite regression, fresh real-SCRAM DBs)

## 1. Why the relay exists

g12 delivered the durable provider inbox (`payout_rail_events`) and the HTTP intake, but a pending row whose HTTP delivery died after persisting had no automatic processor. The relay closes that loop: it claims pending rows with a persisted lease, applies each through the same guarded forward-only transition machine, and marks finalization under a fencing token.

## 2. Design (deep-research basis, Dec 2026)

- **tomodahinata:** SKIP LOCKED alone is not ownership — ownership that survives COMMIT must be persisted (`lease_owner`, `lease_until`, `lease_version`); finalize only when `lease_version` still matches; batch × per-item time must fit the lease; failures classified with a visible dead-letter path.
- **babushkai:** claim fencing — completion conditioned on the current claim generation; expiring leases mean the relay is losing work → monitor queue depth and oldest-pending age.
- **azad / darshanakhichi:** claim commits BEFORE the work; the claim transaction stays short; bounded batch.

**V38 adds:** `lease_owner`, `lease_until`, `lease_version` (monotonic fencing token), `attempts`, the claim-scan partial index, and an immutability trigger — intake identity (provider, provider_event_id, payout_id, event_kind, payload) can never be rewritten after insert, and `lease_version` can never decrease.

**Our twist vs a generic outbox relay:** the "external API" is the same database. The relay applies persisted rows directly through `processPendingRailEvent` (intake's dedupe pre-SELECT would otherwise see the already-persisted row and call it a duplicate forever). Exactly-once downstream is guaranteed by the UNIQUE (provider, provider_event_id) arbiter, so a lease expiry + re-claim + re-apply is a no-op or a guarded transition outcome — never a double journal.

## 3. Semantics

- `POST /payout/rail-relay {workerId, batchSize≤50, leaseSeconds 30..600}` — claims pending rows ordered by received_at, stamps the lease, applies each (applied/stale/contradictory are normal intake semantics), finalizes only if the lease_version still matches; after 3 failed attempts a row parks as contradictory with `deadLetter: true`.
- `GET /commission/ops-summary` now carries `inboxHealth`: pending backlog, oldest-pending age in minutes, applied/stale/contradictory counts, dead-letter count, currently-leased rows.

## 4. Evidence

G13-01 relay applies two pending submits with lease stamping (lease_version = 1, payout → submitted, inbox applied). G13-02 the provider-event arbiter blocks a second pending row; hold journal exactly once. G13-03 tenant isolation: A's worker never claims B's pending rows (RLS + tenant-scoped claim). G13-04 dead-letter: settle without trace_ref from in_transit (legal forward-only pre-check, DB raises) parks as contradictory with deadLetter=true after 3 attempts. G13-05 ops-summary exposes live inboxHealth. Regression: 11 suites green (incl. the 6/6 intake suite and 5/5 bridge/recon suite) on fresh real-SCRAM DBs running V1–V38. Docs parity PASSED.
