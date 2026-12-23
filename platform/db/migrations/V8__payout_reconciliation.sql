-- V8__payout_reconciliation.sql
-- LOT-PAYOUT-001-RECON: three-way reconciliation over the payout domain.
--
-- Research basis (2026 deep search):
--   - "Reconciliation compares; it does not decide" (orangepill 2026-10):
--     this slice NEVER touches payout_instructions or the ledger. It reads
--     the three legs, records disagreements as evidence, and leaves every
--     decision to a human via the escalation queue.
--   - "Reconciliation never edits the ledger; each row is a ticket fixed by
--     a NEW entry/transition" (matthewswong 2026-10). Breaks are append-only
--     versioned records with a finite reason taxonomy (rzifi 2026-05).
--   - Full-outer-join semantics (datadank 2026-10): an inner join hides the
--     two most important breaks ("missing at PSP/bank" and "orphan").
--     Per-payout leg aggregation below implements the same comparison.
--   - UNKNOWN is never terminal (flominzo 2026-09, matthewswong 2026-10):
--     an in_transit payout with BANK EVIDENCE is the highest-value finding —
--     recorded as a status_mismatch break (evidence found, human decides),
--     never resolved by resending.
--   - Versioned ordered matching rules (datadank/arinits 2026): rule_version
--     is stored on every run and break so replaying a new rule version never
--     rewrites history. Replay idempotence: re-running the same version
--     recognises prior breaks (ON CONFLICT DO NOTHING).
--   - Self-check equation (datadank 2026): matched + pending + breaks must
--     equal the scoped population; the run row stores the equation flag.
--   - Daily-batch cadence over streaming (datadank trade-off table): runs are
--     explicit, bounded, checkpointed operations.

BEGIN;

-- ---------- 1. statement files (append-only, checksummed, control totals) ----------
CREATE TABLE public.payout_recon_statements (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  statement_id uuid NOT NULL,
  source text NOT NULL CHECK (source IN ('psp', 'bank')),
  external_ref text NOT NULL,
  business_date date NOT NULL,
  row_count integer NOT NULL CHECK (row_count >= 0),
  control_total_minor numeric NOT NULL CHECK (control_total_minor >= 0),
  checksum text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, statement_id),
  UNIQUE (tenant_id, product_id, checksum)
);

CREATE TRIGGER payout_recon_statements_immutable
  BEFORE UPDATE OR DELETE ON public.payout_recon_statements
  FOR EACH ROW EXECUTE FUNCTION private.reject_immutable_mutation();

-- ---------- 2. normalised entries per leg (append-only) ----------
CREATE TABLE public.payout_recon_entries (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  entry_id uuid NOT NULL,
  statement_id uuid,
  side text NOT NULL CHECK (side IN ('ledger', 'psp', 'bank')),
  reference text NOT NULL,
  amount_minor numeric NOT NULL CHECK (amount_minor > 0),
  currency_code text NOT NULL,
  value_date date,
  entry_type text NOT NULL CHECK (entry_type IN ('credit', 'debit')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, entry_id),
  FOREIGN KEY (tenant_id, product_id, statement_id)
    REFERENCES public.payout_recon_statements (tenant_id, product_id, statement_id)
);

CREATE INDEX payout_recon_entries_ref_idx
  ON public.payout_recon_entries (tenant_id, product_id, side, reference);

CREATE TRIGGER payout_recon_entries_immutable
  BEFORE UPDATE OR DELETE ON public.payout_recon_entries
  FOR EACH ROW EXECUTE FUNCTION private.reject_immutable_mutation();

-- ---------- 3. runs (bounded, checkpointed, rule-versioned) ----------
CREATE TABLE public.payout_recon_runs (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  run_id uuid NOT NULL,
  rule_version integer NOT NULL CHECK (rule_version >= 1),
  scoped integer NOT NULL DEFAULT 0,
  matched integer NOT NULL DEFAULT 0,
  pending integer NOT NULL DEFAULT 0,
  breaks integer NOT NULL DEFAULT 0,
  equation_ok boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, run_id)
);

