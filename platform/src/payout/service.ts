/**
 * Payout service — LOT-PAYOUT-001-API.
 *
 * HTTP-facing orchestration over the V6 payout domain functions. The
 * service is the ONLY place that composes lifecycle transitions with the
 * money journals: hold-on-submit, settlement-on-settle, reversal-on-fail
 * and re-credit-on-return all run in the SAME transaction as the
 * transition, so a crash can never leave a payout moved without its
 * ledger movement (atomicity per paymentsmastery/formance 2026 research:
 * "in the same transaction, write the history row and the outbox event").
 *
 * Journal idempotency keys are derived from the obligation (payout id +
 * phase) per the formance rule — never per-request UUIDs.
 *
 * Product scope is fail-closed: only 'affiliate_agent' | 'lottery' reach
 * the DB (the ledger product CHECK). The runner contract mirrors
 * TenantPool.withTenantTransaction (tenant GUC + app role set by the
 * runner); the service sets app.product_id itself.
 */
import { randomUUID } from "node:crypto";
import { destinationIdentity } from "./fingerprint.js";
import { requireTenant } from "../tenants/context.js";
import { assertBatchLease, type BatchLeaseContext } from "./lease.js";

/** Minimal query surface used by the service — satisfied by both pg
 * PoolClient and the PGlite test transaction (structural typing). */
export interface QueryClient {
  query<R extends { [k: string]: any } = any>(text: string, values?: unknown[]):
    Promise<{ rows: R[] }>;
}

export interface PayoutTxRunner {
  <T>(fn: (client: QueryClient) => Promise<T>): Promise<T>;
}

export interface PayoutAccountCodes {
  /** merchant obligation (liability, gate-protected, balance_sign -1) */
  payable: string;
  /** payout in transit (credit-positive, balance_sign -1) */
  clearing: string;
  /** platform bank/cash (asset, gate-protected) */
  cash: string;
}

export const DEFAULT_ACCOUNT_CODES: PayoutAccountCodes = {
  payable: "MERCHANT-PAY",
  clearing: "PAYOUT-CLEAR",
  cash: "CASH",
};

export type DestinationEvent =
  | "verify" | "approve" | "reject" | "revoke" | "update_details";
export type PayoutEvent =
  | "approve" | "cancel" | "submit" | "ack" | "settle" | "fail" | "return";

export interface DestinationInput {
  holderRef: string;
  kind: "bank" | "wallet";
  network: string;
  currencyCode: string;
  details: Record<string, unknown>;
}

export interface PayoutInput {
  destinationId: string;
  amountMinor: string; // NUMERIC(38,0) as string — money is never a JS number
  currencyCode: string;
  idempotencyKey: string;
}

export class ProductScopeError extends Error {
  constructor() {
    super("product scope does not permit payout operations");
  }
}

function requireProduct(): string {
  const ctx = requireTenant();
  if (ctx.productScope !== "affiliate_agent" && ctx.productScope !== "lottery") {
    throw new ProductScopeError();
  }
  return ctx.productScope;
}

export class PayoutService {
  private readonly accounts: PayoutAccountCodes;

  constructor(private readonly runTx: PayoutTxRunner,
              accounts?: Partial<PayoutAccountCodes>) {
    this.accounts = { ...DEFAULT_ACCOUNT_CODES, ...accounts };
  }

  // ---------- low-level helpers ----------

  /** Set the product GUC for the current transaction (tenant GUC + role are the runner's job). */
  private async setProduct(client: QueryClient): Promise<string> {
    const product = requireProduct();
    await client.query("SELECT set_config($1, $2, true)", ["app.product_id", product]);
    return product;
  }

  private async postJournal(client: QueryClient, idemKey: string,
                            lines: Array<{ account_id: string; currency_code: string;
                                           direction: "debit" | "credit"; amount_minor: string;
                                           line_no: number }>): Promise<string> {
    const r = await client.query<{ journal_id: string; duplicate: boolean }>(
      "SELECT * FROM post_journal($1,$2,$3,$4::jsonb)",
      [idemKey, randomUUID(), randomUUID(), JSON.stringify(lines)]);
    if (!r.rows[0]) throw new Error("post_journal returned no row");
    return String(r.rows[0].journal_id);
  }

  /** Resolve a configured account code to its uuid for the instruction currency. */
  private async accountId(client: QueryClient, code: string, currency: string): Promise<string> {
    const r = await client.query<{ account_id: string }>(
      `SELECT account_id FROM public.ledger_accounts
        WHERE account_code = $1 AND currency_code = $2 AND active`, [code, currency]);
    const row = r.rows[0];
    if (!row) {
      throw new Error(`payout account not configured: ${code} (${currency})`);
    }
    return row.account_id;
  }

