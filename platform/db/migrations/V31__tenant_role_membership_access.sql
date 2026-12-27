-- V31 — Authenticated-path access to the membership tables (companion of the
-- membership-routes migration onto request.tenantDb).
--
-- Same pattern as V30: the membership HTTP surface (membershipRoutes) is
-- migrating onto the authenticated tenant path (request.tenantDb ->
-- TenantCredentialPool -> per-tenant SCRAM role lot_<tenant>_<product>).
-- The V18/V23 executor policies are role-specific (TO ledger_executor), so a
-- per-tenant role matches no policy and FORCE RLS denies access
-- (fail-closed). V31 adds per-tenant policies on the membership tables and
-- extends provision_tenant_role with the membership grants (EXECUTE on the
-- SECURITY DEFINER domain functions + USAGE on schema private for member_ctx).
--
-- Security posture: unchanged from V30 — isolation stays with RLS keyed on
-- the session identity; the membership domain functions verify the actor via
-- private.member_ctx() (session-derived), the V18/V23 guards (self-grant,
-- maker violation, lockout) remain the real security boundary. Nothing to
-- PUBLIC; no existing grant or policy weakened. Idempotent.

-- ---------------------------------------------------------------------------
-- 1. Per-tenant RLS policies on the membership tables (any-role form)
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('tenant_member_changes',   'SELECT'),
      ('membership_change_audit', 'SELECT')
    ) AS t(tbl, act)
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',
                   r.tbl || '_tenant_v31', r.tbl);
    IF r.act = 'ALL' THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL
           USING (tenant_id = (current_setting(''app.tenant_id'', true))::uuid
              AND product_id = current_setting(''app.product_id'', true))
           WITH CHECK (tenant_id = (current_setting(''app.tenant_id'', true))::uuid
              AND product_id = current_setting(''app.product_id'', true))',
        r.tbl || '_tenant_v31', r.tbl);
    ELSE
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT
           USING (tenant_id = (current_setting(''app.tenant_id'', true))::uuid
              AND product_id = current_setting(''app.product_id'', true))',
        r.tbl || '_tenant_v31', r.tbl);
    END IF;
  END LOOP;
END
$$;

-- ---------------------------------------------------------------------------
-- 2. provision_tenant_role — exact V4 body + payout grants for FUTURE roles

-- ---------------------------------------------------------------------------
-- 2. creds_owner needs the membership privileges WITH GRANT OPTION so
--    provisioning can re-grant them (same fix shape as V30)
-- ---------------------------------------------------------------------------

GRANT USAGE ON SCHEMA private TO creds_owner WITH GRANT OPTION;
GRANT SELECT ON TABLE public.tenant_member_changes  TO creds_owner WITH GRANT OPTION;
GRANT SELECT ON TABLE public.membership_change_audit TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION private.propose_member_change(text, text, text, text) TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION private.approve_member_change(uuid, text, integer) TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION private.apply_member_change(uuid, text) TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION private.reject_member_change(uuid, text, text) TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION private.cancel_member_change(uuid, text, text) TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION private.list_member_changes(text) TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION private.member_ctx() TO creds_owner WITH GRANT OPTION;

-- ---------------------------------------------------------------------------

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
        -- NOLOGIN: credential issuance (password) is a production secret-manager
        -- concern and is explicitly out of scope for this slice (LOT-OPS-006).
        EXECUTE format(
            'CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS',
            v_role);
    END IF;

    -- privileges through the role itself; never identity-sharing memberships
    EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'ledger_accounts',      v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'financial_effects',   v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'posting_requests',    v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'ledger_journals',     v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'ledger_lines',        v_role);
    -- outbox is evidence: read-only for tenant roles (rows are born via
    -- post_journal SECURITY DEFINER, never hand-inserted)
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'ledger_outbox', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.post_journal(text, uuid, uuid, jsonb) TO %I', v_role);
    -- V30: payout surface — same privilege shape V6 gives ledger_executor;
    -- tenant isolation stays with RLS (payout_*_tenant_v30 policies above)
    -- and the V6 immutable-state triggers still reject direct state writes.
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'payout_destinations',  v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'payout_instructions',  v_role);
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'payout_destination_transitions', v_role);
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'payout_instruction_transitions', v_role);
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'payout_approvals', v_role);
    -- state transitions go through the SECURITY DEFINER domain functions
    -- (owner ledger_owner) — the tenant role may EXECUTE them, never own them
    EXECUTE format('GRANT USAGE ON SCHEMA private TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.apply_destination_transition(uuid, text, text, jsonb) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.apply_payout_transition(uuid, text, text, jsonb) TO %I', v_role);

    -- V31: membership surface — EXECUTE on the SECURITY DEFINER domain
    -- functions (owner ledger_owner); the V18/V23 guards (self-grant, maker
    -- violation, lockout) remain the security boundary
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

    RETURN v_role;
END$$;

ALTER FUNCTION private_creds.provision_tenant_role(uuid, text) OWNER TO creds_owner;
REVOKE ALL ON FUNCTION private_creds.provision_tenant_role(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private_creds.provision_tenant_role(uuid, text) TO lottorito_app;

-- ---------------------------------------------------------------------------
-- 3. Backfill EXISTING roles from tenant_role_map with the same grants
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  v_role text;
BEGIN
  FOR v_role IN SELECT DISTINCT role_name FROM private_creds.tenant_role_map
  LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.payout_destinations TO %I', v_role);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.payout_instructions TO %I', v_role);
      EXECUTE format('GRANT SELECT ON TABLE public.payout_destination_transitions TO %I', v_role);
      EXECUTE format('GRANT SELECT ON TABLE public.payout_instruction_transitions TO %I', v_role);
      EXECUTE format('GRANT SELECT ON TABLE public.payout_approvals TO %I', v_role);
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
    END IF;
  END LOOP;
END
$$;
