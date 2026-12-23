-- Lottorito platform outbox delivery baseline (V3)
-- Planned extraction from prototype P-03D (CI-verified, 22 tests green)
-- per LOT-OPS-005 next-slice order and LOT-TECH-ADR-002 ADR-003 (Stage A).
-- Delivery semantics: at-least-once with lease + fencing token
-- (lease_token regenerated per claim; ack/nack accepted only for the
-- current lease), bounded attempts with dead-letter quarantine,
-- consumer inbox idempotency (one economic effect per consumer/event).
--
-- Identity deviation from P-03D (documented): tenant AND product are read
-- from the per-transaction GUCs 'app.tenant_id' / 'app.product_id' set by
-- the session-verified tenant pool; P-03D mapped tenants via per-tenant
-- LOGIN roles (session_user). Per-tenant DB roles remain the recorded
-- production hardening gate (P-01 release blocker).
--
-- Delivery state extends the V2 ledger_outbox (same transaction write):
-- rows are inserted by a trigger when a journal posts, so the outbox and
-- its delivery state can never diverge at birth.

-- ---------- roles (idempotent, least privilege) ----------
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'outbox_owner') THEN
    CREATE ROLE outbox_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'outbox_executor') THEN
    CREATE ROLE outbox_executor NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$roles$;

