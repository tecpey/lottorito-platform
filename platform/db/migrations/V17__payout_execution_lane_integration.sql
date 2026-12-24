-- V17: integrated V11 execution lanes + V17 atomic batch fencing + V18 audit preservation.
-- This is the forward migration for the current Main baseline (V1-V10, V12-V16).
-- The standalone V11/V17/V18 candidates are design inputs, not migrations to apply alongside this file.
--
-- This migration is additive with respect to schema/data. It does not activate
-- the V11 worker. As part of the migration, V10 batch start/finish/recon-link
-- EXECUTE grants are revoked from ledger_executor; therefore stop and drain
-- every V10 batch worker before applying it. The V11 runtime remains opt-in
-- until a separate reviewed composition/scheduler cutover.
--
-- No production lease defaults are supplied. A lane cannot be claimed until
-- an explicit per-tenant/product/pipeline config row exists.
BEGIN;

-- Freeze V10 reconciliation and batch-row mutations across preflight and
-- backfill. Preserve the existing V10 lock order (Recon before Batch) to
-- avoid a migration/worker lock inversion. This does not replace worker drain.
LOCK TABLE public.payout_recon_runs IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.payout_batch_runs IN SHARE ROW EXCLUSIVE MODE;

-- A single lane cannot be backfilled by guessing which unresolved batch owns
-- it. A succeeded batch after an unresolved batch is also an integrity fault.
DO $preflight$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public.payout_batch_runs
     WHERE status IN ('running', 'failed')
     GROUP BY tenant_id, product_id, kind
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION
      'V11 preflight failed: multiple unresolved payout batches exist for one Tenant/Product/Pipeline; reconcile explicitly before migration';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.payout_batch_runs unresolved
      JOIN public.payout_batch_runs later_success
        ON later_success.tenant_id = unresolved.tenant_id
       AND later_success.product_id = unresolved.product_id
       AND later_success.kind = unresolved.kind
       AND later_success.status = 'succeeded'
       AND later_success.run_date > unresolved.run_date
     WHERE unresolved.status IN ('running', 'failed')
  ) THEN
    RAISE EXCEPTION
      'V11 preflight failed: a succeeded payout batch exists after an unresolved batch in the same Tenant/Product/Pipeline';
  END IF;
END
$preflight$;

CREATE TABLE public.payout_execution_lane_config (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  kind text NOT NULL CHECK (kind IN ('daily_batch')),
  lease_duration_ms bigint NOT NULL CHECK (lease_duration_ms > 0),
  heartbeat_interval_ms bigint NOT NULL CHECK (
    heartbeat_interval_ms > 0
    AND heartbeat_interval_ms < lease_duration_ms
  ),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, kind)
);

-- Bind every V11 reconciliation run to the exact attempt that produced it.
ALTER TABLE public.payout_recon_runs
  ADD COLUMN batch_id uuid,
  ADD COLUMN attempt_id uuid,
  ADD CONSTRAINT payout_recon_runs_attempt_pair_v11_ck
    CHECK ((batch_id IS NULL AND attempt_id IS NULL)
        OR (batch_id IS NOT NULL AND attempt_id IS NOT NULL)),
  ADD CONSTRAINT payout_recon_runs_attempt_id_v11_uq
    UNIQUE (tenant_id, product_id, attempt_id),
  ADD CONSTRAINT payout_recon_runs_attempt_identity_v11_uq
    UNIQUE (tenant_id, product_id, attempt_id, run_id);

ALTER TABLE public.payout_batch_runs
  ADD CONSTRAINT payout_batch_runs_lane_identity_v11_uq
  UNIQUE (tenant_id, product_id, kind, batch_id);

CREATE TABLE public.payout_batch_attempts (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  kind text NOT NULL CHECK (kind IN ('daily_batch')),
  batch_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  attempt_no integer NOT NULL CHECK (attempt_no > 0),
  worker_id text NOT NULL CHECK (length(btrim(worker_id)) BETWEEN 1 AND 128),
  fencing_token bigint NOT NULL CHECK (fencing_token >= 0),
  status text NOT NULL CHECK (
    status IN ('running', 'lease_expired', 'failed', 'succeeded')
  ),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  heartbeat_at timestamptz,
  finished_at timestamptz,
  failure_code text,
  failure_detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  stage_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  recon_run_id uuid,
  PRIMARY KEY (tenant_id, product_id, attempt_id),
  UNIQUE (tenant_id, product_id, kind, batch_id, attempt_no),
  UNIQUE (tenant_id, product_id, batch_id, attempt_id),
  UNIQUE (tenant_id, product_id, kind, batch_id, attempt_id),
  UNIQUE (tenant_id, product_id, kind, fencing_token),
  FOREIGN KEY (tenant_id, product_id, kind, batch_id)
    REFERENCES public.payout_batch_runs (tenant_id, product_id, kind, batch_id),
  FOREIGN KEY (tenant_id, product_id, attempt_id, recon_run_id)
    REFERENCES public.payout_recon_runs (tenant_id, product_id, attempt_id, run_id),
  CHECK (
    (status = 'running' AND finished_at IS NULL)
    OR
    (status <> 'running' AND finished_at IS NOT NULL)
  )
);

ALTER TABLE public.payout_recon_runs
  ADD CONSTRAINT payout_recon_runs_attempt_v11_fk
  FOREIGN KEY (tenant_id, product_id, batch_id, attempt_id)
  REFERENCES public.payout_batch_attempts (tenant_id, product_id, batch_id, attempt_id);

CREATE INDEX payout_batch_attempts_batch_idx
  ON public.payout_batch_attempts
     (tenant_id, product_id, kind, batch_id, attempt_no DESC);

