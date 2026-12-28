-- V42 — destination-level maker-checker (LOT-ENG-PAYOUT-024 / LDR-143)
--
-- Gap found in the LOT-ENG-PAYOUT-023 deep-dive (stage 51, step 3): the
-- maker-checker invariant ("whoever verifies a destination cannot approve
-- it") existed ONLY for payout instructions (V6 apply_payout_transition:
-- requester ≠ approver). At the DESTINATION level any actor could verify
-- AND approve the same destination — a single compromised/oppressed account
-- could push its own bank details through unchallenged.
--
-- Fix, mirroring the V6 payout guard byte-for-byte in spirit:
--   * the 'approve' destination event requires a DIFFERENT actor than the
--     actor of the most recent successful 'verify' on that destination
--     (payout_destination_transitions is the audit source — immutable,
--     V6 trigger-protected);
--   * re-verify after ANY details change is already forced (update_details
--     clears verified_at in V6) — this migration only closes the ACTOR gap;
--   * applies to fresh approvals; history is untouched (no retroactive
--     rewriting of recorded transitions).
--
-- Fail-closed behaviour: if no verify transition exists the approve is
-- already rejected by V6 (verified_at IS NULL) — this migration adds the
-- ACTOR separation on top, without weakening any existing rule.

CREATE TABLE IF NOT EXISTS private.mig_marker_v42 (id int PRIMARY KEY);

DO $mig$
BEGIN
  IF EXISTS (SELECT 1 FROM private.mig_marker_v42 WHERE id = 1) THEN
    RAISE NOTICE 'V42 already applied — skipping';
    RETURN;
  END IF;

  CREATE OR REPLACE FUNCTION private.apply_destination_transition(
    p_destination_id uuid,
    p_event text,
    p_actor text,
    p_detail jsonb DEFAULT '{}'::jsonb
  ) RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, private
  AS $fn$
  DECLARE
    v_tenant uuid := (current_setting('app.tenant_id', true))::uuid;
    v_product text := current_setting('app.product_id', true);
    v_from text; v_to text; v_seq bigint; v_fp text;
    v_verifier text;
  BEGIN
    IF v_tenant IS NULL OR v_product IS NULL THEN
      RAISE EXCEPTION 'tenant context GUCs are not set';
    END IF;
    SELECT status, fingerprint INTO v_from, v_fp
      FROM public.payout_destinations
     WHERE tenant_id = v_tenant AND product_id = v_product
       AND destination_id = p_destination_id
     FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'destination not found'; END IF;

    SELECT to_status INTO v_to FROM private.payout_destination_rules
     WHERE from_status = v_from AND event = p_event;
    IF v_to IS NULL THEN
      RAISE EXCEPTION 'destination transition not allowed: % from %', p_event, v_from;
    END IF;

    IF p_event = 'approve' AND (SELECT verified_at FROM public.payout_destinations
        WHERE tenant_id = v_tenant AND product_id = v_product
          AND destination_id = p_destination_id) IS NULL THEN
      RAISE EXCEPTION 'destination must be verified before approval';
    END IF;

    -- destination-level maker-checker (V42): the approver must differ from
    -- the actor of the LAST recorded 'verify' on this destination. The
    -- transitions table is the immutable audit source (V6 triggers forbid
    -- UPDATE/DELETE), so the check cannot be gamed by editing history.
    IF p_event = 'approve' THEN
      SELECT actor INTO v_verifier
        FROM public.payout_destination_transitions
       WHERE tenant_id = v_tenant AND product_id = v_product
         AND destination_id = p_destination_id AND event = 'verify'
       ORDER BY seq DESC
       LIMIT 1;
      IF v_verifier IS NOT NULL AND v_verifier = p_actor THEN
        RAISE EXCEPTION 'maker-checker violation: the verifier of this destination cannot also approve it';
      END IF;
    END IF;

    SELECT COALESCE(max(seq), 0) + 1 INTO v_seq
      FROM public.payout_destination_transitions
     WHERE tenant_id = v_tenant AND product_id = v_product
       AND destination_id = p_destination_id;

    IF p_event = 'update_details' THEN
      IF p_detail->'details' IS NULL THEN
        RAISE EXCEPTION 'update_details requires new details';
      END IF;
      v_fp := encode(sha256(convert_to(p_detail->>'details' || v_tenant::text || v_product, 'UTF8')), 'hex');
      UPDATE public.payout_destinations
         SET status = v_to,  -- V42 fix: honor the rule table (V6 left the status unchanged after update_details)
             details = p_detail->'details', fingerprint = v_fp,
             verified_at = NULL, updated_at = clock_timestamp()
       WHERE tenant_id = v_tenant AND product_id = v_product
         AND destination_id = p_destination_id;
    ELSE
      UPDATE public.payout_destinations
         SET status = v_to,
             verified_at = CASE WHEN p_event = 'verify' THEN clock_timestamp()
                                WHEN p_event = 'approve' THEN verified_at
                                ELSE NULL END,
             updated_at = clock_timestamp()
       WHERE tenant_id = v_tenant AND product_id = v_product
         AND destination_id = p_destination_id;
    END IF;

    INSERT INTO public.payout_destination_transitions
      (tenant_id, product_id, destination_id, seq, from_status, event, to_status, actor, detail)
    VALUES (v_tenant, v_product, p_destination_id, v_seq, v_from, p_event, v_to, p_actor, p_detail);
    RETURN v_to;
  END
  $fn$;

  INSERT INTO private.mig_marker_v42 VALUES (1);
END
$mig$;

ALTER FUNCTION private.apply_destination_transition OWNER TO ledger_owner;
GRANT EXECUTE ON FUNCTION private.apply_destination_transition(uuid, text, text, jsonb) TO ledger_executor;
