-- V21 — preserve reconciliation audit metadata during batch finalization.
--
-- LOT-PAYOUT-001-BATCH / Issue #135, Finding B1.
-- V10 records the reconciliation identity and control counters in the
-- running batch's stages JSONB. V14/V17 finalization previously replaced
-- that JSONB with stage outcomes, silently deleting the audit link.
--
-- Keep both records atomically: stage outcomes are the left operand and
-- previously persisted audit metadata is the right operand, so the
-- already-recorded audit values cannot be overwritten by caller payload.
-- V17's row lock and exact attempt fencing remain unchanged.

BEGIN;

CREATE OR REPLACE FUNCTION private.finish_payout_batch(
  p_batch_id uuid,
  p_status text,
  p_stages jsonb,
  p_counters jsonb,
  p_oldest jsonb,
  p_attempt integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $fn$
DECLARE
  v_row public.payout_batch_runs%ROWTYPE;
  v_updated integer;
BEGIN
  IF p_attempt IS NULL OR p_attempt < 1 THEN
    RAISE EXCEPTION 'batch attempt token is required'
      USING ERRCODE = '22023';
  END IF;

  -- Lock before reading the epoch. This prevents a takeover from committing
  -- between token validation and the terminal UPDATE.
  SELECT * INTO v_row
    FROM public.payout_batch_runs
   WHERE batch_id = p_batch_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'batch not found: %', p_batch_id;
  END IF;

  IF p_attempt <> v_row.attempt THEN
    RAISE EXCEPTION 'stale finish: attempt % does not match current % (batch %)',
      p_attempt, v_row.attempt, p_batch_id
      USING ERRCODE = '40001';
  END IF;

  IF v_row.status <> 'running' THEN
    RAISE EXCEPTION 'batch run is append-only: % cannot change', v_row.status;
  END IF;

  UPDATE public.payout_batch_runs
     SET status = p_status,
         finished_at = clock_timestamp(),
         -- Preserve the pre-finalization audit keys (recon_run_id,
         -- recon_rule_version and reconciliation counters) while adding
         -- the final per-stage outcomes. Existing audit values win on key
         -- collision; the runtime cannot replace recorded provenance.
         stages = COALESCE(p_stages, '{}'::jsonb) || v_row.stages,
         counters = p_counters,
         oldest_stuck = p_oldest
   WHERE batch_id = p_batch_id
     AND attempt = p_attempt
     AND status = 'running';

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'stale finish: batch attempt changed during finalization'
      USING ERRCODE = '40001';
  END IF;

  RETURN jsonb_build_object('batchId', p_batch_id, 'status', p_status);
END
$fn$;

ALTER FUNCTION private.finish_payout_batch(uuid, text, jsonb, jsonb, jsonb, integer) OWNER TO ledger_owner;
REVOKE ALL ON FUNCTION private.finish_payout_batch(uuid, text, jsonb, jsonb, jsonb, integer) FROM PUBLIC, lottorito_app;
GRANT EXECUTE ON FUNCTION private.finish_payout_batch(uuid, text, jsonb, jsonb, jsonb, integer) TO ledger_executor;

COMMIT;
