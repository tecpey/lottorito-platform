-- V6__payout_domain_baseline.sql
-- LOT-PAYOUT-001: payout instruction lifecycle on the ledger primitives.
--
-- Research basis (2026 deep search):
--   - Formance "Payout APIs — ledger-first design": model a payout as THREE
--     distinct objects (seller obligation / payout instruction / outcome);
--     collapsing them hides the difference between a reserved and a settled
--     payout. Idempotency key derived from the obligation, never per-request.
--   - paymentsmastery payout state machine (2026-12): one transition table is
--     the specification, the test input and the documentation; every
--     transition has a guard and a named event; terminal states have no
--     outgoing transitions except documented exceptions; apply transitions
--     with a conditional update; "paid" is NOT final (ACH returns arrive
--     after a payout looked successful) so returned must be reachable from
--     settled. Unknown outcome keeps funds held — never a failure.
--   - guardian.security withdrawal controls (2026-11): maker-checker —
--     whoever creates a payout cannot approve it; bind the destination to
--     the approval and never execute an instruction whose destination
--     differs from the approved one (SFC 10.10(f)); the signer re-checks.
--   - lumx approval controls (2026-11): the approval must expire; any later
--     edit sends the request back to requested; treat changed payee details
--     as a NEW payee needing fresh approval (BEC control).
--   - stablerail (2026-06): allowlist default-deny; ownership verified
--     outside the payment request; approval expires / periodic review.
--
-- Scope recorded honestly: lifecycle events live in the append-only
-- transition history; money events already reach the transactional outbox
-- through post_journal (V2). Dedicated payout outbox event types are a
-- later slice if a consumer needs them.

BEGIN;


-- ---------- 0. hardening carried from LOT-OPS-008 ----------
-- Payout-facing accounts (code prefix PAYOUT) MUST be created gate-protected:
-- the V5 sufficiency gate is mandatory for them (recorded prerequisite).
ALTER TABLE public.ledger_accounts DROP CONSTRAINT IF EXISTS ledger_accounts_payout_gate;
ALTER TABLE public.ledger_accounts ADD CONSTRAINT ledger_accounts_payout_gate
  CHECK (NOT (account_code ILIKE 'payout%' AND allow_negative_balance))
  ;

-- ---------- 1. destinations (allowlist, default-deny) ----------
CREATE TABLE public.payout_destinations (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  destination_id uuid NOT NULL,
  holder_ref text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('bank', 'wallet')),
  network text NOT NULL,
  currency_code text NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
  details jsonb NOT NULL,
  fingerprint text NOT NULL,
  status text NOT NULL DEFAULT 'pending_verification'
    CHECK (status IN ('pending_verification', 'approved', 'rejected', 'revoked')),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, destination_id),
  UNIQUE (tenant_id, product_id, fingerprint),
  CHECK (length(fingerprint) = 64)
);

CREATE TABLE public.payout_destination_transitions (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  destination_id uuid NOT NULL,
  seq bigint NOT NULL,
  from_status text NOT NULL,
  event text NOT NULL,
  to_status text NOT NULL,
  actor text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, destination_id, seq)
);

-- ---------- 2. instructions (obligation -> instruction -> outcome) ----------
CREATE TABLE public.payout_instructions (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  payout_id uuid NOT NULL,
  requester text NOT NULL,
  approver text,
  amount_minor numeric(38, 0) NOT NULL CHECK (amount_minor > 0),
  currency_code text NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
  destination_id uuid NOT NULL,
  destination_fingerprint text NOT NULL,
  state text NOT NULL DEFAULT 'requested'
    CHECK (state IN ('requested', 'approved', 'submitted', 'in_transit',
                     'settled', 'failed', 'returned', 'canceled')),
  idempotency_key text NOT NULL,
  trace_ref text,
  hold_journal_id uuid,
  settle_journal_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, payout_id),
  UNIQUE (tenant_id, product_id, idempotency_key),
  FOREIGN KEY (tenant_id, product_id, destination_id)
    REFERENCES public.payout_destinations (tenant_id, product_id, destination_id)
);

