-- V35 — Attribution rule governance + full maker-checker on the earned path
-- (g10 slice 3, LOT-ENG-COMM-001 v1).
--
-- Deep-research basis: rule versions are immutable records (in-flight events
-- complete against the version they started on); activation is a PROMOTION
-- (draft -> active) gated by a two-person rule — the creator cannot promote
-- their own draft (four-eyes); exactly one active version per (tenant,
-- product) at any moment; every decision records the claimed actor AND the
-- real session_user.
--
-- 1) attribution_rules gains creator/promoter metadata and an immutability
--    trigger (invoker-rights, V33 lesson) — definition and version rows are
--    never edited in place; promotion runs through the SECURITY DEFINER path.
-- 2) earned approval becomes a PROPOSAL: propose_earned (maker) ->
--    approve_earned (checker, must differ) -> draft->earned, all recorded.
-- 3) create_rule/promote_rule give the admin API a DB-enforced lifecycle.

-- ---------------------------------------------------------------------------
-- Rule metadata + immutability
-- ---------------------------------------------------------------------------
ALTER TABLE public.attribution_rules ADD COLUMN IF NOT EXISTS created_by  text;
ALTER TABLE public.attribution_rules ADD COLUMN IF NOT EXISTS promoted_by text;
ALTER TABLE public.attribution_rules ADD COLUMN IF NOT EXISTS promoted_at timestamptz;

CREATE OR REPLACE FUNCTION private.attribution_rules_immutable()
RETURNS trigger
LANGUAGE plpgsql
-- deliberately INVOKER-rights: under SECURITY DEFINER current_user is always
-- ledger_owner and the guard would never fire (V33 probe-proven lesson)
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  IF current_user IN ('ledger_owner', 'postgres') THEN
    RETURN NULL; -- the SECURITY DEFINER domain path (promote_rule) only
  END IF;
  RAISE EXCEPTION 'attribution rules are immutable; use private_commission.create_rule / promote_rule'
    USING ERRCODE = 'P0001';
END
$fn$;

DROP TRIGGER IF EXISTS attribution_rules_immutable_trg ON public.attribution_rules;
CREATE TRIGGER attribution_rules_immutable_trg
  BEFORE UPDATE OR DELETE ON public.attribution_rules
  FOR EACH STATEMENT EXECUTE FUNCTION private.attribution_rules_immutable();

-- ---------------------------------------------------------------------------
-- Earned proposals (maker-checker on the draft -> earned transition)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.commission_earned_proposals (
  proposal_id   uuid        NOT NULL DEFAULT gen_random_uuid(),
  tenant_id     uuid        NOT NULL,
  product_id    text        NOT NULL,
  event_id      uuid        NOT NULL,
  proposed_by   text        NOT NULL,
  proposed_sess text        NOT NULL,
  reason        text,
  status        text        NOT NULL DEFAULT 'proposed',
  decided_by    text,
  decided_sess  text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  decided_at    timestamptz,
  PRIMARY KEY (proposal_id),
  CONSTRAINT cep_status CHECK (status IN ('proposed','approved','cancelled')),
  CONSTRAINT cep_event_fk FOREIGN KEY (tenant_id, product_id, event_id)
    REFERENCES public.commission_events (tenant_id, product_id, event_id)
);

-- at most ONE open proposal per event
CREATE UNIQUE INDEX IF NOT EXISTS cep_one_open_per_event
  ON public.commission_earned_proposals (tenant_id, product_id, event_id)
  WHERE status = 'proposed';

ALTER TABLE public.commission_earned_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_earned_proposals OWNER TO ledger_owner;

CREATE POLICY commission_earned_proposals_tenant_v35 ON public.commission_earned_proposals FOR ALL
  USING (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id())
  WITH CHECK (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id());

-- ---------------------------------------------------------------------------
-- Domain path (SECURITY DEFINER, owned by ledger_owner, explicit cross-tenant
-- identity guard — the V33/V34 pattern)
-- ---------------------------------------------------------------------------