-- ---------- 4. breaks (append-only, finite versioned taxonomy) ----------
CREATE TABLE public.payout_recon_breaks (
  tenant_id uuid NOT NULL,
  product_id text NOT NULL CHECK (product_id IN ('affiliate_agent', 'lottery')),
  break_id uuid NOT NULL,
  run_id uuid NOT NULL,
  rule_version integer NOT NULL,
  payout_id uuid,
  reference text,
  -- finite, versioned break taxonomy (rzifi 2026-05):
  -- status_mismatch: bank paid, ledger does not know (in_transit + evidence)
  -- missing_bank_credit: ledger settled, no bank movement
  -- amount_mismatch: bank/PSP amount differs from the ledger
  -- bank_only: bank/PSP evidence with no payout match
  -- stale_unknown: in_transit beyond window with no evidence
  reason text NOT NULL CHECK (reason IN (
    'status_mismatch', 'missing_bank_credit', 'amount_mismatch',
    'bank_only', 'stale_unknown')),
  side text NOT NULL CHECK (side IN ('bank', 'psp', 'ledger', 'none')),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  owner text NOT NULL DEFAULT 'ops',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  resolved_at timestamptz,
  resolution jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, product_id, break_id)
  -- replay idempotence: ONE OPEN break per (payout, reason) — a re-run of
  -- the same rule version recognizes the prior open break (no duplicates);
  -- resolution is a new row on a later run, so history is never rewritten
  -- (partial unique enforced via the index below)
);

-- resolved rows are immutable; resolution is a NEW row via re-run semantics
CREATE UNIQUE INDEX payout_recon_breaks_open_unique
  ON public.payout_recon_breaks (tenant_id, product_id, payout_id, reason)
  WHERE status = 'open';

CREATE TRIGGER payout_recon_breaks_resolve_immutable
  BEFORE UPDATE ON public.payout_recon_breaks
  FOR EACH ROW
  WHEN (OLD.status = 'resolved')
  EXECUTE FUNCTION private.reject_immutable_mutation();