CREATE TABLE public.payout_instruction_transitions (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  payout_id uuid NOT NULL,
  seq bigint NOT NULL,
  from_state text NOT NULL,
  event text NOT NULL,
  to_state text NOT NULL,
  actor text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, payout_id, seq)
);

CREATE TABLE public.payout_approvals (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  payout_id uuid NOT NULL,
  approver text NOT NULL,
  bound_destination_fingerprint text NOT NULL,
  bound_amount_minor numeric(38, 0) NOT NULL,
  bound_currency_code text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, payout_id, approver, created_at)
);

-- ---------- 3. transition rule tables (the machine as data) ----------
CREATE TABLE private.payout_transition_rules (
  from_state text NOT NULL,
  event text NOT NULL,
  to_state text NOT NULL,
  PRIMARY KEY (from_state, event)
);

INSERT INTO private.payout_transition_rules (from_state, event, to_state) VALUES
  ('requested',  'approve', 'approved'),
  ('requested',  'cancel',  'canceled'),
  ('approved',   'submit',  'submitted'),
  ('approved',   'cancel',  'canceled'),
  ('submitted',  'ack',     'in_transit'),
  ('submitted',  'fail',    'failed'),
  ('submitted',  'cancel',  'canceled'),
  ('in_transit', 'settle',  'settled'),
  ('in_transit', 'fail',    'failed'),
  ('settled',    'return',  'returned');
-- terminal: settled, failed, returned, canceled — except the documented
-- exception settled -> returned (ACH/paid is provisional).

CREATE TABLE private.payout_destination_rules (
  from_status text NOT NULL,
  event text NOT NULL,
  to_status text NOT NULL,
  PRIMARY KEY (from_status, event)
);

INSERT INTO private.payout_destination_rules (from_status, event, to_status) VALUES
  ('pending_verification', 'verify',         'pending_verification'),
  ('pending_verification', 'approve',        'approved'),
  ('pending_verification', 'reject',         'rejected'),
  ('approved',             'revoke',         'revoked'),
  ('approved',             'update_details', 'pending_verification'),
  ('rejected',             'update_details', 'pending_verification'),
  ('revoked',              'update_details', 'pending_verification');

-- ---------- 4. destination lifecycle enforcement ----------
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
  RETURN v_to;
END
$fn$;

-- ---------- 5. instruction lifecycle enforcement ----------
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
   FOR UPDATE;  -- conditional-update pattern: serialize writers per payout
  IF NOT FOUND THEN RAISE EXCEPTION 'payout not found'; END IF;

  SELECT to_state INTO v_to FROM private.payout_transition_rules
   WHERE from_state = v_row.state AND event = p_event;
  IF v_to IS NULL THEN
    RAISE EXCEPTION 'payout transition not allowed: % from %', p_event, v_row.state;
  END IF;

  -- maker-checker: whoever creates a payout cannot approve it (guardian)
  IF p_event = 'approve' AND p_actor = v_row.requester THEN
    RAISE EXCEPTION 'maker-checker violation: requester cannot approve own payout';
  END IF;

  -- destination binding: approval and every later money step re-verify that
  -- the destination has not changed since the approved snapshot (SFC 10.10(f))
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

  -- an expired approval cannot release funds (lumx: approval must expire)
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

  -- settlement requires real confirmation evidence (ack is not paid)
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

  -- a returned payout blocks the destination until it is re-verified
  IF p_event = 'return' THEN
    PERFORM private.apply_destination_transition(
      v_row.destination_id, 'revoke', 'system:payout-return',
      jsonb_build_object('payout_id', p_payout_id));
  END IF;
  RETURN v_to;
END
$fn$;

-- ---------- 6. immutability, ownership, RLS, grants ----------
CREATE TRIGGER payout_destinations_immutable
  BEFORE UPDATE OR DELETE ON public.payout_destination_transitions
  FOR EACH ROW EXECUTE FUNCTION private.reject_immutable_mutation();
CREATE TRIGGER payout_instructions_immutable
  BEFORE UPDATE OR DELETE ON public.payout_instruction_transitions
  FOR EACH ROW EXECUTE FUNCTION private.reject_immutable_mutation();
CREATE TRIGGER payout_approvals_immutable
  BEFORE UPDATE OR DELETE ON public.payout_approvals
  FOR EACH ROW EXECUTE FUNCTION private.reject_immutable_mutation();

