-- V7__payout_events_and_sweeper.sql
-- LOT-PAYOUT-001-SWEEP: dedicated payout outbox events + sweeper policy
-- tables, continuing the payout series.
--
-- Research basis (2026 deep search):
--   - Transactional outbox (alekseialeinikov 2026-10, ferdousazad 2026-12,
--     databaseinternalmechanism 2026-12, arc42): the event is written in the
--     SAME transaction as the state change — here INSIDE the V6 transition
--     functions, so a transition can never exist without its event. The
--     payload is a CONTRACT, not a row dump: explicit event_version, minimal
--     fields (no destination details/holder data — the fingerprint suffices),
--     per-aggregate seq so consumers can ignore stale/out-of-order events.
--     Delivery is at-least-once: consumers deduplicate by event_id (the V3
--     consumer_inbox already provides that contract); delivery STATE lives in
--     separate tables (V3 pattern), never by mutating the append-only rows.
--   - Sweeper (feezankhattak 2026-09, faru.dev 2026-08, paymentsmastery
--     2026-12): "a state machine without timeouts isn't a state machine, it's
--     a collection of places things can get lost". ONE job, per-state policy,
--     written-down age thresholds, batched and bounded queries, re-read state
--     before acting (the transition functions ARE the re-read), never guess
--     in the catch path, and ALERT ON THE AGE of the oldest stuck item.
--   - Payout policies (asiackbone 2026-11 delayed-payout case study):
--     submitted-stale is safely cancellable BEFORE rail release (funds
--     return); in_transit-stale is UNKNOWN — the rail may have paid — so the
--     sweeper must NEVER guess: it only flags for investigation/escalation;
--     only reconciliation (a later slice) may resolve unknowns.

BEGIN;

-- ---------- 1. payout outbox (append-only, contract payloads) ----------
CREATE TABLE public.payout_outbox (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  event_id uuid NOT NULL,
  aggregate_type text NOT NULL CHECK (aggregate_type IN ('instruction', 'destination')),
  aggregate_id uuid NOT NULL,
  aggregate_seq bigint NOT NULL,
  event_type text NOT NULL CHECK (event_type IN (
    'payout.instruction.approve', 'payout.instruction.cancel',
    'payout.instruction.submit', 'payout.instruction.ack',
    'payout.instruction.settle', 'payout.instruction.fail',
    'payout.instruction.return',
    'payout.destination.verify', 'payout.destination.approve',
    'payout.destination.reject', 'payout.destination.revoke',
    'payout.destination.update_details')),
  event_version integer NOT NULL DEFAULT 1 CHECK (event_version >= 1),
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, event_id),
  UNIQUE (tenant_id, product_id, aggregate_type, aggregate_id, aggregate_seq)
);

CREATE INDEX payout_outbox_unpublished_idx
  ON public.payout_outbox (tenant_id, product_id, created_at);

CREATE TRIGGER payout_outbox_immutable
  BEFORE UPDATE OR DELETE ON public.payout_outbox
  FOR EACH ROW EXECUTE FUNCTION private.reject_immutable_mutation();

-- ---------- 2. sweeper escalation queue (unknowns land somewhere visible) ----------
CREATE TABLE public.payout_escalations (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  escalation_id uuid NOT NULL,
  payout_id uuid NOT NULL,
  reason text NOT NULL CHECK (reason IN ('in_transit_stale')),
  observed_state text NOT NULL,
  age_seconds bigint NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, escalation_id)
);

-- one open escalation per payout — a repeat sweep does not pile up rows
CREATE UNIQUE INDEX payout_escalations_open_unique
  ON public.payout_escalations (tenant_id, product_id, payout_id)
  WHERE resolved_at IS NULL;

CREATE TRIGGER payout_escalations_resolve_immutable
  BEFORE UPDATE ON public.payout_escalations
  FOR EACH ROW
  WHEN (OLD.resolved_at IS NOT NULL)
  EXECUTE FUNCTION private.reject_immutable_mutation();

-- ---------- 3. write events inside the V6 transition functions ----------
-- The V6 functions are recreated here with the outbox insert added after the
-- append-only transition row — same transaction, so "a transition exists if
-- and only if its event exists" (transactional outbox rule).

