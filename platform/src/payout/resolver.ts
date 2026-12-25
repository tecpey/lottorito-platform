/**
 * Break resolution service — LOT-PAYOUT-001-RESOLVE.
 *
 * Research basis (2026 deep search):
 *   - Four-eyes (xworld 2026-11): the checker must see the SAME version that
 *     takes effect — intent content is immutable (guard trigger); a
 *     correction is a NEW resolution row.
 *   - Maker-checker as an API contract (ericgitangu 2026-12): approval binds
 *     to the exact immutable intent; single-use consumption; expiry.
 *   - Only TERMINAL evidence moves an unknown payout (dev.to 2026-11):
 *     money decisions go through the SAME governed transition functions as
 *     any other actor — no side doors; a refused transition rolls the whole
 *     resolution back (fail-closed, one transaction).
 *   - Closure without evidence is not auditable (centaurcareers 2026-09):
 *     evidence is mandatory on propose.
 */
import { randomUUID } from "node:crypto";
import type { PayoutService, QueryClient } from "./service.js";
import { requireTenant } from "../tenants/context.js";

export type ResolveRunner = PayoutService["runTx"];

export interface ResolutionInput {
  breakId: string;
  decision: "settle" | "fail" | "return" | "dismiss";
  traceRef?: string; // terminal evidence for settle/fail/return
  evidence: Record<string, unknown>;
  maker: string;
  intentVersion?: number;
}

export interface ResolutionView {
  resolutionId: string;
  breakId: string;
  decision: string;
  traceRef: string | null;
  maker: string;
  checker: string | null;
  status: string;
  /** MC-2: checker's decision note, bound at approval time, immutable. */
  checkerNote: string | null;
  /** MC-1: who rejected, when, and why (NULL unless status = 'rejected'). */
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectReason: string | null;
}

export class BreakResolutionService {
  constructor(private readonly runner: ResolveRunner) {}

  /**
   * MC-1 (LDR-099): a governed REJECT path — maker or checker may reject a
   * proposed or approved resolution WITH a mandatory reason; the break's
   * one-OPEN-resolution index is freed without executing the (wrong)
   * decision. Terminal rows are never rejectable.
   */
  async reject(resolutionId: string, actor: string, reason: string):
    Promise<{ resolutionId: string; status: string; rejectedBy: string }> {
    return this.runner(async (client) => {
      await setProductScope(client);
      const r = await client.query<{ reject_break_resolution: { resolution_id: string; status: string; rejected_by: string } }>(
        `SELECT private.reject_break_resolution($1,$2,$3) AS reject_break_resolution`,
        [resolutionId, actor, reason]);
      const j = r.rows[0]!.reject_break_resolution;
      return { resolutionId: j.resolution_id, status: j.status, rejectedBy: j.rejected_by };
    });
  }

  /** Maker proposes a resolution intent (content-immutable once proposed). */
  async propose(input: ResolutionInput): Promise<{ resolutionId: string }> {
    const version = input.intentVersion ?? 1;
    return this.runner(async (client) => {
      await setProductScope(client);
      const r = await client.query<{ propose_break_resolution: string }>(
        `SELECT private.propose_break_resolution($1,$2,$3,$4::jsonb,$5,$6)
           AS propose_break_resolution`,
        [input.breakId, input.decision, input.traceRef ?? null,
         JSON.stringify(input.evidence), input.maker, version]);
      return { resolutionId: r.rows[0]!.propose_break_resolution };
    });
  }

  /**
   * Checker approves the exact intent (maker-checker enforced in the DB).
   * MC-2 (LDR-099): the checker may bind a decision note at approval time;
   * the note is immutable afterwards (guard-enforced).
   */
  async approve(resolutionId: string, approver: string, ttlMinutes = 60,
                note?: string):
    Promise<{ resolutionId: string; approvedUntil: string }> {
    return this.runner(async (client) => {
      await setProductScope(client);
      const r = await client.query<{ approve_break_resolution: { resolution_id: string; approved_until: string } }>(
        `SELECT private.approve_break_resolution($1,$2,$3,$4) AS approve_break_resolution`,
        [resolutionId, approver, ttlMinutes, note ?? null]);
      const j = r.rows[0]!.approve_break_resolution;
      return { resolutionId: j.resolution_id, approvedUntil: j.approved_until };
    });
  }

  /**
   * Apply the approved resolution: consume (single-use CAS), resolve the
   * break, and run the governed domain transition — all in ONE transaction;
   * the caller's journals (settlement/reversal) compose on the same client,
   * so a refused transition rolls back the whole resolution (fail-closed).
   */
  async apply(resolutionId: string, operator: string, svc?: PayoutService):
    Promise<{ resolutionId: string; breakId: string; decision: string; payoutId: string | null }> {
    return this.runner(async (client) => {
      await setProductScope(client);
      // the domain transition and the break/resolution updates commit or
      // roll back together — the definer function performs the transition
      // itself via private.apply_payout_transition (same governed path);
      // the service-composed journals (settlement/reversal) are added on
      // the same client when a payout is bound
      const r = await client.query<{ apply_break_resolution: { resolution_id: string; break_id: string; decision: string; payout_id: string | null } }>(
        `SELECT private.apply_break_resolution($1,$2) AS apply_break_resolution`,
        [resolutionId, operator]);
      const j = r.rows[0]!.apply_break_resolution;
      // compose the money journals on the SAME client/transaction, with the
      // SAME idempotency keys PayoutService would have used — post_journal
      // dedupes by key, so replay or a prior posting cannot double-post
      if (j.payout_id && j.decision !== "dismiss") {
        await this.postDecisionJournal(client, j.payout_id, j.decision);
      }
      return { resolutionId: j.resolution_id, breakId: j.break_id,
               decision: j.decision, payoutId: j.payout_id };
    });
  }

