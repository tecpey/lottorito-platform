-- V19 — enforce an identity ceiling over the legacy GUC executor path.
--
-- Security proof: docs/{en,fa}/security/pg18-v2-v4-real-postgres-findings-2026-12-24.md
--
-- V2's executor policies and V4's tenant-login policies are both permissive.
-- PostgreSQL OR-combines permissive policies. A Tenant LOGIN calling the
-- SECURITY DEFINER post_journal therefore executes as ledger_executor; a
-- forged GUC could satisfy the executor policy for another tenant.
--
-- V19 adds a restrictive policy to every ledger relation. The policy admits
-- either:
--   (a) a trusted backend session whose authenticated session_user is a
--       member of lottorito_app, scoped by transaction-local tenant/product
--       GUCs; or
--   (b) a tenant LOGIN whose session_user is mapped by tenant_role_map,
--       scoped by that authenticated identity (not caller-controlled GUCs).
--
-- Tenant roles retain SELECT and EXECUTE on the validated posting function,
-- but lose direct INSERT/UPDATE/DELETE on ledger relations. The trusted
-- backend path remains available, subject to explicit DB-login membership.
--
-- This is additive. It does not alter V1-V18 historical migrations.
-- A deployment must verify the actual application LOGIN is a member of
-- lottorito_app before cutover; do not infer this from SET ROLE/current_user.

BEGIN;