  // ---------- destinations ----------

  async createDestination(input: DestinationInput):
    Promise<{ destinationId: string; status: string; duplicate: boolean }> {
    return this.runTx(async (client) => {
      // LOT-P1 fix (F-A/F-B, LDR-096): versioned, domain-separated
      // fingerprint over the FULL effective identity — tenant, product,
      // holderRef, kind, network, currency AND canonical JSON details.
      // Key order is immaterial; network/currency/kind differences make a
      // different destination (probe-proven defects, see the P1 audit).
      const product = await this.setProduct(client);
      const ctx = requireTenant();
      const fpInput = destinationIdentity(ctx.tenantId, product,
        input.holderRef, input.kind, input.network, input.currencyCode,
        input.details);
      const fp = (await client.query<{ fp: string }>(
        "SELECT encode(sha256(convert_to($1::text, 'UTF8')), 'hex') AS fp",
        [fpInput])).rows[0]!.fp;
      // obligation-derived identity: the fingerprint IS the natural key —
      // a re-registered identical destination returns the existing row
      // (pre-check + atomic ON CONFLICT DO NOTHING; a failed INSERT would
      // abort the transaction, so no post-failure SELECT is possible)
      const existing = (await client.query<{ destination_id: string; status: string }>(
        `SELECT destination_id, status FROM public.payout_destinations
          WHERE fingerprint = $1`, [fp])).rows[0];
      if (existing) {
        return { destinationId: existing.destination_id, status: existing.status, duplicate: true };
      }
      const inserted = (await client.query<{ destination_id: string }>(
        `INSERT INTO public.payout_destinations
           (tenant_id, product_id, destination_id, holder_ref, kind, network,
            currency_code, details, fingerprint)
         VALUES ((current_setting('app.tenant_id', true))::uuid,
                 current_setting('app.product_id', true), $1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (tenant_id, product_id, fingerprint) DO NOTHING
         RETURNING destination_id`,
        [randomUUID(), input.holderRef, input.kind, input.network,
         input.currencyCode, JSON.stringify(input.details), fp])).rows[0];
      if (!inserted) {
        // lost a pre-check race: another tx inserted the same fingerprint
        const dup = (await client.query<{ destination_id: string; status: string }>(
          `SELECT destination_id, status FROM public.payout_destinations
            WHERE fingerprint = $1`, [fp])).rows[0];
        if (!dup) throw new Error("destination insert failed unexpectedly");
        return { destinationId: dup.destination_id, status: dup.status, duplicate: true };
      }
      return { destinationId: inserted.destination_id, status: "pending_verification", duplicate: false };
    });
  }

  async destinationEvent(destinationId: string, event: DestinationEvent,
                         actor: string, detail: Record<string, unknown> = {}):
    Promise<{ destinationId: string; status: string }> {
    return this.runTx(async (client) => {
      await this.setProduct(client);
      const status = (await client.query<{ apply_destination_transition: string }>(
        "SELECT private.apply_destination_transition($1,$2,$3,$4::jsonb)",
        [destinationId, event, actor, JSON.stringify(detail)])).rows[0]!.apply_destination_transition;
      return { destinationId, status };
    });
  }

  // ---------- instructions ----------

  async createPayout(input: PayoutInput):
    Promise<{ payoutId: string; state: string; duplicate: boolean }> {
    return this.runTx(async (client) => {
      await this.setProduct(client);
      const dest = (await client.query<{ fingerprint: string }>(
        `SELECT fingerprint FROM public.payout_destinations WHERE destination_id = $1`,
        [input.destinationId])).rows[0];
      if (!dest) throw new Error("destination not found");
      // a retry must not repeat the business action (paymentsmastery): the
      // idempotency key is the natural key — pre-check + atomic ON CONFLICT
      // DO NOTHING (a failed INSERT aborts the tx, so no post-failure SELECT)
      const existing = (await client.query<{ payout_id: string; state: string }>(
        `SELECT payout_id, state FROM public.payout_instructions
          WHERE idempotency_key = $1`, [input.idempotencyKey])).rows[0];
      if (existing) return { payoutId: existing.payout_id, state: existing.state, duplicate: true };
      const inserted = (await client.query<{ payout_id: string }>(
        `INSERT INTO public.payout_instructions
           (tenant_id, product_id, payout_id, requester, amount_minor, currency_code,
            destination_id, destination_fingerprint, idempotency_key)
         VALUES ((current_setting('app.tenant_id', true))::uuid,
                 current_setting('app.product_id', true), $1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (tenant_id, product_id, idempotency_key) DO NOTHING
         RETURNING payout_id`,
        [randomUUID(), requireTenant().subject, input.amountMinor, input.currencyCode,
         input.destinationId, dest.fingerprint, input.idempotencyKey])).rows[0];
      if (!inserted) {
        // lost a pre-check race with a concurrent identical retry
        const dup = (await client.query<{ payout_id: string; state: string }>(
          `SELECT payout_id, state FROM public.payout_instructions
            WHERE idempotency_key = $1`, [input.idempotencyKey])).rows[0];
        if (!dup) throw new Error("payout insert failed unexpectedly");
        return { payoutId: dup.payout_id, state: dup.state, duplicate: true };
      }
      return { payoutId: inserted.payout_id, state: "requested", duplicate: false };
    });
  }

