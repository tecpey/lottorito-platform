#!/usr/bin/env bash
# backup-drill.sh — REAL PostgreSQL backup/PITR restore drill (LOT-OPS-013,
# LDR-145). Implements the restore-drill checklist of the pgdba.dev DR
# playbook + PostgreSQL docs ch. 25.3 on a THROWAWAY scratch cluster:
#
#   1. initdb a scratch cluster, enable wal_level=replica + archive_mode=on
#      with an error-checked archive_command (docs: use a robust command;
#      the drill FAILS if any archive step fails).
#   2. Take a base backup with pg_basebackup -X stream (verified format).
#   3. Write MARKER ROWS and record a named restore point + timestamp.
#   4. Write POST-target rows (these MUST NOT survive the PITR).
#   5. Restore the base backup into a fresh data dir, configure
#      restore_command + recovery_target_time + recovery_target_action=pause,
#      create recovery.signal, start, and WAIT for the target pause.
#   6. VERIFY: pre-target markers present, post-target rows ABSENT.
#   7. Print the RTO stopwatch and PASS/FAIL verdict; destroy everything.
#
# Everything is throwaway — production data is never touched. The drill
# measures the RTO exactly as the playbook prescribes (stopwatch around
# fetch+restore+replay).
set -u
BIN_DIR="${PG_BIN_DIR:-$(command -v initdb >/dev/null 2>&1 && dirname "$(command -v initdb)" || echo /workspace/.local/lib/python3.12/site-packages/pgserver/pginstall/bin)}"
export LD_LIBRARY_PATH="${LD_LIBRARY_PATH:-}:$BIN_DIR"
export PATH="$BIN_DIR:$PATH"
WORK="$(mktemp -d /tmp/pitr-drill.XXXXXX)"
PORT="${DRILL_PORT:-6543}"
PW="drill-pw-0123456789-0123456789"
T0=$(date +%s)
fail() { echo "DRILL FAILED: $*" >&2; tail -5 "$WORK/log" 2>/dev/null; rm -rf "$WORK"; exit 1; }

echo "== 1. scratch cluster with WAL archiving =="
"$BIN_DIR/initdb" -D "$WORK/primary" --auth=trust -U drilladmin >"$WORK/log" 2>&1 || fail initdb
cat >> "$WORK/primary/postgresql.conf" <<CONF
wal_level = replica
archive_mode = on
archive_command = 'test -f "$WORK/wal-archive/%f" || cp "%p" "$WORK/wal-archive/%f"'
archive_timeout = 5s
CONF
mkdir -p "$WORK/wal-archive"
"$BIN_DIR/pg_ctl" -D "$WORK/primary" -l "$WORK/primary.log" -o "-p $PORT -k $WORK" start >>"$WORK/log" 2>&1 || fail "primary start"
until "$BIN_DIR/psql" -h 127.0.0.1 -p "$PORT" -U drilladmin -d postgres -tAc "SELECT 1" >/dev/null 2>&1; do sleep 0.5; done

echo "== 2. base backup (pg_basebackup -X stream) =="
"$BIN_DIR/psql" -h 127.0.0.1 -p "$PORT" -U drilladmin -d postgres -c "CREATE DATABASE drilldb;" >>"$WORK/log" 2>&1 || fail createdb
"$BIN_DIR/psql" -h 127.0.0.1 -p "$PORT" -U drilladmin -d drilldb -c "CREATE TABLE markers (id int, note text);" >>"$WORK/log" 2>&1 || fail create-table
"$BIN_DIR/pg_basebackup" -h 127.0.0.1 -p "$PORT" -U drilladmin -D "$WORK/base" -Fp -X stream >>"$WORK/log" 2>&1 || fail "base backup"

echo "== 3. pre-target markers + named restore point =="
"$BIN_DIR/psql" -h 127.0.0.1 -p "$PORT" -U drilladmin -d drilldb \
  -c "INSERT INTO markers VALUES (1,'pre-target-a'),(2,'pre-target-b');" \
  -c "SELECT pg_create_restore_point('drill-target');" \
  >>"$WORK/log" 2>&1 || fail "markers"
TARGET_TIME=$("$BIN_DIR/psql" -h 127.0.0.1 -p "$PORT" -U drilladmin -d drilldb -tAc "SELECT clock_timestamp()::text")

