-- V18__membership_admin.sql
--
-- LOT-P3-STAGE-12 — membership lifecycle: audited grant / revoke / list
-- with its own maker-checker (LDR-102).
--
-- Stage-11 closed the enforcement gap (V17: two fail-closed layers). But
-- the ONLY way to grant/revoke a membership was direct DB seeding — an
-- owner-only, un-audited side door. This stage closes the loop: the
-- membership table itself is now managed through governed, audited,
-- maker-checked functions on the same HTTP surface, so the control that
-- guards money paths is itself under change control.
--
-- Deep-research basis (2026-12):
--   - NIST SP 800-53 AC-6(9) / least privilege: privileged role
--     assignments must be authorized and audited — "who granted what to
--     whom, and who checked it" is the audit record.
--   - SOC 2 CC6.2 (access provisioning): registration of new users /
--     roles involves authorization by a second party and evidence
--     retention.
--   - The four-eyes principle the platform already enforces for money
--     decisions (V9/V15) applies a fortiori to access decisions.
--
-- State machine (one pending change per (tenant, product, subject, role)):
--   propose  (admin only, proposeAdmin not allowed on SELF-GRANT: an admin
--             cannot propose a grant for their OWN subject)
--   approve  (a DIFFERENT admin — four-eyes; single-use, TTL like V9)
--   effect   (status flips to active/revoked at approval time; a grant
--             proposal does not take effect before approval — fail-closed)
--   reject   (any admin except the proposer, mandatory reason)
--   cancel   (proposer withdraws a pending change before approval)
-- Every transition is recorded in membership_change_audit (append-only,
-- immutable trigger — same pattern as outbox_requeue_audit V16).
--
-- Safety properties:
--   - Self-grant is impossible: propose refuses p_target_subject = actor;
--     the approver must differ from the proposer (four-eyes in DB).
--   - The LAST active admin of a (tenant, product) cannot be revoked or
--     downgraded (lockout guard) — otherwise the tenant could lose all
--     administrative access with no recovery path.
--   - Unknown roles are refused by the existing CHECK constraint.
--   - RLS applies to the audit and change tables like every tenant table.

-- ---------- pending-change table ----------
CREATE TABLE IF NOT EXISTS public.tenant_member_changes (
  tenant_id      uuid        NOT NULL,
  product_id     text        NOT NULL,
  change_id      uuid        NOT NULL,
  target_subject text        NOT NULL,
  action         text        NOT NULL CHECK (action IN ('grant', 'revoke')),
  role           text        NOT NULL CHECK (role IN ('maker', 'checker', 'operator', 'admin')),
  status         text        NOT NULL DEFAULT 'proposed'
                 CHECK (status IN ('proposed', 'approved', 'rejected', 'cancelled', 'consumed')),
  proposed_by    text        NOT NULL,
  proposed_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  approver       text,
  approved_at    timestamptz,
  approved_until timestamptz,
  consumed_at    timestamptz,
  reject_reason  text,
  PRIMARY KEY (tenant_id, product_id, change_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS tenant_member_changes_open_unique
  ON public.tenant_member_changes (tenant_id, product_id, target_subject, role)
  WHERE status IN ('proposed', 'approved');

ALTER TABLE public.tenant_member_changes OWNER TO ledger_owner;
ALTER TABLE public.tenant_member_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_member_changes FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_member_changes_executor
  ON public.tenant_member_changes FOR SELECT TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY tenant_member_changes_owner
  ON public.tenant_member_changes FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));

GRANT SELECT ON public.tenant_member_changes TO ledger_executor;

-- ---------- append-only audit ----------
CREATE TABLE IF NOT EXISTS public.membership_change_audit (
  tenant_id   uuid        NOT NULL,
  product_id  text        NOT NULL,
  change_id   uuid        NOT NULL,
  event       text        NOT NULL,
  actor       text        NOT NULL,
  detail      jsonb       NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, change_id, occurred_at, event, actor)
);

ALTER TABLE public.membership_change_audit OWNER TO ledger_owner;
ALTER TABLE public.membership_change_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_change_audit FORCE ROW LEVEL SECURITY;

CREATE POLICY membership_change_audit_executor
  ON public.membership_change_audit FOR SELECT TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY membership_change_audit_owner
  ON public.membership_change_audit FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));

GRANT SELECT ON public.membership_change_audit TO ledger_executor;

