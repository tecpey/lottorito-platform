-- V16__outbox_observability_and_requeue.sql
-- LOT-P2 outbox hardening (LDR-100), sections 8.1/8.3 of the governance
-- directive. Audit findings fixed here:
--   OB-1: the dead-letter queue was INVISIBLE — no metrics surface existed,
--     so operators could neither count dead/pending events nor alert on
--     their AGE (the directive: alert on data age, not only job status).
--     Fix: a read-only metrics function returning per-status counts and
--     the oldest pending/dead ages in seconds.
--   OB-2: a dead-lettered event had NO replay path — after a consumer bug
--     was fixed, the poisoned message could never be delivered again (the
--     claim query only scans pending/leased). Fix: an AUDITED requeue
--     function — dead -> pending with attempts reset, gated on a
--     non-blank actor + note, recorded in an append-only audit table
--     (immutable trigger). Only 'dead' rows are requeueable; fencing and
--     delivery semantics are untouched.
--   OB-3 (documentation, relay.ts): honest ordering statement — claim
--     returns events in created_at order but concurrent workers may deliver
--     out of order; at-least-once + consumer-inbox idempotency, NOT
--     ordered delivery, is the contract.
-- These are operational controls; no delivery state machine transition
-- changes (pending/leased/published/dead stay exactly as V3 defined).

-- ---------- append-only requeue audit ----------
CREATE TABLE IF NOT EXISTS public.outbox_requeue_audit (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent','lottery')),
  event_id uuid NOT NULL,
  actor text NOT NULL,
  note text NOT NULL,
  requeued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, event_id, requeued_at)
);
CREATE TRIGGER outbox_requeue_audit_immutable
  BEFORE UPDATE OR DELETE ON public.outbox_requeue_audit
  FOR EACH ROW EXECUTE FUNCTION private.reject_outbox_mutation();

ALTER TABLE public.outbox_requeue_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbox_requeue_audit FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS outbox_requeue_audit_executor_policy ON public.outbox_requeue_audit;
CREATE POLICY outbox_requeue_audit_executor_policy ON public.outbox_requeue_audit FOR ALL TO outbox_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
-- the requeue definer function runs as outbox_owner and writes the audit
DROP POLICY IF EXISTS outbox_requeue_audit_owner_policy ON public.outbox_requeue_audit;
CREATE POLICY outbox_requeue_audit_owner_policy ON public.outbox_requeue_audit FOR ALL TO outbox_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
GRANT SELECT, INSERT ON public.outbox_requeue_audit TO outbox_executor;

-- ---------- read-only observability ----------
CREATE OR REPLACE FUNCTION public.outbox_delivery_metrics()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_tenant uuid := (current_setting('app.tenant_id', true))::uuid;
  v_product text := current_setting('app.product_id', true);
  v jsonb;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'database identity is not mapped to a tenant' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object(
    'pending',   COUNT(*) FILTER (WHERE status = 'pending'),
    'leased',    COUNT(*) FILTER (WHERE status = 'leased'),
    'published', COUNT(*) FILTER (WHERE status = 'published'),
    'dead',      COUNT(*) FILTER (WHERE status = 'dead'),
    'oldest_pending_seconds', COALESCE(FLOOR(EXTRACT(EPOCH FROM
      (clock_timestamp() - MIN(available_at) FILTER (WHERE status = 'pending'))))::int, 0),
    'oldest_dead_seconds', COALESCE(FLOOR(EXTRACT(EPOCH FROM
      (clock_timestamp() - MIN(available_at) FILTER (WHERE status = 'dead'))))::int, 0)
  ) INTO v
  FROM public.outbox_delivery_state
  WHERE tenant_id = v_tenant AND product_id = v_product;
  RETURN v;
END
$fn$;

-- ---------- audited dead-letter requeue ----------
CREATE OR REPLACE FUNCTION public.requeue_dead_outbox_event(p_event_id uuid, p_actor text, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_tenant uuid := (current_setting('app.tenant_id', true))::uuid;
  v_product text := current_setting('app.product_id', true);
  v_status text;
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'database identity is not mapped to a tenant' USING ERRCODE = '42501';
  END IF;
  IF p_actor IS NULL OR NULLIF(btrim(p_actor), '') IS NULL THEN
    RAISE EXCEPTION 'requeue actor identity is required';
  END IF;
  IF p_note IS NULL OR NULLIF(btrim(p_note), '') IS NULL THEN
    RAISE EXCEPTION 'requeue note is required (replay without a recorded reason is not auditable)';
  END IF;

  SELECT status INTO v_status FROM public.outbox_delivery_state
   WHERE tenant_id = v_tenant AND product_id = v_product AND event_id = p_event_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'delivery state not found'; END IF;
  IF v_status <> 'dead' THEN
    RAISE EXCEPTION 'only dead events are requeueable: %', v_status;
  END IF;

  UPDATE public.outbox_delivery_state
     SET status = 'pending', attempts = 0, available_at = clock_timestamp(),
         lease_owner = NULL, lease_token = NULL, lease_until = NULL
   WHERE tenant_id = v_tenant AND product_id = v_product AND event_id = p_event_id;

  INSERT INTO public.outbox_requeue_audit (tenant_id, product_id, event_id, actor, note)
  VALUES (v_tenant, v_product, p_event_id, btrim(p_actor), btrim(p_note));

  RETURN jsonb_build_object('event_id', p_event_id, 'status', 'pending',
                            'requeued_by', btrim(p_actor));
END
$fn$;

-- ---------- ownership + grants ----------
-- the definer functions run as outbox_owner, which needs its own table
-- rights (V3 gave SELECT/UPDATE/INSERT only to outbox_executor):
-- metrics reads delivery state; requeue updates it and writes the audit
GRANT SELECT, UPDATE ON public.outbox_delivery_state TO outbox_owner;
ALTER TABLE public.outbox_requeue_audit OWNER TO outbox_owner;
ALTER FUNCTION public.outbox_delivery_metrics() OWNER TO outbox_owner;
ALTER FUNCTION public.requeue_dead_outbox_event(uuid, text, text) OWNER TO outbox_owner;
REVOKE ALL ON FUNCTION public.outbox_delivery_metrics() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.requeue_dead_outbox_event(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.outbox_delivery_metrics() TO lottorito_app, outbox_executor;
GRANT EXECUTE ON FUNCTION public.requeue_dead_outbox_event(uuid, text, text) TO lottorito_app, outbox_executor;
