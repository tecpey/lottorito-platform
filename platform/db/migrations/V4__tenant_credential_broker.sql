-- V4__tenant_credential_broker.sql
-- Credential broker baseline — per-tenant DB roles keyed on session_user
-- (P-01 production hardening gate: replaces the shared GUC identity with
-- database-authenticated identity for tenant-facing access).
--
-- Research basis (2026): a policy keyed on current_setting('app.tenant_id')
-- trusts a LABEL the session writes, not an IDENTITY the database
-- authenticated — any role with table privilege can forge the GUC. The fix
-- (practicaldev/herokuapp 2026-12, now-next.nl 2026-10 measurements):
--   * one DB role per tenant, policy keyed on session_user (the role that
--     authenticated; only SET SESSION AUTHORIZATION — superuser-only — or a
--     real login can change it, SET ROLE cannot),
--   * tenant roles share PRIVILEGES through grants but never IDENTITY:
--     no tenant role is a member of another, and no shared app role is a
--     member of all of them,
--   * the session_user -> tenant mapping is read through a STABLE
--     SECURITY DEFINER function (VOLATILE helpers were measured at
--     ~1,900 ms/query vs ~0.3 ms STABLE on PostgreSQL 17),
--   * resolution FAILS CLOSED: unknown session_user resolves to NULL and
--     a NULL comparison matches no rows.
-- PGlite test harness note: PGlite exposes no password authentication, so
-- tests emulate a per-tenant LOGIN with SET LOCAL SESSION AUTHORIZATION
-- (superuser-only in PostgreSQL — exactly the guarantee we rely on). In
-- production the broker hands out per-tenant LOGIN credentials out-of-band
-- (secret-manager concern, owner-gated; recorded in LOT-OPS-006).

BEGIN;

-- ---------- creds_owner: least-privilege owner of the identity plane ----------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'creds_owner') THEN
    -- CREATEROLE: the broker mints tenant roles (PG16+ confines CREATEROLE
    -- administration to roles it created itself).
    CREATE ROLE creds_owner LOGIN NOINHERIT NOSUPERUSER NOCREATEDB CREATEROLE NOBYPASSRLS;
  END IF;
END$$;

-- dedicated schema so USAGE on it is the ONLY thing ever granted publicly;
-- the map table itself gets zero direct grants (SECURITY DEFINER readers only)
CREATE SCHEMA IF NOT EXISTS private_creds AUTHORIZATION creds_owner;
REVOKE ALL ON SCHEMA private_creds FROM PUBLIC;
GRANT USAGE ON SCHEMA private_creds TO PUBLIC; -- reach for the resolve fns only

-- ---------- tenant_role_map: role_name -> (tenant, product), append-ish ----------
CREATE TABLE IF NOT EXISTS private_creds.tenant_role_map (
    tenant_id   uuid NOT NULL,
    product_id  text NOT NULL,
    role_name   text NOT NULL UNIQUE
                CHECK (role_name ~ '^lot_[0-9a-f]{32}_[a-z_]{1,26}$'),
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, product_id)
);
ALTER TABLE private_creds.tenant_role_map OWNER TO creds_owner;
REVOKE ALL ON private_creds.tenant_role_map FROM PUBLIC;
-- no INSERT/UPDATE/DELETE grants: the map changes only through the
-- SECURITY DEFINER provisioning function (tamper protection test covers this)

-- grantable privileges: the provisioning function (SECURITY DEFINER, owned by
-- creds_owner) GRANTs table/schema/function privileges to tenant roles, so
-- creds_owner must hold them WITH GRANT OPTION. It holds PRIVILEGES only —
-- it is never a member of any tenant role or executor role (identity rule).
GRANT USAGE ON SCHEMA public TO creds_owner WITH GRANT OPTION;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.ledger_accounts, public.financial_effects, public.posting_requests,
  public.ledger_journals, public.ledger_lines
  TO creds_owner WITH GRANT OPTION;
GRANT SELECT ON TABLE public.ledger_outbox TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION public.post_journal(text, uuid, uuid, jsonb) TO creds_owner WITH GRANT OPTION;