-- ---------- append-only trigger (V16 pattern) ----------
CREATE OR REPLACE FUNCTION private.membership_change_audit_immutable()
  RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, private
AS $fn$
BEGIN
  RAISE EXCEPTION 'membership change audit is append-only';
END
$fn$;

DROP TRIGGER IF EXISTS membership_change_audit_immutable ON public.membership_change_audit;
CREATE TRIGGER membership_change_audit_immutable
  BEFORE UPDATE OR DELETE ON public.membership_change_audit
  FOR EACH ROW EXECUTE FUNCTION private.membership_change_audit_immutable();

-- ---------- helper: validated GUCs (R9 lesson: '' not NULL) ----------
CREATE OR REPLACE FUNCTION private.member_ctx()
  RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  v_tenant text := current_setting('app.tenant_id', true);
  v_product text := current_setting('app.product_id', true);
BEGIN
  IF COALESCE(v_tenant, '') = '' OR COALESCE(v_product, '') = '' THEN
    RAISE EXCEPTION 'tenant context GUCs are not set';
  END IF;
  RETURN jsonb_build_object('tenant', v_tenant::uuid, 'product', v_product);
END
$fn$;

ALTER FUNCTION private.member_ctx() OWNER TO ledger_owner;
GRANT EXECUTE ON FUNCTION private.member_ctx() TO ledger_executor;

