-- V5__withdrawal_sufficiency_gate.sql
-- Withdrawal-path sufficiency gate (LOT-OPS-008 — LOT-PAYOUT-001 precondition).
--
-- Finding this closes (recorded honestly): post_journal (V2) validates
-- per-currency balancing and account availability but has NO balance
-- sufficiency gate — two concurrent withdrawals against one balance can
-- both succeed under READ COMMITTED (the classic double-spend race), and a
-- single withdrawal can overdraw an account outright.
--
-- Research basis (2026): balance checks must be conditional/serialized AT
-- the target (errna CTO guide: "reading a balance, comparing it in
-- application code, then writing it back is not compare-and-swap");
-- serialize writers per account with locks taken in a deterministic order
-- so opposite transfers cannot deadlock (harshmittal.dev, katinterview
-- pattern), and enforce non-negative invariants at the data store, not in
-- application code (formance, sysdesignprep).
--
-- Mechanism:
--   1. ledger_accounts gains two explicit flags:
--        allow_negative_balance (default TRUE — the gate is INERT for
--        accounts that do not opt in; this keeps every landed test and
--        existing flow byte-identical. LOT-PAYOUT-001 REQUIRES payout
--        accounts to be created with false — recorded as a hardening
--        requirement, not silently flipped);
--        balance_sign (+1 debit-positive asset-like, -1 credit-positive
--        liability-like customer balances).
--   2. One statement-level AFTER INSERT trigger on ledger_lines with a
--      transition table:
--        a. acquires a transaction-scoped advisory lock per affected
--           protected account, in one deterministic global order (the lock
--           key itself) — concurrent writers to the same account serialize;
--           writers to different accounts stay fully parallel;
--        b. re-derives each affected protected account's balance from the
--           append-only lines (debit - credit) and rejects the whole
--           statement when sign * derived < 0.
--      Because (a) holds the locks while (b) reads, the derived number is
--      authoritative at that moment: any other writer to the account is
--      blocked, and its own gate re-derives including our committed lines.
--   3. Advisory locks need NO table privileges — the executor role gains
--      nothing new (privilege surface unchanged; verified by the negative
--      suite).

BEGIN;

-- ---------- 1. explicit per-account protection flags ----------
ALTER TABLE public.ledger_accounts
  ADD COLUMN IF NOT EXISTS allow_negative_balance boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS balance_sign smallint NOT NULL DEFAULT 1;

ALTER TABLE public.ledger_accounts
  DROP CONSTRAINT IF EXISTS ledger_accounts_balance_sign_check;
ALTER TABLE public.ledger_accounts
  ADD CONSTRAINT ledger_accounts_balance_sign_check CHECK (balance_sign IN (1, -1));

COMMENT ON COLUMN public.ledger_accounts.allow_negative_balance IS
  'Sufficiency gate opt-out (V5). Default TRUE for compatibility; LOT-PAYOUT-001 requires payout-facing accounts to set FALSE.';
COMMENT ON COLUMN public.ledger_accounts.balance_sign IS
  'Derived-balance sign convention: +1 debit-positive (asset-like), -1 credit-positive (liability-like customer balances).';

-- ---------- 2. the gate ----------
CREATE OR REPLACE FUNCTION private.withdrawal_sufficiency_gate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public, private
AS $fn$
DECLARE
  rec record;
  v_protected boolean;
  v_sign smallint;
  v_derived numeric(38,0);
  v_key bigint;
BEGIN
  -- (a) serialize writers per affected protected account, one global order
  FOR rec IN
    SELECT DISTINCT l.tenant_id, l.product_id, l.account_id, l.currency_code,
           hashtextextended(
             l.tenant_id::text || ':' || l.product_id || ':' ||
             l.account_id::text || ':' || l.currency_code, 0) AS lock_key
      FROM new_lines l
     ORDER BY 5
  LOOP
    SELECT a.allow_negative_balance, a.balance_sign
      INTO v_protected, v_sign
      FROM public.ledger_accounts a
     WHERE a.tenant_id = rec.tenant_id
       AND a.product_id = rec.product_id
       AND a.account_id = rec.account_id
       AND a.currency_code = rec.currency_code;
    CONTINUE WHEN NOT FOUND OR v_protected; -- gate is opt-in; opt-outs skip
    PERFORM pg_advisory_xact_lock(rec.lock_key);
  END LOOP;

  -- (b) derived non-negativity for affected protected accounts
  FOR rec IN
    SELECT DISTINCT l.tenant_id, l.product_id, l.account_id, l.currency_code
      FROM new_lines l
  LOOP
    SELECT a.allow_negative_balance, a.balance_sign
      INTO v_protected, v_sign
      FROM public.ledger_accounts a
     WHERE a.tenant_id = rec.tenant_id
       AND a.product_id = rec.product_id
       AND a.account_id = rec.account_id
       AND a.currency_code = rec.currency_code;
    CONTINUE WHEN NOT FOUND OR v_protected;

    SELECT COALESCE(sum(
             CASE WHEN l.direction = 'debit' THEN l.amount_minor ELSE -l.amount_minor END
           ), 0)
      INTO v_derived
      FROM public.ledger_lines l
     WHERE l.tenant_id = rec.tenant_id
       AND l.product_id = rec.product_id
       AND l.account_id = rec.account_id
       AND l.currency_code = rec.currency_code;

    IF v_sign * v_derived < 0 THEN
      RAISE EXCEPTION 'insufficient available balance for account % (%)',
        rec.account_id, rec.currency_code
        USING ERRCODE = '22023',
              HINT = 'withdrawal exceeds derived available balance (V5 sufficiency gate)';
    END IF;
  END LOOP;

  RETURN NULL;
END
$fn$;

ALTER FUNCTION private.withdrawal_sufficiency_gate() OWNER TO ledger_owner;
REVOKE ALL ON FUNCTION private.withdrawal_sufficiency_gate() FROM PUBLIC;

DROP TRIGGER IF EXISTS withdrawal_sufficiency_gate ON public.ledger_lines;
CREATE TRIGGER withdrawal_sufficiency_gate
AFTER INSERT ON public.ledger_lines
REFERENCING NEW TABLE AS new_lines
FOR EACH STATEMENT
EXECUTE FUNCTION private.withdrawal_sufficiency_gate();

COMMIT;