CREATE OR REPLACE FUNCTION private.apply_destination_transition(
  p_destination_id uuid,
  p_event text,
  p_actor text,
  p_detail jsonb DEFAULT '{}'::jsonb
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  v_tenant uuid := (current_setting('app.tenant_id', true))::uuid;
  v_product text := current_setting('app.product_id', true);
  v_from text; v_to text; v_seq bigint; v_fp text;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant context GUCs are not set';
  END IF;
  SELECT status, fingerprint INTO v_from, v_fp
    FROM public.payout_destinations
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND destination_id = p_destination_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'destination not found'; END IF;

  SELECT to_status INTO v_to FROM private.payout_destination_rules
   WHERE from_status = v_from AND event = p_event;
  IF v_to IS NULL THEN
    RAISE EXCEPTION 'destination transition not allowed: % from %', p_event, v_from;
  END IF;

  IF p_event = 'approve' AND (SELECT verified_at FROM public.payout_destinations
      WHERE tenant_id = v_tenant AND product_id = v_product
        AND destination_id = p_destination_id) IS NULL THEN
    RAISE EXCEPTION 'destination must be verified before approval';
  END IF;

  IF p_event = 'update_details' THEN
    IF p_detail->'details' IS NULL THEN
      RAISE EXCEPTION 'update_details requires new details';
    END IF;
    v_fp := encode(sha256(convert_to(p_detail->>'details' || v_tenant::text || v_product, 'UTF8')), 'hex');
    UPDATE public.payout_destinations
       SET details = p_detail->'details', fingerprint = v_fp,
           verified_at = NULL, updated_at = clock_timestamp()
     WHERE tenant_id = v_tenant AND product_id = v_product
       AND destination_id = p_destination_id;
  ELSE
    UPDATE public.payout_destinations
       SET status = v_to,
           verified_at = CASE WHEN p_event = 'verify' THEN clock_timestamp()
                              WHEN p_event = 'approve' THEN verified_at
                              ELSE NULL END,
           updated_at = clock_timestamp()
     WHERE tenant_id = v_tenant AND product_id = v_product
       AND destination_id = p_destination_id;
  END IF;

  SELECT COALESCE(max(seq), 0) + 1 INTO v_seq
    FROM public.payout_destination_transitions
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND destination_id = p_destination_id;
  INSERT INTO public.payout_destination_transitions
    (tenant_id, product_id, destination_id, seq, from_status, event, to_status, actor, detail)
  VALUES (v_tenant, v_product, p_destination_id, v_seq, v_from, p_event, v_to, p_actor, p_detail);

  -- transactional outbox: the event commits with the transition. Minimal,
  -- versioned contract payload — no destination details or holder data.
  INSERT INTO public.payout_outbox
    (tenant_id, product_id, event_id, aggregate_type, aggregate_id,
     aggregate_seq, event_type, event_version, payload)
  VALUES (v_tenant, v_product, gen_random_uuid(), 'destination', p_destination_id,
          v_seq, 'payout.destination.' || p_event, 1,
          jsonb_build_object(
            'destination_id', p_destination_id,
            'fingerprint', v_fp,
            'from', v_from, 'event', p_event, 'to', v_to, 'actor', p_actor));
  RETURN v_to;
END
$fn$;

CREATE OR REPLACE FUNCTION private.apply_payout_transition(
  p_payout_id uuid,
  p_event text,
  p_actor text,
  p_detail jsonb DEFAULT '{}'::jsonb
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  v_tenant uuid := (current_setting('app.tenant_id', true))::uuid;
  v_product text := current_setting('app.product_id', true);
  v_row public.payout_instructions%ROWTYPE;
  v_to text; v_seq bigint;
  v_dest_status text; v_dest_fp text;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant context GUCs are not set';
  END IF;
  SELECT * INTO v_row FROM public.payout_instructions
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND payout_id = p_payout_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'payout not found'; END IF;

  SELECT to_state INTO v_to FROM private.payout_transition_rules
   WHERE from_state = v_row.state AND event = p_event;
  IF v_to IS NULL THEN
    RAISE EXCEPTION 'payout transition not allowed: % from %', p_event, v_row.state;
  END IF;

  IF p_event = 'approve' AND p_actor = v_row.requester THEN
    RAISE EXCEPTION 'maker-checker violation: requester cannot approve own payout';
  END IF;

  IF p_event IN ('approve', 'submit', 'ack', 'settle') THEN
    SELECT status, fingerprint INTO v_dest_status, v_dest_fp
      FROM public.payout_destinations
     WHERE tenant_id = v_tenant AND product_id = v_product
       AND destination_id = v_row.destination_id;
    IF v_dest_fp IS DISTINCT FROM v_row.destination_fingerprint THEN
      RAISE EXCEPTION 'destination changed after approval — fresh approval required';
    END IF;
    IF p_event = 'approve' AND v_dest_status <> 'approved' THEN
      RAISE EXCEPTION 'destination is not approved: %', v_dest_status;
    END IF;
  END IF;

  IF p_event = 'approve' THEN
    INSERT INTO public.payout_approvals
      (tenant_id, product_id, payout_id, approver, bound_destination_fingerprint,
       bound_amount_minor, bound_currency_code, expires_at)
    VALUES (v_tenant, v_product, p_payout_id, p_actor, v_row.destination_fingerprint,
            v_row.amount_minor, v_row.currency_code,
            clock_timestamp()
              + make_interval(hours => COALESCE((p_detail->>'ttl_hours')::int, 24)));
    IF (p_detail->>'ttl_hours')::int <= 0 THEN
      RAISE EXCEPTION 'approval ttl must be positive';
    END IF;
  END IF;

  IF p_event = 'submit' THEN
    IF NOT EXISTS (SELECT 1 FROM public.payout_approvals
                    WHERE tenant_id = v_tenant AND product_id = v_product
                      AND payout_id = p_payout_id
                      AND bound_destination_fingerprint = v_row.destination_fingerprint
                      AND bound_amount_minor = v_row.amount_minor
                      AND bound_currency_code = v_row.currency_code
                      AND expires_at > clock_timestamp()) THEN
      RAISE EXCEPTION 'no valid (unexpired, matching) approval — back to approval';
    END IF;
  END IF;

  IF p_event = 'settle' THEN
    IF NULLIF(p_detail->>'trace_ref', '') IS NULL THEN
      RAISE EXCEPTION 'settle requires trace_ref (rail/bank confirmation)';
    END IF;
  END IF;
  IF p_event = 'return' THEN
    IF NULLIF(p_detail->>'return_ref', '') IS NULL THEN
      RAISE EXCEPTION 'return requires return_ref matching the original trace';
    END IF;
  END IF;

  UPDATE public.payout_instructions
     SET state = v_to,
         approver = CASE WHEN p_event = 'approve' THEN p_actor ELSE approver END,
         trace_ref = CASE WHEN p_event = 'settle' THEN p_detail->>'trace_ref'
                          WHEN p_event = 'ack' THEN COALESCE(p_detail->>'trace_ref', trace_ref)
                          ELSE trace_ref END,
         updated_at = clock_timestamp()
   WHERE tenant_id = v_tenant AND product_id = v_product AND payout_id = p_payout_id;

  SELECT COALESCE(max(seq), 0) + 1 INTO v_seq
    FROM public.payout_instruction_transitions
   WHERE tenant_id = v_tenant AND product_id = v_product AND payout_id = p_payout_id;
  INSERT INTO public.payout_instruction_transitions
    (tenant_id, product_id, payout_id, seq, from_state, event, to_state, actor, detail)
  VALUES (v_tenant, v_product, p_payout_id, v_seq, v_row.state, p_event, v_to, p_actor, p_detail);

  -- transactional outbox: versioned contract payload, minimal fields
  INSERT INTO public.payout_outbox
    (tenant_id, product_id, event_id, aggregate_type, aggregate_id,
     aggregate_seq, event_type, event_version, payload)
  VALUES (v_tenant, v_product, gen_random_uuid(), 'instruction', p_payout_id,
          v_seq, 'payout.instruction.' || p_event, 1,
          jsonb_build_object(
            'payout_id', p_payout_id,
            'from', v_row.state, 'event', p_event, 'to', v_to, 'actor', p_actor,
            'amount_minor', v_row.amount_minor::text,
            'currency_code', v_row.currency_code,
            'destination_id', v_row.destination_id));

  IF p_event = 'return' THEN
    PERFORM private.apply_destination_transition(
      v_row.destination_id, 'revoke', 'system:payout-return',
      jsonb_build_object('payout_id', p_payout_id));
  END IF;
  RETURN v_to;
END
$fn$;

-- ---------- 3b. escalation flagger (sweeper path, SECURITY DEFINER) ----------
-- The executor has SELECT-only access to the escalation queue; the sweeper
-- flags through this GUC-tenant-confined definer function (same pattern as
-- the transition functions). One open row per payout (the partial unique
-- index makes repeats no-ops).
CREATE OR REPLACE FUNCTION private.flag_payout_escalation(
  p_payout_id uuid,
  p_reason text,
  p_observed_state text,
  p_age_seconds bigint,
  p_detail jsonb DEFAULT '{}'::jsonb
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  v_tenant uuid := (current_setting('app.tenant_id', true))::uuid;
  v_product text := current_setting('app.product_id', true);
  v_id uuid := gen_random_uuid();
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant context GUCs are not set';
  END IF;
  INSERT INTO public.payout_escalations
    (tenant_id, product_id, escalation_id, payout_id, reason, observed_state,
     age_seconds, detail)
  VALUES (v_tenant, v_product, v_id, p_payout_id, p_reason, p_observed_state,
          p_age_seconds, p_detail)
  ON CONFLICT (tenant_id, product_id, payout_id) WHERE resolved_at IS NULL
  DO NOTHING
  RETURNING escalation_id INTO v_id;
  RETURN v_id;
END
$fn$;

-- ---------- 4. ownership, RLS, grants ----------
ALTER TABLE public.payout_outbox OWNER TO ledger_owner;
ALTER TABLE public.payout_escalations OWNER TO ledger_owner;
ALTER FUNCTION private.apply_destination_transition OWNER TO ledger_owner;
ALTER FUNCTION private.apply_payout_transition OWNER TO ledger_owner;
ALTER FUNCTION private.flag_payout_escalation OWNER TO ledger_owner;

ALTER TABLE public.payout_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_outbox FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payout_escalations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_escalations FORCE ROW LEVEL SECURITY;

CREATE POLICY payout_outbox_executor_tenant
  ON public.payout_outbox FOR SELECT TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_outbox_owner_tenant
  ON public.payout_outbox FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_escalations_executor_tenant
  ON public.payout_escalations FOR SELECT TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_escalations_owner_tenant
  ON public.payout_escalations FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));

GRANT SELECT ON public.payout_outbox TO ledger_executor;
GRANT SELECT ON public.payout_escalations TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.flag_payout_escalation(uuid, text, text, bigint, jsonb) TO ledger_executor;

COMMIT;
