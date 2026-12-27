/**
 * Commission engine service — g10 slice 1, per LOT-ENG-COMM-001 v1.
 *
 * Commissions are immutable EVENTS (draft -> earned -> applied -> clawed_back),
 * never balances. Duplicate ingest is a read-and-keep (the DB idempotency
 * key is the arbiter). Apply is ledger-first: the status flip and the balanced
 * double-entry journal commit in ONE transaction (runTx = the tenant pool's
 * withTenantTransaction) — a commission that did not post is not earned.
 * Money is NUMERIC(38,0) strings end-to-end.
 *
 * Idempotency key (D3): sha256 of the canonical string
 *   tenant|product|attribution_id|rule_version|period_id|payee_role|payee_ref
 * The tenant/product legs come from the TENANT CONTEXT (requireTenant), never
 * from arguments — a session can only ingest into its own (tenant, product).
 */
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { requireTenant } from "../tenants/context.js";

export type CommissionTxRunner = <T>(
  fn: (client: PoolClient) => Promise<T>,
) => Promise<T>;

export interface IngestInput {
  attributionId: string;
  ruleVersion: number;
  periodId: string;
  payeeRole: string;
  payeeRef: string;
  amountMinor: string;      // NUMERIC(38,0) string, > 0
  currencyCode: string;     // ISO-4217 alpha-3
  originRef?: string | null;
}

export interface IngestResult {
  eventId: string;
  duplicate: boolean;       // true = same conversion already ingested (kept)
}

export interface ApplyResult {
  journalId: string;
  duplicate: boolean;
}

export class CommissionService {
  constructor(private readonly runTx: CommissionTxRunner) {}

  /** Deterministic, period-scoped idempotency key (D3). */
  static idempotencyKey(tenant: string, product: string, i: IngestInput): string {
    const canonical = [tenant, product, i.attributionId, String(i.ruleVersion),
                       i.periodId, i.payeeRole, i.payeeRef].join("|");
    return "c" + createHash("sha256").update(canonical).digest("hex").slice(0, 63);
  }

  /** Ingest a conversion: INSERT the draft; a unique violation is a READ-AND-KEEP. */
  async ingest(input: IngestInput): Promise<IngestResult> {
    const ctx = requireTenant();
    const key = CommissionService.idempotencyKey(ctx.tenantId, ctx.productScope, input);
    return this.runTx(async (c) => {
      const ins = await c.query<{ event_id: string }>(
        `INSERT INTO public.commission_events
           (tenant_id, product_id, attribution_id, rule_version, period_id,
            payee_role, payee_ref, amount_minor, currency_code, idempotency_key, origin_ref)
         SELECT (current_setting('app.tenant_id',true))::uuid,
                current_setting('app.product_id',true),
                $1,$2,$3,$4,$5,$6,$7,$8,$9
         RETURNING event_id`,
        [input.attributionId, input.ruleVersion, input.periodId, input.payeeRole,
         input.payeeRef, input.amountMinor, input.currencyCode, key, input.originRef ?? null],
      );
      const row = ins.rows[0];
      if (row) return { eventId: String(row.event_id), duplicate: false };
      throw new Error("commission insert returned no row");
    }).catch((err: unknown & { code?: string }) => {
      if (err && err.code === "23505") {
        // unique violation — the DB is the arbiter: read-and-keep
        return this.runTx(async (c) => {
          const dup = await c.query<{ event_id: string }>(
            "SELECT event_id FROM public.commission_events WHERE idempotency_key = $1", [key]);
          const found = dup.rows[0];
          if (found) return { eventId: String(found.event_id), duplicate: true };
          throw new Error("commission idempotency race: insert failed but no row found");
        });
      }
      throw err;
    });
  }

  /** draft -> earned (maker-checker approval path; actor is server-bound upstream). */
  async markEarned(eventId: string, actor: string, reason: string): Promise<void> {
    await this.runTx(async (c) => {
      await c.query("SELECT private_commission.set_status($1, 'draft', 'earned', $2, $3)",
        [eventId, actor, reason]);
    });
  }

  /**
   * earned -> applied + balanced double-entry journal, ONE transaction.
   * Journal shape (D6): DR commission-expense / CR partner-payable — the two
   * account uuids come from program config supplied by the caller; the
   * ledger's post_journal enforces per-currency balancing, account
   * availability and its own two-layer idempotency.
   */
  async apply(eventId: string, actor: string,
              debitAccountId: string, creditAccountId: string,
              journalIdempotencyKey: string): Promise<ApplyResult> {
    return this.runTx(async (c) => {
      const { rows } = await c.query<{
        amount_minor: string; currency_code: string; status: string }>(
        `SELECT amount_minor, currency_code, status FROM public.commission_events
          WHERE event_id = $1 FOR UPDATE`, [eventId]);
      const ev = rows[0];
      if (!ev) throw new Error("commission event not found");
      if (ev.status !== "earned") {
        throw new Error(`apply requires status=earned, event is ${ev.status}`);
      }
      const posted = await c.query<{ journal_id: string; duplicate: boolean }>(
        "SELECT * FROM post_journal($1,$2,$3,$4::jsonb)",
        [journalIdempotencyKey, eventId, eventId, JSON.stringify([
          { line_no: 1, account_id: debitAccountId, currency_code: ev.currency_code,
            direction: "debit", amount_minor: ev.amount_minor },
          { line_no: 2, account_id: creditAccountId, currency_code: ev.currency_code,
            direction: "credit", amount_minor: ev.amount_minor },
        ])]);
      const jr = posted.rows[0];
      if (!jr) throw new Error("post_journal returned no row");
      await c.query("SELECT private_commission.set_status($1, 'earned', 'applied', $2, $3)",
        [eventId, actor, `journal:${jr.journal_id}`]);
      return { journalId: String(jr.journal_id), duplicate: jr.duplicate === true };
    });
  }

  /** applied -> clawed_back (append-only reversal linked to the original, D7). */
  async clawback(eventId: string, actor: string, reason: string): Promise<void> {
    await this.runTx(async (c) => {
      await c.query("SELECT private_commission.set_status($1, 'applied', 'clawed_back', $2, $3)",
        [eventId, actor, reason]);
    });
  }

  async get(eventId: string): Promise<{ eventId: string; status: string } | null> {
    return this.runTx(async (c) => {
      const { rows } = await c.query<{ event_id: string; status: string }>(
        "SELECT event_id, status FROM public.commission_events WHERE event_id = $1", [eventId]);
      const r = rows[0];
      return r ? { eventId: String(r.event_id), status: r.status } : null;
    });
  }
}