  /**
   * Apply a lifecycle event WITH its money journal in the same transaction.
   * - submit: hold journal first (Dr payable / Cr clearing) — the V5 gate
   *   rejects holds above the obligation and the WHOLE transaction rolls
   *   back, so the payout never enters submitted without funding;
   * - settle: transition (trace_ref enforced by the DB) then the settlement
   *   journal (Dr clearing / Cr cash);
   * - fail: reversal journal (Dr clearing / Cr payable) — unknown outcome
   *   restores the obligation byte-exactly;
   * - return: re-credit journal (Dr cash / Cr payable) as a NEW posting
   *   referencing the original (history stays immutable).
   */
  async payoutEvent(payoutId: string, event: PayoutEvent, actor: string,
                    detail: Record<string, unknown> = {},
                    lease?: BatchLeaseContext):
    Promise<{ payoutId: string; state: string }> {
    return this.runTx(async (client) => {
      await this.setProduct(client);
      if (lease) await assertBatchLease(client, lease);
      const row = (await client.query<{ amount_minor: string; currency_code: string; state: string }>(
        `SELECT amount_minor, currency_code, state FROM public.payout_instructions
          WHERE payout_id = $1`, [payoutId])).rows[0];
      if (!row) throw new Error("payout not found");
      const amount = row.amount_minor;
      const ccy = row.currency_code;
      const fromState = row.state;
      const [payable, clearing, cash] = await Promise.all([
        this.accountId(client, this.accounts.payable, ccy),
        this.accountId(client, this.accounts.clearing, ccy),
        this.accountId(client, this.accounts.cash, ccy),
      ]);
      const line = (n: number, account_id: string, direction: "debit" | "credit") =>
        ({ line_no: n, account_id, currency_code: ccy, direction, amount_minor: amount });

      if (event === "submit") {
        await this.postJournal(client, `payout:${payoutId}:hold`, [
          line(1, payable, "debit"), line(2, clearing, "credit"),
        ]);
      }
      const state = (await client.query<{ apply_payout_transition: string }>(
        "SELECT private.apply_payout_transition($1,$2,$3,$4::jsonb)",
        [payoutId, event, actor, JSON.stringify(detail)])).rows[0]!.apply_payout_transition;
      if (event === "settle") {
        await this.postJournal(client, `payout:${payoutId}:settle`, [
          line(1, clearing, "debit"), line(2, cash, "credit"),
        ]);
      } else if (event === "fail") {
        await this.postJournal(client, `payout:${payoutId}:reverse`, [
          line(1, clearing, "debit"), line(2, payable, "credit"),
        ]);
      } else if (event === "return") {
        await this.postJournal(client, `payout:${payoutId}:return`, [
          line(1, cash, "debit"), line(2, payable, "credit"),
        ]);
      } else if (event === "cancel" && fromState === "submitted") {
        // a stale-submitted cancellation releases the hold: the reversal is
        // composed ONLY when the hold exists (cancel from requested/approved
        // posts nothing — the V5 gate would rightly reject a mirror journal)
        await this.postJournal(client, `payout:${payoutId}:reverse`, [
          line(1, clearing, "debit"), line(2, payable, "credit"),
        ]);
      }
      return { payoutId, state };
    });
  }