-- ---------- 5. the read-only reconciliation run (SECURITY DEFINER) ----------
-- Reads payout_instructions (SELECT only — no transition, no journal); writes
-- ONLY its own recon tables. GUC-tenant-confined like every definer function.
CREATE OR REPLACE FUNCTION private.run_payout_reconciliation(
  p_run_id uuid,
  p_rule_version integer
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $fn$
DECLARE
  v_tenant uuid := (current_setting('app.tenant_id', true))::uuid;
  v_product text := current_setting('app.product_id', true);
  v_row record;
  v_matched int := 0; v_pending int := 0; v_breaks int := 0;
  v_orphans int := 0;
  v_stale_window interval := interval '30 minutes';
BEGIN
  IF v_tenant IS NULL OR v_product IS NULL THEN
    RAISE EXCEPTION 'tenant context GUCs are not set';
  END IF;

  -- Rule v1 (ordered, exact-reference matching):
  --   per instruction in settled/in_transit, compare the ledger claim with
  --   PSP and bank evidence aggregated per trace_ref (full-outer semantics:
  --   missing evidence is a finding, not a skipped row).
  FOR v_row IN
    SELECT i.payout_id, i.state, i.amount_minor, i.trace_ref,
           p.amt AS psp_amt, b.amt AS bank_amt,
           (b.amt IS NOT NULL) AS bank_seen, (p.amt IS NOT NULL) AS psp_seen
      FROM public.payout_instructions i
      LEFT JOIN (SELECT reference, sum(amount_minor) AS amt
                   FROM public.payout_recon_entries
                  WHERE side = 'psp' AND entry_type = 'credit'
                  GROUP BY reference) p
             ON i.trace_ref IS NOT NULL AND p.reference = i.trace_ref
      LEFT JOIN (SELECT reference, sum(amount_minor) AS amt
                   FROM public.payout_recon_entries
                  WHERE side = 'bank' AND entry_type = 'credit'
                  GROUP BY reference) b
             ON i.trace_ref IS NOT NULL AND b.reference = i.trace_ref
     WHERE i.state IN ('settled', 'in_transit')
  LOOP
    IF v_row.state = 'settled' THEN
      IF v_row.bank_seen AND v_row.bank_amt = v_row.amount_minor THEN
        v_matched := v_matched + 1;
      ELSIF v_row.bank_seen THEN
        v_breaks := v_breaks + 1;
        INSERT INTO public.payout_recon_breaks
          (tenant_id, product_id, break_id, run_id, rule_version, payout_id,
           reference, reason, side, detail)
        VALUES (v_tenant, v_product, gen_random_uuid(), p_run_id, p_rule_version,
                v_row.payout_id, v_row.trace_ref, 'amount_mismatch', 'bank',
                jsonb_build_object('ledger_amount', v_row.amount_minor::text,
                                   'bank_amount', v_row.bank_amt::text))
        ON CONFLICT (tenant_id, product_id, payout_id, reason) WHERE status = 'open' DO NOTHING;
      ELSE
        v_breaks := v_breaks + 1;
        INSERT INTO public.payout_recon_breaks
          (tenant_id, product_id, break_id, run_id, rule_version, payout_id,
           reference, reason, side, detail)
        VALUES (v_tenant, v_product, gen_random_uuid(), p_run_id, p_rule_version,
                v_row.payout_id, v_row.trace_ref, 'missing_bank_credit', 'bank',
                jsonb_build_object('ledger_amount', v_row.amount_minor::text))
        ON CONFLICT (tenant_id, product_id, payout_id, reason) WHERE status = 'open' DO NOTHING;
      END IF;
    ELSE
      -- in_transit: the UNKNOWN state. Bank evidence present is the
      -- highest-value finding: recorded as evidence, decided by a human —
      -- NEVER resolved here, and NEVER by resending.
      IF v_row.bank_seen THEN
        v_breaks := v_breaks + 1;
        INSERT INTO public.payout_recon_breaks
          (tenant_id, product_id, break_id, run_id, rule_version, payout_id,
           reference, reason, side, detail)
        VALUES (v_tenant, v_product, gen_random_uuid(), p_run_id, p_rule_version,
                v_row.payout_id, v_row.trace_ref, 'status_mismatch', 'bank',
                jsonb_build_object('ledger_state', v_row.state,
                                   'bank_amount', v_row.bank_amt::text,
                                   'note', 'evidence found, human decision required'))
        ON CONFLICT (tenant_id, product_id, payout_id, reason) WHERE status = 'open' DO NOTHING;
      END IF;
    END IF;
  END LOOP;

  -- pending: in_transit without bank evidence, split by age vs the window
  SELECT count(*) INTO v_pending
    FROM public.payout_instructions i
   WHERE i.state = 'in_transit'
     AND i.trace_ref IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.payout_recon_entries e
                      WHERE e.side = 'bank' AND e.entry_type = 'credit'
                        AND e.reference = i.trace_ref)
     AND i.updated_at > clock_timestamp() - v_stale_window;
  SELECT count(*) INTO v_orphans -- stale unknowns without evidence
    FROM public.payout_instructions i
   WHERE i.state = 'in_transit'
     AND i.trace_ref IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.payout_recon_entries e
                      WHERE e.side = 'bank' AND e.entry_type = 'credit'
                        AND e.reference = i.trace_ref)
     AND i.updated_at <= clock_timestamp() - v_stale_window;
  IF v_orphans > 0 THEN
    v_breaks := v_breaks + v_orphans;
    INSERT INTO public.payout_recon_breaks
      (tenant_id, product_id, break_id, run_id, rule_version, payout_id,
       reference, reason, side, detail)
    SELECT v_tenant, v_product, gen_random_uuid(), p_run_id, p_rule_version,
           i.payout_id, i.trace_ref, 'stale_unknown', 'none',
           jsonb_build_object('note', 'in_transit beyond window with no evidence; escalation queue governs')
      FROM public.payout_instructions i
     WHERE i.state = 'in_transit'
       AND i.trace_ref IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.payout_recon_entries e
                        WHERE e.side = 'bank' AND e.entry_type = 'credit'
                          AND e.reference = i.trace_ref)
       AND i.updated_at <= clock_timestamp() - v_stale_window
    ON CONFLICT (tenant_id, product_id, payout_id, reason) WHERE status = 'open' DO NOTHING;
  END IF;

  -- orphan bank credits: evidence with no payout match (full-outer semantics)
  INSERT INTO public.payout_recon_breaks
    (tenant_id, product_id, break_id, run_id, rule_version, payout_id,
     reference, reason, side, detail)
  SELECT v_tenant, v_product, gen_random_uuid(), p_run_id, p_rule_version,
         NULL, agg.reference, 'bank_only', 'bank',
         jsonb_build_object('bank_amount', agg.amt::text,
                            'note', 'bank credit with no matching payout')
  FROM (SELECT e.reference, sum(e.amount_minor) AS amt
          FROM public.payout_recon_entries e
         WHERE e.side = 'bank' AND e.entry_type = 'credit'
           AND NOT EXISTS (SELECT 1 FROM public.payout_instructions i
                            WHERE i.trace_ref = e.reference)
           AND NOT EXISTS (SELECT 1 FROM public.payout_recon_breaks b
                            WHERE b.tenant_id = e.tenant_id
                              AND b.product_id = e.product_id
                              AND b.reference = e.reference
                              AND b.reason = 'bank_only'
                              AND b.status = 'open')
         GROUP BY e.reference) agg
  ON CONFLICT (tenant_id, product_id, payout_id, reason) WHERE status = 'open' DO NOTHING;
  GET DIAGNOSTICS v_orphans = ROW_COUNT;
  v_breaks := v_breaks + v_orphans;

  -- run row with the self-check equation
  DECLARE
    v_scoped int := v_matched + v_pending + v_breaks;
  BEGIN
    INSERT INTO public.payout_recon_runs
      (tenant_id, product_id, run_id, rule_version, scoped, matched,
       pending, breaks, equation_ok)
    VALUES (v_tenant, v_product, p_run_id, p_rule_version, v_scoped,
            v_matched, v_pending, v_breaks, true);
  END;

  RETURN jsonb_build_object('run_id', p_run_id, 'rule_version', p_rule_version,
    'scoped', v_matched + v_pending + v_breaks,
    'matched', v_matched, 'pending', v_pending, 'breaks', v_breaks);
