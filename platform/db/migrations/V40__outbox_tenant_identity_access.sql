-- V40 — Outbox relay access for tenant identity (LOT-ENG-OB-001, LDR-135)
--
-- Problem chain (all found by the G18 e2e, all P1):
--   a) claim/ack/nack EXECUTE is granted ONLY to lottorito_app/outbox_executor
--      (V3/V16); tenant SCRAM roles hit "permission denied for function".
--   b) outbox_delivery_state has NO tenant-login policy — ledger_outbox has
--      one (V4) but delivery_state only has role-specific executor policies;
--      a tenant role on a FORCE RLS table with no matching policy sees nothing.
--   c) provision must preserve the LATEST body (V37 — rail intake grants),
--      not V30 — an earlier draft regressed payout_rail_events grants.
--
-- Design (no widening to PUBLIC beyond the V4 _tenant_login pattern):
--   1. claim/ack/nack re-defined with session_user-verified identity
--      (resolve_* SECURITY DEFINER; NULL = management scope -> GUC path).
--   2. _tenant_login policies on outbox_delivery_state (SELECT+UPDATE) —
--      resolve-based, spoof-proof (reads only the role map, never the GUC).
--   3. EXECUTE + table grants retroactive (tenant_role_map loop) and in
--      provision_tenant_role (exact V37 body, grants appended).
-- Rollback: restore V3 function bodies + REVOKE new grants. Idempotent.

GRANT USAGE ON SCHEMA private_creds TO creds_owner WITH GRANT OPTION;
GRANT SELECT, UPDATE ON TABLE public.outbox_delivery_state TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION public.claim_outbox_events(integer,integer,text) TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION public.ack_outbox_event(uuid,uuid) TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION public.nack_outbox_event(uuid,uuid,text,integer) TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION public.consume_outbox_event(text,uuid) TO creds_owner WITH GRANT OPTION;

