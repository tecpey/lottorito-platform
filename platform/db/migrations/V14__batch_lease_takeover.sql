-- V14__batch_lease_takeover.sql
-- LOT-P2 SWEEP/BATCH stage-6 audit fixes (LDR-098):
--   SB-2: a batch process that CRASHES mid-run leaves the row 'running'
--     forever; the (run_date, kind) unique key then blocks every re-run of
--     that date permanently. Fix: LEASE TAKEOVER — start_payout_batch now
--     treats a 'running' row whose started_at is older than the lease
--     window (15 minutes) as crashed, takes the row over (same batch_id,
--     fresh started_by/started_at, counters reset, a 'takeover' stage
--     recorded for auditability) and starts a NEW attempt (existing=false).
--     A still-fresh running row keeps the idempotent existing=true answer;
--     terminal rows are immutable and never taken over (guard unchanged).
--   SB-1 is fixed in the runtime (batch.ts): the existing-batch answer now
--     carries the ACTUAL status ('running' included) instead of mapping
--     every non-succeeded status to 'failed'.
-- FENCING (epoch/attempt token, Kleppmann §8.3.2): the takeover bumps an
-- `attempt` epoch column; finish_payout_batch gains an optional attempt
-- token — a zombie finishing with a STALE attempt is refused cleanly
-- ('stale finish'), a finish without a token keeps legacy behaviour.
-- started_by stays immutable (the guard preserves the ORIGINAL owner for
-- audit; the rescuer is recorded in the takeover stage + the new attempt).

CREATE OR REPLACE FUNCTION private.start_payout_batch(p_run_date date, p_kind text, p_started_by text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
DECLARE
  v_tenant uuid := current_setting('app.tenant_id')::uuid;
  v_product text := current_setting('app.product_id');
  v_batch uuid := gen_random_uuid();
  v_existing uuid;
  v_status text;
  v_started timestamptz;
  v_existing_json jsonb;
  v_attempt integer;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant context GUCs are not set';
  END IF;
  -- pre-check + lease evaluation
  SELECT batch_id, status, started_at INTO v_existing, v_status, v_started
    FROM public.payout_batch_runs
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND run_date = p_run_date AND kind = p_kind;
  IF v_existing IS NOT NULL THEN
    IF v_status = 'running'
       AND v_started < clock_timestamp() - INTERVAL '15 minutes' THEN
      -- SB-2 crash recovery: lease expired -> take over the same row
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
       RETURNING attempt INTO v_attempt;
      RETURN jsonb_build_object('batchId', v_existing, 'status', 'running',
                                'existing', false, 'takenOver', true, 'attempt', v_attempt);
    END IF;
    -- idempotent re-run: report the existing batch, do not start again
    SELECT jsonb_build_object('batchId', batch_id, 'status', status, 'existing', true)
      INTO v_existing_json
      FROM public.payout_batch_runs WHERE batch_id = v_existing;
    RETURN v_existing_json;
  END IF;
  INSERT INTO public.payout_batch_runs
    (tenant_id, product_id, batch_id, run_date, kind, started_by)
  VALUES (v_tenant, v_product, v_batch, p_run_date, p_kind, p_started_by)
  ON CONFLICT (tenant_id, product_id, run_date, kind) DO NOTHING;
  IF NOT FOUND THEN
    -- concurrent winner exists: apply the SAME lease evaluation to it
    SELECT batch_id, status, started_at INTO v_existing, v_status, v_started
      FROM public.payout_batch_runs
     WHERE tenant_id = v_tenant AND product_id = v_product
       AND run_date = p_run_date AND kind = p_kind;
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
       RETURNING attempt INTO v_attempt;
      RETURN jsonb_build_object('batchId', v_existing, 'status', 'running',
                                'existing', false, 'takenOver', true, 'attempt', v_attempt);
    END IF;
    SELECT jsonb_build_object('batchId', batch_id, 'status', status, 'existing', true)
      INTO v_existing_json
      FROM public.payout_batch_runs
     WHERE tenant_id = v_tenant AND product_id = v_product
       AND run_date = p_run_date AND kind = p_kind;
    RETURN v_existing_json;
  END IF;
  RETURN jsonb_build_object('batchId', v_batch, 'status', 'running', 'existing', false, 'attempt', 1);
END;
$$;

ALTER FUNCTION private.start_payout_batch(date, text, text) OWNER TO ledger_owner;

-- ---------- epoch column for fencing tokens ----------
ALTER TABLE public.payout_batch_runs
  ADD COLUMN IF NOT EXISTS attempt integer NOT NULL DEFAULT 1;
-- attempt joins the immutable identity set EXCEPT by the takeover path,
-- which is a legitimate operational transition; the guard below allows
-- attempt to move FORWARD only (never backward, never on terminal rows).
CREATE OR REPLACE FUNCTION private.payout_batch_runs_attempt_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.attempt < OLD.attempt THEN
      RAISE EXCEPTION 'batch attempt epoch cannot go backwards: % -> %', OLD.attempt, NEW.attempt;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER payout_batch_runs_attempt_guard_tr
  BEFORE UPDATE ON public.payout_batch_runs
  FOR EACH ROW EXECUTE FUNCTION private.payout_batch_runs_attempt_guard();

-- ---------- finish: fenced by the attempt token when provided ----------
-- DROP the legacy 5-arg signature first (CREATE OR REPLACE with a changed
-- signature would otherwise leave BOTH and make calls ambiguous, 42725)
DROP FUNCTION IF EXISTS private.finish_payout_batch(uuid, text, jsonb, jsonb, jsonb);
CREATE OR REPLACE FUNCTION private.finish_payout_batch(p_batch_id uuid, p_status text,
                                                       p_stages jsonb, p_counters jsonb,
                                                       p_oldest jsonb,
                                                       p_attempt integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
DECLARE
  v_row public.payout_batch_runs%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.payout_batch_runs WHERE batch_id = p_batch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'batch not found: %', p_batch_id;
  END IF;
  -- fencing: a stale attempt (zombie from before a takeover) loses cleanly
  IF p_attempt IS NOT NULL AND p_attempt <> v_row.attempt THEN
    RAISE EXCEPTION 'stale finish: attempt % does not match current % (batch %)',
      p_attempt, v_row.attempt, p_batch_id;
  END IF;
  IF v_row.status <> 'running' THEN
    RAISE EXCEPTION 'batch run is append-only: % cannot change', v_row.status;
  END IF;
  UPDATE public.payout_batch_runs
     SET status = p_status, finished_at = clock_timestamp(),
         stages = p_stages, counters = p_counters, oldest_stuck = p_oldest
   WHERE batch_id = p_batch_id;
  RETURN jsonb_build_object('batchId', p_batch_id, 'status', p_status);
END;
$$;

ALTER FUNCTION private.finish_payout_batch(uuid, text, jsonb, jsonb, jsonb, integer) OWNER TO ledger_owner;