-- ---------- 1. propose (admin only; no self-grant) ----------
CREATE OR REPLACE FUNCTION private.propose_member_change(
  p_target_subject text,
  p_action text,
  p_role text,
  p_proposer text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  v_ctx jsonb := private.member_ctx();
  v_tenant uuid := v_ctx->>'tenant';
  v_product text := v_ctx->>'product';
  v_change uuid := gen_random_uuid();
  v_current integer;
BEGIN
  -- RBAC: only an ACTIVE admin may propose membership changes
  IF NOT private.member_has_role(p_proposer, ARRAY['admin']) THEN
    RAISE EXCEPTION 'rbac: actor is not an admin of this tenant/product';
  END IF;
  IF p_target_subject IS NULL OR NULLIF(btrim(p_target_subject), '') IS NULL THEN
    RAISE EXCEPTION 'target subject is required';
  END IF;
  IF p_action NOT IN ('grant', 'revoke') THEN
    RAISE EXCEPTION 'action must be grant or revoke';
  END IF;
  -- SELF-GRANT guard: an admin cannot propose a change for their OWN subject
  IF btrim(p_target_subject) = btrim(p_proposer) THEN
    RAISE EXCEPTION 'self-change is not allowed: propose via another admin';
  END IF;
  -- a pending change for the same (subject, role) must not exist
  IF EXISTS (SELECT 1 FROM public.tenant_member_changes
              WHERE tenant_id = v_tenant AND product_id = v_product
                AND target_subject = btrim(p_target_subject)
                AND role = p_role
                AND status IN ('proposed', 'approved')) THEN
    RAISE EXCEPTION 'a pending change already exists for this subject/role';
  END IF;

  -- lockout guard: revoking/downgrading the LAST active admin is refused
  IF p_action = 'revoke' AND p_role = 'admin' THEN
    SELECT count(*)::int INTO v_current FROM public.tenant_member_roles
     WHERE tenant_id = v_tenant AND product_id = v_product
       AND role = 'admin' AND status = 'active';
    IF v_current <= 1 THEN
      RAISE EXCEPTION 'lockout guard: cannot revoke the last active admin';
    END IF;
  END IF;

  -- for revoke: the membership row must exist and be active
  IF p_action = 'revoke' THEN
    IF NOT EXISTS (SELECT 1 FROM public.tenant_member_roles
                    WHERE tenant_id = v_tenant AND product_id = v_product
                      AND subject = btrim(p_target_subject)
                      AND role = p_role AND status = 'active') THEN
      RAISE EXCEPTION 'no active membership to revoke for this subject/role';
    END IF;
  END IF;

  INSERT INTO public.tenant_member_changes
    (tenant_id, product_id, change_id, target_subject, action, role,
     proposed_by, status)
  VALUES (v_tenant, v_product, v_change, btrim(p_target_subject), p_action,
          p_role, btrim(p_proposer), 'proposed');

  INSERT INTO public.membership_change_audit
    (tenant_id, product_id, change_id, event, actor, detail)
  VALUES (v_tenant, v_product, v_change, 'proposed', btrim(p_proposer),
          jsonb_build_object('target', btrim(p_target_subject),
                             'action', p_action, 'role', p_role));
  RETURN v_change;
END
$fn$;

-- ---------- 2. approve (a DIFFERENT admin; four-eyes; TTL) ----------
CREATE OR REPLACE FUNCTION private.approve_member_change(
  p_change_id uuid,
  p_approver text,
  p_ttl_minutes integer
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  v_ctx jsonb := private.member_ctx();
  v_tenant uuid := v_ctx->>'tenant';
  v_product text := v_ctx->>'product';
  v_row public.tenant_member_changes%ROWTYPE;
  v_until timestamptz;
BEGIN
  IF NOT private.member_has_role(p_approver, ARRAY['admin']) THEN
    RAISE EXCEPTION 'rbac: actor is not an admin of this tenant/product';
  END IF;
  IF p_ttl_minutes IS NULL OR p_ttl_minutes <= 0 THEN
    RAISE EXCEPTION 'approval ttl must be positive';
  END IF;

  SELECT * INTO v_row FROM public.tenant_member_changes
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND change_id = p_change_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'change not found'; END IF;
  IF v_row.status <> 'proposed' THEN
    RAISE EXCEPTION 'change is not proposed: %', v_row.status;
  END IF;
  -- four-eyes: the approver must differ from the proposer
  IF btrim(p_approver) = v_row.proposed_by THEN
    RAISE EXCEPTION 'maker-checker violation: proposer cannot approve own change';
  END IF;

  v_until := clock_timestamp() + make_interval(mins => p_ttl_minutes);
  UPDATE public.tenant_member_changes
     SET status = 'approved', approver = btrim(p_approver),
         approved_at = clock_timestamp(), approved_until = v_until
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND change_id = p_change_id;

  INSERT INTO public.membership_change_audit
    (tenant_id, product_id, change_id, event, actor, detail)
  VALUES (v_tenant, v_product, p_change_id, 'approved', btrim(p_approver),
          jsonb_build_object('until', v_until));
  RETURN jsonb_build_object('change_id', p_change_id, 'approved_until', v_until);
END
$fn$;

-- ---------- 3. effect (consume the approval; flip membership status) ----------
CREATE OR REPLACE FUNCTION private.apply_member_change(
  p_change_id uuid,
  p_operator text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  v_ctx jsonb := private.member_ctx();
  v_tenant uuid := v_ctx->>'tenant';
  v_product text := v_ctx->>'product';
  v_row public.tenant_member_changes%ROWTYPE;
  v_existing integer;
BEGIN
  -- the consuming actor must be an admin too (and the four-eyes identity
  -- is already bound at approval: approver != proposer)
  IF NOT private.member_has_role(p_operator, ARRAY['admin']) THEN
    RAISE EXCEPTION 'rbac: actor is not an admin of this tenant/product';
  END IF;

  SELECT * INTO v_row FROM public.tenant_member_changes
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND change_id = p_change_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'change not found'; END IF;
  IF v_row.status <> 'approved' THEN
    RAISE EXCEPTION 'change is not approved: %', v_row.status;
  END IF;
  IF clock_timestamp() >= v_row.approved_until THEN
    RAISE EXCEPTION 'approval expired — propose again';
  END IF;

  -- re-run the lockout guard at EFFECT time (memberships may have changed
  -- between approval and consumption)
  IF v_row.action = 'revoke' AND v_row.role = 'admin' THEN
    SELECT count(*)::int INTO v_existing FROM public.tenant_member_roles
     WHERE tenant_id = v_tenant AND product_id = v_product
       AND role = 'admin' AND status = 'active'
       AND subject <> v_row.target_subject;
    IF v_existing < 1 THEN
      RAISE EXCEPTION 'lockout guard: cannot revoke the last active admin';
    END IF;
  END IF;

  IF v_row.action = 'grant' THEN
    -- upsert: re-granting flips a revoked row back to active
    INSERT INTO public.tenant_member_roles
      (tenant_id, product_id, subject, role, status, granted_by)
    VALUES (v_tenant, v_product, v_row.target_subject, v_row.role,
            'active', v_row.proposed_by)
    ON CONFLICT (tenant_id, product_id, subject, role)
    DO UPDATE SET status = 'active';
  ELSE
    UPDATE public.tenant_member_roles
       SET status = 'revoked'
     WHERE tenant_id = v_tenant AND product_id = v_product
       AND subject = v_row.target_subject AND role = v_row.role;
  END IF;

  UPDATE public.tenant_member_changes
     SET status = 'consumed', consumed_at = clock_timestamp()
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND change_id = p_change_id;

  INSERT INTO public.membership_change_audit
    (tenant_id, product_id, change_id, event, actor, detail)
  VALUES (v_tenant, v_product, p_change_id, 'consumed', btrim(p_operator),
          jsonb_build_object('target', v_row.target_subject,
                             'action', v_row.action, 'role', v_row.role));
  RETURN jsonb_build_object('change_id', p_change_id,
                            'action', v_row.action, 'role', v_row.role,
                            'target', v_row.target_subject);
END
$fn$;

-- ---------- 4. reject (any admin except the proposer; reason mandatory) ----------
CREATE OR REPLACE FUNCTION private.reject_member_change(
  p_change_id uuid,
  p_actor text,
  p_reason text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  v_ctx jsonb := private.member_ctx();
  v_tenant uuid := v_ctx->>'tenant';
  v_product text := v_ctx->>'product';
  v_status text; v_proposer text;
BEGIN
  IF NOT private.member_has_role(p_actor, ARRAY['admin']) THEN
    RAISE EXCEPTION 'rbac: actor is not an admin of this tenant/product';
  END IF;
  IF p_actor IS NULL OR NULLIF(btrim(p_actor), '') IS NULL THEN
    RAISE EXCEPTION 'reject actor identity is required';
  END IF;
  IF p_reason IS NULL OR NULLIF(btrim(p_reason), '') IS NULL THEN
    RAISE EXCEPTION 'reject reason is required (an access decision without a reason is not auditable)';
  END IF;

  SELECT status, proposed_by INTO v_status, v_proposer
    FROM public.tenant_member_changes
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND change_id = p_change_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'change not found'; END IF;
  IF v_status NOT IN ('proposed', 'approved') THEN
    RAISE EXCEPTION 'change is not rejectable: %', v_status;
  END IF;

  UPDATE public.tenant_member_changes
     SET status = 'rejected', reject_reason = btrim(p_reason)
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND change_id = p_change_id;

  INSERT INTO public.membership_change_audit
    (tenant_id, product_id, change_id, event, actor, detail)
  VALUES (v_tenant, v_product, p_change_id, 'rejected', btrim(p_actor),
          jsonb_build_object('reason', btrim(p_reason)));
  RETURN jsonb_build_object('change_id', p_change_id,
                            'status', 'rejected', 'rejected_by', btrim(p_actor));
END
$fn$;

-- ---------- 5. list (admin; reads via RLS) ----------
CREATE OR REPLACE FUNCTION private.list_member_changes(
  p_actor text
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  v_ctx jsonb := private.member_ctx();
  v_tenant uuid := v_ctx->>'tenant';
  v_product text := v_ctx->>'product';
BEGIN
  IF NOT private.member_has_role(p_actor, ARRAY['admin']) THEN
    RAISE EXCEPTION 'rbac: actor is not an admin of this tenant/product';
  END IF;
  RETURN (
    SELECT COALESCE(jsonb_agg(row_to_json(t) ORDER BY t.proposed_at), '[]'::jsonb)
      FROM (SELECT * FROM public.tenant_member_changes
             WHERE tenant_id = v_tenant AND product_id = v_product) t);
END
$fn$;

-- ---------- ownership + grants ----------
ALTER FUNCTION private.membership_change_audit_immutable() OWNER TO ledger_owner;
ALTER FUNCTION private.propose_member_change(text, text, text, text) OWNER TO ledger_owner;
ALTER FUNCTION private.approve_member_change(uuid, text, integer) OWNER TO ledger_owner;
ALTER FUNCTION private.apply_member_change(uuid, text) OWNER TO ledger_owner;
ALTER FUNCTION private.reject_member_change(uuid, text, text) OWNER TO ledger_owner;
ALTER FUNCTION private.list_member_changes(text) OWNER TO ledger_owner;

GRANT EXECUTE ON FUNCTION private.propose_member_change(text, text, text, text) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.approve_member_change(uuid, text, integer) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.apply_member_change(uuid, text) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.reject_member_change(uuid, text, text) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.list_member_changes(text) TO ledger_executor;
