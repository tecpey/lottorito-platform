-- V10: payout batch runs + daily batch coordinator — LOT-PAYOUT-001-BATCH.
--
-- Research basis (2026 deep search):
--   - Idempotent batch: running the same job twice produces the same end
--     state (narcismiclaus 2026-01); the run identity is (pipeline version,
--     logical interval, attempt) — retries reuse the same identity.
--   - Record each run with inputs, outcomes and counters (oneuptime
--     2026-01); alert on data freshness/deadline, not only job status
--     (aicassindra 2026-10) — oldest_stuck seconds are recorded per run.
--   - Fault isolation per stage: one stage failing must not abort the
--     others (spring batch skipLimit pattern; oneuptime 2026-01).
--
-- Contract:
--   payout_batch_runs: run records with an idempotency key (run_date + kind
--   UNIQUE) — repeats of the same daily batch are no-ops; per-stage
--   outcomes + counters; oldest_stuck seconds recorded per run for the
--   alert path (alert on AGE, not count).
--
--   Private definer functions (GUC-tenant-confined, owner policies like V7):
--     private.start_payout_batch(run_date, kind, started_by)
--         -> jsonb(batchId,status,existing) — idempotent;
--     private.finish_payout_batch(id, status, stages, counters, oldest)
--         -> records outcomes; only from status='running';
--     private.record_payout_recon_run(...) -> recon link on the running batch.
CREATE TABLE public.payout_batch_runs (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  batch_id uuid NOT NULL,
  run_date date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('daily_batch')),
  status text NOT NULL DEFAULT 'running'
    CHECK (status IN ('running', 'succeeded', 'failed')),
  started_by text NOT NULL,
  stages jsonb NOT NULL DEFAULT '{}'::jsonb,
  counters jsonb NOT NULL DEFAULT '{}'::jsonb,
  oldest_stuck jsonb NOT NULL DEFAULT '[]'::jsonb,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz,
  PRIMARY KEY (tenant_id, product_id, batch_id),
  -- idempotent re-run: the same (date, kind) never runs twice
  UNIQUE (tenant_id, product_id, run_date, kind)
);

-- finish-only guard: running -> succeeded/failed once; content immutable after
CREATE FUNCTION private.payout_batch_runs_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- after a terminal status the row is append-only (no updates at all)
    IF OLD.status <> 'running' THEN
      RAISE EXCEPTION 'batch run is append-only: % cannot change', OLD.status;
    END IF;
    -- running -> running is the operational no-op transition (the recon-run
    -- link appends to stages while the batch is still running — same
    -- no-op-transition pattern as the V9 resolution guard)
    IF NEW.status = 'running' THEN
      IF NEW.finished_at IS NOT NULL THEN
        RAISE EXCEPTION 'finished_at must stay NULL while running';
      END IF;
    ELSIF NEW.status IN ('succeeded', 'failed') THEN
      IF NEW.finished_at IS NULL THEN
        RAISE EXCEPTION 'finished_at is required';
      END IF;
    ELSE
      RAISE EXCEPTION 'batch run transition not allowed: % -> %', OLD.status, NEW.status;
    END IF;
    -- identity fields are immutable (content immutability)
    NEW.started_by := OLD.started_by;
    NEW.run_date := OLD.run_date;
    NEW.kind := OLD.kind;
    RETURN NEW;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER payout_batch_runs_guard_tr
  BEFORE UPDATE ON public.payout_batch_runs
  FOR EACH ROW EXECUTE FUNCTION private.payout_batch_runs_guard();

-- ---------- start: idempotent via the (run_date, kind) unique ----------
CREATE FUNCTION private.start_payout_batch(p_run_date date, p_kind text, p_started_by text)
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
  v_existing_json jsonb;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant context GUCs are not set';
  END IF;
  -- pre-check + INSERT ... ON CONFLICT DO NOTHING (25P02-safe)
  SELECT batch_id INTO v_existing FROM public.payout_batch_runs
    WHERE tenant_id = v_tenant AND product_id = v_product
      AND run_date = p_run_date AND kind = p_kind;
  IF v_existing IS NOT NULL THEN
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
    -- concurrent winner exists: report it (idempotent)
    SELECT jsonb_build_object('batchId', batch_id, 'status', status, 'existing', true)
      INTO v_existing_json
      FROM public.payout_batch_runs
     WHERE tenant_id = v_tenant AND product_id = v_product
       AND run_date = p_run_date AND kind = p_kind;
    RETURN v_existing_json;
  END IF;
  RETURN jsonb_build_object('batchId', v_batch, 'status', 'running', 'existing', false);