-- ---------- delivery state for V2 ledger_outbox ----------
CREATE TABLE IF NOT EXISTS public.outbox_delivery_state (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent','lottery')),
  event_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','leased','published','dead')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 20),
  available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_owner text,
  lease_token uuid,
  lease_until timestamptz,
  published_at timestamptz,
  last_error text,
  PRIMARY KEY (tenant_id, product_id, event_id),
  FOREIGN KEY (tenant_id, product_id, event_id)
    REFERENCES public.ledger_outbox (tenant_id, product_id, event_id),
  CHECK ((status='leased' AND lease_owner IS NOT NULL AND lease_token IS NOT NULL AND lease_until IS NOT NULL)
      OR (status<>'leased' AND lease_owner IS NULL AND lease_token IS NULL AND lease_until IS NULL)),
  CHECK ((status='published') = (published_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS outbox_delivery_claim_idx
  ON public.outbox_delivery_state (tenant_id, product_id, status, available_at, event_id);

-- delivery state is born with the outbox row (same transaction, cannot diverge)
-- SECURITY DEFINER owned by ledger_owner: the spawn fires inside the
-- post_journal SECURITY DEFINER context (ledger_executor), which must not
-- hold direct DML rights on delivery state — least privilege preserved.
CREATE OR REPLACE FUNCTION private.spawn_outbox_delivery_state()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $trigger$
BEGIN
  INSERT INTO public.outbox_delivery_state (tenant_id, product_id, event_id)
  VALUES (NEW.tenant_id, NEW.product_id, NEW.event_id)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END
$trigger$;

ALTER FUNCTION private.spawn_outbox_delivery_state() OWNER TO outbox_owner;
REVOKE ALL ON FUNCTION private.spawn_outbox_delivery_state() FROM PUBLIC;

DROP TRIGGER IF EXISTS ledger_outbox_spawn_delivery ON public.ledger_outbox;
CREATE TRIGGER ledger_outbox_spawn_delivery
  AFTER INSERT ON public.ledger_outbox
  FOR EACH ROW EXECUTE FUNCTION private.spawn_outbox_delivery_state();

-- ---------- consumer inbox/effects (idempotent consumption) ----------
CREATE TABLE IF NOT EXISTS public.consumer_inbox (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent','lottery')),
  consumer_name text NOT NULL CHECK (consumer_name ~ '^[A-Za-z0-9._:-]{1,80}$'),
  event_id uuid NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, consumer_name, event_id),
  FOREIGN KEY (tenant_id, product_id, event_id)
    REFERENCES public.ledger_outbox (tenant_id, product_id, event_id)
);
CREATE TABLE IF NOT EXISTS public.consumer_effects (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL,
  consumer_name text NOT NULL,
  event_id uuid NOT NULL,
  payload jsonb NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, consumer_name, event_id),
  FOREIGN KEY (tenant_id, product_id, consumer_name, event_id)
    REFERENCES public.consumer_inbox (tenant_id, product_id, consumer_name, event_id)
);

-- immutability: outbox evidence and consumer receipts are append-only
CREATE OR REPLACE FUNCTION private.reject_outbox_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $rej$
BEGIN
  RAISE EXCEPTION 'immutable outbox record' USING ERRCODE = '55000';
END
$rej$;

DROP TRIGGER IF EXISTS consumer_inbox_immutable ON public.consumer_inbox;
CREATE TRIGGER consumer_inbox_immutable BEFORE UPDATE OR DELETE ON public.consumer_inbox
  FOR EACH ROW EXECUTE FUNCTION private.reject_outbox_mutation();
DROP TRIGGER IF EXISTS consumer_effects_immutable ON public.consumer_effects;
CREATE TRIGGER consumer_effects_immutable BEFORE UPDATE OR DELETE ON public.consumer_effects
  FOR EACH ROW EXECUTE FUNCTION private.reject_outbox_mutation();

-- ---------- RLS (defense-in-depth, GUC-based) ----------
ALTER TABLE public.outbox_delivery_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbox_delivery_state FORCE ROW LEVEL SECURITY;
ALTER TABLE public.consumer_inbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consumer_inbox FORCE ROW LEVEL SECURITY;
ALTER TABLE public.consumer_effects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consumer_effects FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS outbox_delivery_tenant_policy ON public.outbox_delivery_state;
CREATE POLICY outbox_delivery_tenant_policy ON public.outbox_delivery_state FOR ALL TO outbox_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
-- spawn-time policy: fires only inside the post_journal transaction where
-- the GUC tenant/product context is set, so isolation is preserved.
DROP POLICY IF EXISTS outbox_delivery_spawn_policy ON public.outbox_delivery_state;
CREATE POLICY outbox_delivery_spawn_policy ON public.outbox_delivery_state FOR ALL TO outbox_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
DROP POLICY IF EXISTS consumer_inbox_tenant_policy ON public.consumer_inbox;
CREATE POLICY consumer_inbox_tenant_policy ON public.consumer_inbox FOR ALL TO outbox_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
DROP POLICY IF EXISTS consumer_effects_tenant_policy ON public.consumer_effects;
CREATE POLICY consumer_effects_tenant_policy ON public.consumer_effects FOR ALL TO outbox_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));

GRANT SELECT ON public.ledger_outbox TO outbox_executor;
-- read-only policy so the delivery executor can join the outbox events
-- (write path stays with ledger_executor only)
DROP POLICY IF EXISTS ledger_outbox_delivery_read_policy ON public.ledger_outbox;
CREATE POLICY ledger_outbox_delivery_read_policy ON public.ledger_outbox FOR SELECT TO outbox_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
GRANT SELECT, UPDATE, INSERT ON public.outbox_delivery_state TO outbox_executor;
GRANT INSERT ON public.outbox_delivery_state TO outbox_owner; -- spawn trigger only
GRANT SELECT, INSERT ON public.consumer_inbox TO outbox_executor;
GRANT SELECT, INSERT ON public.consumer_effects TO outbox_executor;
GRANT USAGE ON SCHEMA private TO outbox_executor;