  /**
   * Journal composition mirroring PayoutService.payoutEvent exactly (same
   * idempotency keys, same account codes): settle Dr clearing / Cr cash,
   * fail Dr clearing / Cr payable, return Dr cash / Cr payable.
   */
  private async postDecisionJournal(client: QueryClient, payoutId: string,
                                    decision: string): Promise<void> {
    const row = (await client.query<{ amount_minor: string; currency_code: string }>(
      `SELECT amount_minor, currency_code FROM public.payout_instructions
        WHERE payout_id = $1`, [payoutId])).rows[0];
    if (!row) throw new Error("payout not found for journal composition");
    const amount = row.amount_minor;
    const ccy = row.currency_code;
    const acct = async (code: string): Promise<string> => {
      const r = await client.query<{ account_id: string }>(
        `SELECT account_id FROM public.ledger_accounts
          WHERE account_code = $1 AND currency_code = $2 AND active`, [code, ccy]);
      if (!r.rows[0]) throw new Error(`payout account not configured: ${code} (${ccy})`);
      return r.rows[0]!.account_id;
    };
    const [payable, clearing, cash] = await Promise.all([
      acct("MERCHANT-PAY"), acct("PAYOUT-CLEAR"), acct("CASH")]);
    const line = (n: number, account_id: string, direction: "debit" | "credit") =>
      ({ line_no: n, account_id, currency_code: ccy, direction, amount_minor: amount });
    const key = `payout:${payoutId}:${decision === "fail" ? "reverse" : decision}`;
    const lines = decision === "settle"
      ? [line(1, clearing, "debit"), line(2, cash, "credit")]
      : decision === "fail"
        ? [line(1, clearing, "debit"), line(2, payable, "credit")]
        : [line(1, cash, "debit"), line(2, payable, "credit")]; // return
    await client.query("SELECT * FROM post_journal($1,$2,$3,$4::jsonb)",
      [key, randomUUID(), randomUUID(), JSON.stringify(lines)]);
  }

  /** Read-only views. */
  async get(resolutionId: string): Promise<ResolutionView | null> {
    return this.runner(async (client) => {
      await setProductScope(client);
      const r = await client.query<Record<string, unknown>>(
        `SELECT resolution_id, break_id, decision, trace_ref, maker, checker, status,
                checker_note, rejected_by, rejected_at, reject_reason
           FROM public.payout_break_resolutions
          WHERE resolution_id = $1`, [resolutionId]);
      const row = r.rows[0];
      if (!row) return null;
      return { resolutionId: row.resolution_id as string,
               breakId: row.break_id as string,
               decision: row.decision as string,
               traceRef: (row.trace_ref as string | null) ?? null,
               maker: row.maker as string,
               checker: (row.checker as string | null) ?? null,
               status: row.status as string,
               checkerNote: (row.checker_note as string | null) ?? null,
               rejectedBy: (row.rejected_by as string | null) ?? null,
               rejectedAt: row.rejected_at ? String(row.rejected_at) : null,
               rejectReason: (row.reject_reason as string | null) ?? null };
    });
  }

  async listForBreak(breakId: string): Promise<ResolutionView[]> {
    return this.runner(async (client) => {
      await setProductScope(client);
      const r = await client.query<Record<string, unknown>>(
        `SELECT resolution_id, break_id, decision, trace_ref, maker, checker, status,
                checker_note, rejected_by, rejected_at, reject_reason
           FROM public.payout_break_resolutions
          WHERE break_id = $1 ORDER BY created_at`, [breakId]);
      return r.rows.map(row => ({ resolutionId: row.resolution_id as string,
        breakId: row.break_id as string, decision: row.decision as string,
        traceRef: (row.trace_ref as string | null) ?? null,
        maker: row.maker as string,
        checker: (row.checker as string | null) ?? null,
        status: row.status as string,
        checkerNote: (row.checker_note as string | null) ?? null,
        rejectedBy: (row.rejected_by as string | null) ?? null,
        rejectedAt: row.rejected_at ? String(row.rejected_at) : null,
        rejectReason: (row.reject_reason as string | null) ?? null }));
    });
  }
}

async function setProductScope(client: QueryClient): Promise<void> {
  const ctx = requireTenant();
  if (ctx.productScope !== "affiliate_agent" && ctx.productScope !== "lottery") {
    throw new Error("product scope does not permit payout operations");
  }
  await client.query("SELECT set_config($1, $2, true)", ["app.product_id", ctx.productScope]);
}
