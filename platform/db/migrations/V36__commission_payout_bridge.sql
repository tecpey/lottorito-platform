-- V36 — Commission payout bridge (g10 slice 4): traceable links between
-- immutable commission events and the payout instructions that discharge
-- them.
--
-- Deep-research basis: "every payout line should be traceable back to the
-- commission event that generated it, the rule that priced it, the approval
-- that released it and the rail that settled it" (Track360); "the payout
-- insert and the mark-settled happen in the same transaction" + one payout
-- per party per run with a DB unique constraint as the arbiter (Slemtech
-- batch settlement); "replaying an accounting export must not resend
-- payment" (Vobero).
--
-- Invariants:
--   * a commission event pays out AT MOST ONCE (UNIQUE on event)
--   * the payout idempotency key is deterministic per
--     (tenant, product, payee, currency, run_id) — a re-run of the same run
--     is a read-and-keep, never a second instruction
--   * linked events drop out of payout-ready (the bridge is the only writer,
--     inside ONE transaction with the instruction insert)
--   * clawback of a linked event is rejected — corrections go through the
--     payout lifecycle (cancel/return), never by editing history
--
-- This migration only ADDS a table; commission_events, payout_* and ledger
-- state are untouched.

CREATE TABLE IF NOT EXISTS public.commission_payout_links (
  tenant_id     uuid        NOT NULL,
  product_id    text        NOT NULL,
  event_id      uuid        NOT NULL,
  payout_id     uuid        NOT NULL,
  run_id        text        NOT NULL,          -- caller's batch identifier (period run)
  payee_key     text        NOT NULL,          -- role:ref (aggregation key)
  currency_code text        NOT NULL,
  amount_minor  numeric(38,0) NOT NULL,        -- the event's contribution (audit copy)
  created_by    text        NOT NULL,          -- claimed actor
  created_sess  text        NOT NULL,          -- real session_user
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, product_id, event_id),
  CONSTRAINT cpl_currency_iso CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT cpl_amount_positive CHECK (amount_minor > 0),
  CONSTRAINT cpl_event_fk FOREIGN KEY (tenant_id, product_id, event_id)
    REFERENCES public.commission_events (tenant_id, product_id, event_id)
);

-- "one payout per payee per run" is enforced by the DETERMINISTIC payout
-- idempotency key (sha256 over tenant|product|payee|currency|run) plus the
-- payout_instructions UNIQUE (tenant, product, idempotency_key): the same
-- run+payee ALWAYS resolves to the same payout_id, so every link row of a
-- payee in a run carries that one instruction — no extra unique index here
-- (a (run, payee) unique index would wrongly forbid MULTI-EVENT aggregation,
-- probe-proven: the second link of the same payee violated it).

CREATE INDEX IF NOT EXISTS cpl_payout_idx
  ON public.commission_payout_links (tenant_id, product_id, payout_id);

-- RLS: session-identity keyed (V32 shape), enabled, no FORCE (V18 pattern —
-- the SECURITY DEFINER-free bridge runs as the tenant role, so plain ENABLE
-- is the boundary; owner = ledger_owner for consistency with g10 tables).
ALTER TABLE public.commission_payout_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_payout_links OWNER TO ledger_owner;

CREATE POLICY commission_payout_links_tenant_v36 ON public.commission_payout_links FOR ALL
  USING (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id())
  WITH CHECK (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id());

-- ---------------------------------------------------------------------------
-- Access: V34/V35 shape — creds_owner + provision extension + backfill
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT ON TABLE public.commission_payout_links TO creds_owner WITH GRANT OPTION;

CREATE OR REPLACE FUNCTION private_creds.provision_tenant_role(p_tenant_id uuid, p_product_id text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, private_creds, public
AS $$
DECLARE
    v_role text;
BEGIN
    IF p_tenant_id IS NULL OR p_product_id IS NULL OR btrim(p_product_id) = ''
       OR p_product_id !~ '^[a-z_]{1,26}$' THEN
        RAISE EXCEPTION 'provision_tenant_role: tenant_id and a [a-z_]{1,26} product_id are required'
            USING ERRCODE = '22023';
    END IF;

    v_role := 'lot_' || replace(p_tenant_id::text, '-', '') || '_' || p_product_id;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
        EXECUTE format(
            'CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS',
            v_role);
    END IF;

    EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'ledger_accounts',      v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'financial_effects',   v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'posting_requests',    v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'ledger_journals',     v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'ledger_lines',        v_role);
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'ledger_outbox', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.post_journal(text, uuid, uuid, jsonb) TO %I', v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'payout_destinations',  v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'payout_instructions',  v_role);
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'payout_destination_transitions', v_role);
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'payout_instruction_transitions', v_role);
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'payout_approvals', v_role);
    EXECUTE format('GRANT USAGE ON SCHEMA private TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.apply_destination_transition(uuid, text, text, jsonb) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.apply_payout_transition(uuid, text, text, jsonb) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.propose_member_change(text, text, text, text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.approve_member_change(uuid, text, integer) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.apply_member_change(uuid, text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.reject_member_change(uuid, text, text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.cancel_member_change(uuid, text, text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.list_member_changes(text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.member_ctx() TO %I', v_role);
    INSERT INTO private_creds.tenant_role_map (tenant_id, product_id, role_name)
    VALUES (p_tenant_id, p_product_id, v_role)
    ON CONFLICT (tenant_id, product_id) DO UPDATE SET role_name = EXCLUDED.role_name;

    -- commission surface (V33)
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'commission_events', v_role);
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'commission_transitions', v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'attribution_rules', v_role);
    EXECUTE format('GRANT USAGE ON SCHEMA private_commission TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.set_status(uuid, text, text, text, text) TO %I', v_role);
    -- hold surface (V34)
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'commission_holds', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.place_hold(uuid, text, text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.release_hold(uuid, text) TO %I', v_role);
    -- rule governance surface (V35)
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'commission_earned_proposals', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.create_rule(jsonb, text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.promote_rule(integer, text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.propose_earned(uuid, text, text) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.approve_earned(uuid, text) TO %I', v_role);
    -- payout bridge surface (V36)
    EXECUTE format('GRANT SELECT, INSERT ON TABLE %I TO %I', 'commission_payout_links', v_role);

    RETURN v_role;
END$$;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT role_name FROM private_creds.tenant_role_map
  LOOP
    EXECUTE format('GRANT SELECT, INSERT ON TABLE public.commission_payout_links TO %I', r.role_name);
  END LOOP;
END
$$;
