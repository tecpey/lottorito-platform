-- V17__payout_break_rbac.sql
--
-- LOT-P3-STAGE-11 — RBAC for the payout break-resolution surface (LDR-101).
--
-- Stage-10 independent review classified "role-based authorization" as a
-- MEDIUM residual: identity was fail-closed (MC-3, LDR-099) but ANY
-- authenticated tenant principal could act as maker/checker/operator —
-- roles were documentation, not enforcement.
--
-- Deep-research basis (2026-12):
--   - OWASP Multi-Tenant Security Cheat Sheet: bind tenant context to a
--     server-verified identity AND current tenant membership; test the
--     authorization matrix; tenant scoping is necessary but not sufficient.
--   - Membership-table pattern (wowsql 2026-12 / permit.io 2025): roles as
--     DATA (tenant_id, subject, role), not JWT claims — a JWT-baked role
--     stays valid until token expiry and cannot be revoked instantly; the
--     lookup must happen at enforcement time.
--   - Defense in depth (fintech handbook): the application gate is the
--     primary check; a DB backstop makes a bypassed app layer still safe
--     for a privileged, audited operation.
--
-- Design (fail-closed at BOTH layers):
--   Layer 1 (API, resolution-routes.ts): a session subject without an
--     ACTIVE membership row in the SAME (tenant, product) -> 403 before
--     any DB call.
--   Layer 2 (DB backstop, this migration): the four decision functions
--     refuse actors without an active membership row — so even a caller
--     that bypassed the API layer (a future internal job, a misconfigured
--     proxy, a new route) hits the same wall. Grants are untouched; the
--     check is inside the SECURITY DEFINER functions themselves.
--
-- Membership roles (least privilege, matching the actual surface):
--   'maker'    -> propose + reject
--   'checker'  -> approve + reject
--   'operator' -> apply + reject
--   'admin'    -> ALL actions (break-glass role; every use is audited by
--                 the existing maker/checker audit columns)
-- Unknown roles are not recognized (fail closed). A revoked membership
-- (status <> 'active') takes effect on the NEXT call — no cached claims.

-- ---------- membership table ----------
CREATE TABLE IF NOT EXISTS public.tenant_member_roles (
  tenant_id   uuid        NOT NULL,
  product_id  text        NOT NULL,
  subject     text        NOT NULL,
  role        text        NOT NULL CHECK (role IN ('maker', 'checker', 'operator', 'admin')),
  status      text        NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  granted_by  text        NOT NULL,
  granted_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, subject, role)
);

ALTER TABLE public.tenant_member_roles OWNER TO ledger_owner;

ALTER TABLE public.tenant_member_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_member_roles FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_member_roles_executor
  ON public.tenant_member_roles FOR SELECT TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY tenant_member_roles_owner
  ON public.tenant_member_roles FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));

GRANT SELECT ON public.tenant_member_roles TO ledger_executor;

-- ---------- the enforcement helper (stable, single definition point) ----------
-- SECURITY DEFINER so ledger_executor can evaluate membership without
-- needing broader grants. Explicit raise on missing GUCs — never an
-- implicit NULL pass.
CREATE OR REPLACE FUNCTION private.member_has_role(p_subject text, p_roles text[])
  RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  -- read as TEXT and validate in the body: outside a transaction-scoped
  -- set_config, current_setting(..., true) returns '' (empty string), not
  -- NULL — a DECLARE-time uuid cast would bypass the explicit fail-closed
  -- error with a generic cast error (caught by test R9, LDR-101)
  v_tenant text := current_setting('app.tenant_id', true);
  v_product text := current_setting('app.product_id', true);
BEGIN
  IF COALESCE(v_tenant, '') = '' OR COALESCE(v_product, '') = '' THEN
    RAISE EXCEPTION 'tenant context GUCs are not set';
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.tenant_member_roles
     WHERE tenant_id = v_tenant::uuid
       AND product_id = v_product
       AND subject = p_subject
       AND role = ANY (p_roles)
       AND status = 'active');
END
$fn$;

ALTER FUNCTION private.member_has_role(text, text[]) OWNER TO ledger_owner;
GRANT EXECUTE ON FUNCTION private.member_has_role(text, text[]) TO ledger_executor;

