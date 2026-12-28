-- V41 — Per-tenant webhook endpoint registry (LDR-139).
--
-- Deep-research basis (Dec 2026 sweep):
--  * Svix multi-tenant webhook guide 2026-12: "the tenant, not the
--    endpoint, is the unit of isolation: every event, subscription,
--    signing secret, retry schedule and delivery log belongs to exactly
--    one tenant and must never be visible to another" — tenant-scoped
--    data model with RLS, per-endpoint secret, rotation overlap window,
--    SSRF at registration AND connect time (DNS can change afterwards).
--  * GetHook multi-tenant architecture 2025-12: per-customer signing
--    secrets are critical — sharing one secret means any customer can
--    forge deliveries to any other; show-once secret (plaintext returned
--    ONCE at creation/rotation), rotation with an overlap window.
--  * Webhook-architecture.com: subscription as a first-class resource —
--    status the dispatcher trusts, normalized URL, enforced at the
--    storage layer: "Postgres row-level security with a
--    current_setting('app.tenant_id') policy makes a forgotten WHERE
--    clause a failed query instead of a cross-tenant data leak."
--
-- Design:
--  * table public.webhook_endpoints, PK (tenant_id, product_id, endpoint_id)
--  * RLS keyed on session identity (resolve_tenant_id/resolve_product_id),
--    FORCE ROW LEVEL SECURITY (tenant roles can never bypass via owner)
--  * ONE active secret per endpoint row: secrets are stored SEALED
--    (encrypted at rest with AES-256-GCM under a platform key managed in
--    deployment; the repository layer owns sealing/unsealing).
--  * rotation: add_secret creates a NEW endpoint row version in state
--    'active' and flips the old row to state 'rotating' with
--    overlap_until = now() + overlap seconds; the repository reads BOTH
--    secrets during the overlap and only the new one after it.
--  * management scope (lottorito_app) sees all rows via a management
--    policy; tenant roles see only their own via session-identity RLS.
--  * deleted = soft state so delivery history stays auditable.

CREATE TABLE IF NOT EXISTS public.webhook_endpoints (
  tenant_id     uuid        NOT NULL,
  product_id    text        NOT NULL,
  endpoint_id   uuid        NOT NULL DEFAULT gen_random_uuid(),
  url           text        NOT NULL,
  url_raw       text        NOT NULL,               -- exactly what the tenant submitted (audit)
  event_types   text[]      NOT NULL DEFAULT '{*}', -- '*' = all outbox event types
  secret_sealed bytea       NOT NULL,               -- AES-256-GCM sealed whsec_ secret
  state         text        NOT NULL DEFAULT 'active', -- active|rotating|suspended|revoked
  overlap_until timestamptz,                        -- while now() < overlap_until the PREVIOUS row's secret still signs
  replaced_by   uuid,                               -- endpoint_id of the rotation successor
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, product_id, endpoint_id),
  CONSTRAINT we_state CHECK (state IN ('active','rotating','suspended','revoked')),
  -- https-only, EXCEPT private/loopback hosts (the test-bypass shape of
  -- the publisher contract: no TLS on 127.0.0.1 contract-test servers)
  CONSTRAINT we_url_https CHECK (
    url ~ '^https://[^/]+'
    OR url ~ '^http://(localhost|127\.0\.0\.1|\[::1\])(:|/)'
  ),
  CONSTRAINT we_overlap_req CHECK ((state = 'rotating') = (overlap_until IS NOT NULL)),
  CONSTRAINT we_replaced_req CHECK ((replaced_by IS NOT NULL) = (state = 'rotating'))
);

CREATE INDEX IF NOT EXISTS we_active_idx
  ON public.webhook_endpoints (tenant_id, product_id, state)
  WHERE state IN ('active','rotating');

-- RLS: session-identity keyed (V32/V36/V37 shape), FORCEd so tenant
-- roles (NOBYPASSRLS) can never bypass even as table owners.
ALTER TABLE public.webhook_endpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_endpoints FORCE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_endpoints OWNER TO ledger_owner;

CREATE POLICY webhook_endpoints_tenant_v41 ON public.webhook_endpoints FOR ALL
  USING (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id())
  WITH CHECK (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id());

CREATE POLICY webhook_endpoints_mgmt_v41 ON public.webhook_endpoints FOR SELECT
  TO lottorito_app
  USING (true);

-- Access + provisioning extension (V34/V35/V36/V37/V40 shape)
GRANT SELECT, INSERT, UPDATE ON TABLE public.webhook_endpoints TO creds_owner WITH GRANT OPTION;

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

    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'webhook_endpoints', v_role);

    RETURN v_role;
END$$;

-- ---------- retroactive grants: existing tenant roles ----------
DO $$
DECLARE v_role text;
BEGIN
  FOR v_role IN SELECT DISTINCT role_name FROM private_creds.tenant_role_map
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'webhook_endpoints', v_role);
    END IF;
  END LOOP;
END
$$;
