-- V30 — Authenticated-path access to the payout tables (companion of the
-- payout-routes migration onto request.tenantDb).
--
-- Background: payoutRoutes is migrating onto the authenticated tenant path
-- (request.tenantDb -> TenantCredentialPool -> per-tenant SCRAM role
-- lot_<tenant>_<product>). That role holds privileges ONLY on the ledger
-- tables (V4 provision_tenant_role); the payout tables are reachable only via
-- the fixed ledger_executor role of the shared pool.
--
-- Why new policies are REQUIRED, not optional: the V6 executor policies are
-- role-specific (TO ledger_executor). A per-tenant role matches no policy;
-- on a FORCE RLS table with no matching policy, access is DENIED
-- (fail-closed). So tenant roles need (a) their own tenant-scoped policies
-- (same predicate shape as the V6 executor policies, applying to ANY role via
-- the session identity) and (b) the payout grants.
--
-- Security posture: RLS keeps every row tenant-scoped via
-- resolve_tenant_id()/resolve_product_id() from the SESSION identity
-- (session_user-verified) — never a client-supplied GUC. Nothing is granted
-- to PUBLIC; no existing grant or policy is removed or weakened; the
-- V6 immutable-state triggers still guard direct writes. Idempotent.

-- creds_owner owns the SECURITY DEFINER provisioning/issuance functions and
-- re-grants privileges THROUGH them; it must hold the payout privileges with
-- GRANT OPTION first (V4 granted it only the ledger surface). The migration
-- itself runs as the migration admin, so these are safe to issue here.
GRANT USAGE ON SCHEMA private TO creds_owner WITH GRANT OPTION;
GRANT SELECT, INSERT, UPDATE ON TABLE public.payout_destinations  TO creds_owner WITH GRANT OPTION;
GRANT SELECT, INSERT, UPDATE ON TABLE public.payout_instructions  TO creds_owner WITH GRANT OPTION;
GRANT SELECT ON TABLE public.payout_destination_transitions TO creds_owner WITH GRANT OPTION;
GRANT SELECT ON TABLE public.payout_instruction_transitions TO creds_owner WITH GRANT OPTION;
GRANT SELECT ON TABLE public.payout_approvals TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION private.apply_destination_transition(uuid, text, text, jsonb) TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION private.apply_payout_transition(uuid, text, text, jsonb) TO creds_owner WITH GRANT OPTION;

-- ---------------------------------------------------------------------------
-- 1. Per-tenant RLS policies on the payout tables (any-role form)
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('payout_destinations',            'ALL'),
      ('payout_destination_transitions', 'SELECT'),
      ('payout_instructions',            'ALL'),
      ('payout_instruction_transitions', 'SELECT'),
      ('payout_approvals',               'SELECT')
    ) AS t(tbl, act)
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',
                   r.tbl || '_tenant_v30', r.tbl);
    IF r.act = 'ALL' THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL
           USING (tenant_id = (current_setting(''app.tenant_id'', true))::uuid
              AND product_id = current_setting(''app.product_id'', true))
           WITH CHECK (tenant_id = (current_setting(''app.tenant_id'', true))::uuid
              AND product_id = current_setting(''app.product_id'', true))',
        r.tbl || '_tenant_v30', r.tbl);
    ELSE
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT
           USING (tenant_id = (current_setting(''app.tenant_id'', true))::uuid
              AND product_id = current_setting(''app.product_id'', true))',
        r.tbl || '_tenant_v30', r.tbl);
    END IF;
  END LOOP;
END
$$;

-- ---------------------------------------------------------------------------
-- 2. provision_tenant_role — exact V4 body + payout grants for FUTURE roles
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
    END IF;
  END LOOP;
END
$$;
