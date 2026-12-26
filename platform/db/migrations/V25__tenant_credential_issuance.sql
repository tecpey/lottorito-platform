-- V25__tenant_credential_issuance.sql
-- Tenant credential issuance — closes LOT-OPS-006's out-of-band gap: the
-- broker now MINTS per-tenant LOGIN credentials in-platform (secret-manager
-- handoff happens at the runtime boundary, owner-gated).
--
-- Contract (completes V4, which provisioned NOLOGIN roles):
--   * private_creds.issue_tenant_credential(tenant_id, product_id, password)
--       -> flips the provisioned role to LOGIN with the given password
--          (SCRAM-SHA-256 enforced locally), records an append-only audit
--          row with a password FINGERPRINT (never the plaintext), and
--          returns the role name.
--   * private_creds.revoke_tenant_credential(tenant_id, product_id)
--       -> NOLOGIN: the credential stops authenticating immediately
--          (already-open sessions are unaffected until they end — callers
--          must drop their pools; documented in the runtime layer).
--   * Rotation = re-issue: the same function replaces the password.
--
-- Security rules preserved from V4:
--   * roles are administered ONLY by creds_owner (PG16+ CREATEROLE scoping:
--     it created them, so it holds ADMIN OPTION — nobody else can ALTER);
--   * EXECUTE on both functions is granted to lottorito_app only — a tenant
--     role can neither issue nor revoke credentials (privilege gate test);
--   * password entropy is the CALLER's obligation (32 random bytes minimum
--     enforced by the runtime layer; the DB checks length >= 43 base64url
--     chars as a backstop);
--   * password_encryption is pinned to scram-sha-256 inside the function so
--     the stored verifier is never a legacy hash regardless of cluster
--     defaults.
--
-- Password travels as a function argument (standard practice for ALTER
-- ROLE; statement logging of function args is a cluster-hardening concern
-- recorded in LOT-OPS-006, not silently disabled here).

BEGIN;

-- ---------- issuance audit: append-only, fingerprint-only ----------
CREATE TABLE IF NOT EXISTS private_creds.credential_issuance (
    id            bigserial PRIMARY KEY,
    tenant_id     uuid NOT NULL,
    product_id    text NOT NULL,
    role_name     text NOT NULL,
    action        text NOT NULL CHECK (action IN ('issue', 'revoke')),
    -- SHA-256 of the issued password (32-byte random → brute-force infeasible);
    -- NULL for revoke. The plaintext is NEVER stored.
    password_fp   text CHECK (password_fp ~ '^[0-9a-f]{64}$' OR password_fp IS NULL),
    issued_by     text NOT NULL DEFAULT session_user,
    issued_at     timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, product_id, role_name, action, password_fp, issued_at)
);
ALTER TABLE private_creds.credential_issuance OWNER TO creds_owner;
REVOKE ALL ON private_creds.credential_issuance FROM PUBLIC;
-- no DML grants: rows are born inside the SECURITY DEFINER functions only

-- ---------- issuance ----------
CREATE OR REPLACE FUNCTION private_creds.issue_tenant_credential(
    p_tenant_id uuid,
    p_product_id text,
    p_password text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private_creds, public
AS $$
DECLARE
    v_role text;
    v_fp   text;
BEGIN
    IF p_tenant_id IS NULL OR p_product_id IS NULL OR p_password IS NULL
       OR p_product_id !~ '^[a-z_]{1,26}$'
       OR length(p_password) < 43 THEN
        RAISE EXCEPTION 'issue_tenant_credential: tenant_id, [a-z_]{1,26} product_id and a >=43-char password are required'
            USING ERRCODE = '22023';
    END IF;

    -- the binding must already exist (V4 provisioning ran); fail closed otherwise
    SELECT role_name INTO v_role
      FROM private_creds.tenant_role_map
     WHERE tenant_id = p_tenant_id AND product_id = p_product_id;
    IF v_role IS NULL OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
        RAISE EXCEPTION 'issue_tenant_credential: no provisioned role binding for %/%', p_tenant_id, p_product_id
            USING ERRCODE = '3F000';
    END IF;

    -- deterministic fingerprint (sha256 of the utf8 password) for audit
    SELECT encode(sha256(convert_to(p_password, 'UTF8')), 'hex') INTO v_fp;

    -- SCRAM verifier, regardless of cluster default
    EXECUTE 'SET LOCAL password_encryption = ''scram-sha-256''';
    EXECUTE format('ALTER ROLE %I LOGIN PASSWORD %L', v_role, p_password);

    INSERT INTO private_creds.credential_issuance
        (tenant_id, product_id, role_name, action, password_fp)
    VALUES (p_tenant_id, p_product_id, v_role, 'issue', v_fp);

    RETURN v_role;
END$$;

ALTER FUNCTION private_creds.issue_tenant_credential(uuid, text, text) OWNER TO creds_owner;
REVOKE ALL ON FUNCTION private_creds.issue_tenant_credential(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private_creds.issue_tenant_credential(uuid, text, text) TO lottorito_app;

-- ---------- revocation ----------
CREATE OR REPLACE FUNCTION private_creds.revoke_tenant_credential(
    p_tenant_id uuid,
    p_product_id text
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private_creds, public
AS $$
DECLARE
    v_role text;
BEGIN
    SELECT role_name INTO v_role
      FROM private_creds.tenant_role_map
     WHERE tenant_id = p_tenant_id AND product_id = p_product_id;
    IF v_role IS NULL OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
        RAISE EXCEPTION 'revoke_tenant_credential: no provisioned role binding for %/%', p_tenant_id, p_product_id
            USING ERRCODE = '3F000';
    END IF;

    EXECUTE format('ALTER ROLE %I NOLOGIN', v_role);

    INSERT INTO private_creds.credential_issuance
        (tenant_id, product_id, role_name, action, password_fp)
    VALUES (p_tenant_id, p_product_id, v_role, 'revoke', NULL);

    RETURN v_role;
END$$;

ALTER FUNCTION private_creds.revoke_tenant_credential(uuid, text) OWNER TO creds_owner;
REVOKE ALL ON FUNCTION private_creds.revoke_tenant_credential(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private_creds.revoke_tenant_credential(uuid, text) TO lottorito_app;

COMMIT;
