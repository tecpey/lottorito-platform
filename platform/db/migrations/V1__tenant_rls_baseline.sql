-- Lottorito platform skeleton — initial schema (V1)
-- Per LOT-TECH-ADR-002 ADR-002: PostgreSQL system of record, RLS
-- defense-in-depth, NOLOGIN non-BYPASSRLS application role, FORCE RLS.

-- ---------- tenants (root registry, platform-managed) ----------
CREATE TABLE IF NOT EXISTS platform.tenants (
    id            uuid PRIMARY KEY,
    legal_name    text NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now()
);

-- ---------- application role (least privilege, from P-01 findings) ----------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lottorito_app') THEN
    CREATE ROLE lottorito_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

-- ---------- tenant-scoped example resource with RLS ----------
CREATE SCHEMA IF NOT EXISTS app_data;
CREATE TABLE IF NOT EXISTS app_data.work_items (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id    uuid NOT NULL REFERENCES platform.tenants(id),
    kind         text NOT NULL,
    payload      jsonb NOT NULL DEFAULT '{}',
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS work_items_tenant_idx ON app_data.work_items (tenant_id, created_at);

ALTER TABLE app_data.work_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_data.work_items FORCE ROW LEVEL SECURITY; -- binds even table owners

-- application role gets only what it needs
GRANT USAGE ON SCHEMA app_data TO lottorito_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON app_data.work_items TO lottorito_app;
GRANT USAGE ON SCHEMA platform TO lottorito_app;
GRANT SELECT ON platform.tenants TO lottorito_app;

-- defense-in-depth: even a forgotten WHERE clause cannot cross tenants
DROP POLICY IF EXISTS work_items_tenant_isolation ON app_data.work_items;
CREATE POLICY work_items_tenant_isolation ON app_data.work_items
    USING (tenant_id = current_setting('app.tenant_id')::uuid)
    WITH CHECK (tenant_id = current_setting('app.tenant_id')::uuid);