  /**
   * Batch-owned lifecycle write. Fence assertion, state transition, journals,
   * and the end-of-transaction lease renewal all share one DB transaction.
   * If the lease expires while the operation is running, renewal fails and
   * PostgreSQL rolls back the payout and ledger mutations together.
   */
  async payoutEventWithLease(
    lease: BatchLeaseContext,
    payoutId: string,
    event: PayoutEvent,
    actor: string,
    detail: Record<string, unknown> = {},
  ): Promise<{ payoutId: string; state: string }> {
    return this.runTx(async (client) => {
      await this.setProduct(client);
      await assertBatchLease(client, lease);
      const result = await this.applyPayoutEventInTransaction(
        client, payoutId, event, actor, detail,
      );
      await heartbeatBatchLease(client, lease);
      return result;
    });
  }

  private async applyPayoutEventInTransaction(
    client: QueryClient,
    payoutId: string,
    event: PayoutEvent,
    actor: string,
    detail: Record<string, unknown>,
  ): Promise<{ payoutId: string; state: string }> {
    const row = (await client.query<{ amount_minor: string; currency_code: string; state: string }>(
      `SELECT amount_minor, currency_code, state FROM public.payout_instructions
        WHERE payout_id = $1`, [payoutId])).rows[0];
    if (!row) throw new Error("payout not found");
    const amount = row.amount_minor;
    const ccy = row.currency_code;
    const fromState = row.state;
    // One PostgreSQL client executes one query at a time. Keep these reads
    // sequential rather than queueing concurrent client.query() calls; this
    // also avoids pg's deprecated overlapping-query behavior on PoolClient.
    const payable = await this.accountId(client, this.accounts.payable, ccy);
    const clearing = await this.accountId(client, this.accounts.clearing, ccy);
    const cash = await this.accountId(client, this.accounts.cash, ccy);
    const line = (n: number, account_id: string, direction: "debit" | "credit") =>
      ({ line_no: n, account_id, currency_code: ccy, direction, amount_minor: amount });

    if (event === "submit") {
      await this.postJournal(client, `payout:${payoutId}:hold`, [
        line(1, payable, "debit"), line(2, clearing, "credit"),
      ]);
    }
    const state = (await client.query<{ apply_payout_transition: string }>(
      "SELECT private.apply_payout_transition($1,$2,$3,$4::jsonb)",
      [payoutId, event, actor, JSON.stringify(detail)])).rows[0]!.apply_payout_transition;
    if (event === "settle") {
      await this.postJournal(client, `payout:${payoutId}:settle`, [
        line(1, clearing, "debit"), line(2, cash, "credit"),
      ]);
    } else if (event === "fail") {
      await this.postJournal(client, `payout:${payoutId}:reverse`, [
        line(1, clearing, "debit"), line(2, payable, "credit"),
      ]);
    } else if (event === "return") {
      await this.postJournal(client, `payout:${payoutId}:return`, [
        line(1, cash, "debit"), line(2, payable, "credit"),
      ]);
    } else if (event === "cancel" && fromState === "submitted") {
      await this.postJournal(client, `payout:${payoutId}:reverse`, [
        line(1, clearing, "debit"), line(2, payable, "credit"),
      ]);
    }
    return { payoutId, state };
  }

  async getPayout(payoutId: string):
    Promise<{ payoutId: string; state: string; amountMinor: string; currencyCode: string;
              destinationId: string; requester: string; approver: string | null;
              traceRef: string | null } | null> {
    return this.runTx(async (client) => {
      await this.setProduct(client);
      const r = (await client.query<{
        payout_id: string; state: string; amount_minor: string; currency_code: string;
        destination_id: string; requester: string; approver: string | null; trace_ref: string | null;
      }>(`SELECT payout_id, state, amount_minor, currency_code, destination_id,
                 requester, approver, trace_ref
            FROM public.payout_instructions WHERE payout_id = $1`, [payoutId]));
      const row = r.rows[0];
      if (!row) return null;
      return {
        payoutId: row.payout_id, state: row.state, amountMinor: row.amount_minor,
        currencyCode: row.currency_code, destinationId: row.destination_id,
        requester: row.requester, approver: row.approver, traceRef: row.trace_ref,
      };
    });
  }

  async getDestination(destinationId: string):
    Promise<{ destinationId: string; status: string; holderRef: string } | null> {
    return this.runTx(async (client) => {
      await this.setProduct(client);
      const r = (await client.query<{ destination_id: string; status: string; holder_ref: string }>(
        `SELECT destination_id, status, holder_ref FROM public.payout_destinations
          WHERE destination_id = $1`, [destinationId]));
      const row = r.rows[0];
      if (!row) return null;
      return { destinationId: row.destination_id, status: row.status, holderRef: row.holder_ref };
    });
  }
}
