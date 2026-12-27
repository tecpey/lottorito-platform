-- V33 — Commission engine tables (g10, LOT-ENG-COMM-001 v1 implementation slice).
--
-- Implements the accepted design contract: immutable commission EVENTS with a
-- draft -> earned -> applied -> clawed_back lifecycle, period-scoped
-- deterministic idempotency keys (the DB is the arbiter), versioned
-- attribution rules, append-only transitions audit, session-identity RLS in
-- the V32 shape. Commissions are the INPUT to payout — this migration never
-- touches payout/ledger state; posting happens through the existing
-- post_journal P-02 path at apply time (application-side, single transaction).
--
-- Idempotency key (D3): sha256 over the canonical string
--   tenant|product|attribution_id|rule_version|period_id|payee_role|payee_ref
-- enforced by a UNIQUE constraint — duplicate ingest of the same conversion
-- is a read-and-keep, never a second event. Identical fees in DIFFERENT
-- periods are not duplicates (period_id is in the key).
--
-- Append-only (D2/D7): a trigger forbids UPDATE/DELETE on events except the
-- status-transition function path, which itself only flips status columns via
-- the private_commission domain functions (SECURITY DEFINER, owned by
-- ledger_owner, session-actor verified — V23 pattern).

CREATE TABLE IF NOT EXISTS public.attribution_rules (
  tenant_id     uuid        NOT NULL,
  product_id    text        NOT NULL,
  version       integer     NOT NULL,
  definition    jsonb       NOT NULL,
  active        boolean     NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, product_id, version),
  CONSTRAINT attribution_rules_definition_object CHECK (jsonb_typeof(definition) = 'object')
);

CREATE TABLE IF NOT EXISTS public.commission_events (
  event_id        uuid        NOT NULL DEFAULT gen_random_uuid(),
  tenant_id       uuid        NOT NULL,
  product_id      text        NOT NULL,
  attribution_id  text        NOT NULL,
  rule_version    integer     NOT NULL,
  period_id       text        NOT NULL,
  payee_role      text        NOT NULL,
  payee_ref       text        NOT NULL,
  amount_minor    numeric(38,0) NOT NULL,
  currency_code   text        NOT NULL,
  status          text        NOT NULL DEFAULT 'draft',
  idempotency_key text        NOT NULL,
  origin_ref      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, product_id, event_id),
  CONSTRAINT commission_events_amount_positive CHECK (amount_minor > 0),
  CONSTRAINT commission_events_currency_iso CHECK (currency_code ~ '^[A-Z]{3}$'),
  CONSTRAINT commission_events_status CHECK (status IN ('draft','earned','applied','clawed_back')),
  CONSTRAINT commission_events_rule_fk FOREIGN KEY (tenant_id, product_id, rule_version)
    REFERENCES public.attribution_rules (tenant_id, product_id, version),
  CONSTRAINT commission_events_idem_unique UNIQUE (tenant_id, product_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS public.commission_transitions (
  tenant_id     uuid        NOT NULL,
  product_id    text        NOT NULL,
  event_id      uuid        NOT NULL,
  from_status   text        NOT NULL,
  to_status     text        NOT NULL,
  actor         text        NOT NULL,
  session_actor text        NOT NULL,
  reason        text,
  occurred_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, product_id, event_id, occurred_at, to_status, actor)
);

CREATE INDEX IF NOT EXISTS commission_events_attribution_idx
  ON public.commission_events (tenant_id, product_id, attribution_id);

-- RLS: session-identity keyed (V32 shape policies below need this).
-- FORCE is NOT used: the V18 pattern relies on the table OWNER (ledger_owner)
-- running the SECURITY DEFINER domain functions, and owners bypass RLS
-- without FORCE. Tenant roles are non-owner (NOSUPERUSER, NOBYPASSRLS), so
-- RLS still applies to every tenant session.
ALTER TABLE public.commission_events      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attribution_rules      ENABLE ROW LEVEL SECURITY;

-- V18 pattern: the SECURITY DEFINER domain path runs as ledger_owner
ALTER TABLE public.commission_events      OWNER TO ledger_owner;
ALTER TABLE public.commission_transitions OWNER TO ledger_owner;
ALTER TABLE public.attribution_rules      OWNER TO ledger_owner;