-- ---------- delivery functions (adapted from P-03D) ----------
CREATE FUNCTION public.claim_outbox_events(p_batch_size integer,p_lease_seconds integer,p_worker_id text)
RETURNS TABLE(event_id uuid,aggregate_id uuid,event_type text,payload jsonb,attempt integer,lease_token uuid,lease_until timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private,pg_temp
AS $fn$
DECLARE v_tenant uuid; v_product text;
BEGIN
 v_tenant:=(current_setting('app.tenant_id', true))::uuid;
 v_product:=current_setting('app.product_id', true);
 IF v_tenant IS NULL OR v_product IS NULL THEN RAISE EXCEPTION 'database identity is not mapped to a tenant' USING ERRCODE='42501'; END IF;
 IF p_batch_size IS NULL OR p_batch_size<1 OR p_batch_size>100 OR p_lease_seconds IS NULL OR p_lease_seconds<1 OR p_lease_seconds>300 OR p_worker_id IS NULL OR p_worker_id !~ '^[A-Za-z0-9._:-]{1,80}$' THEN
  RAISE EXCEPTION 'invalid outbox claim parameters' USING ERRCODE='22023';
 END IF;
 UPDATE public.outbox_delivery_state d SET status='dead',lease_owner=NULL,lease_token=NULL,lease_until=NULL,last_error='lease expired after maximum attempts'
 WHERE d.tenant_id=v_tenant AND d.product_id=v_product AND d.status='leased' AND d.lease_until<=clock_timestamp() AND d.attempts>=d.max_attempts;
 RETURN QUERY
 WITH candidates AS (
  SELECT d.tenant_id,d.event_id FROM public.outbox_delivery_state d
  WHERE d.tenant_id=v_tenant AND d.product_id=v_product AND d.attempts<d.max_attempts
   AND ((d.status='pending' AND d.available_at<=clock_timestamp()) OR (d.status='leased' AND d.lease_until<=clock_timestamp()))
  ORDER BY d.available_at,d.event_id FOR UPDATE SKIP LOCKED LIMIT p_batch_size
 ), claimed AS (
  UPDATE public.outbox_delivery_state d
  SET status='leased',attempts=d.attempts+1,lease_owner=p_worker_id,lease_token=gen_random_uuid(),
      lease_until=clock_timestamp()+make_interval(secs=>p_lease_seconds),published_at=NULL
  FROM candidates c WHERE d.tenant_id=c.tenant_id AND d.event_id=c.event_id
  RETURNING d.tenant_id,d.event_id,d.attempts,d.lease_token,d.lease_until
 )
 SELECT e.event_id,(e.payload->>'journal_id')::uuid AS aggregate_id,e.event_type,e.payload,c.attempts,c.lease_token,c.lease_until
 FROM claimed c JOIN public.ledger_outbox e ON e.tenant_id=c.tenant_id AND e.product_id=v_product AND e.event_id=c.event_id
 ORDER BY e.created_at,e.event_id;
END
$fn$;

CREATE FUNCTION public.ack_outbox_event(p_event_id uuid,p_lease_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private,pg_temp
AS $fn$
DECLARE v_tenant uuid; v_product text; v_count integer;
BEGIN
 v_tenant:=(current_setting('app.tenant_id', true))::uuid;
 v_product:=current_setting('app.product_id', true);
 IF v_tenant IS NULL OR p_event_id IS NULL OR p_lease_token IS NULL THEN RAISE EXCEPTION 'invalid acknowledgement' USING ERRCODE='22023'; END IF;
 UPDATE public.outbox_delivery_state SET status='published',published_at=clock_timestamp(),lease_owner=NULL,lease_token=NULL,lease_until=NULL,last_error=NULL
 WHERE tenant_id=v_tenant AND product_id=v_product AND event_id=p_event_id AND status='leased' AND lease_token=p_lease_token AND lease_until>clock_timestamp();
 GET DIAGNOSTICS v_count=ROW_COUNT;
 RETURN v_count=1;
END
$fn$;

CREATE FUNCTION public.nack_outbox_event(p_event_id uuid,p_lease_token uuid,p_error text,p_retry_seconds integer)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private,pg_temp
AS $fn$
DECLARE v_tenant uuid; v_product text; v_status text; v_attempts integer; v_max integer;
BEGIN
 v_tenant:=(current_setting('app.tenant_id', true))::uuid;
 v_product:=current_setting('app.product_id', true);
 IF v_tenant IS NULL OR p_event_id IS NULL OR p_lease_token IS NULL OR p_retry_seconds IS NULL OR p_retry_seconds<0 OR p_retry_seconds>86400 THEN RAISE EXCEPTION 'invalid negative acknowledgement' USING ERRCODE='22023'; END IF;
 SELECT attempts,max_attempts INTO v_attempts,v_max FROM public.outbox_delivery_state
 WHERE tenant_id=v_tenant AND product_id=v_product AND event_id=p_event_id AND status='leased' AND lease_token=p_lease_token AND lease_until>clock_timestamp()
 FOR UPDATE;
 IF NOT FOUND THEN RETURN 'stale'; END IF;
 v_status:=CASE WHEN v_attempts>=v_max THEN 'dead' ELSE 'pending' END;
 UPDATE public.outbox_delivery_state SET status=v_status,available_at=clock_timestamp()+make_interval(secs=>p_retry_seconds),
  lease_owner=NULL,lease_token=NULL,lease_until=NULL,last_error=left(COALESCE(p_error,'delivery failed'),1000)
 WHERE tenant_id=v_tenant AND product_id=v_product AND event_id=p_event_id;
 RETURN v_status;
END
$fn$;

CREATE FUNCTION public.consume_outbox_event(p_consumer_name text,p_event_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,private,pg_temp
AS $fn$
DECLARE v_tenant uuid; v_product text; v_payload jsonb; v_inserted integer;
BEGIN
 v_tenant:=(current_setting('app.tenant_id', true))::uuid;
 v_product:=current_setting('app.product_id', true);
 IF v_tenant IS NULL OR p_consumer_name IS NULL OR p_consumer_name !~ '^[A-Za-z0-9._:-]{1,80}$' OR p_event_id IS NULL THEN
  RAISE EXCEPTION 'invalid consumer receipt' USING ERRCODE='22023';
 END IF;
 SELECT payload INTO v_payload FROM public.ledger_outbox WHERE tenant_id=v_tenant AND product_id=v_product AND event_id=p_event_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'outbox event is unavailable' USING ERRCODE='P0002'; END IF;
 INSERT INTO public.consumer_inbox(tenant_id,product_id,consumer_name,event_id) VALUES(v_tenant,v_product,p_consumer_name,p_event_id) ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS v_inserted=ROW_COUNT;
 IF v_inserted=0 THEN RETURN false; END IF;
 INSERT INTO public.consumer_effects(tenant_id,product_id,consumer_name,event_id,payload) VALUES(v_tenant,v_product,p_consumer_name,p_event_id,v_payload);
 RETURN true;
END
$fn$;

ALTER FUNCTION public.claim_outbox_events(integer,integer,text) OWNER TO outbox_executor;
ALTER FUNCTION public.ack_outbox_event(uuid,uuid) OWNER TO outbox_executor;
ALTER FUNCTION public.nack_outbox_event(uuid,uuid,text,integer) OWNER TO outbox_executor;
ALTER FUNCTION public.consume_outbox_event(text,uuid) OWNER TO outbox_executor;
REVOKE ALL ON FUNCTION public.claim_outbox_events(integer,integer,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ack_outbox_event(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.nack_outbox_event(uuid,uuid,text,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consume_outbox_event(text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_outbox_events(integer,integer,text) TO lottorito_app, outbox_executor;
GRANT EXECUTE ON FUNCTION public.ack_outbox_event(uuid,uuid) TO lottorito_app, outbox_executor;
GRANT EXECUTE ON FUNCTION public.nack_outbox_event(uuid,uuid,text,integer) TO lottorito_app, outbox_executor;
GRANT EXECUTE ON FUNCTION public.consume_outbox_event(text,uuid) TO lottorito_app, outbox_executor;
