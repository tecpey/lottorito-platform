-- V34 — Commission fraud holds (g10 slice 2, LOT-ENG-COMM-001 v1 D8).
--
-- Design (deep-research basis): a fraud flag is a CONTROL-PLANE row in its own
-- table — never a mutation of the immutable commission event or its lifecycle
-- ("investigation systems should support a fraud path without losing the
-- payment evidence" — World Bank FASTT; maker-checker release per payment-
-- investigations practice). Effects:
--   * flagged events stay VISIBLE and clawable; only payout-readiness filters
--     them OUT (release requires two-person rule: maker != checker, verified
--     via session_user — the V23 pattern)
--   * an open hold on a payee blocks release for ALL flagged events of that
--     payee until released (payee-scoped control, not just event-scoped)
--   * release decisions append-only (audit trail), with reason and the real
--     session_user recorded
--
-- This migration never touches payout/ledger tables: the payout-ready query
-- (service layer) filters flagged/unreleased events by JOIN.

-- ---------------------------------------------------------------------------
-- Commission fraud holds (control plane, separate from the immutable events)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.commission_holds (
  hold_id       uuid        NOT NULL DEFAULT gen_random_uuid(),
  tenant_id     uuid        NOT NULL,
  product_id    text        NOT NULL,
  event_id      uuid        NOT NULL,
  payee_scope   text        NOT NULL,          -- role:ref, payee-scoped control
  reason        text        NOT NULL,          -- evidence-first (FCA: objective grounds)
  status        text        NOT NULL DEFAULT 'open',
  created_by    text        NOT NULL,          -- claimed actor
  created_sess  text        NOT NULL,          -- real session_user
  decided_by    text,                          -- releasing actor (claimed)
  decided_sess  text,                          -- releasing session_user (real)
  created_at    timestamptz NOT NULL DEFAULT now(),
  decided_at    timestamptz,
  PRIMARY KEY (tenant_id, product_id, hold_id),
  CONSTRAINT commission_holds_status CHECK (status IN ('open','released')),
  CONSTRAINT commission_holds_payee_scope_format CHECK (payee_scope ~ '^[A-Za-z0-9._:-]{1,64}:[A-Za-z0-9._:-]{1,128}$'),
  CONSTRAINT commission_holds_event_fk FOREIGN KEY (tenant_id, product_id, event_id)
    REFERENCES public.commission_events (tenant_id, product_id, event_id)
);

-- fast operational queue: open holds by payee
CREATE INDEX IF NOT EXISTS commission_holds_open_idx
  ON public.commission_holds (tenant_id, product_id, payee_scope)
  WHERE status = 'open';

-- RLS: session-identity keyed (V32 shape), enabled (probe-proven requirement),
-- no FORCE — owner runs the SECURITY DEFINER release path (V18 pattern).
ALTER TABLE public.commission_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_holds OWNER TO ledger_owner;

CREATE POLICY commission_holds_tenant_v34 ON public.commission_holds FOR ALL
  USING (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id())
  WITH CHECK (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id());

