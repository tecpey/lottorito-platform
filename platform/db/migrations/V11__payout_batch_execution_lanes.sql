-- V11: payout execution lanes, durable attempts and database-enforced fencing.
-- LOT-PAYOUT-001-BATCH-V11.
--
-- Cutover prerequisite: stop and drain every V10 batch worker before applying
-- this migration. V10 workers do not carry fencing tokens and cannot be
-- retroactively fenced by this schema change.
--
-- One Lane serializes one (tenant, product, pipeline) across run dates.
-- An unresolved batch owns the lane until success or a separately governed
-- operator resolution. Operator resolution is intentionally not exposed yet.

BEGIN;

CREATE TABLE public.payout_batch_attempts (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  batch_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  attempt_no integer NOT NULL CHECK (attempt_no >= 0),
  worker_id text,
  fencing_token bigint NOT NULL CHECK (fencing_token >= 0),
  status text NOT NULL CHECK (status IN
    ('running', 'succeeded', 'failed', 'lease_expired', 'legacy_unfenced')),
  started_at timestamptz NOT NULL,
  heartbeat_at timestamptz,
  finished_at timestamptz,
  recon_run_id uuid,
  recon_rule_version integer,
  recon_scoped integer,
  recon_matched integer,
  recon_pending integer,
  recon_breaks integer,
  PRIMARY KEY (tenant_id, product_id, attempt_id),
  UNIQUE (tenant_id, product_id, batch_id, attempt_id),
  UNIQUE (tenant_id, product_id, batch_id, attempt_no),
  FOREIGN KEY (tenant_id, product_id, batch_id)
    REFERENCES public.payout_batch_runs (tenant_id, product_id, batch_id),
  FOREIGN KEY (tenant_id, product_id, recon_run_id)
    REFERENCES public.payout_recon_runs (tenant_id, product_id, run_id),
  CHECK (heartbeat_at IS NULL OR heartbeat_at >= started_at),
  CHECK (finished_at IS NULL OR finished_at >= started_at),
  CHECK (
    (status = 'running' AND finished_at IS NULL AND heartbeat_at IS NOT NULL
       AND worker_id IS NOT NULL AND attempt_no > 0 AND fencing_token > 0)
    OR
    (status = 'legacy_unfenced' AND finished_at IS NOT NULL
       AND heartbeat_at IS NULL AND worker_id IS NULL
       AND attempt_no = 0 AND fencing_token = 0)
    OR
    (status IN ('succeeded', 'failed', 'lease_expired') AND finished_at IS NOT NULL
       AND worker_id IS NOT NULL AND attempt_no > 0 AND fencing_token > 0)
  ),
  CHECK (
    (recon_run_id IS NULL AND recon_rule_version IS NULL AND recon_scoped IS NULL
       AND recon_matched IS NULL AND recon_pending IS NULL AND recon_breaks IS NULL)
    OR
    (recon_run_id IS NOT NULL AND recon_rule_version IS NOT NULL AND recon_scoped IS NOT NULL
       AND recon_matched IS NOT NULL AND recon_pending IS NOT NULL AND recon_breaks IS NOT NULL)
  )
);

CREATE INDEX payout_batch_attempts_batch_idx
  ON public.payout_batch_attempts (tenant_id, product_id, batch_id, attempt_no DESC);

CREATE TABLE public.payout_execution_lanes (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  kind text NOT NULL CHECK (kind IN ('daily_batch')),
  active_batch_id uuid,
  active_attempt_id uuid,
  lease_owner text,
  lease_expires_at timestamptz,
  heartbeat_at timestamptz,
  fencing_token bigint NOT NULL DEFAULT 0 CHECK (fencing_token >= 0),
  blocked_reason text CHECK (blocked_reason IS NULL OR
    blocked_reason IN ('business_failure_requires_operator_resolution')),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, kind),
  FOREIGN KEY (tenant_id, product_id, active_batch_id)
    REFERENCES public.payout_batch_runs (tenant_id, product_id, batch_id),
  FOREIGN KEY (tenant_id, product_id, active_batch_id, active_attempt_id)
    REFERENCES public.payout_batch_attempts
      (tenant_id, product_id, batch_id, attempt_id),
  CHECK (active_attempt_id IS NULL OR active_batch_id IS NOT NULL),
  CHECK ((active_attempt_id IS NULL) = (lease_owner IS NULL)),
  CHECK ((lease_owner IS NULL) = (lease_expires_at IS NULL)),
  CHECK ((lease_owner IS NULL) = (heartbeat_at IS NULL)),
  CHECK (lease_expires_at IS NULL OR lease_expires_at > heartbeat_at),
  CHECK (blocked_reason IS NULL OR
    (active_batch_id IS NOT NULL AND active_attempt_id IS NULL AND lease_owner IS NULL))
);