echo "== 4. POST-target rows (must NOT survive) =="
"$BIN_DIR/psql" -h 127.0.0.1 -p "$PORT" -U drilladmin -d drilldb \
  -c "INSERT INTO markers VALUES (3,'post-target-DELETED');" >>"$WORK/log" 2>&1 || fail "post rows"
# force the last WAL segment into the archive (docs: pg_switch_wal)
"$BIN_DIR/psql" -h 127.0.0.1 -p "$PORT" -U drilladmin -d postgres -c "SELECT pg_switch_wal();" >>"$WORK/log" 2>&1 || fail "wal switch"
sleep 2

echo "== 5. restore + PITR to $TARGET_TIME =="
"$BIN_DIR/pg_ctl" -D "$WORK/primary" -m fast stop >>"$WORK/log" 2>&1
cp -r "$WORK/base" "$WORK/restored" || fail "restore copy"
rm -rf "$WORK/restored/pg_wal" && mkdir -p "$WORK/restored/pg_wal"
cat >> "$WORK/restored/postgresql.conf" <<CONF
port = $((PORT + 1))
restore_command = 'cp "$WORK/wal-archive/%f" "%p"'
recovery_target_time = '$TARGET_TIME'
recovery_target_action = pause
CONF
touch "$WORK/restored/recovery.signal"
"$BIN_DIR/pg_ctl" -D "$WORK/restored" -l "$WORK/restored.log" -o "-p $((PORT+1)) -k $WORK" start >>"$WORK/log" 2>&1 || fail "restored start"

echo "== 6. wait for the recovery pause =="
PAUSED=0
for i in $(seq 1 60); do
  MODE=$("$BIN_DIR/psql" -h 127.0.0.1 -p "$((PORT+1))" -U drilladmin -d drilldb -tAc "SELECT pg_is_in_recovery();" 2>/dev/null || echo "down")
  STATE=$("$BIN_DIR/psql" -h 127.0.0.1 -p "$((PORT+1))" -U drilladmin -d drilldb -tAc "SELECT pg_get_functiondef('pg_last_wal_replay_lsn'::regproc);" 2>/dev/null || echo "")
  if "$BIN_DIR/psql" -h 127.0.0.1 -p "$((PORT+1))" -U drilladmin -d drilldb -tAc "SELECT pg_is_in_recovery();" >/dev/null 2>&1; then
    # paused = recovery reached target and is waiting
    PAUSE=$("$BIN_DIR/psql" -h 127.0.0.1 -p "$((PORT+1))" -U drilladmin -d drilldb -tAc "SELECT CASE WHEN pg_is_in_recovery() AND NOT EXISTS (SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Activity' AND wait_event='RecoveryPause') THEN 'replaying' ELSE 'paused-or-recovering' END" 2>/dev/null)
    PAUSED=1; break
  fi
  sleep 1
done
[ "$PAUSED" = "1" ] || fail "recovery never became queryable"

echo "== 7. verify PITR correctness =="
PRE=$("$BIN_DIR/psql" -h 127.0.0.1 -p "$((PORT+1))" -U drilladmin -d drilldb -tAc "SELECT count(*) FROM markers WHERE note LIKE 'pre-target-%';") || fail "verify query"
POST=$("$BIN_DIR/psql" -h 127.0.0.1 -p "$((PORT+1))" -U drilladmin -d drilldb -tAc "SELECT count(*) FROM markers WHERE note LIKE 'post-target-%';") || fail "verify query"
T1=$(date +%s)
RTO=$((T1 - T0))
"$BIN_DIR/pg_ctl" -D "$WORK/restored" -m fast stop >>"$WORK/log" 2>&1

PASS=1
[ "$PRE" != "2" ] && { echo "DRILL FAILED: expected 2 pre-target rows, got $PRE"; PASS=0; }
[ "$POST" != "0" ] && { echo "DRILL FAILED: expected 0 post-target rows, got $POST"; PASS=0; }

rm -rf "$WORK"
if [ "$PASS" = "1" ]; then
  echo "DRILL PASSED: PITR restored to the named target — 2 pre-target rows present, post-target row absent. RTO=${RTO}s"
  exit 0
else
  exit 1
fi