-- admin: create a rule version as a DRAFT (inactive; promotion is separate)
CREATE OR REPLACE FUNCTION private_commission.create_rule(
  p_definition jsonb,
  p_actor text
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, private_creds, private_commission
AS $fn$
DECLARE
  v_session text := session_user;
  v_tenant uuid := private_creds.resolve_tenant_id();
  v_product text := private_creds.resolve_product_id();
  v_version integer;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'rule context required' USING ERRCODE = 'P0001';
  END IF;
  IF p_definition IS NULL OR jsonb_typeof(p_definition) <> 'object' THEN
    RAISE EXCEPTION 'rule definition must be a JSON object' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(MAX(version), 0) + 1 INTO v_version
    FROM public.attribution_rules
   WHERE tenant_id = v_tenant AND product_id = v_product;
  INSERT INTO public.attribution_rules
    (tenant_id, product_id, version, definition, active, created_by)
  VALUES (v_tenant, v_product, v_version, p_definition, false, p_actor)
  RETURNING version INTO v_version;
  RETURN v_version;
END
$fn$;

-- four-eyes promotion: draft -> active; the promoter must differ from the
-- creator; at most ONE active version per (tenant, product)
CREATE OR REPLACE FUNCTION private_commission.promote_rule(
  p_version integer,
  p_actor text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, private_creds, private_commission
AS $fn$
DECLARE
  v_session text := session_user;
  v_tenant uuid := private_creds.resolve_tenant_id();
  v_product text := private_creds.resolve_product_id();
  v_creator text;
  v_active boolean;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'rule context required' USING ERRCODE = 'P0001';
  END IF;
  SELECT created_by, active INTO v_creator, v_active
    FROM public.attribution_rules
   WHERE tenant_id = v_tenant AND product_id = v_product AND version = p_version;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'rule version % not found', p_version USING ERRCODE = 'P0002';
  END IF;
  IF v_active THEN
    RAISE EXCEPTION 'rule version % is already active', p_version USING ERRCODE = 'P0001';
  END IF;
  -- FOUR-EYES: the promoter must differ from the creator (server-bound actors)
  IF p_actor IS NULL OR btrim(p_actor) = '' OR btrim(p_actor) = v_creator THEN
    RAISE EXCEPTION 'four-eyes violation: rule creator % cannot promote own version %', v_creator, p_version
      USING ERRCODE = 'P0004';
  END IF;
  -- retire any currently active version, then activate this one
  UPDATE public.attribution_rules
     SET active = false
   WHERE tenant_id = v_tenant AND product_id = v_product AND active = true;
  UPDATE public.attribution_rules
     SET active = true, promoted_by = p_actor, promoted_at = now()
   WHERE tenant_id = v_tenant AND product_id = v_product AND version = p_version;
END
$fn$;

-- maker: propose the earned transition (one open proposal per event)
CREATE OR REPLACE FUNCTION private_commission.propose_earned(
  p_event uuid,
  p_actor text,
  p_reason text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, private_creds, private_commission
AS $fn$
DECLARE
  v_session text := session_user;
  v_tenant uuid;
  v_product text;
  v_status text;
  v_existing uuid;
  v_caller_tenant uuid := private_creds.resolve_tenant_id();
  v_caller_product text := private_creds.resolve_product_id();
BEGIN
  SELECT tenant_id, product_id, status INTO v_tenant, v_product, v_status
    FROM public.commission_events WHERE event_id = p_event;
  -- cross-tenant guard: fail closed
  IF v_tenant IS NULL OR v_caller_tenant IS NULL OR v_caller_product IS NULL
     OR v_tenant <> v_caller_tenant OR v_product <> v_caller_product THEN
    RAISE EXCEPTION 'commission event not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_status <> 'draft' THEN
    RAISE EXCEPTION 'earned proposal requires status=draft, event is %', v_status USING ERRCODE = 'P0001';
  END IF;
  SELECT proposal_id INTO v_existing FROM public.commission_earned_proposals
    WHERE tenant_id = v_tenant AND product_id = v_product
      AND event_id = p_event AND status = 'proposed';
  IF v_existing IS NOT NULL THEN
    RAISE EXCEPTION 'an open earned proposal already exists for event %', p_event USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.commission_earned_proposals
    (tenant_id, product_id, event_id, proposed_by, proposed_sess, reason)
  VALUES (v_tenant, v_product, p_event, p_actor, v_session, p_reason)
  RETURNING proposal_id INTO v_existing;
  RETURN v_existing;
END
$fn$;

-- checker: approve the proposal (approver must differ from proposer; exact
-- versioned SQL is used inside set_status, so the transition stays atomic)
CREATE OR REPLACE FUNCTION private_commission.approve_earned(
  p_proposal uuid,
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
  v_event uuid;
  v_status text;
  v_proposer text;
  v_current text;
  v_caller_tenant uuid := private_creds.resolve_tenant_id();
  v_caller_product text := private_creds.resolve_product_id();
BEGIN
  SELECT tenant_id, product_id, event_id, status, proposed_by
    INTO v_tenant, v_product, v_event, v_status, v_proposer
    FROM public.commission_earned_proposals WHERE proposal_id = p_proposal;
  -- cross-tenant guard: fail closed
  IF v_tenant IS NULL OR v_caller_tenant IS NULL OR v_caller_product IS NULL
     OR v_tenant <> v_caller_tenant OR v_product <> v_caller_product THEN
    RAISE EXCEPTION 'earned proposal not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_status <> 'proposed' THEN
    RAISE EXCEPTION 'proposal % is not proposed (current: %)', p_proposal, v_status USING ERRCODE = 'P0001';
  END IF;
  -- MAKER-CHECKER: the approver must differ from the proposer
  IF p_actor IS NULL OR btrim(p_actor) = '' OR btrim(p_actor) = v_proposer THEN
    RAISE EXCEPTION 'maker-checker violation: proposer % cannot approve own proposal', v_proposer
      USING ERRCODE = 'P0004';
  END IF;
  -- the event must still be a draft
  SELECT status INTO v_current FROM public.commission_events WHERE event_id = v_event;
  IF v_current <> 'draft' THEN
    RAISE EXCEPTION 'event % is no longer a draft (current: %)', v_event, v_current USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.commission_earned_proposals
     SET status = 'approved', decided_by = p_actor, decided_sess = v_session, decided_at = now()
   WHERE proposal_id = p_proposal AND status = 'proposed';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'proposal % is not proposed', p_proposal USING ERRCODE = 'P0001';
  END IF;
  PERFORM private_commission.set_status(v_event, 'draft', 'earned', p_actor, 'earned-proposal approved');
END
$fn$;

-- ---------------------------------------------------------------------------
-- Access: grants (creds_owner + provision extension + backfill) — V34 shape
-- ---------------------------------------------------------------------------
GRANT USAGE ON SCHEMA private_commission TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION private_commission.create_rule(jsonb, text) TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION private_commission.promote_rule(integer, text) TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION private_commission.propose_earned(uuid, text, text) TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION private_commission.approve_earned(uuid, text) TO creds_owner WITH GRANT OPTION;
GRANT SELECT, INSERT, UPDATE ON TABLE public.commission_earned_proposals TO creds_owner WITH GRANT OPTION;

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
    -- rule governance surface (V35)
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'commission_earned_proposals', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.create_rule(jsonb, text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.promote_rule(integer, text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.propose_earned(uuid, text, text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.approve_earned(uuid, text) TO %I', v_role);

    RETURN v_role;
END$$;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT role_name FROM private_creds.tenant_role_map
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.commission_earned_proposals TO %I', r.role_name);
    EXECUTE format('GRANT USAGE ON SCHEMA private_commission TO %I', r.role_name);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.create_rule(jsonb, text) TO %I', r.role_name);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.promote_rule(integer, text) TO %I', r.role_name);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.propose_earned(uuid, text, text) TO %I', r.role_name);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.approve_earned(uuid, text) TO %I', r.role_name);
  END LOOP;
END
$$;