CREATE TABLE public.payout_batch_attempt_events (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  event_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN
    ('legacy_import', 'claimed', 'recovered', 'heartbeat', 'lease_expired',
     'stage_started', 'stage_succeeded', 'stage_failed', 'succeeded', 'failed')),
  worker_id text,
  fencing_token bigint NOT NULL CHECK (fencing_token >= 0),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detail) = 'object'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, event_id),
  FOREIGN KEY (tenant_id, product_id, batch_id, attempt_id)
    REFERENCES public.payout_batch_attempts
      (tenant_id, product_id, batch_id, attempt_id),
  CHECK (
    (event_type = 'legacy_import' AND worker_id IS NULL AND fencing_token = 0)
    OR
    (event_type <> 'legacy_import' AND worker_id IS NOT NULL AND fencing_token > 0)
  )
);

CREATE INDEX payout_batch_attempt_events_history_idx
  ON public.payout_batch_attempt_events
    (tenant_id, product_id, batch_id, occurred_at, event_id);

CREATE FUNCTION private.payout_batch_attempts_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payout batch attempts are append-only';
  END IF;
  IF OLD.status <> 'running' THEN
    RAISE EXCEPTION 'payout batch attempt is terminal: %', OLD.status;
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.product_id IS DISTINCT FROM OLD.product_id
     OR NEW.batch_id IS DISTINCT FROM OLD.batch_id
     OR NEW.attempt_id IS DISTINCT FROM OLD.attempt_id
     OR NEW.attempt_no IS DISTINCT FROM OLD.attempt_no
     OR NEW.worker_id IS DISTINCT FROM OLD.worker_id
     OR NEW.fencing_token IS DISTINCT FROM OLD.fencing_token
     OR NEW.started_at IS DISTINCT FROM OLD.started_at THEN
    RAISE EXCEPTION 'payout batch attempt identity is immutable';
  END IF;
  IF NEW.heartbeat_at IS DISTINCT FROM OLD.heartbeat_at
     AND NEW.heartbeat_at < OLD.heartbeat_at THEN
    RAISE EXCEPTION 'payout batch heartbeat cannot move backwards';
  END IF;
  IF OLD.recon_run_id IS NOT NULL AND
     (NEW.recon_run_id, NEW.recon_rule_version, NEW.recon_scoped,
      NEW.recon_matched, NEW.recon_pending, NEW.recon_breaks)
       IS DISTINCT FROM
     (OLD.recon_run_id, OLD.recon_rule_version, OLD.recon_scoped,
      OLD.recon_matched, OLD.recon_pending, OLD.recon_breaks) THEN
    RAISE EXCEPTION 'payout batch reconciliation evidence is immutable once linked';
  END IF;
  IF NEW.status NOT IN ('running', 'succeeded', 'failed', 'lease_expired') THEN
    RAISE EXCEPTION 'invalid payout batch attempt transition';
  END IF;
  IF NEW.status = 'running' AND NEW.finished_at IS NOT NULL THEN
    RAISE EXCEPTION 'running attempt cannot have finished_at';
  END IF;
  IF NEW.status <> 'running' AND NEW.finished_at IS NULL THEN
    RAISE EXCEPTION 'terminal attempt requires finished_at';
  END IF;
  RETURN NEW;
END
$fn$;

CREATE TRIGGER payout_batch_attempts_guard_tr
  BEFORE UPDATE OR DELETE ON public.payout_batch_attempts
  FOR EACH ROW EXECUTE FUNCTION private.payout_batch_attempts_guard();

CREATE TRIGGER payout_batch_attempt_events_immutable
  BEFORE UPDATE OR DELETE ON public.payout_batch_attempt_events
  FOR EACH ROW EXECUTE FUNCTION private.reject_immutable_mutation();