CREATE TABLE public.payout_execution_lanes (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  kind text NOT NULL CHECK (kind IN ('daily_batch')),
  lane_state text NOT NULL DEFAULT 'idle'
    CHECK (lane_state IN ('idle', 'running', 'blocked')),
  active_batch_id uuid,
  active_attempt_id uuid,
  lease_owner text,
  lease_expires_at timestamptz,
  heartbeat_at timestamptz,
  fencing_token bigint NOT NULL DEFAULT 0 CHECK (fencing_token >= 0),
  last_resolved_run_date date,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, kind),
  FOREIGN KEY (tenant_id, product_id, kind, active_batch_id)
    REFERENCES public.payout_batch_runs (tenant_id, product_id, kind, batch_id),
  FOREIGN KEY (tenant_id, product_id, kind, active_batch_id, active_attempt_id)
    REFERENCES public.payout_batch_attempts (tenant_id, product_id, kind, batch_id, attempt_id),
  CHECK (
    (lane_state = 'idle'
      AND active_batch_id IS NULL
      AND active_attempt_id IS NULL
      AND lease_owner IS NULL
      AND lease_expires_at IS NULL)
    OR
    (lane_state = 'running'
      AND active_batch_id IS NOT NULL
      AND active_attempt_id IS NOT NULL
      AND lease_owner IS NOT NULL
      AND lease_expires_at IS NOT NULL)
    OR
    (lane_state = 'blocked'
      AND active_batch_id IS NOT NULL
      AND active_attempt_id IS NOT NULL
      AND lease_owner IS NULL
      AND lease_expires_at IS NULL)
  )
);

CREATE FUNCTION private.payout_execution_lane_config_after_insert_v11()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  INSERT INTO public.payout_execution_lanes (tenant_id, product_id, kind)
  VALUES (NEW.tenant_id, NEW.product_id, NEW.kind)
  ON CONFLICT (tenant_id, product_id, kind) DO NOTHING;
  RETURN NEW;
END
$function$;

CREATE TRIGGER payout_execution_lane_config_after_insert_v11_tr
  AFTER INSERT ON public.payout_execution_lane_config
  FOR EACH ROW EXECUTE FUNCTION private.payout_execution_lane_config_after_insert_v11();

CREATE FUNCTION private.payout_execution_lane_config_guard_v11()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
DECLARE
  v_lane_state text;
BEGIN
  IF TG_OP = 'UPDATE'
     AND (NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.product_id IS DISTINCT FROM OLD.product_id
       OR NEW.kind IS DISTINCT FROM OLD.kind) THEN
    RAISE EXCEPTION 'payout lane configuration identity is immutable';
  END IF;

  IF TG_OP = 'DELETE' THEN
    SELECT lane_state INTO v_lane_state
      FROM public.payout_execution_lanes
     WHERE tenant_id = OLD.tenant_id
       AND product_id = OLD.product_id
       AND kind = OLD.kind
     FOR UPDATE;
  ELSE
    SELECT lane_state INTO v_lane_state
      FROM public.payout_execution_lanes
     WHERE tenant_id = NEW.tenant_id
       AND product_id = NEW.product_id
       AND kind = NEW.kind
     FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'payout lane row must exist before lease configuration can change';
  END IF;
  IF v_lane_state <> 'idle' THEN
    RAISE EXCEPTION 'payout lane configuration cannot change while the lane is unresolved';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$function$;

CREATE TRIGGER payout_execution_lane_config_guard_v11_tr
  BEFORE UPDATE OR DELETE ON public.payout_execution_lane_config
  FOR EACH ROW EXECUTE FUNCTION private.payout_execution_lane_config_guard_v11();

CREATE TABLE public.payout_execution_lane_events (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  kind text NOT NULL CHECK (kind IN ('daily_batch')),
  event_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  attempt_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN (
    'legacy_backfill', 'claimed', 'lease_expired', 'recovered',
    'succeeded', 'failed'
  )),
  worker_id text,
  fencing_token bigint NOT NULL CHECK (fencing_token >= 0),
  actor text NOT NULL,
  reason text,
  evidence_ref text,
  evidence_sha256 text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, event_id),
  FOREIGN KEY (tenant_id, product_id, kind, batch_id)
    REFERENCES public.payout_batch_runs (tenant_id, product_id, kind, batch_id),
  FOREIGN KEY (tenant_id, product_id, kind, batch_id, attempt_id)
    REFERENCES public.payout_batch_attempts (tenant_id, product_id, kind, batch_id, attempt_id),
  CHECK (evidence_sha256 IS NULL OR evidence_sha256 ~ '^[0-9a-f]{64}$')
);

CREATE INDEX payout_execution_lane_events_history_idx
  ON public.payout_execution_lane_events
     (tenant_id, product_id, kind, created_at DESC);

-- Backfill exactly one unresolved V10 batch per lane. A running V10 batch is
-- represented as a running legacy attempt with an already-expired lease and
-- token 0; the first V11 claim records lease_expired and recovers the SAME
-- batch with token 1 after the old workers drain.
CREATE TEMP TABLE payout_v11_legacy_unresolved ON COMMIT DROP AS
SELECT tenant_id, product_id, kind, batch_id, run_date, status,
       started_by, started_at, finished_at, gen_random_uuid() AS attempt_id
  FROM public.payout_batch_runs
 WHERE status IN ('running', 'failed');

INSERT INTO public.payout_batch_attempts (
  tenant_id, product_id, kind, batch_id, attempt_id, attempt_no,
  worker_id, fencing_token, status, started_at, heartbeat_at, finished_at,
  failure_code, failure_detail
)
SELECT tenant_id, product_id, kind, batch_id, attempt_id, 1,
       'legacy:worker-identity-unknown', 0,
       CASE WHEN status = 'running' THEN 'running' ELSE 'failed' END,
       started_at, started_at,
       CASE WHEN status = 'running' THEN NULL ELSE COALESCE(finished_at, clock_timestamp()) END,
       CASE WHEN status = 'running'
         THEN NULL
         ELSE 'legacy_v10_failed_backfill'
       END,
       jsonb_build_object(
         'source', 'V10_BACKFILL',
         'started_by', started_by,
         'worker_identity', 'unknown',
         'old_worker_drain_required', true,
         'lease_expired_at_cutover', status = 'running'
       )
  FROM payout_v11_legacy_unresolved;

