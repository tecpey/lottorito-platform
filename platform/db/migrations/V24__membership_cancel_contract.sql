-- V24 — membership cancel contract (implements Issue #171; completes the
-- lifecycle documented in the V18 header: "cancel — proposer withdraws a
-- pending change before approval").
--
-- Semantics (additive, mirrors V18/V23 conventions):
--   * only the PROPOSER may cancel their own pending change (inverse of
--     four-eyes: the maker owns the withdrawal), while the change is still
--     in 'proposed' status — an approved change can no longer be withdrawn
--     by the proposer (it must be rejected by another admin, per V18/V23).
--   * the reason is optional but recorded when present.
--   * the same per-(tenant, product) advisory lock from V23 serializes
--     cancel against approve/apply so a cancel racing an approval cannot
--     produce an inconsistent terminal state.
--   * session_user recorded in the audit detail (V23 pattern).

BEGIN;

CREATE OR REPLACE FUNCTION private.cancel_member_change(
  p_change_id uuid,
  p_actor text,
  p_reason text DEFAULT NULL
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
    RAISE EXCEPTION 'cancel actor identity is required';
  END IF;

  -- serialize against approve/apply/reject under the V23 lock
  PERFORM pg_advisory_xact_lock(private.membership_lock_key(v_tenant, v_product));

  SELECT status, proposed_by INTO v_status, v_proposer
    FROM public.tenant_member_changes
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND change_id = p_change_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'change not found'; END IF;

  -- maker ownership: only the proposer may withdraw
  IF btrim(p_actor) <> v_proposer THEN
    RAISE EXCEPTION 'maker violation: only the proposer may cancel a pending change';
  END IF;
  -- withdrawal is only possible before approval
  IF v_status <> 'proposed' THEN
    RAISE EXCEPTION 'change is not cancellable: % (only pending changes can be withdrawn)', v_status;
  END IF;

  UPDATE public.tenant_member_changes
     SET status = 'cancelled'
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND change_id = p_change_id;

  INSERT INTO public.membership_change_audit
    (tenant_id, product_id, change_id, event, actor, detail)
  VALUES (v_tenant, v_product, p_change_id, 'cancelled', btrim(p_actor),
          jsonb_build_object(
            'reason', CASE WHEN p_reason IS NULL THEN NULL ELSE btrim(p_reason) END,
            'session_user', v_session));
  RETURN jsonb_build_object('change_id', p_change_id,
                            'status', 'cancelled', 'cancelled_by', btrim(p_actor));
END
$fn$;

-- ownership + grant (mirror V18/V23 conventions)
ALTER FUNCTION private.cancel_member_change(uuid, text, text) OWNER TO ledger_owner;
GRANT EXECUTE ON FUNCTION private.cancel_member_change(uuid, text, text) TO ledger_executor;

COMMIT;
