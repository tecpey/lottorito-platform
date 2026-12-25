-- V19__tenant_role_revocation.sql
-- Complete tenant-role revocation — closes the PB4 finding from the
-- real-PostgreSQL audit (LOT-P3-STAGE-15): "DROP ROLE fails while grants
-- remain (2BP01) — there is no documented, atomic revocation procedure."
--
-- Contract (mirrors V4 provision_tenant_role, same grant list):
--   1. delete the tenant_role_map binding  -> every RLS policy keyed on
--      session_user->map fails closed IMMEDIATELY, even on live sessions
--      (proven by PB4.1);
--   2. REVOKE every privilege the provisioner granted (creds_owner holds
--      them WITH GRANT OPTION exactly for this) -> removes the catalog
--      dependencies that made DROP ROLE fail (2BP01);
--   3. DROP ROLE -> live sessions of the dropped role hard-fail on their
--      next query (proven by PB4.3).
-- Steps run inside ONE SECURITY DEFINER function owned by creds_owner
-- (PG16: the role's admin via CREATEROLE) so revocation is atomic and
-- cannot leave a half-revoked state. Idempotent: unknown binding is a
-- no-op returning NULL (replay-safe for operations).

BEGIN;

CREATE OR REPLACE FUNCTION private_creds.revoke_tenant_role(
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
    SELECT role_name INTO v_role
      FROM private_creds.tenant_role_map
     WHERE tenant_id = p_tenant_id AND product_id = p_product_id
     LIMIT 1;

    IF v_role IS NULL THEN
        RETURN NULL; -- idempotent: already revoked / never provisioned
    END IF;

    -- already dropped role but stale map row: clear the identity plane only
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
        DELETE FROM private_creds.tenant_role_map WHERE role_name = v_role;
        RETURN v_role;
    END IF;

    -- 1. identity plane first: policies fail closed on live sessions
    DELETE FROM private_creds.tenant_role_map WHERE role_name = v_role;

    -- 2. strip exactly the privileges the provisioner granted (the V4
    --    list, revoked by creds_owner as grantor — SECURITY DEFINER here
    --    is creds_owner, same identity that issued the grants). The
    --    real-PG audit proved: enumerated REVOKE by the grantor removes
    --    every catalog dependency (DROP_OK), while DROP OWNED fails with
    --    42501 because some grants were made by other owners.
    EXECUTE format('REVOKE ALL ON SCHEMA public FROM %I', v_role);
    EXECUTE format('REVOKE ALL ON TABLE %I FROM %I', 'ledger_accounts',     v_role);
    EXECUTE format('REVOKE ALL ON TABLE %I FROM %I', 'financial_effects',   v_role);
    EXECUTE format('REVOKE ALL ON TABLE %I FROM %I', 'posting_requests',    v_role);
    EXECUTE format('REVOKE ALL ON TABLE %I FROM %I', 'ledger_journals',     v_role);
    EXECUTE format('REVOKE ALL ON TABLE %I FROM %I', 'ledger_lines',        v_role);
    EXECUTE format('REVOKE ALL ON TABLE %I FROM %I', 'ledger_outbox',       v_role);
    EXECUTE format('REVOKE ALL ON FUNCTION public.post_journal(text, uuid, uuid, jsonb) FROM %I', v_role);

    -- 3. drop the role object: live sessions fail closed on next query
    --    (existence guard keeps the procedure replay-safe)
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
        EXECUTE format('DROP ROLE %I', v_role);
    END IF;

    RETURN v_role;
END$$;

ALTER FUNCTION private_creds.revoke_tenant_role(uuid, text) OWNER TO creds_owner;
REVOKE ALL ON FUNCTION private_creds.revoke_tenant_role(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private_creds.revoke_tenant_role(uuid, text) TO lottorito_app;

COMMIT;
