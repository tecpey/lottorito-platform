-- V37 — Provider rail-event intake: a durable, idempotent inbox for the
-- payout lifecycle, per LOT-OPS-001 and the g12 slice (closing the loop
-- from "submitted" to terminal states without a second payment).
--
-- Deep-research basis:
--  * seeitflow 2026-12: "verify the webhook; durably persist the event and
--    its provider delivery ID; ACK the provider quickly; then process
--    idempotently" (persist-before-ACK) and guarded transitions so a late
--    PROCESSING event can never regress a settled payout.
--  * CockroachDB payments cookbook: an inbox table keyed by
--    (provider, provider_event_id) makes duplicate processing a no-op;
--    "always ack duplicates with success" — a replay commits, changes
--    nothing, and returns 200; a delayed event applies only if it moves the
--    state FORWARD (compare-and-set on the previous state).
--  * unpay 2026-08: dedupe key = the PROVIDER EVENT id (never the
--    transaction id — one payout produces several events); database unique
--    constraint, not an in-memory cache; contradictory evidence is parked
--    for review, not guessed.
--  * rzifi 2026-11: scheduled sweep for in-transit payouts past their
--    expected window (silence is a normal case, not an exception).
--
-- Invariants:
--   * every accepted event is stored exactly once (unique per provider+event)
--   * duplicates ACK 200 and change nothing
--   * a stale/regressive event is STORED but NOT applied (audit keeps it)
--   * the inbox is provider-scoped and tenant-scoped by RLS (session identity)

CREATE TABLE IF NOT EXISTS public.payout_rail_events (
  tenant_id     uuid        NOT NULL,
  product_id    text        NOT NULL,
  event_id      uuid        NOT NULL,          -- local intake id
  provider      text        NOT NULL,          -- rail name: 'manual', 'psp_x', ...
  provider_event_id text    NOT NULL,          -- provider's event identifier
  payout_id     uuid        NOT NULL,          -- target instruction
  event_kind    text        NOT NULL,          -- ack|settle|fail|return|cancel
  provider_status_at timestamptz,
  payload       jsonb       NOT NULL,          -- raw verified payload (audit)
  received_by   text        NOT NULL,          -- claimed actor
  received_sess text        NOT NULL,          -- real session_user at intake
  received_at   timestamptz NOT NULL DEFAULT now(),
  processed_at  timestamptz,                   -- NULL = pending
  process_state text        NOT NULL DEFAULT 'pending',  -- pending|applied|stale|contradictory
  process_detail jsonb      NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (tenant_id, product_id, event_id),
  CONSTRAINT pre_provider_event UNIQUE (tenant_id, product_id, provider, provider_event_id),
  CONSTRAINT pre_event_kind CHECK (event_kind IN ('approve','submit','ack','settle','fail','return','cancel')),
  CONSTRAINT pre_payout_fk FOREIGN KEY (tenant_id, product_id, payout_id)
    REFERENCES public.payout_instructions (tenant_id, product_id, payout_id)
);

-- the pending queue scan
CREATE INDEX IF NOT EXISTS pre_pending_idx
  ON public.payout_rail_events (tenant_id, product_id, process_state, received_at)
  WHERE process_state = 'pending';

-- RLS: session-identity keyed (V32/V36 shape)
ALTER TABLE public.payout_rail_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_rail_events OWNER TO ledger_owner;

CREATE POLICY payout_rail_events_tenant_v37 ON public.payout_rail_events FOR ALL
  USING (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id())
  WITH CHECK (tenant_id = private_creds.resolve_tenant_id()
     AND product_id = private_creds.resolve_product_id());

-- ---------------------------------------------------------------------------
-- Access + provisioning extension (V34/V35/V36 shape)
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE ON TABLE public.payout_rail_events TO creds_owner WITH GRANT OPTION;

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
    -- rail event intake surface (V37)
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'payout_rail_events', v_role);

    RETURN v_role;
END$$;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT role_name FROM private_creds.tenant_role_map
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.payout_rail_events TO %I', r.role_name);
  END LOOP;
END
$$;