END;
$$;

-- ---------- finish: only from running; outcomes immutable after ----------
CREATE FUNCTION private.finish_payout_batch(p_batch_id uuid, p_status text,
                                            p_stages jsonb, p_counters jsonb,
                                            p_oldest jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
DECLARE
  v_tenant uuid := current_setting('app.tenant_id')::uuid;
  v_product text := current_setting('app.product_id');
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant context GUCs are not set';
  END IF;
  IF p_status NOT IN ('succeeded', 'failed') THEN
    RAISE EXCEPTION 'batch status must be succeeded or failed';
  END IF;
  UPDATE public.payout_batch_runs SET
    status = p_status,
    stages = p_stages,
    counters = p_counters,
    oldest_stuck = p_oldest,
    finished_at = clock_timestamp()
  WHERE tenant_id = v_tenant AND product_id = v_product AND batch_id = p_batch_id
    AND status = 'running';
  IF NOT FOUND THEN
    -- either not found, or already finished (both refuse)
    RAISE EXCEPTION 'batch run not found or already finished';
  END IF;
  RETURN jsonb_build_object('batchId', p_batch_id, 'status', p_status);
END;
$$;

-- ---------- recon-run link (audit of what the batch ran) ----------
CREATE FUNCTION private.record_payout_recon_run(p_batch_id uuid, p_recon_run_id uuid,
                                                p_rule_version int, p_scoped int,
                                                p_matched int, p_pending int,
                                                p_breaks_new int)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
BEGIN
  IF current_setting('app.tenant_id')::uuid IS NULL
     OR current_setting('app.product_id') IS NULL THEN
    RAISE EXCEPTION 'tenant GUCs are not set';
  END IF;
  UPDATE public.payout_batch_runs
     SET stages = stages || jsonb_build_object(
           'recon_run_id', p_recon_run_id,
           'recon_rule_version', p_rule_version,
           'recon_scoped', p_scoped,
           'recon_matched', p_matched,
           'recon_pending', p_pending,
           'recon_breaks_new', p_breaks_new)
   WHERE tenant_id = current_setting('app.tenant_id')::uuid
     AND product_id = current_setting('app.product_id')
     AND batch_id = p_batch_id AND status = 'running';
  IF NOT FOUND THEN RAISE EXCEPTION 'batch run not found or not running'; END IF;
  RETURN jsonb_build_object('linked', true);
END;
$$;

ALTER TABLE public.payout_batch_runs OWNER TO ledger_owner;
-- FORCE RLS covers the table owner too: the definer functions must run AS
-- ledger_owner so the GUC-tenant-confined owner policy applies to them
-- (same pattern as V7's transition functions)
ALTER FUNCTION private.payout_batch_runs_guard OWNER TO ledger_owner;
ALTER FUNCTION private.start_payout_batch(date, text, text) OWNER TO ledger_owner;
ALTER FUNCTION private.finish_payout_batch(uuid, text, jsonb, jsonb, jsonb) OWNER TO ledger_owner;
ALTER FUNCTION private.record_payout_recon_run(uuid, uuid, int, int, int, int, int) OWNER TO ledger_owner;
ALTER TABLE public.payout_batch_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_batch_runs FORCE ROW LEVEL SECURITY;

CREATE POLICY payout_batch_runs_executor_tenant
  ON public.payout_batch_runs FOR SELECT TO ledger_executor
  USING (tenant_id = current_setting('app.tenant_id')::uuid
     AND product_id = current_setting('app.product_id'));
CREATE POLICY payout_batch_runs_owner_tenant
  ON public.payout_batch_runs FOR ALL TO ledger_owner
  USING (tenant_id = current_setting('app.tenant_id')::uuid
     AND product_id = current_setting('app.product_id'))
  WITH CHECK (tenant_id = current_setting('app.tenant_id')::uuid
     AND product_id = current_setting('app.product_id'));

GRANT SELECT ON public.payout_batch_runs TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.start_payout_batch(date, text, text) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.finish_payout_batch(uuid, text, jsonb, jsonb, jsonb) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.record_payout_recon_run(uuid, uuid, int, int, int, int, int) TO ledger_executor;
