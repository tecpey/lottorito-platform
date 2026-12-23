-- V9__payout_break_resolution.sql
-- LOT-PAYOUT-001-RESOLVE: human resolution path over recon breaks, with
-- versioned intents, maker-checker, and governed domain transitions.
--
-- Research basis (2026 deep search):
--   - Four-eyes (xworld 2026-11): the checker must see the SAME version that
--     takes effect — intent content (decision/trace_ref/evidence/maker) is
--     immutable by guard trigger; a correction is a NEW resolution row.
--   - Maker-checker as an API contract (ericgitangu 2026-12): approval binds
--     to the exact immutable intent ("what you approved is what runs"),
--     single-use consumption via compare-and-set (approved -> consumed),
--     expiry, and one refusal answer.
--   - Concurrency (encore 2026-11): FOR UPDATE the parent rows; one OPEN
--     resolution per break (partial unique index); every status transition
--     happens exactly once inside the locked transaction.
--   - Only TERMINAL evidence moves an unknown payout (dev.to 2026-11): the
--     resolver maps a break to settle/fail/return through the SAME governed
--     transition functions as any other actor — no side doors; if the domain
--     refuses the transition the whole resolution rolls back (fail-closed).
--   - Closure without evidence is not auditable (centaurcareers 2026-09):
--     evidence is mandatory on propose, and the break records the resolution.

BEGIN;

-- ---------- 1. resolution intents (content-immutable, status-machine) ----------
CREATE TABLE public.payout_break_resolutions (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  resolution_id uuid NOT NULL,
  break_id uuid NOT NULL,
  intent_version integer NOT NULL CHECK (intent_version >= 1),
  decision text NOT NULL CHECK (decision IN ('settle', 'fail', 'return', 'dismiss')),
  -- terminal evidence reference: rail trace for settle, provider failure
  -- confirmation for fail, return reference for return (dismiss: NULL)
  trace_ref text,
  evidence jsonb NOT NULL,
  maker text NOT NULL,
  status text NOT NULL DEFAULT 'proposed'
    CHECK (status IN ('proposed', 'approved', 'consumed', 'rejected')),
  checker text,
  checked_at timestamptz,
  approved_until timestamptz,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, resolution_id)
);

-- one OPEN (proposed/approved) resolution per break — a duplicate intent for
-- the same break is refused at the DB level (encore 2026-11)
CREATE UNIQUE INDEX payout_break_resolutions_open_unique
  ON public.payout_break_resolutions (tenant_id, product_id, break_id)
  WHERE status IN ('proposed', 'approved');

CREATE INDEX payout_break_resolutions_break_idx
  ON public.payout_break_resolutions (tenant_id, product_id, break_id);

-- content immutability + allowed status transitions only
CREATE OR REPLACE FUNCTION private.guard_resolution_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $fn$
BEGIN
  IF NEW.break_id IS DISTINCT FROM OLD.break_id
     OR NEW.decision IS DISTINCT FROM OLD.decision
     OR NEW.trace_ref IS DISTINCT FROM OLD.trace_ref
     OR NEW.evidence IS DISTINCT FROM OLD.evidence
     OR NEW.maker IS DISTINCT FROM OLD.maker
     OR NEW.intent_version IS DISTINCT FROM OLD.intent_version THEN
    RAISE EXCEPTION 'resolution intent is immutable — submit a new version instead';
  END IF;
  IF NEW.status = OLD.status THEN
    -- operational-field update on the same status (e.g. re-check, expiry
    -- adjustment in tests): protected content fields were verified above
    RETURN NEW;
  END IF;
  IF OLD.status = 'proposed' AND NEW.status IN ('approved', 'rejected') THEN
    IF NEW.checker IS NULL OR NEW.checked_at IS NULL THEN
      RAISE EXCEPTION 'checker and checked_at are required';
    END IF;
    IF NEW.status = 'approved' AND NEW.approved_until IS NULL THEN
      RAISE EXCEPTION 'approved_until is required';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status = 'approved' AND NEW.status = 'consumed' THEN
    IF NEW.consumed_at IS NULL THEN
      RAISE EXCEPTION 'consumed_at is required';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'resolution status transition not allowed: % -> %', OLD.status, NEW.status;