-- Append-only guard: commission_events rows are never updated or deleted in
-- place. Status changes happen ONLY through private_commission.set_status,
-- which is SECURITY DEFINER owned by ledger_owner and excluded here via the
-- role check (same immutability pattern as V18's audit trigger).
CREATE OR REPLACE FUNCTION private.commission_events_append_only()
RETURNS trigger
LANGUAGE plpgsql
-- deliberately INVOKER-rights: current_user must be the REAL session user —
-- under SECURITY DEFINER it would always be ledger_owner and the guard would
-- never fire (probe-proven defect during this slice's e2e run).
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  IF current_user IN ('ledger_owner', 'postgres') THEN
    RETURN COALESCE(NEW, OLD);  -- domain-function path only
  END IF;
  RAISE EXCEPTION 'commission_events are append-only; use the commission domain functions'
    USING ERRCODE = 'P0001';
END
$fn$;

DROP TRIGGER IF EXISTS commission_events_append_only_trg ON public.commission_events;
CREATE TRIGGER commission_events_append_only_trg
  BEFORE UPDATE OR DELETE ON public.commission_events
  FOR EACH ROW EXECUTE FUNCTION private.commission_events_append_only();

-- Transitions are strictly append-only for everyone.
CREATE OR REPLACE FUNCTION private.commission_transitions_append_only()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  RAISE EXCEPTION 'commission_transitions are append-only' USING ERRCODE = 'P0001';
END
$fn$;

DROP TRIGGER IF EXISTS commission_transitions_append_only_trg ON public.commission_transitions;
CREATE TRIGGER commission_transitions_append_only_trg
  BEFORE UPDATE OR DELETE ON public.commission_transitions
  FOR EACH ROW EXECUTE FUNCTION private.commission_transitions_append_only();

CREATE SCHEMA IF NOT EXISTS private_commission;

-- Session-actor recording, V23 pattern (audit answers WHO REALLY acted).
CREATE OR REPLACE FUNCTION private_commission.set_status(
  p_event uuid,
  p_from  text,
  p_to    text,
  p_actor text,
  p_reason text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $fn$
DECLARE
  v_session text := session_user;
  v_tenant uuid;
  v_product text;
  v_caller_tenant uuid := private_creds.resolve_tenant_id();
  v_caller_product text := private_creds.resolve_product_id();
BEGIN
  -- CROSS-TENANT GUARD: ledger_owner bypasses RLS (owner, no FORCE — the
  -- V18 pattern), so the session-identity check here is the boundary.
  -- Fail closed when the caller's resolved (tenant, product) does not own
  -- the event. session_user cannot be forged; the app GUCs are irrelevant.
  IF v_caller_tenant IS NULL OR v_caller_product IS NULL
     OR v_caller_tenant <> (SELECT tenant_id FROM public.commission_events WHERE event_id = p_event)
     OR v_caller_product <> (SELECT product_id FROM public.commission_events WHERE event_id = p_event) THEN
    RAISE EXCEPTION 'commission event not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT tenant_id, product_id INTO v_tenant, v_product
    FROM public.commission_events WHERE event_id = p_event;
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'commission event not found' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.commission_events
     SET status = p_to
   WHERE event_id = p_event AND status = p_from;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'commission status transition % -> % is not valid for event %',
      p_from, p_to, p_event USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.commission_transitions
    (tenant_id, product_id, event_id, from_status, to_status, actor, session_actor, reason)
  VALUES (v_tenant, v_product, p_event, p_from, p_to, p_actor, v_session, p_reason);
END
$fn$;
ALTER FUNCTION private_commission.set_status(uuid, text, text, text, text) OWNER TO ledger_owner;

-- ---------------------------------------------------------------------------
-- Access: the tenant role gets session-identity RLS policies (V32 shape —
-- trust root is session_user, never a client-settable GUC) and the
-- domain functions; creds_owner gets GRANT OPTION for future provisioning.
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('commission_events',     'ALL'),
      ('commission_transitions','SELECT'),
      ('attribution_rules',     'ALL')
    ) AS t(tbl, act)
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',
                   r.tbl || '_tenant_v33', r.tbl);
    IF r.act = 'ALL' THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL
           USING (tenant_id = private_creds.resolve_tenant_id()
              AND product_id = private_creds.resolve_product_id())
           WITH CHECK (tenant_id = private_creds.resolve_tenant_id()
              AND product_id = private_creds.resolve_product_id())',
        r.tbl || '_tenant_v33', r.tbl);
    ELSE
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT
           USING (tenant_id = private_creds.resolve_tenant_id()
              AND product_id = private_creds.resolve_product_id())',
        r.tbl || '_tenant_v33', r.tbl);
    END IF;
  END LOOP;
