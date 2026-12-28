# Unified Regression Runner v1

**Document ID:** LOT-OPS-010 | **Version:** 1.0.0 | **Status:** Implemented | **Migration:** none

## Purpose

Roadmap step 9 (بخش ۱۳ of the governance protocol — «Regression یکپارچه»): ONE command runs EVERY test suite the platform owns, each against its OWN fresh PostgreSQL database (zero cross-suite state), and exits non-zero on ANY failure. `scripts/run-regression.sh` (LDR-140).

## Contract

- **Fresh DB per suite:** the runner derives a per-suite database from `TENANT_CRED_TEST_DATABASE_URL`, drops + creates + runs + drops it — no suite can contaminate another (the standard evidence posture of every slice so far, now scripted).
- **Suites (12):** 10 DB suites (webhook-endpoint-store, registry-publisher, identity-resolver-cache, production.wiring, outbox.scheduler, rail.scheduler, rail.relay, rail.wiring, identity.baseline.v39, identity.enforcement — full V1..V41 migration chain on each fresh DB) + 2 no-DB suites (outbox.relay PGlite, webhook-publisher contract).
- **Evidence table:** per-suite TESTS/PASS/FAIL/RESULT printed — paste-ready for PR evidence; `PASS` only when the suite's fail counter is 0 (NOT RUN/TIMEOUT surfaces as FAIL, never as PASS).
- **Exit code:** 0 only when ALL suites pass (`REGRESSION: ALL GREEN`); non-zero otherwise.
- **Kill switch-free by design:** regression is a CI/dev tool; the runtime kill switches (RAIL_RELAY_DISABLED etc.) do not gate it.

## Usage

```bash
TENANT_CRED_TEST_DATABASE_URL=postgresql://user:pass@host:5432/throwaway \
  ./scripts/run-regression.sh
```

`PG_BIN` overrides the psql binary (sandbox default: the pgserver-bundled psql).

## Verified evidence (2026-12-28, this repo's main)

All 12 suites green — 59 tests, 0 failures:

| Suite | Tests | Result |
|---|---|---|
| webhook-endpoint-store.pg | 4 | PASS |
| registry-publisher.pg | 2 | PASS |
| identity-resolver-cache.pg | 4 | PASS |
| production.wiring.e2e.pg | 2 | PASS |
| outbox.scheduler.e2e.pg | 4 | PASS |
| payout.rail.scheduler.e2e.pg | 5 | PASS |
| payout.rail.relay.e2e.pg | 5 | PASS |
| payout.rail.wiring.e2e.pg | 2 | PASS |
| identity.baseline.v39.pg | 5 | PASS |
| identity.enforcement.e2e.pg | 6 | PASS |
| outbox.relay (PGlite) | 10 | PASS |
| webhook-publisher (contract) | 6 | PASS |