INSERT INTO public.payout_execution_lanes (
  tenant_id, product_id, kind, lane_state,
  active_batch_id, active_attempt_id, lease_owner,
  lease_expires_at, heartbeat_at, fencing_token, last_resolved_run_date
)
SELECT keys.tenant_id,
       keys.product_id,
       keys.kind,
       CASE unresolved.status
         WHEN 'running' THEN 'running'
         WHEN 'failed' THEN 'blocked'
         ELSE 'idle'
       END,
       unresolved.batch_id,
       unresolved.attempt_id,
       CASE WHEN unresolved.status = 'running'
         THEN 'legacy:worker-identity-unknown' ELSE NULL END,
       CASE WHEN unresolved.status = 'running'
         THEN clock_timestamp() - interval '1 millisecond' ELSE NULL END,
       CASE WHEN unresolved.status = 'running'
         THEN unresolved.started_at ELSE NULL END,
       0,
       resolved.last_resolved_run_date
  FROM (
    SELECT DISTINCT tenant_id, product_id, kind
      FROM public.payout_batch_runs
  ) keys
  LEFT JOIN payout_v11_legacy_unresolved unresolved
    ON unresolved.tenant_id = keys.tenant_id
   AND unresolved.product_id = keys.product_id
   AND unresolved.kind = keys.kind
  LEFT JOIN LATERAL (
    SELECT max(r.run_date) AS last_resolved_run_date
      FROM public.payout_batch_runs r
     WHERE r.tenant_id = keys.tenant_id
       AND r.product_id = keys.product_id
       AND r.kind = keys.kind
       AND r.status = 'succeeded'
       AND (unresolved.run_date IS NULL OR r.run_date < unresolved.run_date)
  ) resolved ON true;

INSERT INTO public.payout_execution_lane_events (
  tenant_id, product_id, kind, event_id, batch_id, attempt_id,
  event_type, worker_id, fencing_token, actor, reason, detail
)
SELECT tenant_id, product_id, kind, gen_random_uuid(), batch_id, attempt_id,
       'legacy_backfill', 'legacy:worker-identity-unknown', 0,
       'migration:v11', 'V10 unresolved batch backfill',
       jsonb_build_object(
         'source_status', status,
         'source_started_by', started_by,
         'old_worker_drain_required', true
       )
  FROM payout_v11_legacy_unresolved;

-- Attempt identity is immutable. Only a running attempt can receive heartbeat
-- updates or one terminal outcome.
CREATE FUNCTION private.payout_batch_attempts_guard_v11()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payout batch attempts are append-only';
  END IF;

  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.product_id IS DISTINCT FROM OLD.product_id
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.batch_id IS DISTINCT FROM OLD.batch_id
     OR NEW.attempt_id IS DISTINCT FROM OLD.attempt_id
     OR NEW.attempt_no IS DISTINCT FROM OLD.attempt_no
     OR NEW.worker_id IS DISTINCT FROM OLD.worker_id
     OR NEW.fencing_token IS DISTINCT FROM OLD.fencing_token
     OR NEW.started_at IS DISTINCT FROM OLD.started_at THEN
    RAISE EXCEPTION 'payout attempt identity is immutable';
  END IF;

  IF OLD.status <> 'running' THEN
    RAISE EXCEPTION 'terminal payout attempts are immutable';
  END IF;

  IF NEW.status NOT IN ('running', 'lease_expired', 'failed', 'succeeded') THEN
    RAISE EXCEPTION 'invalid payout attempt transition';
  END IF;

  IF NEW.status = 'running' AND NEW.finished_at IS NOT NULL THEN
    RAISE EXCEPTION 'running attempt cannot have finished_at';
  END IF;

  IF NEW.status <> 'running' AND NEW.finished_at IS NULL THEN
    RAISE EXCEPTION 'terminal attempt requires finished_at';
  END IF;

  RETURN NEW;
END
$function$;

CREATE TRIGGER payout_batch_attempts_guard_v11_tr
  BEFORE UPDATE OR DELETE ON public.payout_batch_attempts
  FOR EACH ROW EXECUTE FUNCTION private.payout_batch_attempts_guard_v11();

CREATE FUNCTION private.payout_lane_events_immutable_v11()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  RAISE EXCEPTION 'payout execution lane events are append-only';
END
$function$;

CREATE TRIGGER payout_execution_lane_events_immutable_v11_tr
  BEFORE UPDATE OR DELETE ON public.payout_execution_lane_events
  FOR EACH ROW EXECUTE FUNCTION private.payout_lane_events_immutable_v11();

-- RLS: no direct executor writes. Mutations are exposed only through the
-- narrow SECURITY DEFINER functions below.
ALTER TABLE public.payout_execution_lane_config OWNER TO ledger_owner;
ALTER TABLE public.payout_batch_attempts OWNER TO ledger_owner;
ALTER TABLE public.payout_execution_lanes OWNER TO ledger_owner;
ALTER TABLE public.payout_execution_lane_events OWNER TO ledger_owner;

ALTER TABLE public.payout_execution_lane_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_execution_lane_config FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payout_batch_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_batch_attempts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payout_execution_lanes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_execution_lanes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payout_execution_lane_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_execution_lane_events FORCE ROW LEVEL SECURITY;

CREATE POLICY payout_execution_lane_config_owner_v11
  ON public.payout_execution_lane_config FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));