-- ---------- Restrictive identity ceiling ----------
CREATE OR REPLACE FUNCTION private_creds.ledger_context_ceiling(
    p_tenant_id uuid,
    p_product_id text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, private_creds, pg_temp
AS $$
    SELECT CASE
      WHEN pg_catalog.pg_has_role(session_user, 'lottorito_app', 'MEMBER') THEN
        p_tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND p_product_id = current_setting('app.product_id', true)
      ELSE
        p_tenant_id = private_creds.resolve_tenant_id()
        AND p_product_id = private_creds.resolve_product_id()
    END
$$;

ALTER FUNCTION private_creds.ledger_context_ceiling(uuid, text) OWNER TO creds_owner;
REVOKE ALL ON FUNCTION private_creds.ledger_context_ceiling(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private_creds.ledger_context_ceiling(uuid, text)
  TO ledger_executor, outbox_executor, ledger_owner;

-- pg_temp is explicitly last for the SECURITY DEFINER identity resolvers.
CREATE OR REPLACE FUNCTION private_creds.resolve_tenant_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, private_creds, pg_temp
AS $$
    SELECT tenant_id
      FROM private_creds.tenant_role_map
     WHERE role_name = session_user
     LIMIT 1
$$;

CREATE OR REPLACE FUNCTION private_creds.resolve_product_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, private_creds, pg_temp
AS $$
    SELECT product_id
      FROM private_creds.tenant_role_map
     WHERE role_name = session_user
     LIMIT 1
$$;

ALTER FUNCTION private_creds.resolve_tenant_id() OWNER TO creds_owner;
ALTER FUNCTION private_creds.resolve_product_id() OWNER TO creds_owner;
REVOKE ALL ON FUNCTION private_creds.resolve_tenant_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION private_creds.resolve_product_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private_creds.resolve_tenant_id() TO PUBLIC;
GRANT EXECUTE ON FUNCTION private_creds.resolve_product_id() TO PUBLIC;

DROP POLICY IF EXISTS ledger_accounts_identity_ceiling ON public.ledger_accounts;
CREATE POLICY ledger_accounts_identity_ceiling
  ON public.ledger_accounts AS RESTRICTIVE FOR ALL TO PUBLIC
  USING (private_creds.ledger_context_ceiling(tenant_id, product_id))
  WITH CHECK (private_creds.ledger_context_ceiling(tenant_id, product_id));

DROP POLICY IF EXISTS financial_effects_identity_ceiling ON public.financial_effects;
CREATE POLICY financial_effects_identity_ceiling
  ON public.financial_effects AS RESTRICTIVE FOR ALL TO PUBLIC
  USING (private_creds.ledger_context_ceiling(tenant_id, product_id))
  WITH CHECK (private_creds.ledger_context_ceiling(tenant_id, product_id));

DROP POLICY IF EXISTS posting_requests_identity_ceiling ON public.posting_requests;
CREATE POLICY posting_requests_identity_ceiling
  ON public.posting_requests AS RESTRICTIVE FOR ALL TO PUBLIC
  USING (private_creds.ledger_context_ceiling(tenant_id, product_id))
  WITH CHECK (private_creds.ledger_context_ceiling(tenant_id, product_id));

DROP POLICY IF EXISTS ledger_journals_identity_ceiling ON public.ledger_journals;
CREATE POLICY ledger_journals_identity_ceiling
  ON public.ledger_journals AS RESTRICTIVE FOR ALL TO PUBLIC
  USING (private_creds.ledger_context_ceiling(tenant_id, product_id))
  WITH CHECK (private_creds.ledger_context_ceiling(tenant_id, product_id));

DROP POLICY IF EXISTS ledger_lines_identity_ceiling ON public.ledger_lines;
CREATE POLICY ledger_lines_identity_ceiling
  ON public.ledger_lines AS RESTRICTIVE FOR ALL TO PUBLIC
  USING (private_creds.ledger_context_ceiling(tenant_id, product_id))
  WITH CHECK (private_creds.ledger_context_ceiling(tenant_id, product_id));

DROP POLICY IF EXISTS ledger_outbox_identity_ceiling ON public.ledger_outbox;
CREATE POLICY ledger_outbox_identity_ceiling
  ON public.ledger_outbox AS RESTRICTIVE FOR ALL TO PUBLIC
  USING (private_creds.ledger_context_ceiling(tenant_id, product_id))
  WITH CHECK (private_creds.ledger_context_ceiling(tenant_id, product_id));

-- No PUBLIC write path should exist on the ledger relations.
REVOKE INSERT, UPDATE, DELETE ON TABLE
  public.ledger_accounts, public.financial_effects, public.posting_requests,
  public.ledger_journals, public.ledger_lines, public.ledger_outbox
  FROM PUBLIC;

-- Remove existing V4 over-grants from every provisioned tenant role.
DO $$
DECLARE
    v_role text;
    v_table text;
BEGIN
    FOR v_role IN
      SELECT role_name FROM private_creds.tenant_role_map ORDER BY role_name
    LOOP
      IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = v_role) THEN
        -- Revoke as the original grantor. PostgreSQL requires GRANTED BY
        -- to name the current role, so switch to creds_owner for this statement.
        EXECUTE 'SET LOCAL ROLE creds_owner';
        EXECUTE format(
          'REVOKE INSERT, UPDATE, DELETE ON TABLE
             public.ledger_accounts, public.financial_effects, public.posting_requests,
             public.ledger_journals, public.ledger_lines, public.ledger_outbox FROM %I',
          v_role
        );
        EXECUTE 'RESET ROLE';
        EXECUTE format(
          'GRANT SELECT ON TABLE
             public.ledger_accounts, public.financial_effects, public.posting_requests,
             public.ledger_journals, public.ledger_lines, public.ledger_outbox TO %I',
          v_role
        );
        EXECUTE format(
          'GRANT EXECUTE ON FUNCTION private_creds.ledger_context_ceiling(uuid, text) TO %I',
          v_role
        );

        -- A tenant identity must never inherit trusted executor capabilities.
        EXECUTE format('REVOKE lottorito_app FROM %I', v_role);
        EXECUTE format('REVOKE ledger_executor FROM %I', v_role);
        EXECUTE format('REVOKE outbox_executor FROM %I', v_role);

        IF pg_catalog.pg_has_role(v_role, 'lottorito_app', 'MEMBER')
           OR pg_catalog.pg_has_role(v_role, 'ledger_executor', 'MEMBER')
           OR pg_catalog.pg_has_role(v_role, 'outbox_executor', 'MEMBER') THEN
          RAISE EXCEPTION 'tenant role % still inherits a trusted role; refusing V19', v_role
            USING ERRCODE = '42501';
        END IF;

        FOREACH v_table IN ARRAY ARRAY[
          'public.ledger_accounts', 'public.financial_effects',
          'public.posting_requests', 'public.ledger_journals',
          'public.ledger_lines', 'public.ledger_outbox'
        ] LOOP
          IF pg_catalog.has_table_privilege(v_role, v_table, 'INSERT')
             OR pg_catalog.has_table_privilege(v_role, v_table, 'UPDATE')
             OR pg_catalog.has_table_privilege(v_role, v_table, 'DELETE') THEN
            RAISE EXCEPTION 'tenant role % retains direct DML on %; refusing V19', v_role, v_table
              USING ERRCODE = '42501';
          END IF;
        END LOOP;
      END IF;
    END LOOP;
END
$$;

-- The old broker was the grantor for V4's tenant DML. Revoke those
-- dependent grants first; only then remove the broker's grant option.
REVOKE INSERT, UPDATE, DELETE ON TABLE
  public.ledger_accounts, public.financial_effects, public.posting_requests,
  public.ledger_journals, public.ledger_lines, public.ledger_outbox
  FROM creds_owner;
GRANT SELECT ON TABLE
  public.ledger_accounts, public.financial_effects, public.posting_requests,
  public.ledger_journals, public.ledger_lines, public.ledger_outbox
  TO creds_owner WITH GRANT OPTION;

-- ---------- Harden future and repeated tenant provisioning ----------
CREATE OR REPLACE FUNCTION private_creds.provision_tenant_role(
    p_tenant_id uuid,
    p_product_id text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private_creds, public, pg_temp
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

    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = v_role) THEN
        EXECUTE format(
            'CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS',
            v_role);
    END IF;

    EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', v_role);

    -- Read access remains tenant-scoped by the V4 permissive identity policy
    -- and the V19 restrictive identity ceiling.
    EXECUTE format(
      'GRANT SELECT ON TABLE
         public.ledger_accounts, public.financial_effects, public.posting_requests,
         public.ledger_journals, public.ledger_lines, public.ledger_outbox TO %I',
      v_role
    );
    EXECUTE format(
      'GRANT EXECUTE ON FUNCTION public.post_journal(text, uuid, uuid, jsonb) TO %I',
      v_role
    );
    EXECUTE format(
      'GRANT EXECUTE ON FUNCTION private_creds.ledger_context_ceiling(uuid, text) TO %I',
      v_role
    );

    IF pg_catalog.pg_has_role(v_role, 'lottorito_app', 'MEMBER')
       OR pg_catalog.pg_has_role(v_role, 'ledger_executor', 'MEMBER')
       OR pg_catalog.pg_has_role(v_role, 'outbox_executor', 'MEMBER') THEN
      RAISE EXCEPTION 'tenant role % inherits a trusted role; refusing provisioning', v_role
        USING ERRCODE = '42501';
    END IF;

    IF pg_catalog.has_table_privilege(v_role, 'public.ledger_accounts', 'INSERT')
       OR pg_catalog.has_table_privilege(v_role, 'public.ledger_accounts', 'UPDATE')
       OR pg_catalog.has_table_privilege(v_role, 'public.ledger_accounts', 'DELETE')
       OR pg_catalog.has_table_privilege(v_role, 'public.financial_effects', 'INSERT')
       OR pg_catalog.has_table_privilege(v_role, 'public.financial_effects', 'UPDATE')
       OR pg_catalog.has_table_privilege(v_role, 'public.financial_effects', 'DELETE')
       OR pg_catalog.has_table_privilege(v_role, 'public.posting_requests', 'INSERT')
       OR pg_catalog.has_table_privilege(v_role, 'public.posting_requests', 'UPDATE')
       OR pg_catalog.has_table_privilege(v_role, 'public.posting_requests', 'DELETE')
       OR pg_catalog.has_table_privilege(v_role, 'public.ledger_journals', 'INSERT')
       OR pg_catalog.has_table_privilege(v_role, 'public.ledger_journals', 'UPDATE')
       OR pg_catalog.has_table_privilege(v_role, 'public.ledger_journals', 'DELETE')
       OR pg_catalog.has_table_privilege(v_role, 'public.ledger_lines', 'INSERT')
       OR pg_catalog.has_table_privilege(v_role, 'public.ledger_lines', 'UPDATE')
       OR pg_catalog.has_table_privilege(v_role, 'public.ledger_lines', 'DELETE')
       OR pg_catalog.has_table_privilege(v_role, 'public.ledger_outbox', 'INSERT')
       OR pg_catalog.has_table_privilege(v_role, 'public.ledger_outbox', 'UPDATE')
       OR pg_catalog.has_table_privilege(v_role, 'public.ledger_outbox', 'DELETE') THEN
      RAISE EXCEPTION 'tenant role % retains direct ledger DML; refusing provisioning', v_role
        USING ERRCODE = '42501';
    END IF;

    INSERT INTO private_creds.tenant_role_map (tenant_id, product_id, role_name)
    VALUES (p_tenant_id, p_product_id, v_role)
    ON CONFLICT (tenant_id, product_id) DO UPDATE SET role_name = EXCLUDED.role_name;

    RETURN v_role;
END
$$;

ALTER FUNCTION private_creds.provision_tenant_role(uuid, text) OWNER TO creds_owner;
REVOKE ALL ON FUNCTION private_creds.provision_tenant_role(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private_creds.provision_tenant_role(uuid, text) TO lottorito_app;

COMMIT;