ALTER TABLE public.payout_batch_attempts OWNER TO ledger_owner;
ALTER TABLE public.payout_execution_lanes OWNER TO ledger_owner;
ALTER TABLE public.payout_batch_attempt_events OWNER TO ledger_owner;
ALTER FUNCTION private.payout_batch_attempts_guard() OWNER TO ledger_owner;

ALTER TABLE public.payout_batch_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_batch_attempts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payout_execution_lanes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_execution_lanes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payout_batch_attempt_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_batch_attempt_events FORCE ROW LEVEL SECURITY;

CREATE POLICY payout_batch_attempts_executor_read
  ON public.payout_batch_attempts FOR SELECT TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_batch_attempts_owner
  ON public.payout_batch_attempts FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));

CREATE POLICY payout_execution_lanes_executor_read
  ON public.payout_execution_lanes FOR SELECT TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_execution_lanes_owner
  ON public.payout_execution_lanes FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));

CREATE POLICY payout_batch_attempt_events_executor_read
  ON public.payout_batch_attempt_events FOR SELECT TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_batch_attempt_events_owner
  ON public.payout_batch_attempt_events FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));

GRANT SELECT ON public.payout_batch_attempts TO ledger_executor;
GRANT SELECT ON public.payout_execution_lanes TO ledger_executor;
GRANT SELECT ON public.payout_batch_attempt_events TO ledger_executor;

-- Backfill only when each lane has at most one unresolved V10 batch.
-- A V10 running row has no trustworthy worker/lease metadata; preserve that
-- uncertainty as attempt 0 rather than inventing an owner or expiry time.
DO $backfill$
DECLARE
  v_conflict record;
  v_batch record;
  v_attempt_id uuid;
  v_now timestamptz;
BEGIN
  SELECT tenant_id, product_id, kind, count(*) AS unresolved_count
    INTO v_conflict
    FROM public.payout_batch_runs
   WHERE status IN ('running', 'failed')
   GROUP BY tenant_id, product_id, kind
  HAVING count(*) > 1
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION
      'V11 backfill blocked: multiple unresolved batches for tenant %, product %, pipeline % (count %)',
      v_conflict.tenant_id, v_conflict.product_id, v_conflict.kind,
      v_conflict.unresolved_count;
  END IF;

  FOR v_batch IN
    SELECT tenant_id, product_id, batch_id, kind, status, started_at
      FROM public.payout_batch_runs
     WHERE status IN ('running', 'failed')
     ORDER BY tenant_id, product_id, kind, run_date
  LOOP
    v_attempt_id := gen_random_uuid();
    v_now := clock_timestamp();
    INSERT INTO public.payout_execution_lanes
      (tenant_id, product_id, kind, active_batch_id, fencing_token,
       blocked_reason, updated_at)
    VALUES
      (v_batch.tenant_id, v_batch.product_id, v_batch.kind, v_batch.batch_id, 0,
       CASE WHEN v_batch.status = 'failed'
         THEN 'business_failure_requires_operator_resolution' ELSE NULL END,
       v_now);
    INSERT INTO public.payout_batch_attempts
      (tenant_id, product_id, batch_id, attempt_id, attempt_no, worker_id,
       fencing_token, status, started_at, heartbeat_at, finished_at)
    VALUES
      (v_batch.tenant_id, v_batch.product_id, v_batch.batch_id, v_attempt_id, 0,
       NULL, 0, 'legacy_unfenced', v_batch.started_at, NULL, v_now);
    INSERT INTO public.payout_batch_attempt_events
      (tenant_id, product_id, event_id, batch_id, attempt_id, event_type,
       worker_id, fencing_token, detail, occurred_at)
    VALUES
      (v_batch.tenant_id, v_batch.product_id, gen_random_uuid(), v_batch.batch_id,
       v_attempt_id, 'legacy_import', NULL, 0,
       jsonb_build_object('source', 'V10', 'source_status', v_batch.status,
                          'worker_identity', 'unknown', 'lease_state', 'unknown'),
       v_now);
  END LOOP;
END
$backfill$;

