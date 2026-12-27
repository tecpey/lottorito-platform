-- V32 — Session-identity RLS for the per-tenant payout/membership policies.
--
-- Finding (independent audit, staging bootstrap 2026-12-27): the V30/V31
-- per-tenant policies predicate on the raw session GUCs
-- (current_setting('app.tenant_id'/'app.product_id')). A tenant-role session
-- can SET those GUCs to any value, so the forged-GUC probe (runbook §5.3)
-- leaks rows of another tenant: RLS then evaluates the FORGED value against
-- rows stamped with the same forged value. The V4 ledger policies never had
-- this issue — they resolve identity from session_user via
-- private_creds.resolve_tenant_id()/resolve_product_id() (role->map, tamper-
-- proof: session_user cannot be forged by the session).
--
-- Fix: recreate the V30/V31 policies with the V4 predicate shape. Behavior
-- for the application is UNCHANGED (TenantCredentialPool stamps the GUCs and
-- the role is bound to exactly one (tenant, product) in tenant_role_map), but
-- the trust root moves from a client-settable GUC to the session identity.
-- Nothing is granted or revoked here; the V6 executor policies and the V18/V23
-- domain-function guards are untouched. Idempotent.

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      -- V30 payout surface (same coverage as V30: ALL vs SELECT)
      ('payout_destinations',            'ALL',    'v30'),
      ('payout_instructions',            'ALL',    'v30'),
      ('payout_destination_transitions', 'SELECT', 'v30'),
      ('payout_instruction_transitions', 'SELECT', 'v30'),
      ('payout_approvals',               'SELECT', 'v30'),
      -- V31 membership surface (SELECT-only, as V31)
      ('tenant_member_changes',   'SELECT', 'v31'),
      ('membership_change_audit', 'SELECT', 'v31')
    ) AS t(tbl, act, gen)
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',
                   r.tbl || '_tenant_' || r.gen, r.tbl);
    IF r.act = 'ALL' THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL
           USING (tenant_id = private_creds.resolve_tenant_id()
              AND product_id = private_creds.resolve_product_id())
           WITH CHECK (tenant_id = private_creds.resolve_tenant_id()
              AND product_id = private_creds.resolve_product_id())',
        r.tbl || '_tenant_' || r.gen, r.tbl);
    ELSE
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT
           USING (tenant_id = private_creds.resolve_tenant_id()
              AND product_id = private_creds.resolve_product_id())',
        r.tbl || '_tenant_' || r.gen, r.tbl);
    END IF;
  END LOOP;
END
$$;

-- Sanity guard: the resolution functions must exist and be identity-derived.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'private_creds' AND p.proname = 'resolve_tenant_id')
     OR NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'private_creds' AND p.proname = 'resolve_product_id') THEN
    RAISE EXCEPTION 'V32: private_creds.resolve_* functions missing — V4 prerequisite violated';
  END IF;
END
$$;