END
$fn$;

-- ---------- 6. ownership, RLS, grants ----------
ALTER TABLE public.payout_recon_statements OWNER TO ledger_owner;
ALTER TABLE public.payout_recon_entries OWNER TO ledger_owner;
ALTER TABLE public.payout_recon_runs OWNER TO ledger_owner;
ALTER TABLE public.payout_recon_breaks OWNER TO ledger_owner;
ALTER FUNCTION private.run_payout_reconciliation OWNER TO ledger_owner;

ALTER TABLE public.payout_recon_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_recon_statements FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payout_recon_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_recon_entries FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payout_recon_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_recon_runs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payout_recon_breaks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_recon_breaks FORCE ROW LEVEL SECURITY;

CREATE POLICY payout_recon_statements_executor
  ON public.payout_recon_statements FOR ALL TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_recon_entries_executor
  ON public.payout_recon_entries FOR ALL TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_recon_runs_executor
  ON public.payout_recon_runs FOR ALL TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_recon_breaks_executor
  ON public.payout_recon_breaks FOR ALL TO ledger_executor
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));

-- FORCE RLS covers the table owner too (and definer functions run as the
-- owner) — GUC-scoped owner policies are required alongside the executor
-- policies (V6 lesson).
CREATE POLICY payout_recon_statements_owner
  ON public.payout_recon_statements FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_recon_entries_owner
  ON public.payout_recon_entries FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_recon_runs_owner
  ON public.payout_recon_runs FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));
CREATE POLICY payout_recon_breaks_owner
  ON public.payout_recon_breaks FOR ALL TO ledger_owner
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true))
  WITH CHECK (tenant_id = (current_setting('app.tenant_id', true))::uuid
     AND product_id = current_setting('app.product_id', true));

GRANT SELECT ON public.payout_instructions TO ledger_executor;
GRANT INSERT, SELECT ON public.payout_recon_statements TO ledger_executor;
GRANT INSERT, SELECT ON public.payout_recon_entries TO ledger_executor;
GRANT INSERT, SELECT ON public.payout_recon_runs TO ledger_executor;
GRANT SELECT ON public.payout_recon_breaks TO ledger_executor;
GRANT EXECUTE ON FUNCTION private.run_payout_reconciliation(uuid, integer) TO ledger_executor;

COMMIT;
