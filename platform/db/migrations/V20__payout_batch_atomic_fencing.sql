-- V20 — atomic batch-attempt fencing (LOT-P2 stage-9 regression, LDR-101).
--
-- V14 added an attempt epoch but left three gaps:
--   1) the runtime did not forward the epoch to finish_payout_batch;
--   2) finish read the row without a lock, checked the epoch, then updated
--      by batch_id only (a READ COMMITTED TOCTOU race);
--   3) start/takeover read and updated without locking/rechecking the
--      logical batch row, so concurrent rescuers could both take it over.
--
-- This additive migration makes claim/takeover and finish decisions
-- serializable at the logical batch row boundary. The 15-minute V14 lease
-- remains unchanged and is still an owner-gated operational parameter.
-- V14 history is intentionally not rewritten.

BEGIN;

CREATE OR REPLACE FUNCTION private.start_payout_batch(
  p_run_date date,
  p_kind text,
  p_started_by text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $fn$
DECLARE
  v_tenant uuid := NULLIF(current_setting('app.tenant_id', true), '')::uuid;
  v_product text := NULLIF(current_setting('app.product_id', true), '');
  v_batch uuid := gen_random_uuid();
  v_existing uuid;
  v_status text;
  v_started timestamptz;
  v_attempt integer;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant context GUCs are not set' USING ERRCODE = '42501';
  END IF;

  -- Existing logical batch: lock BEFORE evaluating status/lease. A competing
  -- finisher or rescuer must wait and then observe the committed current row.
  SELECT batch_id, status, started_at, attempt
    INTO v_existing, v_status, v_started, v_attempt
    FROM public.payout_batch_runs
   WHERE tenant_id = v_tenant
     AND product_id = v_product
     AND run_date = p_run_date
     AND kind = p_kind
   FOR UPDATE;

  IF FOUND THEN
    IF v_status = 'running'
       AND v_started < clock_timestamp() - INTERVAL '15 minutes' THEN
      UPDATE public.payout_batch_runs
         SET started_by = p_started_by,
             started_at = clock_timestamp(),
             finished_at = NULL,
             stages = jsonb_build_object(
               'takeover', jsonb_build_object(
                 'stage', 'takeover', 'ok', true,
                 'detail', jsonb_build_object(
                   'reason', 'lease_expired',
                   'previous_started_at', v_started,
                   'taken_over_by', p_started_by))),
             counters = '{}'::jsonb,
             oldest_stuck = '[]'::jsonb,
             attempt = attempt + 1
       WHERE batch_id = v_existing
         AND status = 'running'
         AND attempt = v_attempt
         AND started_at = v_started
         AND started_at < clock_timestamp() - INTERVAL '15 minutes'
       RETURNING attempt INTO v_attempt;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'batch lease takeover compare-and-set lost'
          USING ERRCODE = '40001';
      END IF;

      RETURN jsonb_build_object(
        'batchId', v_existing, 'status', 'running',
        'existing', false, 'takenOver', true, 'attempt', v_attempt
      );
    END IF;

    RETURN jsonb_build_object(
      'batchId', v_existing, 'status', v_status,
      'existing', true, 'attempt', v_attempt
    );
  END IF;

  -- First claim. If another transaction inserts the same logical identity,
  -- ON CONFLICT waits for it; the loser then locks and re-evaluates that row.
  INSERT INTO public.payout_batch_runs
    (tenant_id, product_id, batch_id, run_date, kind, started_by)
  VALUES (v_tenant, v_product, v_batch, p_run_date, p_kind, p_started_by)
  ON CONFLICT (tenant_id, product_id, run_date, kind) DO NOTHING;

  IF NOT FOUND THEN
    SELECT batch_id, status, started_at, attempt
      INTO v_existing, v_status, v_started, v_attempt
      FROM public.payout_batch_runs
     WHERE tenant_id = v_tenant
       AND product_id = v_product
       AND run_date = p_run_date
       AND kind = p_kind
     FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'logical batch disappeared during concurrent claim'
        USING ERRCODE = '40001';
    END IF;

    IF v_status = 'running'
       AND v_started < clock_timestamp() - INTERVAL '15 minutes' THEN
      UPDATE public.payout_batch_runs
         SET started_by = p_started_by,
             started_at = clock_timestamp(),
             finished_at = NULL,
             stages = jsonb_build_object(
               'takeover', jsonb_build_object(
                 'stage', 'takeover', 'ok', true,
                 'detail', jsonb_build_object(
                   'reason', 'lease_expired',
                   'previous_started_at', v_started,
                   'taken_over_by', p_started_by))),
             counters = '{}'::jsonb,
             oldest_stuck = '[]'::jsonb,
             attempt = attempt + 1
       WHERE batch_id = v_existing
         AND status = 'running'
         AND attempt = v_attempt
         AND started_at = v_started
         AND started_at < clock_timestamp() - INTERVAL '15 minutes'
       RETURNING attempt INTO v_attempt;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'batch lease takeover compare-and-set lost'
          USING ERRCODE = '40001';
      END IF;

      RETURN jsonb_build_object(
        'batchId', v_existing, 'status', 'running',
        'existing', false, 'takenOver', true, 'attempt', v_attempt
      );
    END IF;

    RETURN jsonb_build_object(
      'batchId', v_existing, 'status', v_status,
      'existing', true, 'attempt', v_attempt
    );
  END IF;

  RETURN jsonb_build_object(
    'batchId', v_batch, 'status', 'running',
    'existing', false, 'attempt', 1
  );
END
$fn$;

ALTER FUNCTION private.start_payout_batch(date, text, text) OWNER TO ledger_owner;
REVOKE ALL ON FUNCTION private.start_payout_batch(date, text, text) FROM PUBLIC, lottorito_app;
GRANT EXECUTE ON FUNCTION private.start_payout_batch(date, text, text) TO ledger_executor;

-- Remove the nullable/defaulted fencing parameter: every caller must provide
-- the exact epoch returned by start_payout_batch.
DROP FUNCTION IF EXISTS private.finish_payout_batch(uuid, text, jsonb, jsonb, jsonb, integer);
CREATE FUNCTION private.finish_payout_batch(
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
         stages = p_stages,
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
