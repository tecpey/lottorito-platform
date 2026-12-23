-- V12 — destination fingerprint re-hash (LOT-P1 F-A/F-B fix, LDR-096).
--
-- The V6 fingerprint hashed ONLY JSON.stringify(details) || holderRef ||
-- tenant_id: key order was material (F-B) and kind/network/currency were
-- outside the identity (F-A) — probe-proven in the P1 audit.
--
-- The fix computes the fingerprint in the application over the FULL
-- effective identity with canonical JSON. This migration re-hashes every
-- existing destination row with the new formula and keeps a mapping
-- old_fp -> new_fp so downstream evidence (instruction bindings, approvals)
-- stays traceable. NOTE: payout_destination_transitions has NO fingerprint
-- column (V6 schema — verified during this fix), so transition history
-- needs no re-mapping; the mapping is captured from the destination rows
-- themselves BEFORE the update, in the same statement pass.
--
-- IMPORTANT canonicalization note (corrected during the fix): jsonb
-- normalizes KEY ORDER but its ::text output still renders ': ' and ', '
-- separators — it is NOT the compact canonical form. A recursive formatter
-- (canonical_json_text) is therefore used in-database so the re-hash
-- matches the application's RFC-8785-like canonicalJson (fingerprint.ts)
-- EXACTLY. Agreement is proven by test C11 (fingerprint.test.ts).
-- Numeric caveat: extreme numeric literals (e.g. 1e21) may serialize
-- differently between TS JSON.stringify and jsonb — destination details
-- are validated structured fields, so this is out of scope here.

BEGIN;

-- 1) mapping table: old fp -> new fp (audit trail + downstream re-map)
CREATE TABLE IF NOT EXISTS public.payout_destination_fp_map (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL,
  old_fingerprint text NOT NULL,
  new_fingerprint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, old_fingerprint)
);
ALTER TABLE public.payout_destination_fp_map OWNER TO ledger_owner;
GRANT SELECT ON public.payout_destination_fp_map TO ledger_executor;

-- 2) canonical jsonb -> compact text, matching the TS canonicalJson exactly
--    (sorted keys, no whitespace; scalar text identical to JSON.stringify)
CREATE OR REPLACE FUNCTION public.canonical_json_text(v jsonb)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $fn$
DECLARE
  out text;
BEGIN
  CASE jsonb_typeof(v)
    WHEN 'object' THEN
      out := '{' || (
        SELECT COALESCE(string_agg('"' || key || '":' || public.canonical_json_text(value), ',' ORDER BY key), '')
        FROM jsonb_each(v)) || '}';
      RETURN out;
    WHEN 'array' THEN
      out := '[' || (
        SELECT COALESCE(string_agg(public.canonical_json_text(value), ',' ORDER BY ord), '')
        FROM jsonb_array_elements(v) WITH ORDINALITY AS t(value, ord)) || ']';
      RETURN out;
    ELSE
      RETURN v::text; -- scalars: jsonb text == JSON.stringify output
  END CASE;
END
$fn$;

ALTER FUNCTION public.canonical_json_text(jsonb) OWNER TO ledger_owner;
REVOKE ALL ON FUNCTION public.canonical_json_text(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.canonical_json_text(jsonb) TO ledger_executor;

-- 3) capture old->new mapping FIRST (from the current rows, pre-update)
INSERT INTO public.payout_destination_fp_map
  (tenant_id, product_id, old_fingerprint, new_fingerprint)
SELECT tenant_id, product_id, fingerprint AS old_fingerprint,
  encode(sha256(convert_to(
    'lottorito.payout.dest.v2|'
    || tenant_id::text || '|'
    || product_id || '|'
    || holder_ref || '|'
    || kind || '|'
    || network || '|'
    || currency_code || '|'
    || public.canonical_json_text(details), 'UTF8')), 'hex') AS new_fingerprint
FROM public.payout_destinations
ON CONFLICT (tenant_id, product_id, old_fingerprint) DO NOTHING;

-- 4) re-hash every destination with the new formula
DO $mig$
DECLARE
  v_count bigint;
BEGIN
  UPDATE public.payout_destinations d
    SET fingerprint = m.new_fingerprint
  FROM public.payout_destination_fp_map m
  WHERE d.tenant_id = m.tenant_id AND d.product_id = m.product_id
    AND d.fingerprint = m.old_fingerprint;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RAISE NOTICE 'V12: re-hashed % destinations', v_count;
END
$mig$;

-- 5) re-map downstream fingerprint references (instructions, approvals)
UPDATE public.payout_instructions i
  SET destination_fingerprint = m.new_fingerprint
FROM public.payout_destination_fp_map m
WHERE i.tenant_id = m.tenant_id AND i.product_id = m.product_id
  AND i.destination_fingerprint = m.old_fingerprint;

UPDATE public.payout_approvals a
  SET bound_destination_fingerprint = m.new_fingerprint
FROM public.payout_destination_fp_map m
WHERE a.tenant_id = m.tenant_id AND a.product_id = m.product_id
  AND a.bound_destination_fingerprint = m.old_fingerprint;

COMMIT;