CREATE POLICY payout_batch_attempts_owner_v11
  ON public.payout_batch_attempts FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));

CREATE POLICY payout_execution_lanes_owner_v11
  ON public.payout_execution_lanes FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));

CREATE POLICY payout_execution_lane_events_owner_v11
  ON public.payout_execution_lane_events FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));

REVOKE ALL ON public.payout_execution_lane_config FROM PUBLIC, ledger_executor;
REVOKE ALL ON public.payout_batch_attempts FROM PUBLIC, ledger_executor;
REVOKE ALL ON public.payout_execution_lanes FROM PUBLIC, ledger_executor;
REVOKE ALL ON public.payout_execution_lane_events FROM PUBLIC, ledger_executor;
REVOKE ALL ON FUNCTION private.payout_execution_lane_config_after_insert_v11() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.payout_execution_lane_config_guard_v11() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.payout_batch_attempts_guard_v11() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.payout_lane_events_immutable_v11() FROM PUBLIC;

ALTER FUNCTION private.payout_execution_lane_config_after_insert_v11() OWNER TO ledger_owner;
ALTER FUNCTION private.payout_execution_lane_config_guard_v11() OWNER TO ledger_owner;
ALTER FUNCTION private.payout_batch_attempts_guard_v11() OWNER TO ledger_owner;
ALTER FUNCTION private.payout_lane_events_immutable_v11() OWNER TO ledger_owner;