CREATE FUNCTION private.assert_payout_batch_lease(
  p_batch_id uuid, p_attempt_id uuid, p_worker_id text, p_fencing_token bigint
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
  v_tenant uuid := (pg_catalog.current_setting('app.tenant_id', true))::uuid;
  v_product text := pg_catalog.current_setting('app.product_id', true);
  v_lane public.payout_execution_lanes%ROWTYPE;
  v_batch public.payout_batch_runs%ROWTYPE;
  v_attempt public.payout_batch_attempts%ROWTYPE;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL OR p_worker_id IS NULL
     OR pg_catalog.btrim(p_worker_id) = '' THEN
    RAISE EXCEPTION 'LOT_BATCH_LEASE_LOST' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO v_lane
    FROM public.payout_execution_lanes
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND kind = 'daily_batch'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LOT_BATCH_LEASE_LOST' USING ERRCODE = '55000';
  END IF;
  IF v_lane.active_batch_id IS DISTINCT FROM p_batch_id
     OR v_lane.active_attempt_id IS DISTINCT FROM p_attempt_id
     OR v_lane.lease_owner IS DISTINCT FROM p_worker_id
     OR v_lane.fencing_token IS DISTINCT FROM p_fencing_token
     OR v_lane.lease_expires_at IS NULL
     OR v_lane.lease_expires_at <= pg_catalog.clock_timestamp() THEN
    RAISE EXCEPTION 'LOT_BATCH_LEASE_LOST' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO v_batch
    FROM public.payout_batch_runs
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND batch_id = p_batch_id
   FOR UPDATE;
  IF NOT FOUND OR v_batch.status <> 'running' THEN
    RAISE EXCEPTION 'LOT_BATCH_LEASE_LOST' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO v_attempt
    FROM public.payout_batch_attempts
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND batch_id = p_batch_id AND attempt_id = p_attempt_id
   FOR UPDATE;
  IF NOT FOUND OR v_attempt.status <> 'running'
     OR v_attempt.worker_id IS DISTINCT FROM p_worker_id
     OR v_attempt.fencing_token IS DISTINCT FROM p_fencing_token THEN
    RAISE EXCEPTION 'LOT_BATCH_LEASE_LOST' USING ERRCODE = '55000';
  END IF;
END
$fn$;

CREATE FUNCTION private.claim_payout_batch(
  p_run_date date, p_kind text, p_worker_id text, p_lease_ttl_ms integer
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
  v_tenant uuid := (pg_catalog.current_setting('app.tenant_id', true))::uuid;
  v_product text := pg_catalog.current_setting('app.product_id', true);
  v_lane public.payout_execution_lanes%ROWTYPE;
  v_batch public.payout_batch_runs%ROWTYPE;
  v_attempt public.payout_batch_attempts%ROWTYPE;
  v_unresolved_count integer;
  v_attempt_no integer;
  v_attempt_id uuid;
  v_token bigint;
  v_now timestamptz;
  v_expires timestamptz;
  v_had_attempt boolean;
  v_claim_event text;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant context GUCs are not set';
  END IF;
  IF p_kind IS DISTINCT FROM 'daily_batch' OR p_run_date IS NULL
     OR p_worker_id IS NULL OR pg_catalog.btrim(p_worker_id) = ''
     OR pg_catalog.length(p_worker_id) > 128
     OR p_lease_ttl_ms IS NULL OR p_lease_ttl_ms <= 0 THEN
    RAISE EXCEPTION 'invalid payout batch claim parameters';
  END IF;

  INSERT INTO public.payout_execution_lanes (tenant_id, product_id, kind)
  VALUES (v_tenant, v_product, p_kind)
  ON CONFLICT (tenant_id, product_id, kind) DO NOTHING;
  SELECT * INTO v_lane
    FROM public.payout_execution_lanes
   WHERE tenant_id = v_tenant AND product_id = v_product AND kind = p_kind
   FOR UPDATE;

  IF v_lane.active_batch_id IS NULL THEN
    SELECT pg_catalog.count(*) INTO v_unresolved_count
      FROM public.payout_batch_runs
     WHERE tenant_id = v_tenant AND product_id = v_product
       AND kind = p_kind AND status IN ('running', 'failed');
    IF v_unresolved_count > 1 THEN
      RAISE EXCEPTION 'multiple unresolved payout batches violate execution lane invariant';
    ELSIF v_unresolved_count = 1 THEN
      SELECT * INTO v_batch
        FROM public.payout_batch_runs
       WHERE tenant_id = v_tenant AND product_id = v_product
         AND kind = p_kind AND status IN ('running', 'failed')
       ORDER BY run_date
       LIMIT 1
       FOR UPDATE;
      UPDATE public.payout_execution_lanes
         SET active_batch_id = v_batch.batch_id,
             blocked_reason = CASE WHEN v_batch.status = 'failed'
               THEN 'business_failure_requires_operator_resolution' ELSE NULL END,
             updated_at = pg_catalog.clock_timestamp()
       WHERE tenant_id = v_tenant AND product_id = v_product AND kind = p_kind;
      SELECT * INTO v_lane
        FROM public.payout_execution_lanes
       WHERE tenant_id = v_tenant AND product_id = v_product AND kind = p_kind;
    ELSE
      SELECT * INTO v_batch
        FROM public.payout_batch_runs
       WHERE tenant_id = v_tenant AND product_id = v_product
         AND run_date = p_run_date AND kind = p_kind
       FOR UPDATE;
      IF FOUND THEN
        RETURN pg_catalog.jsonb_build_object(
          'state', 'terminal', 'batchId', v_batch.batch_id,
          'status', v_batch.status, 'existing', true);
      END IF;
      v_batch.batch_id := pg_catalog.gen_random_uuid();
      INSERT INTO public.payout_batch_runs
        (tenant_id, product_id, batch_id, run_date, kind, status, started_by)
      VALUES (v_tenant, v_product, v_batch.batch_id, p_run_date, p_kind,
              'running', p_worker_id);
      v_batch.status := 'running';
      v_batch.run_date := p_run_date;
      v_batch.kind := p_kind;
      v_batch.tenant_id := v_tenant;
      v_batch.product_id := v_product;
    END IF;
  END IF;

  IF v_lane.active_batch_id IS NOT NULL THEN
    SELECT * INTO v_batch
      FROM public.payout_batch_runs
     WHERE tenant_id = v_tenant AND product_id = v_product
       AND batch_id = v_lane.active_batch_id
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'execution lane references a missing batch';
    END IF;
    IF v_batch.run_date <> p_run_date THEN
      RETURN pg_catalog.jsonb_build_object(
        'state', 'blocked', 'batchId', v_batch.batch_id,
        'status', v_batch.status, 'runDate', v_batch.run_date,
        'existing', true, 'reason', 'prior_batch_unresolved');
    END IF;
    IF v_batch.status = 'failed' THEN
      RETURN pg_catalog.jsonb_build_object(
        'state', 'blocked', 'batchId', v_batch.batch_id,
        'status', 'failed', 'runDate', v_batch.run_date,
        'existing', true, 'reason', 'operator_resolution_required');
    ELSIF v_batch.status <> 'running' THEN
      RAISE EXCEPTION 'execution lane references a non-running batch';
    END IF;

    IF v_lane.active_attempt_id IS NOT NULL THEN
      IF v_lane.lease_expires_at IS NULL THEN
        RAISE EXCEPTION 'execution lane has an attempt without a lease';
      END IF;
      IF v_lane.lease_expires_at > pg_catalog.clock_timestamp() THEN
        RETURN pg_catalog.jsonb_build_object(
          'state', 'busy', 'batchId', v_batch.batch_id,
          'status', 'running', 'runDate', v_batch.run_date,
          'existing', true, 'reason', 'lease_active');
      END IF;
      SELECT * INTO v_attempt
        FROM public.payout_batch_attempts
       WHERE tenant_id = v_tenant AND product_id = v_product
         AND batch_id = v_batch.batch_id
         AND attempt_id = v_lane.active_attempt_id
       FOR UPDATE;
      IF NOT FOUND OR v_attempt.status <> 'running' THEN
        RAISE EXCEPTION 'execution lane references a non-running attempt';
      END IF;
      UPDATE public.payout_batch_attempts
         SET status = 'lease_expired', finished_at = pg_catalog.clock_timestamp()
       WHERE tenant_id = v_tenant AND product_id = v_product
         AND batch_id = v_batch.batch_id AND attempt_id = v_attempt.attempt_id;
      INSERT INTO public.payout_batch_attempt_events
        (tenant_id, product_id, event_id, batch_id, attempt_id, event_type,
         worker_id, fencing_token, detail)
      VALUES (v_tenant, v_product, pg_catalog.gen_random_uuid(),
              v_batch.batch_id, v_attempt.attempt_id, 'lease_expired',
              v_attempt.worker_id, v_attempt.fencing_token,
              pg_catalog.jsonb_build_object('reason', 'database_lease_expired'));
      UPDATE public.payout_execution_lanes
         SET active_attempt_id = NULL, lease_owner = NULL,
             lease_expires_at = NULL, heartbeat_at = NULL,
             updated_at = pg_catalog.clock_timestamp()
       WHERE tenant_id = v_tenant AND product_id = v_product AND kind = p_kind;
      v_lane.active_attempt_id := NULL;
      v_lane.lease_owner := NULL;
      v_lane.lease_expires_at := NULL;
      v_lane.heartbeat_at := NULL;
    END IF;
  END IF;

  SELECT pg_catalog.count(*) > 0 INTO v_had_attempt
    FROM public.payout_batch_attempts
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND batch_id = v_batch.batch_id;
  SELECT COALESCE(pg_catalog.max(attempt_no), 0) + 1 INTO v_attempt_no
    FROM public.payout_batch_attempts
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND batch_id = v_batch.batch_id;
  IF v_lane.fencing_token = 9223372036854775807 THEN
    RAISE EXCEPTION 'payout batch fencing token exhausted';
  END IF;
  v_token := v_lane.fencing_token + 1;
  v_attempt_id := pg_catalog.gen_random_uuid();
  v_now := pg_catalog.clock_timestamp();
  v_expires := v_now + pg_catalog.make_interval(secs => p_lease_ttl_ms::double precision / 1000.0);

  INSERT INTO public.payout_batch_attempts
    (tenant_id, product_id, batch_id, attempt_id, attempt_no, worker_id,
     fencing_token, status, started_at, heartbeat_at)
  VALUES (v_tenant, v_product, v_batch.batch_id, v_attempt_id, v_attempt_no,
          p_worker_id, v_token, 'running', v_now, v_now);
  UPDATE public.payout_execution_lanes
     SET active_batch_id = v_batch.batch_id,
         active_attempt_id = v_attempt_id,
         lease_owner = p_worker_id,
         lease_expires_at = v_expires,
         heartbeat_at = v_now,
         fencing_token = v_token,
         blocked_reason = NULL,
         updated_at = v_now
   WHERE tenant_id = v_tenant AND product_id = v_product AND kind = p_kind;

  v_claim_event := CASE WHEN v_had_attempt THEN 'recovered' ELSE 'claimed' END;
  INSERT INTO public.payout_batch_attempt_events
    (tenant_id, product_id, event_id, batch_id, attempt_id, event_type,
     worker_id, fencing_token, detail, occurred_at)
  VALUES (v_tenant, v_product, pg_catalog.gen_random_uuid(),
          v_batch.batch_id, v_attempt_id, v_claim_event, p_worker_id,
          v_token, pg_catalog.jsonb_build_object(
            'attempt_no', v_attempt_no, 'lease_expires_at', v_expires), v_now);

  RETURN pg_catalog.jsonb_build_object(
    'state', 'claimed', 'batchId', v_batch.batch_id,
    'status', 'running', 'runDate', v_batch.run_date,
    'attemptId', v_attempt_id, 'attemptNo', v_attempt_no,
    'workerId', p_worker_id, 'fencingToken', v_token::text,
    'leaseExpiresAt', v_expires, 'existing', v_had_attempt);
END
$fn$;

CREATE FUNCTION private.heartbeat_payout_batch(
  p_batch_id uuid, p_attempt_id uuid, p_worker_id text,
  p_fencing_token bigint, p_lease_ttl_ms integer
) RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
  v_tenant uuid := (pg_catalog.current_setting('app.tenant_id', true))::uuid;
  v_product text := pg_catalog.current_setting('app.product_id', true);
  v_now timestamptz;
  v_expires timestamptz;
BEGIN
  IF p_lease_ttl_ms IS NULL OR p_lease_ttl_ms <= 0 THEN
    RAISE EXCEPTION 'lease TTL must be positive';
  END IF;
  PERFORM private.assert_payout_batch_lease(
    p_batch_id, p_attempt_id, p_worker_id, p_fencing_token);
  v_now := pg_catalog.clock_timestamp();
  v_expires := v_now + pg_catalog.make_interval(secs => p_lease_ttl_ms::double precision / 1000.0);
  UPDATE public.payout_execution_lanes
     SET heartbeat_at = v_now, lease_expires_at = v_expires,
         updated_at = v_now
   WHERE tenant_id = v_tenant AND product_id = v_product AND kind = 'daily_batch';
  UPDATE public.payout_batch_attempts
     SET heartbeat_at = v_now
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND batch_id = p_batch_id AND attempt_id = p_attempt_id
     AND status = 'running';
  INSERT INTO public.payout_batch_attempt_events
    (tenant_id, product_id, event_id, batch_id, attempt_id, event_type,
     worker_id, fencing_token, detail, occurred_at)
  VALUES (v_tenant, v_product, pg_catalog.gen_random_uuid(),
          p_batch_id, p_attempt_id, 'heartbeat', p_worker_id,
          p_fencing_token, pg_catalog.jsonb_build_object(
            'lease_expires_at', v_expires), v_now);
  RETURN v_expires;
END
$fn$;

CREATE FUNCTION private.record_payout_batch_stage(
  p_batch_id uuid, p_attempt_id uuid, p_worker_id text, p_fencing_token bigint,
  p_stage text, p_phase text, p_detail jsonb
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
  v_tenant uuid := (pg_catalog.current_setting('app.tenant_id', true))::uuid;
  v_product text := pg_catalog.current_setting('app.product_id', true);
  v_event_type text;
BEGIN
  IF p_stage IS NULL OR p_stage NOT IN ('sweep', 'recon', 'alerts')
     OR p_phase IS NULL OR p_phase NOT IN ('started', 'succeeded', 'failed')
     OR p_detail IS NULL OR pg_catalog.jsonb_typeof(p_detail) <> 'object' THEN
    RAISE EXCEPTION 'invalid payout batch stage event';
  END IF;
  PERFORM private.assert_payout_batch_lease(
    p_batch_id, p_attempt_id, p_worker_id, p_fencing_token);
  v_event_type := CASE p_phase
    WHEN 'started' THEN 'stage_started'
    WHEN 'succeeded' THEN 'stage_succeeded'
    ELSE 'stage_failed'
  END;
  INSERT INTO public.payout_batch_attempt_events
    (tenant_id, product_id, event_id, batch_id, attempt_id, event_type,
     worker_id, fencing_token, detail)
  VALUES (v_tenant, v_product, pg_catalog.gen_random_uuid(),
          p_batch_id, p_attempt_id, v_event_type, p_worker_id,
          p_fencing_token,
          pg_catalog.jsonb_build_object('stage', p_stage, 'detail', p_detail));
END
$fn$;

CREATE FUNCTION private.finish_payout_batch_v11(
  p_batch_id uuid, p_attempt_id uuid, p_worker_id text, p_fencing_token bigint,
  p_status text, p_stages jsonb, p_counters jsonb, p_oldest jsonb,
  p_recon_run_id uuid, p_recon_rule_version integer, p_recon_scoped integer,
  p_recon_matched integer, p_recon_pending integer, p_recon_breaks integer
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE
  v_tenant uuid := (pg_catalog.current_setting('app.tenant_id', true))::uuid;
  v_product text := pg_catalog.current_setting('app.product_id', true);
  v_now timestamptz;
BEGIN
  IF p_status IS DISTINCT FROM 'succeeded' AND p_status IS DISTINCT FROM 'failed' THEN
    RAISE EXCEPTION 'batch status must be succeeded or failed';
  END IF;
  IF (p_recon_run_id IS NULL) <>
     (p_recon_rule_version IS NULL OR p_recon_scoped IS NULL OR
      p_recon_matched IS NULL OR p_recon_pending IS NULL OR p_recon_breaks IS NULL) THEN
    RAISE EXCEPTION 'reconciliation identity and metrics must be supplied together';
  END IF;
  PERFORM private.assert_payout_batch_lease(
    p_batch_id, p_attempt_id, p_worker_id, p_fencing_token);
  v_now := pg_catalog.clock_timestamp();

  UPDATE public.payout_batch_attempts
     SET status = p_status, finished_at = v_now,
         recon_run_id = p_recon_run_id,
         recon_rule_version = p_recon_rule_version,
         recon_scoped = p_recon_scoped,
         recon_matched = p_recon_matched,
         recon_pending = p_recon_pending,
         recon_breaks = p_recon_breaks
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND batch_id = p_batch_id AND attempt_id = p_attempt_id
     AND status = 'running';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'payout batch attempt is not active';
  END IF;

  UPDATE public.payout_batch_runs
     SET status = p_status, stages = p_stages,
         counters = p_counters, oldest_stuck = p_oldest, finished_at = v_now
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND batch_id = p_batch_id AND status = 'running';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'payout batch is not active';
  END IF;

  UPDATE public.payout_execution_lanes
     SET active_attempt_id = NULL,
         lease_owner = NULL, lease_expires_at = NULL, heartbeat_at = NULL,
         active_batch_id = CASE WHEN p_status = 'succeeded' THEN NULL ELSE active_batch_id END,
         blocked_reason = CASE WHEN p_status = 'failed'
           THEN 'business_failure_requires_operator_resolution' ELSE NULL END,
         updated_at = v_now
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND kind = 'daily_batch' AND active_batch_id = p_batch_id
     AND active_attempt_id = p_attempt_id AND fencing_token = p_fencing_token;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'payout execution lane ownership changed during finish';
  END IF;

  INSERT INTO public.payout_batch_attempt_events
    (tenant_id, product_id, event_id, batch_id, attempt_id, event_type,
     worker_id, fencing_token, detail, occurred_at)
  VALUES (v_tenant, v_product, pg_catalog.gen_random_uuid(),
          p_batch_id, p_attempt_id,
          CASE WHEN p_status = 'succeeded' THEN 'succeeded' ELSE 'failed' END,
          p_worker_id, p_fencing_token,
          pg_catalog.jsonb_build_object('batch_status', p_status), v_now);

  RETURN pg_catalog.jsonb_build_object('batchId', p_batch_id, 'status', p_status,
                                       'attemptId', p_attempt_id,
                                       'fencingToken', p_fencing_token::text);
END
$fn$;

ALTER FUNCTION private.payout_batch_attempts_guard() OWNER TO ledger_owner;
ALTER FUNCTION private.assert_payout_batch_lease(uuid, uuid, text, bigint) OWNER TO ledger_owner;
ALTER FUNCTION private.claim_payout_batch(date, text, text, integer) OWNER TO ledger_owner;
ALTER FUNCTION private.heartbeat_payout_batch(uuid, uuid, text, bigint, integer) OWNER TO ledger_owner;
ALTER FUNCTION private.record_payout_batch_stage(uuid, uuid, text, bigint, text, text, jsonb) OWNER TO ledger_owner;
ALTER FUNCTION private.finish_payout_batch_v11(uuid, uuid, text, bigint, text, jsonb, jsonb, jsonb, uuid, integer, integer, integer, integer, integer) OWNER TO ledger_owner;

REVOKE ALL ON FUNCTION private.payout_batch_attempts_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.assert_payout_batch_lease(uuid, uuid, text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.claim_payout_batch(date, text, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.heartbeat_payout_batch(uuid, uuid, text, bigint, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.record_payout_batch_stage(uuid, uuid, text, bigint, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.finish_payout_batch_v11(uuid, uuid, text, bigint, text, jsonb, jsonb, jsonb, uuid, integer, integer, integer, integer, integer) FROM PUBLIC;

REVOKE ALL ON FUNCTION private.start_payout_batch(date, text, text) FROM PUBLIC, ledger_executor;
REVOKE ALL ON FUNCTION private.finish_payout_batch(uuid, text, jsonb, jsonb, jsonb) FROM PUBLIC, ledger_executor;
REVOKE ALL ON FUNCTION private.record_payout_recon_run(uuid, uuid, integer, integer, integer, integer, integer) FROM PUBLIC, ledger_executor;

GRANT EXECUTE ON FUNCTION private.assert_payout_batch_lease(uuid, uuid, text, bigint) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.claim_payout_batch(date, text, text, integer) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.heartbeat_payout_batch(uuid, uuid, text, bigint, integer) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.record_payout_batch_stage(uuid, uuid, text, bigint, text, text, jsonb) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.finish_payout_batch_v11(uuid, uuid, text, bigint, text, jsonb, jsonb, jsonb, uuid, integer, integer, integer, integer, integer) TO ledger_executor;

COMMIT;
