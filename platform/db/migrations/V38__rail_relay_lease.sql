-- V38: relay lease columns for the payout rail-event inbox (g13, LOT-ENG-PAYOUT-022)
-- Deep-research basis: ownership that survives COMMIT must be persisted —
-- lease_owner + lease_until + lease_version (fencing token). The UNIQUE
-- (provider, provider_event_id) arbiter already makes re-delivery a no-op,
-- so a lease expiry + re-claim is harmless downstream.

ALTER TABLE public.payout_rail_events
  ADD COLUMN IF NOT EXISTS lease_owner   text,
  ADD COLUMN IF NOT EXISTS lease_until   timestamptz,
  ADD COLUMN IF NOT EXISTS lease_version bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS attempts      integer NOT NULL DEFAULT 0;

-- partial index for the claim scan: pending rows whose lease has expired
CREATE INDEX IF NOT EXISTS pre_relay_claim_idx
  ON public.payout_rail_events (received_at, event_id)
  WHERE process_state = 'pending';

-- audit: relay claims must never rewrite provider evidence — trigger guard
CREATE OR REPLACE FUNCTION private.rail_relay_lease_guard()
RETURNS trigger AS $$
BEGIN
  -- the intake identity and raw payload are immutable after insert
  IF NEW.provider <> OLD.provider
     OR NEW.provider_event_id <> OLD.provider_event_id
     OR NEW.payload <> OLD.payload
     OR NEW.payout_id <> OLD.payout_id
     OR NEW.event_kind <> OLD.event_kind THEN
    RAISE EXCEPTION 'rail event intake identity is immutable (event %)', OLD.event_id;
  END IF;
  -- lease_version only ever increments
  IF NEW.lease_version < OLD.lease_version THEN
    RAISE EXCEPTION 'rail event lease_version must never decrease (event %)', OLD.event_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_rail_relay_lease_guard ON public.payout_rail_events;
CREATE TRIGGER trg_rail_relay_lease_guard
  BEFORE UPDATE ON public.payout_rail_events
  FOR EACH ROW EXECUTE FUNCTION private.rail_relay_lease_guard();