ALTER TABLE public.payout_destinations OWNER TO ledger_owner;
ALTER TABLE public.payout_destination_transitions OWNER TO ledger_owner;
ALTER TABLE public.payout_instructions OWNER TO ledger_owner;
ALTER TABLE public.payout_instruction_transitions OWNER TO ledger_owner;
ALTER TABLE public.payout_approvals OWNER TO ledger_owner;
ALTER TABLE private.payout_transition_rules OWNER TO ledger_owner;
ALTER TABLE private.payout_destination_rules OWNER TO ledger_owner;
ALTER FUNCTION private.apply_destination_transition OWNER TO ledger_owner;
ALTER FUNCTION private.apply_payout_transition OWNER TO ledger_owner;

ALTER TABLE public.payout_destinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_destinations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payout_destination_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_destination_transitions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payout_instructions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_instructions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payout_instruction_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_instruction_transitions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payout_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_approvals FORCE ROW LEVEL SECURITY;

CREATE POLICY payout_destinations_executor_tenant
  ON public.payout_destinations FOR ALL TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_destination_transitions_executor_tenant
  ON public.payout_destination_transitions FOR SELECT TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_instructions_executor_tenant
  ON public.payout_instructions FOR ALL TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_instruction_transitions_executor_tenant
  ON public.payout_instruction_transitions FOR SELECT TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_approvals_executor_tenant
  ON public.payout_approvals FOR SELECT TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));

-- FORCE RLS applies to the table owner too: the SECURITY DEFINER transition
-- functions (owned by ledger_owner) pass only through these GUC-scoped
-- owner policies — the definer is still tenant-confined by the GUCs.
CREATE POLICY payout_destinations_owner_tenant
  ON public.payout_destinations FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_destination_transitions_owner_tenant
  ON public.payout_destination_transitions FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_instructions_owner_tenant
  ON public.payout_instructions FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_instruction_transitions_owner_tenant
  ON public.payout_instruction_transitions FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_approvals_owner_tenant
  ON public.payout_approvals FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));

GRANT SELECT, INSERT ON public.payout_destinations TO ledger_executor;
GRANT SELECT, INSERT ON public.payout_instructions TO ledger_executor;
GRANT SELECT ON public.payout_destination_transitions TO ledger_executor;
GRANT SELECT ON public.payout_instruction_transitions TO ledger_executor;
GRANT SELECT ON public.payout_approvals TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.apply_destination_transition(uuid, text, text, jsonb) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.apply_payout_transition(uuid, text, text, jsonb) TO ledger_executor;

-- ---------- 7. direct-write guards ----------
-- The executor may CREATE payout requests and register destinations but can
-- never hand-pick their initial state: instructions must start in
-- 'requested' with no approver, destinations in 'pending_verification', and
-- an instruction's destination fingerprint must match its destination row.
CREATE OR REPLACE FUNCTION private.payout_insert_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, private
AS $fn$
BEGIN
  IF TG_TABLE_NAME = 'payout_instructions' THEN
    IF NEW.state <> 'requested' OR NEW.approver IS NOT NULL THEN
      RAISE EXCEPTION 'payout instructions must start in requested with no approver';
    END IF;
    IF NEW.destination_fingerprint IS DISTINCT FROM
       (SELECT fingerprint FROM public.payout_destinations
         WHERE tenant_id = NEW.tenant_id AND product_id = NEW.product_id
           AND destination_id = NEW.destination_id) THEN
      RAISE EXCEPTION 'payout fingerprint does not match its destination';
    END IF;
  ELSE
    IF NEW.status <> 'pending_verification' THEN
      RAISE EXCEPTION 'destinations must start pending_verification';
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;

CREATE TRIGGER payout_instructions_insert_guard
  BEFORE INSERT ON public.payout_instructions
  FOR EACH ROW EXECUTE FUNCTION private.payout_insert_guard();
CREATE TRIGGER payout_destinations_insert_guard
  BEFORE INSERT ON public.payout_destinations
  FOR EACH ROW EXECUTE FUNCTION private.payout_insert_guard();

ALTER FUNCTION private.payout_insert_guard() OWNER TO ledger_owner;

COMMIT;
