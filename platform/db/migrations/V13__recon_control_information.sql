-- V13 — independent reconciliation control information (LOT-P1 RC1/RC2/RC3,
-- LDR-097, section-7 of the handoff protocol).
--
-- Defects proven by probes on the real V8 schema:
--  RC1: the stored control total was computed FROM the received rows and
--       compared AGAINST the same rows — a row dropped upstream was
--       undetectable (self-referential check).
--  RC2: rows of DIFFERENT currencies were summed into ONE total
--       (100 USD + 50 EUR = "15000") — currency-blind.
--  RC3: CHECK (control_total_minor >= 0) rejected a LEGITIMATE net-negative
--       statement (debits exceed credits on the account).
--
-- Fix (matching the statement-ingest canon — control information is
-- DECLARED BY THE SOURCE and validated independently, never derived from
-- the data it is supposed to certify):
--  * declared_row_count / declared_control_total_minor / currency_code /
--    sign_convention columns carry the source's independent declaration;
--  * ingest compares derived vs declared and fails closed BEFORE matching
--    or posting;
--  * the total is a SIGNED NET under the recorded sign convention
--    (credit_positive: credit +, debit -) — the >= 0 CHECK is dropped;
--  * the file checksum covers the control block too (tamper evidence).

BEGIN;

ALTER TABLE public.payout_recon_statements
  ADD COLUMN IF NOT EXISTS currency_code text NOT NULL DEFAULT 'USD'
    CHECK (currency_code ~ '^[A-Z]{3}$'),
  ADD COLUMN IF NOT EXISTS declared_row_count integer,
  ADD COLUMN IF NOT EXISTS declared_control_total_minor numeric,
  ADD COLUMN IF NOT EXISTS sign_convention text NOT NULL DEFAULT 'credit_positive'
    CHECK (sign_convention IN ('credit_positive'));

-- the total is now a SIGNED NET (credit +, debit -): the >= 0 CHECK that
-- rejected legitimate net-negative statements (RC3) is dropped
ALTER TABLE public.payout_recon_statements
  DROP CONSTRAINT IF EXISTS payout_recon_statements_control_total_minor_check;

-- defense in depth: the declared row count, when present, must equal the
-- actual inserted count (ingest enforces it first; the DB asserts it too)
ALTER TABLE public.payout_recon_statements
  ADD CONSTRAINT payout_recon_statements_declared_count_check
  CHECK (declared_row_count IS NULL OR declared_row_count = row_count);

COMMIT;