END
$$;

GRANT USAGE ON SCHEMA private_commission TO creds_owner WITH GRANT OPTION;
GRANT EXECUTE ON FUNCTION private_commission.set_status(uuid, text, text, text, text)
  TO creds_owner WITH GRANT OPTION;
GRANT SELECT, INSERT, UPDATE ON TABLE public.commission_events   TO creds_owner WITH GRANT OPTION;
GRANT SELECT ON TABLE public.commission_transitions              TO creds_owner WITH GRANT OPTION;
GRANT SELECT, INSERT, UPDATE ON TABLE public.attribution_rules   TO creds_owner WITH GRANT OPTION;

-- Extension of provision_tenant_role: exact V31 body + commission grants for
-- FUTURE roles (the same V30/V31 extension pattern; existing roles get the
-- grants via the backfill below).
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
        -- NOLOGIN: credential issuance (password) is a production secret-manager
        -- concern and is explicitly out of scope for this slice (LOT-OPS-006).
        EXECUTE format(
            'CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS',
            v_role);
    END IF;

    -- privileges through the role itself; never identity-sharing memberships
    EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'ledger_accounts',      v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'financial_effects',   v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'posting_requests',    v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'ledger_journals',     v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO %I', 'ledger_lines',        v_role);
    -- outbox is evidence: read-only for tenant roles (rows are born via
    -- post_journal SECURITY DEFINER, never hand-inserted)
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'ledger_outbox', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.post_journal(text, uuid, uuid, jsonb) TO %I', v_role);
    -- V30: payout surface — same privilege shape V6 gives ledger_executor;
    -- tenant isolation stays with RLS (payout_*_tenant_v30 policies above)
    -- and the V6 immutable-state triggers still reject direct state writes.
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'payout_destinations',  v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'payout_instructions',  v_role);
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'payout_destination_transitions', v_role);
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'payout_instruction_transitions', v_role);
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'payout_approvals', v_role);
    -- state transitions go through the SECURITY DEFINER domain functions
    -- (owner ledger_owner) — the tenant role may EXECUTE them, never own them
    EXECUTE format('GRANT USAGE ON SCHEMA private TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.apply_destination_transition(uuid, text, text, jsonb) TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.apply_payout_transition(uuid, text, text, jsonb) TO %I', v_role);

    -- V31: membership surface — EXECUTE on the SECURITY DEFINER domain
    -- functions (owner ledger_owner); the V18/V23 guards (self-grant, maker
    -- violation, lockout) remain the security boundary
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

    -- commission surface (V33): tables + domain function
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'commission_events', v_role);
    EXECUTE format('GRANT SELECT ON TABLE %I TO %I', 'commission_transitions', v_role);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE %I TO %I', 'attribution_rules', v_role);
    EXECUTE format('GRANT USAGE ON SCHEMA private_commission TO %I', v_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.set_status(uuid, text, text, text, text) TO %I', v_role);

    RETURN v_role;
END$$;

-- Backfill: EXISTING roles (created by earlier migrations) receive the
-- commission grants — the provision function above only covers future ones.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT role_name FROM private_creds.tenant_role_map
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.commission_events TO %I', r.role_name);
    EXECUTE format('GRANT SELECT ON TABLE public.commission_transitions TO %I', r.role_name);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.attribution_rules TO %I', r.role_name);
    EXECUTE format('GRANT USAGE ON SCHEMA private_commission TO %I', r.role_name);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private_commission.set_status(uuid, text, text, text, text) TO %I', r.role_name);
  END LOOP;
END
$$;