-- ---------- 1. propose (maker or admin) ----------
CREATE OR REPLACE FUNCTION private.propose_break_resolution(
  p_break_id uuid,
  p_decision text,
  p_trace_ref text,
  p_evidence jsonb,
  p_maker text,
  p_intent_version integer
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  v_tenant uuid := (current_setting('app.tenant_id', true))::uuid;
  v_product text := current_setting('app.product_id', true);
  v_res uuid := gen_random_uuid();
  v_payout uuid;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant context GUCs are not set';
  END IF;

  -- RBAC fail-closed: the actor must hold an ACTIVE maker/admin membership
  -- in THIS (tenant, product) — checked at enforcement time, not from a
  -- session claim (OWASP: verify membership, not client-supplied roles)
  IF NOT private.member_has_role(p_maker, ARRAY['maker', 'admin']) THEN
    RAISE EXCEPTION 'rbac: actor is not a maker of this tenant/product';
  END IF;

  -- the break must be open; lock it so a concurrent resolution waits
  SELECT payout_id INTO v_payout
    FROM public.payout_recon_breaks
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND break_id = p_break_id AND status = 'open'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'break not found or already resolved';
  END IF;

  -- settle/fail/return are money decisions: terminal evidence is mandatory
  IF p_decision IN ('settle', 'fail', 'return') THEN
    IF v_payout IS NULL THEN
      RAISE EXCEPTION 'money decisions require a break bound to a payout';
    END IF;
    IF NULLIF(p_trace_ref, '') IS NULL THEN
      RAISE EXCEPTION 'settle/fail/return resolutions require trace_ref (terminal evidence)';
    END IF;
  END IF;

  -- evidence is mandatory and must be a non-empty object
  IF p_evidence IS NULL OR jsonb_typeof(p_evidence) <> 'object'
     OR p_evidence = '{}'::jsonb THEN
    RAISE EXCEPTION 'evidence must be a non-empty jsonb object';
  END IF;

  INSERT INTO public.payout_break_resolutions
    (tenant_id, product_id, resolution_id, break_id, intent_version,
     decision, trace_ref, evidence, maker, status)
  VALUES (v_tenant, v_product, v_res, p_break_id, p_intent_version,
          p_decision, p_trace_ref, p_evidence, p_maker, 'proposed');
  RETURN v_res;
END
$fn$;

-- ---------- 2. approve (checker or admin) ----------
-- signature unchanged (V15 4-arg: ttl + optional checker note)
CREATE OR REPLACE FUNCTION private.approve_break_resolution(
  p_resolution_id uuid,
  p_approver text,
  p_ttl_minutes integer,
  p_note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  v_tenant uuid := (current_setting('app.tenant_id', true))::uuid;
  v_product text := current_setting('app.product_id', true);
  v_status text; v_maker text; v_break_id uuid; v_until timestamptz;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant context GUCs are not set';
  END IF;
  IF p_approver IS NULL OR NULLIF(btrim(p_approver), '') IS NULL THEN
    RAISE EXCEPTION 'checker identity is required';
  END IF;
  IF p_ttl_minutes IS NULL OR p_ttl_minutes <= 0 THEN
    RAISE EXCEPTION 'approval ttl must be positive';
  END IF;

  -- RBAC fail-closed (checker/admin)
  IF NOT private.member_has_role(btrim(p_approver), ARRAY['checker', 'admin']) THEN
    RAISE EXCEPTION 'rbac: actor is not a checker of this tenant/product';
  END IF;

  SELECT status, maker, break_id INTO v_status, v_maker, v_break_id
    FROM public.payout_break_resolutions
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND resolution_id = p_resolution_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'resolution not found'; END IF;
  IF v_status <> 'proposed' THEN
    RAISE EXCEPTION 'resolution is not proposed: %', v_status;
  END IF;
  IF btrim(p_approver) = v_maker THEN
    RAISE EXCEPTION 'maker-checker violation: maker cannot approve own resolution';
  END IF;

  -- the break must still be open (it may have been resolved meanwhile)
  IF NOT EXISTS (SELECT 1 FROM public.payout_recon_breaks
                  WHERE tenant_id = v_tenant AND product_id = v_product
                    AND break_id = v_break_id AND status = 'open'
                  FOR UPDATE) THEN
    RAISE EXCEPTION 'break already resolved';
  END IF;

  v_until := clock_timestamp() + make_interval(mins => p_ttl_minutes);
  UPDATE public.payout_break_resolutions
     SET status = 'approved', checker = btrim(p_approver),
         checked_at = clock_timestamp(), approved_until = v_until,
         checker_note = p_note
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND resolution_id = p_resolution_id;
  RETURN jsonb_build_object('resolution_id', p_resolution_id,
                            'approved_until', v_until);
END
$fn$;

-- ---------- 3. apply (operator or admin) ----------
CREATE OR REPLACE FUNCTION private.apply_break_resolution(
  p_resolution_id uuid,
  p_operator text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  v_tenant uuid := (current_setting('app.tenant_id', true))::uuid;
  v_product text := current_setting('app.product_id', true);
  v_res public.payout_break_resolutions%ROWTYPE;
  v_break public.payout_recon_breaks%ROWTYPE;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant context GUCs are not set';
  END IF;

  -- RBAC fail-closed (operator/admin)
  IF NOT private.member_has_role(p_operator, ARRAY['operator', 'admin']) THEN
    RAISE EXCEPTION 'rbac: actor is not an operator of this tenant/product';
  END IF;

  SELECT * INTO v_res FROM public.payout_break_resolutions
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND resolution_id = p_resolution_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'resolution not found'; END IF;
  IF v_res.status <> 'approved' THEN
    RAISE EXCEPTION 'resolution is not approved: %', v_res.status;
  END IF;
  IF clock_timestamp() >= v_res.approved_until THEN
    RAISE EXCEPTION 'approval expired — propose again';
  END IF;

  SELECT * INTO v_break FROM public.payout_recon_breaks
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND break_id = v_res.break_id
   FOR UPDATE;
  IF NOT FOUND OR v_break.status <> 'open' THEN
    RAISE EXCEPTION 'break already resolved';
  END IF;

  -- money decisions go through the SAME governed transition functions as
  -- any other actor — no side doors; a refused transition rolls the whole
  -- resolution back (fail-closed)
  IF v_res.decision = 'settle' THEN
    PERFORM private.apply_payout_transition(v_break.payout_id, 'settle',
      v_res.checker, jsonb_build_object('trace_ref', v_res.trace_ref,
                                        'resolution_id', v_res.resolution_id));
  ELSIF v_res.decision = 'fail' THEN
    PERFORM private.apply_payout_transition(v_break.payout_id, 'fail',
      v_res.checker, jsonb_build_object('trace_ref', v_res.trace_ref,
                                        'resolution_id', v_res.resolution_id));
  ELSIF v_res.decision = 'return' THEN
    PERFORM private.apply_payout_transition(v_break.payout_id, 'return',
      v_res.checker, jsonb_build_object('return_ref', v_res.trace_ref,
                                        'resolution_id', v_res.resolution_id));
  END IF;

  UPDATE public.payout_recon_breaks
     SET status = 'resolved', resolved_at = clock_timestamp(),
         resolution = jsonb_build_object(
           'resolution_id', v_res.resolution_id,
           'decision', v_res.decision,
           'trace_ref', v_res.trace_ref,
           'maker', v_res.maker, 'checker', v_res.checker,
           'operator', p_operator)
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND break_id = v_res.break_id;

  UPDATE public.payout_break_resolutions
     SET status = 'consumed', consumed_at = clock_timestamp()
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND resolution_id = v_res.resolution_id;

  RETURN jsonb_build_object('resolution_id', v_res.resolution_id,
    'break_id', v_res.break_id, 'decision', v_res.decision,
    'payout_id', v_break.payout_id);
END
$fn$;

-- ---------- 4. reject (maker/checker/operator/admin) ----------
CREATE OR REPLACE FUNCTION private.reject_break_resolution(
  p_resolution_id uuid,
  p_actor text,
  p_reason text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  v_tenant uuid := (current_setting('app.tenant_id', true))::uuid;
  v_product text := current_setting('app.product_id', true);
  v_res public.payout_break_resolutions%ROWTYPE;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant context GUCs are not set';
  END IF;
  IF p_actor IS NULL OR NULLIF(btrim(p_actor), '') IS NULL THEN
    RAISE EXCEPTION 'reject actor identity is required';
  END IF;
  IF p_reason IS NULL OR NULLIF(btrim(p_reason), '') IS NULL THEN
    RAISE EXCEPTION 'reject reason is required (closure without a reason is not auditable)';
  END IF;

  -- RBAC fail-closed: any of the four operational roles may reject
  IF NOT private.member_has_role(btrim(p_actor),
      ARRAY['maker', 'checker', 'operator', 'admin']) THEN
    RAISE EXCEPTION 'rbac: actor holds no operational role in this tenant/product';
  END IF;

  SELECT * INTO v_res FROM public.payout_break_resolutions
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND resolution_id = p_resolution_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'resolution not found'; END IF;
  IF v_res.status NOT IN ('proposed', 'approved') THEN
    RAISE EXCEPTION 'resolution is not rejectable: %', v_res.status;
  END IF;

  UPDATE public.payout_break_resolutions
     SET status = 'rejected',
         rejected_by = btrim(p_actor),
         rejected_at = clock_timestamp(),
         reject_reason = btrim(p_reason)
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND resolution_id = p_resolution_id;
  RETURN jsonb_build_object('resolution_id', p_resolution_id,
                            'status', 'rejected', 'rejected_by', btrim(p_actor));
END
$fn$;

-- ---------- ownership + grants (same layout as V9/V15) ----------
ALTER FUNCTION private.member_has_role(text, text[]) OWNER TO ledger_owner;
ALTER FUNCTION private.propose_break_resolution OWNER TO ledger_owner;
ALTER FUNCTION private.approve_break_resolution(uuid, text, integer, text) OWNER TO ledger_owner;
ALTER FUNCTION private.apply_break_resolution OWNER TO ledger_owner;
ALTER FUNCTION private.reject_break_resolution(uuid, text, text) OWNER TO ledger_owner;

GRANT EXECUTE ON FUNCTION private.propose_break_resolution(uuid, text, text, jsonb, text, integer) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.approve_break_resolution(uuid, text, integer, text) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.apply_break_resolution(uuid, text) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.reject_break_resolution(uuid, text, text) TO ledger_executor;