-- provision_tenant_role — exact V37 body + outbox grants for future roles (V40)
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
    -- payout bridge surface (V36)
    EXECUTE format('GRANT SELECT, INSERT ON TABLE %I TO %I', 'commission_payout_links', v_role);
    -- rail event intake surface (V37)
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'payout_rail_events', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.claim_outbox_events(integer,integer,text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.ack_outbox_event(uuid,uuid) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.nack_outbox_event(uuid,uuid,text,integer) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.consume_outbox_event(text,uuid) TO %I', v_role);
    EXECUTE format('GRANT SELECT, UPDATE ON TABLE public.outbox_delivery_state TO %I', v_role);

    RETURN v_role;
END$$;

CREATE OR REPLACE FUNCTION public.claim_outbox_events(p_batch_size integer,p_lease_seconds integer,p_worker_id text)
RETURNS TABLE(event_id uuid,aggregate_id uuid,event_type text,payload jsonb,attempt integer,lease_token uuid,lease_until timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private_creds,pg_temp
AS $fn$
DECLARE v_tenant uuid; v_product text;
BEGIN
 -- session_user-verified identity first (resolve_* is SECURITY DEFINER;
 -- NULL = management scope -> GUC path unchanged)
 v_tenant:=private_creds.resolve_tenant_id();
 IF v_tenant IS NOT NULL THEN
  v_product:=private_creds.resolve_product_id();
 ELSE
  v_tenant:=(current_setting('app.tenant_id', true))::uuid;
  v_product:=current_setting('app.product_id', true);
 END IF;
 IF v_tenant IS NULL OR v_product IS NULL THEN RAISE EXCEPTION 'database identity is not mapped to a tenant' USING ERRCODE='42501'; END IF;
 IF p_batch_size IS NULL OR p_batch_size<1 OR p_batch_size>100 OR p_lease_seconds IS NULL OR p_lease_seconds<1 OR p_lease_seconds>300 OR p_worker_id IS NULL OR p_worker_id !~ '^[A-Za-z0-9._:-]{1,80}$' THEN
  RAISE EXCEPTION 'invalid outbox claim parameters' USING ERRCODE='22023';
 END IF;
 UPDATE public.outbox_delivery_state d SET status='dead',lease_owner=NULL,lease_token=NULL,lease_until=NULL,last_error='lease expired after maximum attempts'
 WHERE d.tenant_id=v_tenant AND d.product_id=v_product AND d.status='leased' AND d.lease_until<=clock_timestamp() AND d.attempts>=d.max_attempts;
 RETURN QUERY
 WITH candidates AS (
  SELECT d.tenant_id,d.event_id FROM public.outbox_delivery_state d
  WHERE d.tenant_id=v_tenant AND d.product_id=v_product AND d.attempts<d.max_attempts
   AND ((d.status='pending' AND d.available_at<=clock_timestamp()) OR (d.status='leased' AND d.lease_until<=clock_timestamp()))
  ORDER BY d.available_at,d.event_id FOR UPDATE SKIP LOCKED LIMIT p_batch_size
 ), claimed AS (
  UPDATE public.outbox_delivery_state d
  SET status='leased',attempts=d.attempts+1,lease_owner=p_worker_id,lease_token=gen_random_uuid(),
      lease_until=clock_timestamp()+make_interval(secs=>p_lease_seconds),published_at=NULL
  FROM candidates c WHERE d.tenant_id=c.tenant_id AND d.event_id=c.event_id
  RETURNING d.tenant_id,d.event_id,d.attempts,d.lease_token,d.lease_until
 )
 SELECT e.event_id,(e.payload->>'journal_id')::uuid AS aggregate_id,e.event_type,e.payload,c.attempts,c.lease_token,c.lease_until
 FROM claimed c JOIN public.ledger_outbox e ON e.tenant_id=c.tenant_id AND e.product_id=v_product AND e.event_id=c.event_id
 ORDER BY e.created_at,e.event_id;
END
$fn$;

CREATE OR REPLACE FUNCTION public.ack_outbox_event(p_event_id uuid,p_lease_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private_creds,pg_temp
AS $fn$
DECLARE v_tenant uuid; v_product text; v_count integer;
BEGIN
 -- session_user-verified identity first (resolve_* is SECURITY DEFINER;
 -- NULL = management scope -> GUC path unchanged)
 v_tenant:=private_creds.resolve_tenant_id();
 IF v_tenant IS NOT NULL THEN
  v_product:=private_creds.resolve_product_id();
 ELSE
  v_tenant:=(current_setting('app.tenant_id', true))::uuid;
  v_product:=current_setting('app.product_id', true);
 END IF;
 IF v_tenant IS NULL OR p_event_id IS NULL OR p_lease_token IS NULL THEN RAISE EXCEPTION 'invalid acknowledgement' USING ERRCODE='22023'; END IF;
 UPDATE public.outbox_delivery_state SET status='published',published_at=clock_timestamp(),lease_owner=NULL,lease_token=NULL,lease_until=NULL,last_error=NULL
 WHERE tenant_id=v_tenant AND product_id=v_product AND event_id=p_event_id AND status='leased' AND lease_token=p_lease_token AND lease_until>clock_timestamp();
 GET DIAGNOSTICS v_count=ROW_COUNT;
 RETURN v_count=1;
END
$fn$;

CREATE OR REPLACE FUNCTION public.nack_outbox_event(p_event_id uuid,p_lease_token uuid,p_error text,p_retry_seconds integer)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private_creds,pg_temp
AS $fn$
DECLARE v_tenant uuid; v_product text; v_status text; v_attempts integer; v_max integer;
BEGIN
 -- session_user-verified identity first (resolve_* is SECURITY DEFINER;
 -- NULL = management scope -> GUC path unchanged)
 v_tenant:=private_creds.resolve_tenant_id();
 IF v_tenant IS NOT NULL THEN
  v_product:=private_creds.resolve_product_id();
 ELSE
  v_tenant:=(current_setting('app.tenant_id', true))::uuid;
  v_product:=current_setting('app.product_id', true);
 END IF;
 IF v_tenant IS NULL OR p_event_id IS NULL OR p_lease_token IS NULL OR p_retry_seconds IS NULL OR p_retry_seconds<0 OR p_retry_seconds>86400 THEN RAISE EXCEPTION 'invalid negative acknowledgement' USING ERRCODE='22023'; END IF;
 SELECT attempts,max_attempts INTO v_attempts,v_max FROM public.outbox_delivery_state
 WHERE tenant_id=v_tenant AND product_id=v_product AND event_id=p_event_id AND status='leased' AND lease_token=p_lease_token AND lease_until>clock_timestamp()
 FOR UPDATE;
 IF NOT FOUND THEN RETURN 'stale'; END IF;
 v_status:=CASE WHEN v_attempts>=v_max THEN 'dead' ELSE 'pending' END;
 UPDATE public.outbox_delivery_state SET status=v_status,available_at=clock_timestamp()+make_interval(secs=>p_retry_seconds),
  lease_owner=NULL,lease_token=NULL,lease_until=NULL,last_error=left(COALESCE(p_error,'delivery failed'),1000)
 WHERE tenant_id=v_tenant AND product_id=v_product AND event_id=p_event_id;
 RETURN v_status;
END
$fn$;

-- ---------- tenant-login RLS policies on outbox_delivery_state ----------
-- Mirrors the V4 ledger_outbox_tenant_login pattern exactly.
DROP POLICY IF EXISTS outbox_delivery_tenant_login ON public.outbox_delivery_state;
CREATE POLICY outbox_delivery_tenant_login
  ON public.outbox_delivery_state FOR SELECT TO PUBLIC
  USING (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id());
DROP POLICY IF EXISTS outbox_delivery_tenant_login_upd ON public.outbox_delivery_state;
CREATE POLICY outbox_delivery_tenant_login_upd
  ON public.outbox_delivery_state FOR UPDATE TO PUBLIC
  USING (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id())
  WITH CHECK (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id());

-- ---------- retroactive grants: existing tenant roles ----------
DO $$
DECLARE v_role text;
BEGIN
  FOR v_role IN SELECT DISTINCT role_name FROM private_creds.tenant_role_map
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
      EXECUTE format('GRANT USAGE ON SCHEMA private_creds TO %I', v_role);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.claim_outbox_events(integer,integer,text) TO %I', v_role);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.ack_outbox_event(uuid,uuid) TO %I', v_role);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.nack_outbox_event(uuid,uuid,text,integer) TO %I', v_role);
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.consume_outbox_event(text,uuid) TO %I', v_role);
      EXECUTE format('GRANT SELECT, UPDATE ON TABLE public.outbox_delivery_state TO %I', v_role);
    END IF;
  END LOOP;
END
$$;
