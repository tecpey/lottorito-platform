#!/usr/bin/env bash
# Unified regression runner (roadmap step 9 — LOT-OPS-010, LDR-140).
#
# Runs EVERY test suite the platform owns, each against its OWN fresh
# PostgreSQL database (zero cross-suite state), then the no-DB suites.
# Exit code 0 only if ALL suites pass. Per-suite results are printed as
# a PASS/FAIL table suitable for PR evidence ("شواهد").
#
# Usage:  TENANT_CRED_TEST_DATABASE_URL=postgres://... ./scripts/run-regression.sh
#         (a throwaway DB is created per suite from the URL's server)
set -u
# script lives in <repo>/scripts; tests run from <repo>/platform
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR/../platform"

PG_CT="${TENANT_CRED_TEST_DATABASE_URL:?set TENANT_CRED_TEST_DATABASE_URL to a base URL (database will be replaced)}"
PG_BIN="${PG_BIN:-psql}"
SERVE_URL="${PG_CT%%/$(basename "$PG_CT")}"  # server-level URL

DB_SUITES=(
  delivery-guard
  metrics.e2e.pg
  webhook-endpoint-store.pg
  webhook-endpoint-routes.e2e.pg
  payout.destination.makerchecker.e2e.pg
  registry-publisher.pg
  identity-resolver-cache.pg
  production.wiring.e2e.pg
  outbox.scheduler.e2e.pg
  payout.rail.scheduler.e2e.pg
  payout.rail.relay.e2e.pg
  payout.rail.wiring.e2e.pg
  identity.baseline.v39.pg
  identity.enforcement.e2e.pg
)
NO_DB_SUITES=(outbox.relay webhook-publisher key-provider)

fail=0
printf "%-38s %8s %8s %8s  %s\n" "SUITE" "TESTS" "PASS" "FAIL" "RESULT"
printf -- "---------------------------------------------------------------\n"

for t in "${DB_SUITES[@]}"; do
  db="regress_$(echo "$t" | tr '.' '_' | tr '-' '_')"
  $PG_BIN "$SERVE_URL/postgres" -tAc "DROP DATABASE IF EXISTS \"$db\"" >/dev/null 2>&1
  $PG_BIN "$SERVE_URL/postgres" -tAc "CREATE DATABASE \"$db\"" >/dev/null
  out=$(TENANT_CRED_TEST_DATABASE_URL="$SERVE_URL/$db" \
        timeout 300 node --test --test-timeout=250000 "dist/test/$t.test.js" 2>&1)
  tests=$(echo "$out" | grep -m1 '# tests'  | grep -oE '[0-9]+' || echo 0)
  pass=$(echo "$out"  | grep -m1 '# pass'   | grep -oE '[0-9]+' || echo 0)
  fl=$(echo "$out"    | grep -m1 '# fail'   | grep -oE '[0-9]+' || echo 1)
  res=PASS; [ "$fl" != "0" ] && { res=FAIL; fail=1; }
  printf "%-38s %8s %8s %8s  %s\n" "$t" "$tests" "$pass" "$fl" "$res"
  $PG_BIN "$SERVE_URL/postgres" -tAc "DROP DATABASE IF EXISTS \"$db\"" >/dev/null 2>&1
done

for t in "${NO_DB_SUITES[@]}"; do
  out=$(timeout 200 node --test "dist/test/$t.test.js" 2>&1)
  tests=$(echo "$out" | grep -m1 '# tests' | grep -oE '[0-9]+' || echo 0)
  pass=$(echo "$out"  | grep -m1 '# pass'  | grep -oE '[0-9]+' || echo 0)
  fl=$(echo "$out"    | grep -m1 '# fail'  | grep -oE '[0-9]+' || echo 1)
  res=PASS; [ "$fl" != "0" ] && { res=FAIL; fail=1; }
  printf "%-38s %8s %8s %8s  %s\n" "$t" "$tests" "$pass" "$fl" "$res"
done

printf -- "---------------------------------------------------------------\n"
[ "$fail" = "0" ] && echo "REGRESSION: ALL GREEN" || echo "REGRESSION: FAILURES PRESENT"
exit "$fail"
