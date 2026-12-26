-- V23 — membership security hardening (implements owner design doc LOT-SEC-V18-HARDENING-001, PR #172).
--
-- Closes the P-13 characterization gaps reproducible on real PostgreSQL:
--
--   P13-01  reject_member_change read proposed_by but never compared it with
--           the actor: a proposer could reject their own pending change.
--           Fix: four-eyes on reject, mirroring approve_member_change.
--
--   P13-03  the lockout guard counted active admins without a shared lock:
--           two concurrent revoke transactions could both observe >=1 other
--           admin and both revoke, removing every active admin. Fix: a
--           deterministic tenant/product-scoped transaction advisory lock
--           taken before guard + effect in propose and apply, with the
--           guard re-checked under the lock.
--
--   P13-02  actor identity is a text parameter; an executor-capable LOGIN can
--           supply another active admin as actor. Full Principal binding needs
--           the credential-broker session-identity work and is NOT claimed
--           here. Instead the audit trail is strengthened: every mutating
--           membership call now records session_user alongside the claimed
--           actor, so a forged actor is detectable after the fact
--           (detection, not prevention — honestly scoped per design doc §2.3).
--
-- Additive only: CREATE OR REPLACE on V18 functions plus one new immutable
-- helper. No schema change; signatures unchanged; grants preserved.

BEGIN;

-- ---------------------------------------------------- P13-03 helper: lock key
-- Deterministic advisory-lock key per (tenant, product). Applied by both the
-- propose and apply paths so every guard/effect pair runs serialized.
CREATE OR REPLACE FUNCTION private.membership_lock_key(
  p_tenant uuid,
  p_product text
) RETURNS bigint
LANGUAGE plpgsql IMMUTABLE
AS $fn$
BEGIN
  RETURN abs(hashtextextended('membership-lock:' || p_tenant::text || ':' || p_product::text, 19088)::numeric)::bigint
       % 2305843009213693951::bigint;  -- positive, inside signed bigint range
END
$fn$;

-- ------------------------------------------------------------ P13-01 + P13-02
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
  v_status text;
  v_proposer text;
  v_session text := session_user;
BEGIN
  IF p_actor IS NULL OR NULLIF(btrim(p_actor), '') IS NULL THEN
    RAISE EXCEPTION 'reject actor identity is required';
  END IF;
  IF NOT private.member_has_role(p_actor, ARRAY['admin']) THEN
    RAISE EXCEPTION 'rbac: actor is not an admin of this tenant/product';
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
  -- P13-01 fix: four-eyes on reject — the rejector must differ from the proposer
  IF btrim(p_actor) = v_proposer THEN
    RAISE EXCEPTION 'maker-checker violation: proposer cannot reject own change';
  END IF;

  UPDATE public.tenant_member_changes
     SET status = 'rejected', reject_reason = btrim(p_reason)
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND change_id = p_change_id;

  INSERT INTO public.membership_change_audit
    (tenant_id, product_id, change_id, event, actor, detail)
  VALUES (v_tenant, v_product, p_change_id, 'rejected', btrim(p_actor),
          jsonb_build_object('reason', btrim(p_reason),
                             'session_user', v_session));
  RETURN jsonb_build_object('change_id', p_change_id,
                            'status', 'rejected', 'rejected_by', btrim(p_actor));
END
$fn$;

-- -------------------------------------------------- P13-03: propose under lock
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
  v_session text := session_user;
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

  -- P13-03 fix: serialize all membership guards/effects per tenant/product
  PERFORM pg_advisory_xact_lock(private.membership_lock_key(v_tenant, v_product));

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

  IF p_action = 'revoke' THEN
    IF NOT EXISTS (SELECT 1 FROM public.tenant_member_roles
                    WHERE tenant_id = v_tenant AND product_id = v_product
                      AND subject = btrim(p_target_subject)
                      AND role = p_role AND status = 'active') THEN
      RAISE EXCEPTION 'no active membership to revoke at propose time';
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
                             'action', p_action, 'role', p_role,
                             'session_user', v_session));
  RETURN v_change;
END
$fn$;

-- ----------------------------------------------- P13-03: apply under same lock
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
  v_session text := session_user;
BEGIN
  IF NOT private.member_has_role(p_operator, ARRAY['admin']) THEN
    RAISE EXCEPTION 'rbac: actor is not an admin of this tenant/product';
  END IF;

  -- P13-03 fix: take the same shared lock BEFORE any guard/effect
  PERFORM pg_advisory_xact_lock(private.membership_lock_key(v_tenant, v_product));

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

  -- re-run the lockout guard at EFFECT time under the lock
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
                             'action', v_row.action, 'role', v_row.role,
                             'session_user', v_session));
  RETURN jsonb_build_object('change_id', p_change_id,
                            'action', v_row.action, 'role', v_row.role,
                            'target', v_row.target_subject);
END
$fn$;

-- ------------------------------------------------- P13-02: audit session_user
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
  v_session text := session_user;
BEGIN
  IF NOT private.member_has_role(p_approver, ARRAY['admin']) THEN
    RAISE EXCEPTION 'rbac: actor is not an admin of this tenant/product';
  END IF;
  IF p_approver IS NULL OR NULLIF(btrim(p_approver), '') IS NULL THEN
    RAISE EXCEPTION 'approver identity is required';
  END IF;

  SELECT * INTO v_row FROM public.tenant_member_changes
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND change_id = p_change_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'change not found'; END IF;
  IF v_row.status <> 'proposed' THEN
    RAISE EXCEPTION 'change is not proposed: %', v_row.status;
  END IF;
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
          jsonb_build_object('until', v_until,
                             'session_user', v_session));
  RETURN jsonb_build_object('change_id', p_change_id, 'approved_until', v_until);
END
$fn$;

-- --------------------------------- ownership + grants (mirror V18 exactly)
ALTER FUNCTION private.membership_lock_key(uuid, text) OWNER TO ledger_owner;
ALTER FUNCTION private.reject_member_change(uuid, text, text) OWNER TO ledger_owner;
ALTER FUNCTION private.propose_member_change(text, text, text, text) OWNER TO ledger_owner;
ALTER FUNCTION private.apply_member_change(uuid, text) OWNER TO ledger_owner;
ALTER FUNCTION private.approve_member_change(uuid, text, integer) OWNER TO ledger_owner;

GRANT EXECUTE ON FUNCTION private.reject_member_change(uuid, text, text) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.propose_member_change(text, text, text, text) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.apply_member_change(uuid, text) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.approve_member_change(uuid, text, integer) TO ledger_executor;

COMMIT;
