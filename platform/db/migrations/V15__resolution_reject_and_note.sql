-- V15__resolution_reject_and_note.sql
-- LOT-P2 maker-checker hardening (LDR-099), section 8.2 of the governance
-- directive. Audit findings fixed here:
--   MC-1: the 'rejected' status existed in the CHECK constraint and the
--     guard trigger but was UNREACHABLE — no reject endpoint, no resolver
--     method, no DB function. A bad proposal therefore locked its break
--     FOREVER (the one-OPEN-resolution-per-break partial unique index can
--     only be freed by consuming the proposal — i.e. by executing the very
--     decision that was wrong). Fix: a governed reject path — maker or
--     checker may reject a proposed OR approved resolution WITH a mandatory
--     reason; the reason, actor and time are recorded for auditability.
--   MC-2: the checker's decision REASON was not recorded (evidence is
--     maker-side only). Fix: optional checker_note bound at approval time
--     and immutable afterwards (guard-enforced).
--   MC-3 (runtime, resolver.ts/routes): actor identity fell back to the
--     literal 'unknown' — identity is now fail-closed via requireTenant().
-- Terminal rows (consumed/rejected) are NEVER re-openable; transitions
-- remain one-way and audited.

-- ---------- new columns ----------
ALTER TABLE public.payout_break_resolutions
  ADD COLUMN IF NOT EXISTS checker_note text,
  ADD COLUMN IF NOT EXISTS rejected_by text,
  ADD COLUMN IF NOT EXISTS rejected_at timestamptz,
  ADD COLUMN IF NOT EXISTS reject_reason text;

-- ---------- guard: new transitions + note immutability ----------
CREATE OR REPLACE FUNCTION private.guard_resolution_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $fn$
BEGIN
  IF NEW.break_id IS DISTINCT FROM OLD.break_id
     OR NEW.decision IS DISTINCT FROM OLD.decision
     OR NEW.trace_ref IS DISTINCT FROM OLD.trace_ref
     OR NEW.evidence IS DISTINCT FROM OLD.evidence
     OR NEW.maker IS DISTINCT FROM OLD.maker
     OR NEW.intent_version IS DISTINCT FROM OLD.intent_version THEN
    RAISE EXCEPTION 'resolution intent is immutable — submit a new version instead';
  END IF;
  IF NEW.status = OLD.status THEN
    -- operational-field update on the same status: protected content fields
    -- were verified above; reject fields and the note may only change on
    -- their own transitions (below) — same-status edits of them are refused
    IF NEW.checker_note IS DISTINCT FROM OLD.checker_note
       OR NEW.rejected_by IS DISTINCT FROM OLD.rejected_by
       OR NEW.reject_reason IS DISTINCT FROM OLD.reject_reason THEN
      RAISE EXCEPTION 'resolution decision record is immutable on same-status updates';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status = 'proposed' AND NEW.status IN ('approved', 'rejected') THEN
    IF NEW.status = 'approved' THEN
      IF NEW.checker IS NULL OR NEW.checked_at IS NULL THEN
        RAISE EXCEPTION 'checker and checked_at are required';
      END IF;
      IF NEW.approved_until IS NULL THEN
        RAISE EXCEPTION 'approved_until is required';
      END IF;
      -- MC-2: the note is bound at approval time, once
      RETURN NEW;
    END IF;
    -- MC-1: proposed -> rejected requires the reject record
    IF NEW.rejected_by IS NULL OR NEW.rejected_at IS NULL
       OR NULLIF(NEW.reject_reason, '') IS NULL THEN
      RAISE EXCEPTION 'reject requires rejected_by, rejected_at and a reason';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status = 'approved' AND NEW.status = 'consumed' THEN
    IF NEW.consumed_at IS NULL THEN
      RAISE EXCEPTION 'consumed_at is required';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status = 'approved' AND NEW.status = 'rejected' THEN
    -- MC-1: an approval may be withdrawn/rejected (e.g. after expiry or on
    -- review) — the reject record is mandatory here too
    IF NEW.rejected_by IS NULL OR NEW.rejected_at IS NULL
       OR NULLIF(NEW.reject_reason, '') IS NULL THEN
      RAISE EXCEPTION 'reject requires rejected_by, rejected_at and a reason';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'resolution status transition not allowed: % -> %', OLD.status, NEW.status;
END
$fn$;

-- ---------- reject (maker or checker; reason mandatory) ----------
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
         rejected_by = p_actor,
         rejected_at = clock_timestamp(),
         reject_reason = btrim(p_reason)
   WHERE tenant_id = v_tenant AND product_id = v_product
     AND resolution_id = p_resolution_id;
  RETURN jsonb_build_object('resolution_id', p_resolution_id,
                            'status', 'rejected', 'rejected_by', p_actor);
END
$fn$;

-- ---------- approve: optional checker note bound at approval time ----------
-- signature change: drop the legacy 3-arg function first (42725 safety)
DROP FUNCTION IF EXISTS private.approve_break_resolution(uuid, text, integer);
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

-- ---------- ownership + grants ----------
ALTER FUNCTION private.guard_resolution_transition OWNER TO ledger_owner;
ALTER FUNCTION private.reject_break_resolution(uuid, text, text) OWNER TO ledger_owner;
ALTER FUNCTION private.approve_break_resolution(uuid, text, integer, text) OWNER TO ledger_owner;

GRANT EXECUTE ON FUNCTION private.reject_break_resolution(uuid, text, text) TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.approve_break_resolution(uuid, text, integer, text) TO ledger_executor;