-- ---------- session_user-keyed resolution (STABLE, fail-closed) ----------
CREATE OR REPLACE FUNCTION private_creds.resolve_tenant_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, private_creds
AS $$
    SELECT tenant_id FROM private_creds.tenant_role_map
    WHERE role_name = session_user
    LIMIT 1
$$;

CREATE OR REPLACE FUNCTION private_creds.resolve_product_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, private_creds
AS $$
    SELECT product_id FROM private_creds.tenant_role_map
    WHERE role_name = session_user
    LIMIT 1
$$;

ALTER FUNCTION private_creds.resolve_tenant_id()  OWNER TO creds_owner;
ALTER FUNCTION private_creds.resolve_product_id() OWNER TO creds_owner;
REVOKE ALL ON FUNCTION private_creds.resolve_tenant_id()  FROM PUBLIC;
REVOKE ALL ON FUNCTION private_creds.resolve_product_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private_creds.resolve_tenant_id()  TO PUBLIC; -- policy evaluation path
GRANT EXECUTE ON FUNCTION private_creds.resolve_product_id() TO PUBLIC;

-- ---------- provisioning: issue a per-tenant DB role + map binding ----------
CREATE OR REPLACE FUNCTION private_creds.provision_tenant_role(
    p_tenant_id uuid,
    p_product_id text
)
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

    INSERT INTO private_creds.tenant_role_map (tenant_id, product_id, role_name)
    VALUES (p_tenant_id, p_product_id, v_role)
    ON CONFLICT (tenant_id, product_id) DO UPDATE SET role_name = EXCLUDED.role_name;

    RETURN v_role;
END$$;

ALTER FUNCTION private_creds.provision_tenant_role(uuid, text) OWNER TO creds_owner;
REVOKE ALL ON FUNCTION private_creds.provision_tenant_role(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private_creds.provision_tenant_role(uuid, text) TO lottorito_app;


CREATE OR REPLACE FUNCTION private_creds.tenant_role_binding(
    p_tenant_id uuid,
    p_product_id text
)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, private_creds
AS $$
    SELECT role_name FROM private_creds.tenant_role_map
    WHERE tenant_id = p_tenant_id AND product_id = p_product_id
    LIMIT 1
$$;

ALTER FUNCTION private_creds.tenant_role_binding(uuid, text) OWNER TO creds_owner;
REVOKE ALL ON FUNCTION private_creds.tenant_role_binding(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private_creds.tenant_role_binding(uuid, text) TO lottorito_app;

-- ---------- per-tenant login policies on the ledger tables ----------
-- TO PUBLIC + session_user mapping: applies only to roles whose
-- session_user is bound in the map; everyone else resolves NULL -> 0 rows
-- (default-deny). The existing TO ledger_executor / TO outbox_executor GUC
-- policies remain for the trusted-backend executor path; permissive-policies
-- OR-combine, and tenant roles are NOT members of those executor roles, so a
-- forged GUC gives a tenant session nothing and a forged-GUC executor session
-- gains no tenant identity (the two attack paths cross-neutralise).
CREATE POLICY ledger_accounts_tenant_login
  ON public.ledger_accounts FOR ALL TO PUBLIC
  USING (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id())
  WITH CHECK (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id());

CREATE POLICY financial_effects_tenant_login
  ON public.financial_effects FOR ALL TO PUBLIC
  USING (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id())
  WITH CHECK (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id());

CREATE POLICY posting_requests_tenant_login
  ON public.posting_requests FOR ALL TO PUBLIC
  USING (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id())
  WITH CHECK (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id());

CREATE POLICY ledger_journals_tenant_login
  ON public.ledger_journals FOR ALL TO PUBLIC
  USING (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id())
  WITH CHECK (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id());

CREATE POLICY ledger_lines_tenant_login
  ON public.ledger_lines FOR ALL TO PUBLIC
  USING (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id())
  WITH CHECK (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id());

CREATE POLICY ledger_outbox_tenant_login
  ON public.ledger_outbox FOR SELECT TO PUBLIC
  USING (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id());

COMMIT;