-- Claim either creates a new logical batch or recovers the SAME unresolved
-- batch after lease expiry. The Lane row is always the first lock acquired.
CREATE FUNCTION private.claim_payout_batch_v11(
  p_run_date date,
  p_kind text,
  p_worker_id text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_tenant uuid := nullif(current_setting('app.tenant_id', true), '')::uuid;
  v_product text := nullif(current_setting('app.product_id', true), '');
  v_lease_ms bigint;
  v_heartbeat_ms bigint;
  v_lane public.payout_execution_lanes%ROWTYPE;
  v_batch public.payout_batch_runs%ROWTYPE;
  v_attempt public.payout_batch_attempts%ROWTYPE;
  v_batch_id uuid;
  v_attempt_id uuid;
  v_attempt_no integer;
  v_token bigint;
  v_expires timestamptz;
  v_run_date date;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant/product context is required'
      USING ERRCODE = '42501';
  END IF;
  IF p_kind <> 'daily_batch' THEN
    RAISE EXCEPTION 'unsupported payout pipeline kind'
      USING ERRCODE = '22023';
  END IF;
  IF p_run_date IS NULL OR p_worker_id IS NULL
     OR length(btrim(p_worker_id)) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'run date and valid worker id are required'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.payout_execution_lanes
    (tenant_id, product_id, kind)
  VALUES (v_tenant, v_product, p_kind)
  ON CONFLICT (tenant_id, product_id, kind) DO NOTHING;

  SELECT * INTO v_lane
    FROM public.payout_execution_lanes
   WHERE tenant_id = v_tenant AND product_id = v_product AND kind = p_kind
   FOR UPDATE;

  SELECT lease_duration_ms, heartbeat_interval_ms
    INTO v_lease_ms, v_heartbeat_ms
    FROM public.payout_execution_lane_config
   WHERE tenant_id = v_tenant AND product_id = v_product AND kind = p_kind;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYOUT_LANE_CONFIG_MISSING'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_lane.lane_state = 'blocked' THEN
    SELECT run_date INTO v_run_date
      FROM public.payout_batch_runs
     WHERE tenant_id = v_tenant AND product_id = v_product
       AND batch_id = v_lane.active_batch_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PAYOUT_LANE_STATE_INCONSISTENT'
        USING ERRCODE = 'P0001';
    END IF;
    RETURN jsonb_build_object(
      'status', 'blocked',
      'batchId', v_lane.active_batch_id,
      'runDate', v_run_date,
      'existing', true
    );
  END IF;

  IF v_lane.lane_state = 'running' THEN
    IF v_lane.lease_expires_at > clock_timestamp() THEN
      SELECT run_date INTO v_run_date
        FROM public.payout_batch_runs
       WHERE tenant_id = v_tenant AND product_id = v_product
         AND batch_id = v_lane.active_batch_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'PAYOUT_LANE_STATE_INCONSISTENT'
          USING ERRCODE = 'P0001';
      END IF;
      RETURN jsonb_build_object(
        'status', 'busy',
        'batchId', v_lane.active_batch_id,
        'runDate', v_run_date,
        'leaseExpiresAt', v_lane.lease_expires_at,
        'existing', true
      );
    END IF;

    SELECT * INTO v_batch
      FROM public.payout_batch_runs
     WHERE tenant_id = v_tenant AND product_id = v_product
       AND batch_id = v_lane.active_batch_id
     FOR UPDATE;
    IF NOT FOUND OR v_batch.status <> 'running' THEN
      RAISE EXCEPTION 'PAYOUT_LANE_STATE_INCONSISTENT'
        USING ERRCODE = 'P0001';
    END IF;

    -- Advance the independent V14/V17 batch epoch in the same transaction
    -- as the V11 Lane/Attempt recovery. This is a second fence, not a
    -- substitute for attempt_no or the bigint Lane fencing_token.
    IF v_batch.attempt >= 2147483647 THEN
      RAISE EXCEPTION 'PAYOUT_BATCH_ATTEMPT_EXHAUSTED'
        USING ERRCODE = '22003';
    END IF;
    UPDATE public.payout_batch_runs
       SET attempt = attempt + 1
     WHERE tenant_id = v_tenant
       AND product_id = v_product
       AND batch_id = v_batch.batch_id
       AND status = 'running'
       AND attempt = v_batch.attempt
     RETURNING * INTO v_batch;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PAYOUT_BATCH_ATTEMPT_ADVANCE_FAILED'
        USING ERRCODE = '40001';
    END IF;

    SELECT * INTO v_attempt
      FROM public.payout_batch_attempts
     WHERE tenant_id = v_tenant AND product_id = v_product
       AND attempt_id = v_lane.active_attempt_id
     FOR UPDATE;
    IF NOT FOUND OR v_attempt.status NOT IN ('running', 'lease_expired') THEN
      RAISE EXCEPTION 'PAYOUT_LANE_ATTEMPT_INCONSISTENT'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_attempt.status = 'running' THEN
      UPDATE public.payout_batch_attempts
         SET status = 'lease_expired',
             finished_at = clock_timestamp(),
             failure_code = 'lease_expired',
             failure_detail = jsonb_build_object('reason', 'lease expired before recovery')
       WHERE tenant_id = v_tenant AND product_id = v_product
         AND attempt_id = v_attempt.attempt_id;

      INSERT INTO public.payout_execution_lane_events (
        tenant_id, product_id, kind, event_id, batch_id, attempt_id,
        event_type, worker_id, fencing_token, actor, reason
      ) VALUES (
        v_tenant, v_product, p_kind, gen_random_uuid(), v_batch.batch_id,
        v_attempt.attempt_id, 'lease_expired', v_attempt.worker_id,
        v_attempt.fencing_token, p_worker_id, 'lease expired before recovery'
      );
    END IF;

    IF v_lane.fencing_token = 9223372036854775807 THEN
      RAISE EXCEPTION 'PAYOUT_FENCING_TOKEN_EXHAUSTED'
        USING ERRCODE = '22003';
    END IF;
    v_token := v_lane.fencing_token + 1;
    SELECT COALESCE(max(attempt_no), 0) + 1 INTO v_attempt_no
      FROM public.payout_batch_attempts
     WHERE tenant_id = v_tenant AND product_id = v_product
       AND kind = p_kind AND batch_id = v_batch.batch_id;
    v_attempt_id := gen_random_uuid();
    v_expires := clock_timestamp() + (v_lease_ms * interval '1 millisecond');

    INSERT INTO public.payout_batch_attempts (
      tenant_id, product_id, kind, batch_id, attempt_id, attempt_no,
      worker_id, fencing_token, status, started_at, heartbeat_at
    ) VALUES (
      v_tenant, v_product, p_kind, v_batch.batch_id, v_attempt_id, v_attempt_no,
      p_worker_id, v_token, 'running', clock_timestamp(), clock_timestamp()
    );

    UPDATE public.payout_execution_lanes
       SET active_attempt_id = v_attempt_id,
           lease_owner = p_worker_id,
           lease_expires_at = v_expires,
           heartbeat_at = clock_timestamp(),
           fencing_token = v_token,
           updated_at = clock_timestamp()
     WHERE tenant_id = v_tenant AND product_id = v_product AND kind = p_kind;

    INSERT INTO public.payout_execution_lane_events (
      tenant_id, product_id, kind, event_id, batch_id, attempt_id,
      event_type, worker_id, fencing_token, actor, reason
    ) VALUES (
      v_tenant, v_product, p_kind, gen_random_uuid(), v_batch.batch_id,
      v_attempt_id, 'recovered', p_worker_id, v_token, p_worker_id,
      'recovered the same logical batch after lease expiry'
    );

    RETURN jsonb_build_object(
      'status', 'claimed',
      'batchId', v_batch.batch_id,
      'runDate', v_batch.run_date,
      'attemptId', v_attempt_id,
      'attemptNo', v_attempt_no,
      'workerId', p_worker_id,
      'fencingToken', v_token::text,
      'leaseExpiresAt', v_expires,
      'heartbeatIntervalMs', v_heartbeat_ms,
      'existing', true,
      'recovered', true
    );
  END IF;

  SELECT * INTO v_batch
    FROM public.payout_batch_runs
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND run_date = p_run_date AND kind = p_kind
   FOR UPDATE;
  IF FOUND THEN
    IF v_batch.status = 'succeeded' THEN
      RETURN jsonb_build_object(
        'status', 'succeeded', 'batchId', v_batch.batch_id,
        'runDate', v_batch.run_date,
        'existing', true, 'recovered', false
      );
    END IF;
    RAISE EXCEPTION 'PAYOUT_UNTRACKED_EXISTING_BATCH'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_lane.last_resolved_run_date IS NOT NULL
     AND p_run_date <= v_lane.last_resolved_run_date THEN
    RAISE EXCEPTION 'PAYOUT_RUN_DATE_NOT_AFTER_LAST_RESOLVED'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.payout_batch_runs prior
     WHERE prior.tenant_id = v_tenant
       AND prior.product_id = v_product
       AND prior.kind = p_kind
       AND prior.status IN ('running', 'failed')
  ) THEN
    RAISE EXCEPTION 'PAYOUT_UNRESOLVED_PRIOR_BATCH_NOT_TRACKED'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_lane.fencing_token = 9223372036854775807 THEN
    RAISE EXCEPTION 'PAYOUT_FENCING_TOKEN_EXHAUSTED'
      USING ERRCODE = '22003';
  END IF;
  v_token := v_lane.fencing_token + 1;
  v_batch_id := gen_random_uuid();
  v_attempt_id := gen_random_uuid();
  v_attempt_no := 1;
  v_expires := clock_timestamp() + (v_lease_ms * interval '1 millisecond');

  INSERT INTO public.payout_batch_runs (
    tenant_id, product_id, batch_id, run_date, kind, status, started_by
  ) VALUES (
    v_tenant, v_product, v_batch_id, p_run_date, p_kind, 'running', p_worker_id
  );

  INSERT INTO public.payout_batch_attempts (
    tenant_id, product_id, kind, batch_id, attempt_id, attempt_no,
    worker_id, fencing_token, status, started_at, heartbeat_at
  ) VALUES (
    v_tenant, v_product, p_kind, v_batch_id, v_attempt_id, v_attempt_no,
    p_worker_id, v_token, 'running', clock_timestamp(), clock_timestamp()
  );

  UPDATE public.payout_execution_lanes
     SET lane_state = 'running',
         active_batch_id = v_batch_id,
         active_attempt_id = v_attempt_id,
         lease_owner = p_worker_id,
         lease_expires_at = v_expires,
         heartbeat_at = clock_timestamp(),
         fencing_token = v_token,
         updated_at = clock_timestamp()
   WHERE tenant_id = v_tenant AND product_id = v_product AND kind = p_kind;

  INSERT INTO public.payout_execution_lane_events (
    tenant_id, product_id, kind, event_id, batch_id, attempt_id,
    event_type, worker_id, fencing_token, actor, reason
  ) VALUES (
    v_tenant, v_product, p_kind, gen_random_uuid(), v_batch_id,
    v_attempt_id, 'claimed', p_worker_id, v_token, p_worker_id,
    'new logical batch claimed'
  );

  RETURN jsonb_build_object(
    'status', 'claimed',
    'batchId', v_batch_id,
    'runDate', p_run_date,
    'attemptId', v_attempt_id,
    'attemptNo', v_attempt_no,
    'workerId', p_worker_id,
    'fencingToken', v_token::text,
    'leaseExpiresAt', v_expires,
    'heartbeatIntervalMs', v_heartbeat_ms,
    'existing', false,
    'recovered', false
  );