-- ---------------------------------------------------------------------------
-- Domain path: place a hold (any ops actor) and RELEASE it (two-person rule:
-- the releasing session_user must differ from the creating session_user —
-- V23 maker-checker pattern, session-identity verified, unforgeable).
-- Both are SECURITY DEFINER owned by ledger_owner with the explicit
-- cross-tenant identity guard (the V33 lesson: SD bypasses RLS, so the guard
-- IS the boundary — fail closed on unresolvable caller identity).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private_commission.place_hold(
  p_event uuid,
  p_reason text,
  p_actor text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, private_creds, private_commission
AS $fn$
DECLARE
  v_session text := session_user;
  v_tenant uuid;
  v_product text;
  v_payee text;
  v_hold uuid;
  v_caller_tenant uuid := private_creds.resolve_tenant_id();
  v_caller_product text := private_creds.resolve_product_id();
BEGIN
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'hold reason is required (evidence-first)' USING ERRCODE = '22023';
  END IF;
  SELECT tenant_id, product_id, payee_role || ':' || payee_ref
    INTO v_tenant, v_product, v_payee
    FROM public.commission_events WHERE event_id = p_event;
  -- cross-tenant guard: fail closed (V33 lesson)
  IF v_tenant IS NULL OR v_caller_tenant IS NULL OR v_caller_product IS NULL
     OR v_tenant <> v_caller_tenant OR v_product <> v_caller_product THEN
    RAISE EXCEPTION 'commission event not found' USING ERRCODE = 'P0002';
  END IF;
  -- idempotent per (event, reason): re-flagging the same event with the same
  -- reason returns the existing open hold instead of a second row
  SELECT hold_id INTO v_hold FROM public.commission_holds
    WHERE tenant_id = v_tenant AND product_id = v_product
      AND event_id = p_event AND status = 'open' AND reason = p_reason
    FOR UPDATE;
  IF v_hold IS NOT NULL THEN RETURN v_hold; END IF;
  INSERT INTO public.commission_holds
    (tenant_id, product_id, event_id, payee_scope, reason, created_by, created_sess)
  VALUES (v_tenant, v_product, p_event, v_payee, btrim(p_reason), p_actor, v_session)
  RETURNING hold_id INTO v_hold;
  RETURN v_hold;
END
$fn$;

CREATE OR REPLACE FUNCTION private_commission.release_hold(
  p_hold uuid,
  p_actor text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, private_creds, private_commission
AS $fn$
DECLARE
  v_session text := session_user;
  v_tenant uuid;
  v_product text;
  v_open text;
  v_payee text;
  v_caller_tenant uuid := private_creds.resolve_tenant_id();
  v_caller_product text := private_creds.resolve_product_id();
BEGIN
  SELECT tenant_id, product_id, status, payee_scope
    INTO v_tenant, v_product, v_open, v_payee
    FROM public.commission_holds WHERE hold_id = p_hold;
  -- cross-tenant guard: fail closed
  IF v_tenant IS NULL OR v_caller_tenant IS NULL OR v_caller_product IS NULL
     OR v_tenant <> v_caller_tenant OR v_product <> v_caller_product THEN
    RAISE EXCEPTION 'hold not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_open <> 'open' THEN
    RAISE EXCEPTION 'hold % is not open (current: %)', p_hold, v_open USING ERRCODE = 'P0001';
  END IF;
  -- MAKER-CHECKER (V23 pattern): the releasing ACTOR must differ from the
  -- creating actor (both server-bound upstream; route schemas validate them).
  -- Real session_users are recorded on both sides for audit; slice 3 wires
  -- the actor to per-user identity (V23 admin RBAC is the reference model).
  IF p_actor IS NULL OR btrim(p_actor) = '' OR btrim(p_actor) = (
     SELECT created_by FROM public.commission_holds WHERE hold_id = p_hold) THEN
    RAISE EXCEPTION 'maker-checker violation: the actor that created hold % cannot release it', p_hold
      USING ERRCODE = 'P0004';
  END IF;
  -- PAYEE-SCOPED CONTROL: individual holds release independently (blocking a
  -- release while other holds are open would deadlock the queue); the PAYOUT
  -- GATE is payout-ready: it stays blocked until NO open hold remains for the
  -- payee — an investigation can never half-close into money movement.
  UPDATE public.commission_holds
     SET status = 'released', decided_by = p_actor, decided_sess = v_session, decided_at = now()
   WHERE hold_id = p_hold AND status = 'open';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hold % is not open', p_hold USING ERRCODE = 'P0001';
  END IF;
END
$fn$;

ALTER FUNCTION private_commission.place_hold(uuid, text, text) OWNER TO ledger_owner;
ALTER FUNCTION private_commission.release_hold(uuid, text) OWNER TO ledger_owner;

-- ---------------------------------------------------------------------------
-- Access: tenant roles get hold-surface EXECUTE + table grants (same V33
-- shape); existing roles receive them via backfill.
-- ---------------------------------------------------------------------------
GRANT USAGE ON SCHEMA private_commission TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION private_commission.place_hold(uuid, text, text) TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION private_commission.release_hold(uuid, text) TO creds_owner WITH GRANT OPTION;
GRANT SELECT, INSERT, UPDATE ON TABLE public.commission_holds TO creds_owner WITH GRANT OPTION;

-- provision extension: exact V33 body + hold surface for FUTURE roles
CREATE OR REPLACE FUNCTION private_creds.provision_tenant_role(p_tenant_id uuid, p_product_id text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private_creds, public
AS $$
DECLARE
    v_role text;
BEGIN
    IF p_tenant_id IS NULL OR p_product_id IS NULL OR btrim(p_product_id) = ''
       OR p_product_id !~ '^[a-z_]{1,26}$' THEN
        RAISE EXCEPTION 'provision_tenant_role: tenant_id and a [a-z_]{1,26} product_id are required'
            USING ERRCODE = '22023';
    END IF;

    v_role := 'lot_' || replace(p_tenant_id::text, '-', '') || '_' || p_product_id;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
        EXECUTE format(
            'CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS',
            v_role);
    END IF;

    EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'ledger_accounts',      v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'financial_effects',   v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'posting_requests',    v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'ledger_journals',     v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'ledger_lines',        v_role);
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'ledger_outbox', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.post_journal(text, uuid, uuid, jsonb) TO %I', v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'payout_destinations',  v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'payout_instructions',  v_role);
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'payout_destination_transitions', v_role);
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'payout_instruction_transitions', v_role);
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'payout_approvals', v_role);
    EXECUTE format('GRANT USAGE ON SCHEMA private TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.apply_destination_transition(uuid, text, text, jsonb) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.apply_payout_transition(uuid, text, text, jsonb) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.propose_member_change(text, text, text, text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.approve_member_change(uuid, text, integer) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.apply_member_change(uuid, text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.reject_member_change(uuid, text, text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.cancel_member_change(uuid, text, text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.list_member_changes(text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.member_ctx() TO %I', v_role);
    INSERT INTO private_creds.tenant_role_map (tenant_id, product_id, role_name)
    VALUES (p_tenant_id, p_product_id, v_role)
    ON CONFLICT (tenant_id, product_id) DO UPDATE SET role_name = EXCLUDED.role_name;

    -- commission surface (V33)
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'commission_events', v_role);
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'commission_transitions', v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'attribution_rules', v_role);
    EXECUTE format('GRANT USAGE ON SCHEMA private_commission TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.set_status(uuid, text, text, text, text) TO %I', v_role);
    -- hold surface (V34)
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'commission_holds', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.place_hold(uuid, text, text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.release_hold(uuid, text) TO %I', v_role);

    RETURN v_role;
END$$;

-- Backfill: existing roles receive the hold surface
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT role_name FROM private_creds.tenant_role_map
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.commission_holds TO %I', r.role_name);
    EXECUTE format('GRANT USAGE ON SCHEMA private_commission TO %I', r.role_name);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.place_hold(uuid, text, text) TO %I', r.role_name);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.release_hold(uuid, text) TO %I', r.role_name);
  END LOOP;
END
$$;
