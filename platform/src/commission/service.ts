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

  /**
   * draft -> earned — FULL maker-checker (g10 slice 3): the maker proposes,
   * the checker approves; both actors are server-bound and must differ.
   * One open proposal per event (DB UNIQUE), the whole flip is one tx.
   */
  async markEarned(eventId: string, makerActor: string, checkerActor: string,
                   reason: string): Promise<void> {
    if (makerActor === checkerActor) {
      throw new Error("maker-checker violation: maker and checker must differ");
    }
    return this.runTx(async (c) => {
      const pr = await c.query<{ propose_earned: string }>(
        "SELECT private_commission.propose_earned($1, $2, $3) AS propose_earned",
        [eventId, makerActor, reason]);
      const proposalId = pr.rows[0]?.propose_earned;
      if (!proposalId) throw new Error("propose_earned returned no proposal");
      await c.query("SELECT private_commission.approve_earned($1, $2)",
        [proposalId, checkerActor]);
    });
  }

  // ------------------------------------------------------------------
  // g10 slice 3 — attribution rule governance (admin API, DB-enforced)
  // ------------------------------------------------------------------

  /** Create a new rule version as a DRAFT (inactive until promoted). */
  async createRule(definition: unknown, actor: string): Promise<{ version: number }> {
    return this.runTx(async (c) => {
      const { rows } = await c.query<{ create_rule: number }>(
        "SELECT private_commission.create_rule($1::jsonb, $2) AS create_rule",
        [JSON.stringify(definition), actor]);
      const r = rows[0];
      if (!r) throw new Error("create_rule returned no version");
      return { version: Number(r.create_rule) };
    });
  }

  /** Promote a draft rule version to active — four-eyes in the DB. */
  async promoteRule(version: number, actor: string): Promise<void> {
    await this.runTx(async (c) => {
      await c.query("SELECT private_commission.promote_rule($1, $2)", [version, actor]);
    });
  }

  /** All rule versions (immutable records), newest first. */
  async listRules(): Promise<Array<{ version: number; definition: unknown;
    active: boolean; createdBy: string | null; promotedBy: string | null }>> {
    return this.runTx(async (c) => {
      const { rows } = await c.query<{ version: number; definition: unknown; active: boolean;
        created_by: string | null; promoted_by: string | null }>(
        `SELECT version, definition, active, created_by, promoted_by
           FROM public.attribution_rules ORDER BY version DESC`);
      return rows.map((r) => ({ version: Number(r.version), definition: r.definition,
        active: r.active, createdBy: r.created_by, promotedBy: r.promoted_by }));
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

  // ------------------------------------------------------------------
  // g10 slice 2 — fraud holds (D8) + payout-ready + variance (LOT-ENG-COMM-001 v1)
  // ------------------------------------------------------------------

  /** Place a fraud hold on an event (control-plane row; the event is untouched). */
  async placeHold(eventId: string, actor: string, reason: string): Promise<{ holdId: string }> {
    return this.runTx(async (c) => {
      const { rows } = await c.query<{ place_hold: string }>(
        "SELECT private_commission.place_hold($1, $2, $3) AS place_hold",
        [eventId, reason, actor]);
      const r = rows[0];
      if (!r) throw new Error("place_hold returned no row");
      return { holdId: String(r.place_hold) };
    });
  }

  /** Release a hold — maker-checker enforced in the DB (session_user differs). */
  async releaseHold(holdId: string, actor: string): Promise<void> {
    await this.runTx(async (c) => {
      await c.query("SELECT private_commission.release_hold($1, $2)", [holdId, actor]);
    });
  }

  /** Open holds, oldest first (the ops queue). */
  async listHolds(status = "open"): Promise<Array<{ holdId: string; eventId: string;
    payeeScope: string; reason: string; status: string; createdBy: string }>> {
    return this.runTx(async (c) => {
      const { rows } = await c.query<{ hold_id: string; event_id: string; payee_scope: string;
        reason: string; status: string; created_by: string }>(
        `SELECT hold_id, event_id, payee_scope, reason, status, created_by
           FROM public.commission_holds WHERE status = $1
          ORDER BY created_at ASC`, [status]);
      return rows.map((r) => ({ holdId: String(r.hold_id), eventId: String(r.event_id),
        payeeScope: r.payee_scope, reason: r.reason, status: r.status, createdBy: r.created_by }));
    });
  }

  /**
   * Payout-ready commissions: status = applied AND no OPEN hold on the event
   * AND no OPEN hold on the payee (payee-scoped control — D8). Held exposure
   * is EXCLUDED here but stays visible in listHolds/variance.
   */
  async payoutReady(limit = 100): Promise<Array<{ eventId: string; amountMinor: string;
    currencyCode: string; payeeRole: string; payeeRef: string; periodId: string }>> {
    return this.runTx(async (c) => {
      const { rows } = await c.query<{ event_id: string; amount_minor: string;
        currency_code: string; payee_role: string; payee_ref: string; period_id: string }>(
        `SELECT e.event_id, e.amount_minor, e.currency_code, e.payee_role, e.payee_ref, e.period_id
           FROM public.commission_events e
          WHERE e.status = 'applied'
            AND NOT EXISTS (SELECT 1 FROM public.commission_holds h
                             WHERE h.tenant_id = e.tenant_id AND h.product_id = e.product_id
                               AND h.event_id = e.event_id AND h.status = 'open')
            AND NOT EXISTS (SELECT 1 FROM public.commission_holds h2
                             WHERE h2.tenant_id = e.tenant_id AND h2.product_id = e.product_id
                               AND h2.payee_scope = e.payee_role || ':' || e.payee_ref
                               AND h2.status = 'open')
          ORDER BY e.created_at ASC LIMIT $1`, [limit]);
      return rows.map((r) => ({ eventId: String(r.event_id), amountMinor: r.amount_minor,
        currencyCode: r.currency_code, payeeRole: r.payee_role, payeeRef: r.payee_ref,
        periodId: r.period_id }));
    });
  }

  /**
   * Variance summary — unmatched/flagged exposure by status and currency:
   * draft = ingested but not yet approved (backlog), open holds = held
   * exposure awaiting investigation. Applied-without-hold is payout-ready
   * (see payoutReady) and intentionally not part of the variance view.
   */
  async variance(): Promise<Array<{ bucket: string; currencyCode: string;
    count: string; totalMinor: string }>> {
    return this.runTx(async (c) => {
      const { rows } = await c.query<{ bucket: string; currency_code: string;
        count: string; total: string }>(
        `SELECT bucket, currency_code, count(*)::text AS count, SUM(amount_minor)::text AS total
           FROM (
             SELECT 'draft_unapproved'::text AS bucket, currency_code, amount_minor
               FROM public.commission_events WHERE status = 'draft'
             UNION ALL
             SELECT 'held_open'::text AS bucket, e.currency_code, e.amount_minor
               FROM public.commission_events e
              WHERE EXISTS (SELECT 1 FROM public.commission_holds h
                             WHERE h.tenant_id = e.tenant_id AND h.product_id = e.product_id
                               AND h.status = 'open'
                               AND (h.event_id = e.event_id
                                    OR h.payee_scope = e.payee_role || ':' || e.payee_ref))
           ) v
          GROUP BY bucket, currency_code ORDER BY bucket, currency_code`);
      return rows.map((r) => ({ bucket: r.bucket, currencyCode: r.currency_code,
        count: r.count, totalMinor: r.total }));
    });
  }
}