END
$function$;

CREATE FUNCTION private.assert_payout_batch_fence_v11(
  p_kind text,
  p_batch_id uuid,
  p_attempt_id uuid,
  p_worker_id text,
  p_fencing_token bigint
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_tenant uuid := nullif(current_setting('app.tenant_id', true), '')::uuid;
  v_product text := nullif(current_setting('app.product_id', true), '');
  v_lane public.payout_execution_lanes%ROWTYPE;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'PAYOUT_LEASE_LOST'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_lane
    FROM public.payout_execution_lanes
   WHERE tenant_id = v_tenant AND product_id = v_product AND kind = p_kind
   FOR UPDATE;

  IF NOT FOUND
     OR v_lane.lane_state <> 'running'
     OR v_lane.active_batch_id IS DISTINCT FROM p_batch_id
     OR v_lane.active_attempt_id IS DISTINCT FROM p_attempt_id
     OR v_lane.lease_owner IS DISTINCT FROM p_worker_id
     OR v_lane.fencing_token IS DISTINCT FROM p_fencing_token
     OR v_lane.lease_expires_at IS NULL
     OR v_lane.lease_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'PAYOUT_LEASE_LOST'
      USING ERRCODE = 'P0001';
  END IF;

  PERFORM 1
    FROM public.payout_batch_runs
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND batch_id = p_batch_id AND status = 'running'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYOUT_LEASE_LOST'
      USING ERRCODE = 'P0001';
  END IF;

  PERFORM 1
    FROM public.payout_batch_attempts
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND attempt_id = p_attempt_id
     AND status = 'running'
     AND worker_id = p_worker_id
     AND fencing_token = p_fencing_token
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYOUT_LEASE_LOST'
      USING ERRCODE = 'P0001';
  END IF;
END
$function$;

CREATE FUNCTION private.run_payout_reconciliation_v11(
  p_run_id uuid,
  p_rule_version integer,
  p_kind text,
  p_batch_id uuid,
  p_attempt_id uuid,
  p_worker_id text,
  p_fencing_token bigint
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_tenant uuid := nullif(current_setting('app.tenant_id', true), '')::uuid;
  v_product text := nullif(current_setting('app.product_id', true), '');
  v_result jsonb;
BEGIN
  PERFORM private.assert_payout_batch_fence_v11(
    p_kind, p_batch_id, p_attempt_id, p_worker_id, p_fencing_token
  );

  v_result := private.run_payout_reconciliation(p_run_id, p_rule_version);

  UPDATE public.payout_recon_runs
     SET batch_id = p_batch_id,
         attempt_id = p_attempt_id
   WHERE tenant_id = v_tenant
     AND product_id = v_product
     AND run_id = p_run_id
     AND batch_id IS NULL
     AND attempt_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYOUT_RECON_RUN_ATTEMPT_LINK_FAILED'
      USING ERRCODE = 'P0001';
  END IF;

  -- Revalidate at the end of the potentially long reconciliation transaction
  -- and renew only if the original lease is still live. The Lane row lock held
  -- by the first assertion prevents a competing claimant during this work.
  PERFORM private.heartbeat_payout_batch_v11(
    p_kind, p_batch_id, p_attempt_id, p_worker_id, p_fencing_token
  );

  RETURN v_result;
END
$function$;

CREATE FUNCTION private.heartbeat_payout_batch_v11(
  p_kind text,
  p_batch_id uuid,
  p_attempt_id uuid,
  p_worker_id text,
  p_fencing_token bigint
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_tenant uuid := nullif(current_setting('app.tenant_id', true), '')::uuid;
  v_product text := nullif(current_setting('app.product_id', true), '');
  v_lease_ms bigint;
  v_heartbeat_ms bigint;
  v_lane public.payout_execution_lanes%ROWTYPE;
  v_expires timestamptz;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'PAYOUT_LEASE_LOST' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_lane
    FROM public.payout_execution_lanes
   WHERE tenant_id = v_tenant AND product_id = v_product AND kind = p_kind
   FOR UPDATE;

  IF NOT FOUND
     OR v_lane.lane_state <> 'running'
     OR v_lane.active_batch_id IS DISTINCT FROM p_batch_id
     OR v_lane.active_attempt_id IS DISTINCT FROM p_attempt_id
     OR v_lane.lease_owner IS DISTINCT FROM p_worker_id
     OR v_lane.fencing_token IS DISTINCT FROM p_fencing_token
     OR v_lane.lease_expires_at IS NULL
     OR v_lane.lease_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'PAYOUT_LEASE_LOST' USING ERRCODE = 'P0001';
  END IF;

  SELECT lease_duration_ms, heartbeat_interval_ms
    INTO v_lease_ms, v_heartbeat_ms
    FROM public.payout_execution_lane_config
   WHERE tenant_id = v_tenant AND product_id = v_product AND kind = p_kind;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYOUT_LANE_CONFIG_MISSING' USING ERRCODE = 'P0001';
  END IF;

  PERFORM private.assert_payout_batch_fence_v11(
    p_kind, p_batch_id, p_attempt_id, p_worker_id, p_fencing_token
  );

  v_expires := clock_timestamp() + (v_lease_ms * interval '1 millisecond');

  UPDATE public.payout_execution_lanes
     SET lease_expires_at = v_expires,
         heartbeat_at = clock_timestamp(),
         updated_at = clock_timestamp()
   WHERE tenant_id = v_tenant AND product_id = v_product AND kind = p_kind;

  UPDATE public.payout_batch_attempts
     SET heartbeat_at = clock_timestamp()
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND attempt_id = p_attempt_id;

  -- Heartbeats update the current lease/attempt timestamps only. They are
  -- intentionally not append-only events to avoid unbounded high-frequency
  -- audit growth; lifecycle transitions remain in the event table.

  RETURN jsonb_build_object(
    'status', 'running',
    'batchId', p_batch_id,
    'attemptId', p_attempt_id,
    'fencingToken', p_fencing_token::text,
    'leaseExpiresAt', v_expires,
    'heartbeatIntervalMs', v_heartbeat_ms
  );
END
$function$;

CREATE FUNCTION private.finish_payout_batch_v11(
  p_kind text,
  p_batch_id uuid,
  p_attempt_id uuid,
  p_worker_id text,
  p_fencing_token bigint,
  p_status text,
  p_stages jsonb,
  p_counters jsonb,
  p_oldest jsonb,
  p_recon_run_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $function$
DECLARE
  v_tenant uuid := nullif(current_setting('app.tenant_id', true), '')::uuid;
  v_product text := nullif(current_setting('app.product_id', true), '');
  v_run_date date;
  v_batch_attempt integer;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('succeeded', 'failed') THEN
    RAISE EXCEPTION 'batch status must be succeeded or failed'
      USING ERRCODE = '22023';
  END IF;

  IF p_status = 'succeeded' AND p_recon_run_id IS NULL THEN
    RAISE EXCEPTION 'successful payout batch requires its attempt-linked Recon run'
      USING ERRCODE = '22023';
  END IF;
  IF p_recon_run_id IS NOT NULL
     AND COALESCE(p_stages #>> '{recon,detail,runId}', '') <> p_recon_run_id::text THEN
    RAISE EXCEPTION 'Recon run id in stage summary does not match typed attempt link'
      USING ERRCODE = '22023';
  END IF;

  PERFORM private.assert_payout_batch_fence_v11(
    p_kind, p_batch_id, p_attempt_id, p_worker_id, p_fencing_token
  );

  SELECT run_date, attempt INTO v_run_date, v_batch_attempt
    FROM public.payout_batch_runs
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND batch_id = p_batch_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'payout batch not found' USING ERRCODE = 'P0002';
  END IF;

  -- V17 requires the independent V14 batch epoch. The Lane fencing token
  -- and Attempt UUID remain independently checked above and below.
  PERFORM private.finish_payout_batch(
    p_batch_id, p_status, p_stages, p_counters, p_oldest, v_batch_attempt
  );

  -- Revalidate after the V10 batch summary writer. That writer has already
  -- moved the batch row to its terminal status, so this finalization-only
  -- check verifies the still-active Lane + Attempt and the expected terminal
  -- Batch status before releasing the Lane. If the lease expired, roll back.
  PERFORM 1
    FROM public.payout_execution_lanes lane
    JOIN public.payout_batch_attempts attempt
      ON attempt.tenant_id = lane.tenant_id
     AND attempt.product_id = lane.product_id
     AND attempt.kind = lane.kind
     AND attempt.batch_id = lane.active_batch_id
     AND attempt.attempt_id = lane.active_attempt_id
    JOIN public.payout_batch_runs batch
      ON batch.tenant_id = lane.tenant_id
     AND batch.product_id = lane.product_id
     AND batch.kind = lane.kind
     AND batch.batch_id = lane.active_batch_id
   WHERE lane.tenant_id = v_tenant
     AND lane.product_id = v_product
     AND lane.kind = p_kind
     AND lane.lane_state = 'running'
     AND lane.active_batch_id = p_batch_id
     AND lane.active_attempt_id = p_attempt_id
     AND lane.lease_owner = p_worker_id
     AND lane.fencing_token = p_fencing_token
     AND lane.lease_expires_at > clock_timestamp()
     AND attempt.status = 'running'
     AND attempt.worker_id = p_worker_id
     AND attempt.fencing_token = p_fencing_token
     AND batch.status = p_status
   FOR UPDATE OF lane, attempt, batch;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYOUT_LEASE_LOST'
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.payout_batch_attempts
     SET status = p_status,
         finished_at = clock_timestamp(),
         stage_summary = COALESCE(p_stages, '{}'::jsonb),
         recon_run_id = p_recon_run_id
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND attempt_id = p_attempt_id AND status = 'running';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'payout attempt is not running' USING ERRCODE = 'P0001';
  END IF;

  IF p_status = 'succeeded' THEN
    UPDATE public.payout_execution_lanes
       SET lane_state = 'idle',
           active_batch_id = NULL,
           active_attempt_id = NULL,
           lease_owner = NULL,
           lease_expires_at = NULL,
           heartbeat_at = NULL,
           last_resolved_run_date = v_run_date,
           updated_at = clock_timestamp()
     WHERE tenant_id = v_tenant AND product_id = v_product AND kind = p_kind;
  ELSE
    UPDATE public.payout_execution_lanes
       SET lane_state = 'blocked',
           lease_owner = NULL,
           lease_expires_at = NULL,
           updated_at = clock_timestamp()
     WHERE tenant_id = v_tenant AND product_id = v_product AND kind = p_kind;
  END IF;

  INSERT INTO public.payout_execution_lane_events (
    tenant_id, product_id, kind, event_id, batch_id, attempt_id,
    event_type, worker_id, fencing_token, actor, reason, detail
  ) VALUES (
    v_tenant, v_product, p_kind, gen_random_uuid(), p_batch_id,
    p_attempt_id, p_status, p_worker_id, p_fencing_token,
    p_worker_id, 'batch attempt finished',
    jsonb_build_object('recon_run_id', p_recon_run_id)
  );

  RETURN jsonb_build_object(
    'status', p_status,
    'batchId', p_batch_id,
    'attemptId', p_attempt_id,
    'fencingToken', p_fencing_token::text
  );
END
$function$;

ALTER FUNCTION private.claim_payout_batch_v11(date, text, text) OWNER TO ledger_owner;
ALTER FUNCTION private.assert_payout_batch_fence_v11(text, uuid, uuid, text, bigint) OWNER TO ledger_owner;
ALTER FUNCTION private.run_payout_reconciliation_v11(uuid, integer, text, uuid, uuid, text, bigint) OWNER TO ledger_owner;
ALTER FUNCTION private.heartbeat_payout_batch_v11(text, uuid, uuid, text, bigint) OWNER TO ledger_owner;
ALTER FUNCTION private.finish_payout_batch_v11(text, uuid, uuid, text, bigint, text, jsonb, jsonb, jsonb, uuid) OWNER TO ledger_owner;

REVOKE ALL ON FUNCTION private.claim_payout_batch_v11(date, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.assert_payout_batch_fence_v11(text, uuid, uuid, text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.run_payout_reconciliation_v11(uuid, integer, text, uuid, uuid, text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.heartbeat_payout_batch_v11(text, uuid, uuid, text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.finish_payout_batch_v11(text, uuid, uuid, text, bigint, text, jsonb, jsonb, jsonb, uuid) FROM PUBLIC;

-- Install the mandatory independent V14/V17 batch epoch and retain the
-- V18 reconciliation audit merge. This is the only terminal summary writer.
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
  v_tenant uuid := nullif(current_setting('app.tenant_id', true), '')::uuid;
  v_product text := nullif(current_setting('app.product_id', true), '');
  v_row public.payout_batch_runs%ROWTYPE;
  v_updated integer;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant context is required for payout batch finalization'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_status IS NULL OR p_status NOT IN ('succeeded', 'failed') THEN
    RAISE EXCEPTION 'invalid terminal payout batch status'
      USING ERRCODE = '22023';
  END IF;

  IF p_attempt IS NULL OR p_attempt < 1 THEN
    RAISE EXCEPTION 'batch attempt token is required'
      USING ERRCODE = '22023';
  END IF;

  -- Lock before reading the epoch. This prevents a takeover from committing
  -- between token validation and the terminal UPDATE.
  SELECT * INTO v_row
    FROM public.payout_batch_runs
   WHERE tenant_id = v_tenant
     AND product_id = v_product
     AND batch_id = p_batch_id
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
   WHERE tenant_id = v_tenant
     AND product_id = v_product
     AND batch_id = p_batch_id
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

-- Remove default PUBLIC execution from every payout SECURITY DEFINER entry
-- point found by the P-12 catalog audit. Preserve only explicit grants to
-- ledger_executor for the eight domain capabilities; legacy batch start,
-- finish and recon-link entry points are revoked from that executor too.
DO $payout_acl$
DECLARE
  v_function record;
BEGIN
  FOR v_function IN
    SELECT p.oid::regprocedure AS signature
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'private'
       AND p.proname = ANY (ARRAY[
         'start_payout_batch',
         'finish_payout_batch',
         'apply_destination_transition',
         'apply_payout_transition',
         'flag_payout_escalation',
         'run_payout_reconciliation',
         'propose_break_resolution',
         'approve_break_resolution',
         'apply_break_resolution',
         'reject_break_resolution',
         'record_payout_recon_run',
         'claim_payout_batch_v11',
         'assert_payout_batch_fence_v11',
         'run_payout_reconciliation_v11',
         'heartbeat_payout_batch_v11',
         'finish_payout_batch_v11'
       ])
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, lottorito_app, outbox_executor', v_function.signature);
  END LOOP;
END
$payout_acl$;

REVOKE ALL ON FUNCTION private.start_payout_batch(date, text, text) FROM ledger_executor;
REVOKE ALL ON FUNCTION private.finish_payout_batch(uuid, text, jsonb, jsonb, jsonb, integer) FROM ledger_executor;
REVOKE ALL ON FUNCTION private.record_payout_recon_run(uuid, uuid, integer, integer, integer, integer, integer) FROM ledger_executor;

GRANT EXECUTE ON FUNCTION private.claim_payout_batch_v11(date, text, text) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.assert_payout_batch_fence_v11(text, uuid, uuid, text, bigint) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.run_payout_reconciliation_v11(uuid, integer, text, uuid, uuid, text, bigint) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.heartbeat_payout_batch_v11(text, uuid, uuid, text, bigint) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.finish_payout_batch_v11(text, uuid, uuid, text, bigint, text, jsonb, jsonb, jsonb, uuid) TO ledger_executor;

COMMIT;