END
$fn$;

CREATE TRIGGER payout_break_resolutions_guard
  BEFORE UPDATE ON public.payout_break_resolutions
  FOR EACH ROW EXECUTE FUNCTION private.guard_resolution_transition();

CREATE TRIGGER payout_break_resolutions_no_delete
  BEFORE DELETE ON public.payout_break_resolutions
  FOR EACH ROW EXECUTE FUNCTION private.reject_immutable_mutation();

-- ---------- 2. propose (maker) ----------
CREATE OR REPLACE FUNCTION private.propose_break_resolution(
  p_break_id uuid,
  p_decision text,
  p_trace_ref text,
  p_evidence jsonb,
  p_maker text,
  p_intent_version integer
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  v_tenant uuid := (current_setting('app.tenant_id', true))::uuid;
  v_product text := current_setting('app.product_id', true);
  v_res uuid := gen_random_uuid();
  v_payout uuid;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant context GUCs are not set';
  END IF;

  -- the break must be open; lock it so a concurrent resolution waits
  SELECT payout_id INTO v_payout
    FROM public.payout_recon_breaks
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND break_id = p_break_id AND status = 'open'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'break not found or already resolved';
  END IF;

  -- settle/fail/return are money decisions: terminal evidence is mandatory
  IF p_decision IN ('settle', 'fail', 'return') THEN
    IF v_payout IS NULL THEN
      RAISE EXCEPTION 'money decisions require a break bound to a payout';
    END IF;
    IF NULLIF(p_trace_ref, '') IS NULL THEN
      RAISE EXCEPTION 'settle/fail/return resolutions require trace_ref (terminal evidence)';
    END IF;
  END IF;

  -- evidence is mandatory and must be a non-empty object
  -- (centaurcareers 2026-09: closure without evidence is not auditable)
  IF p_evidence IS NULL OR jsonb_typeof(p_evidence) <> 'object'
     OR p_evidence = '{}'::jsonb THEN
    RAISE EXCEPTION 'evidence must be a non-empty jsonb object';
  END IF;

  INSERT INTO public.payout_break_resolutions
    (tenant_id, product_id, resolution_id, break_id, intent_version,
     decision, trace_ref, evidence, maker, status)
  VALUES (v_tenant, v_product, v_res, p_break_id, p_intent_version,
          p_decision, p_trace_ref, p_evidence, p_maker, 'proposed');
  RETURN v_res;
END
$fn$;

-- ---------- 3. approve (checker) ----------
CREATE OR REPLACE FUNCTION private.approve_break_resolution(
  p_resolution_id uuid,
  p_approver text,
  p_ttl_minutes integer
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  v_tenant uuid := (current_setting('app.tenant_id', true))::uuid;
  v_product text := current_setting('app.product_id', true);
  v_status text; v_maker text; v_break_id uuid; v_until timestamptz;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant context GUCs are not set';
  END IF;
  IF p_ttl_minutes IS NULL OR p_ttl_minutes <= 0 THEN
    RAISE EXCEPTION 'approval ttl must be positive';
  END IF;

  SELECT status, maker, break_id INTO v_status, v_maker, v_break_id
    FROM public.payout_break_resolutions
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND resolution_id = p_resolution_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'resolution not found'; END IF;
  IF v_status <> 'proposed' THEN
    RAISE EXCEPTION 'resolution is not proposed: %', v_status;
  END IF;
  IF p_approver = v_maker THEN
    RAISE EXCEPTION 'maker-checker violation: maker cannot approve own resolution';
  END IF;

  -- the break must still be open (it may have been resolved meanwhile)
  IF NOT EXISTS (SELECT 1 FROM public.payout_recon_breaks
                  WHERE tenant_id = v_tenant AND product_id = v_product
                    AND break_id = v_break_id AND status = 'open'
                  FOR UPDATE) THEN
    RAISE EXCEPTION 'break already resolved';
  END IF;

  v_until := clock_timestamp() + make_interval(mins => p_ttl_minutes);
  UPDATE public.payout_break_resolutions
     SET status = 'approved', checker = p_approver,
         checked_at = clock_timestamp(), approved_until = v_until
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND resolution_id = p_resolution_id;
  RETURN jsonb_build_object('resolution_id', p_resolution_id,
                            'approved_until', v_until);
END
$fn$;

-- ---------- 4. apply (consume + resolve + governed domain transition) ----------
-- Called inside the service transaction; the caller composes the journal on
-- the SAME client, so transition, break resolution and journal are atomic.
CREATE OR REPLACE FUNCTION private.apply_break_resolution(
  p_resolution_id uuid,
  p_operator text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  v_tenant uuid := (current_setting('app.tenant_id', true))::uuid;
  v_product text := current_setting('app.product_id', true);
  v_res public.payout_break_resolutions%ROWTYPE;
  v_break public.payout_recon_breaks%ROWTYPE;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant context GUCs are not set';
  END IF;

  SELECT * INTO v_res FROM public.payout_break_resolutions
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND resolution_id = p_resolution_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'resolution not found'; END IF;
  IF v_res.status <> 'approved' THEN
    RAISE EXCEPTION 'resolution is not approved: %', v_res.status;
  END IF;
  IF clock_timestamp() >= v_res.approved_until THEN
    RAISE EXCEPTION 'approval expired — propose again';
  END IF;

  SELECT * INTO v_break FROM public.payout_recon_breaks
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND break_id = v_res.break_id
   FOR UPDATE;
  IF NOT FOUND OR v_break.status <> 'open' THEN
    RAISE EXCEPTION 'break already resolved';
  END IF;

  -- money decisions go through the SAME governed transition functions as
  -- any other actor — no side doors; a refused transition rolls the whole
  -- resolution back (fail-closed)
  IF v_res.decision = 'settle' THEN
    PERFORM private.apply_payout_transition(v_break.payout_id, 'settle',
      v_res.checker, jsonb_build_object('trace_ref', v_res.trace_ref,
                                        'resolution_id', v_res.resolution_id));
  ELSIF v_res.decision = 'fail' THEN
    PERFORM private.apply_payout_transition(v_break.payout_id, 'fail',
      v_res.checker, jsonb_build_object('trace_ref', v_res.trace_ref,
                                        'resolution_id', v_res.resolution_id));
  ELSIF v_res.decision = 'return' THEN
    PERFORM private.apply_payout_transition(v_break.payout_id, 'return',
      v_res.checker, jsonb_build_object('return_ref', v_res.trace_ref,
                                        'resolution_id', v_res.resolution_id));
  END IF;

  UPDATE public.payout_recon_breaks
     SET status = 'resolved', resolved_at = clock_timestamp(),
         resolution = jsonb_build_object(
           'resolution_id', v_res.resolution_id,
           'decision', v_res.decision,
           'trace_ref', v_res.trace_ref,
           'maker', v_res.maker, 'checker', v_res.checker,
           'operator', p_operator)
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND break_id = v_res.break_id;

  UPDATE public.payout_break_resolutions
     SET status = 'consumed', consumed_at = clock_timestamp()
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND resolution_id = v_res.resolution_id;

  RETURN jsonb_build_object('resolution_id', v_res.resolution_id,
    'break_id', v_res.break_id, 'decision', v_res.decision,
    'payout_id', v_break.payout_id);
END
$fn$;

-- ---------- 5. ownership, RLS, grants ----------
ALTER TABLE public.payout_break_resolutions OWNER TO ledger_owner;
ALTER FUNCTION private.guard_resolution_transition OWNER TO ledger_owner;
ALTER FUNCTION private.propose_break_resolution OWNER TO ledger_owner;
ALTER FUNCTION private.approve_break_resolution OWNER TO ledger_owner;
ALTER FUNCTION private.apply_break_resolution OWNER TO ledger_owner;

ALTER TABLE public.payout_break_resolutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_break_resolutions FORCE ROW LEVEL SECURITY;

CREATE POLICY payout_break_resolutions_executor
  ON public.payout_break_resolutions FOR SELECT TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_break_resolutions_owner
  ON public.payout_break_resolutions FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));

GRANT SELECT ON public.payout_break_resolutions TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.propose_break_resolution(uuid, text, text, jsonb, text, integer) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.approve_break_resolution(uuid, text, integer) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.apply_break_resolution(uuid, text) TO ledger_executor;

COMMIT;
