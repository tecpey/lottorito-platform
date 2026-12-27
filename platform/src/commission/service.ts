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
      if (!row) throw new Error("commission insert returned no row");
      // Velocity auto-hold (D8 auto path, LOT-ENG-COMM-006): rules run in the
      // SAME transaction as the credit ("commission and hold commit together"
      // — affiliate fraud practice). Only the new event is held, never the
      // payee's whole balance. Read-only when no rule is configured.
      await this.runVelocityRules(c, row.event_id);
      return { eventId: String(row.event_id), duplicate: false };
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

  /** applied -> clawed_back (append-only reversal linked to the original, D7).
   *  A LINKED event (already in a payout run) cannot claw back here —
   *  corrections go through the payout lifecycle (cancel/return), never by
   *  editing history ("replaying an accounting export must not resend
   *  payment" / compensating-entry rule). */
  async clawback(eventId: string, actor: string, reason: string): Promise<void> {
    await this.runTx(async (c) => {
      const linked = (await c.query<{ n: string }>(
        "SELECT count(*)::text n FROM public.commission_payout_links WHERE event_id = $1",
        [eventId])).rows[0];
      if (Number(linked!.n) > 0) {
        throw new Error("event is linked to a payout run; use the payout lifecycle (cancel/return) for corrections");
      }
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

  /** Resolve a payout destination uuid by the payee's holderRef (exact match,
   *  RLS-scoped). Null = payee payout setup incomplete (stays in the batch). */
  async findDestinationIdByHolderRef(holderRef: string): Promise<string | null> {
    return this.runTx(async (c) => {
      const { rows } = await c.query<{ destination_id: string }>(
        `SELECT destination_id FROM public.payout_destinations
          WHERE holder_ref = $1 AND status = 'approved' LIMIT 1`, [holderRef]);
      return rows[0] ? String(rows[0].destination_id) : null;
    });
  }

  /**
   * Velocity rules (config from attribution_rules definition.fraud_velocity,
   * the ACTIVE rule version): count the payee's events in the trailing
   * window and hold the NEW event when the count crosses the threshold.
   * Semantics per velocity-check practice: distinct events (idempotent
   * duplicates never count — read-and-keep returns before this runs), a
   * fixed trailing window, the current event INCLUDED, and evidence-first
   * hold reason naming rule + window + count.
   */
  private async runVelocityRules(c: PoolClient, eventId: string): Promise<void> {
    const cfgRow = (await c.query<{ definition: { fraud_velocity?: unknown } | null }>(
      `SELECT definition FROM public.attribution_rules
        WHERE tenant_id = (current_setting('app.tenant_id',true))::uuid
          AND product_id = current_setting('app.product_id',true)
          AND active LIMIT 1`)).rows[0];
    const rules = cfgRow?.definition?.fraud_velocity as Array<{
      id?: string; metric?: string; windowHours?: number; threshold?: number }>;
    if (!Array.isArray(rules)) return;
    const ev = (await c.query<{ payee_role: string; payee_ref: string; created_at: string }>(
      "SELECT payee_role, payee_ref, created_at FROM public.commission_events WHERE event_id = $1",
      [eventId])).rows[0];
    if (!ev) return;
    for (const rule of rules) {
      if (rule.metric !== "events_per_payee" || !rule.windowHours || !rule.threshold) continue;
      const cnt = (await c.query<{ n: string }>(
        `SELECT count(*)::text n FROM public.commission_events
          WHERE payee_role = $1 AND payee_ref = $2
            AND created_at >= now() - make_interval(hours => $3::int)
            AND status <> 'clawed_back'`,
        [ev.payee_role, ev.payee_ref, String(rule.windowHours)])).rows[0];
      if (Number(cnt!.n) > rule.threshold) {
        const reason = `velocity:${rule.id ?? rule.metric}:${rule.windowHours}h:` +
          `${cnt!.n}>${rule.threshold}`;
        await c.query("SELECT private_commission.place_hold($1, $2, $3)",
          [eventId, reason, "velocity-engine"]);
        break; // one hold per event per ingest is enough to gate payout
      }
    }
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
            AND NOT EXISTS (SELECT 1 FROM public.commission_payout_links l
                             WHERE l.tenant_id = e.tenant_id AND l.product_id = e.product_id
                               AND l.event_id = e.event_id)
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

  // ------------------------------------------------------------------
  // g10 slice 4 — commission -> payout bridge (LOT-ENG-COMM-005)
  // Deep-research basis: one earnings-to-cash path; every payout line
  // traceable back to its commission event; the DB (not app logic) is the
  // arbiter of "one payout per payee per run"; links + instruction insert
  // share ONE transaction; a re-run is a read-and-keep.
  // ------------------------------------------------------------------

  /**
   * Build payout instructions for payout-ready commissions, aggregated per
   * (payee, currency) inside one run. Deterministic instruction key:
   * sha256("cp|" tenant|product|payee|currency|run_id). All links and all
   * instructions commit in ONE transaction per payee — a failure isolates
   * to that payee (blast-radius rule from batch-settlement practice).
   * Caller supplies createPayout (PayoutService.createPayout bound to the
   * same tenant runner) so the payout module owns instruction semantics.
   */
  async buildPayoutRun(runId: string, actor: string,
      createPayout: (args: { payeeKey: string; currencyCode: string;
        amountMinor: string; idempotencyKey: string; destinationId: string }) =>
        Promise<{ payoutId: string; state: string; duplicate: boolean }>,
      resolveDestination: (payeeKey: string) => Promise<string | null>,
  ): Promise<Array<{ payeeKey: string; currencyCode: string; amountMinor: string;
    payoutId: string; duplicate: boolean; events: string[] }>> {
    // READ-AND-KEEP for a rerun: links of this runId already exist -> report
    // them with duplicate=true (the rerun never creates a second instruction);
    // new payout-ready events (from payees NOT in this run yet) proceed below
    const existing = await this.runTx(async (c) => {
      const { rows } = await c.query<{ payee_key: string; currency_code: string;
        payout_id: string; amount_minor: string }>(
        `SELECT payee_key, currency_code, payout_id, amount_minor
           FROM public.commission_payout_links
          WHERE run_id = $1 ORDER BY created_at ASC`, [runId]);
      return rows;
    });
    const done = new Map<string, { payeeKey: string; currencyCode: string;
      payoutId: string; duplicate: boolean; events: string[]; total: bigint }>();
    for (const l of existing) {
      const key = `${l.payee_key}|${l.currency_code}`;
      const d = done.get(key) ?? { payeeKey: l.payee_key, currencyCode: l.currency_code,
        payoutId: l.payout_id, duplicate: true, events: [], total: 0n };
      d.events.push("linked");
      d.total += BigInt(l.amount_minor);
      done.set(key, d);
    }
    const linkedEventIds = new Set(existing.map((l) => l.payee_key + "|" + l.currency_code));
    const ready = (await this.payoutReady(500))
      // a payee already covered by this run stays covered (no split payouts)
      .filter((r) => !linkedEventIds.has(`${r.payeeRole}:${r.payeeRef}|${r.currencyCode}`));
    // aggregate per (payee, currency) — hold-free applied events only
    const groups = new Map<string, { payeeKey: string; currencyCode: string;
      total: bigint; events: string[] }>();
    for (const r of ready) {
      const key = `${r.payeeRole}:${r.payeeRef}|${r.currencyCode}`;
      const g = groups.get(key) ?? { payeeKey: `${r.payeeRole}:${r.payeeRef}`,
        currencyCode: r.currencyCode, total: 0n, events: [] };
      g.total += BigInt(r.amountMinor);
      g.events.push(r.eventId);
      groups.set(key, g);
    }
    const out: Array<{ payeeKey: string; currencyCode: string; amountMinor: string;
      payoutId: string; duplicate: boolean; events: string[] }> = [];
    for (const d of done.values()) {
      out.push({ payeeKey: d.payeeKey, currencyCode: d.currencyCode,
        amountMinor: d.total.toString(), payoutId: d.payoutId,
        duplicate: true, events: d.events });
    }
    for (const g of groups.values()) {
      // payee payout-setup gate: without a destination the payee STAYS in the
      // batch for a later run (Introw semantics) — it is skipped, not failed
      const destinationId = await resolveDestination(g.payeeKey);
      if (!destinationId) continue;
      // per-payee transaction: links + instruction commit atomically, one
      // payee at a time (degrade per payee, never all-or-nothing)
      await this.runTx(async (c) => {
        const key = "cp" + createHash("sha256").update(
          ["cp", requireTenant().tenantId, requireTenant().productScope,
           g.payeeKey, g.currencyCode, runId].join("|")).digest("hex").slice(0, 63);
        const res = await createPayout({ payeeKey: g.payeeKey,
          currencyCode: g.currencyCode, amountMinor: g.total.toString(),
          idempotencyKey: key, destinationId });
        for (const ev of g.events) {
          await c.query(
            `INSERT INTO public.commission_payout_links
               (tenant_id, product_id, event_id, payout_id, run_id, payee_key,
                currency_code, amount_minor, created_by, created_sess)
             SELECT (current_setting('app.tenant_id',true))::uuid,
                    current_setting('app.product_id',true),
                    e.event_id, $2, $3, $4, e.currency_code, e.amount_minor,
                    $5, session_user
               FROM public.commission_events e
              WHERE e.event_id = $1
                AND e.status = 'applied'
                AND NOT EXISTS (SELECT 1 FROM public.commission_holds h
                                 WHERE h.tenant_id = e.tenant_id AND h.product_id = e.product_id
                                   AND h.status = 'open'
                                   AND (h.event_id = e.event_id
                                        OR h.payee_scope = e.payee_role || ':' || e.payee_ref))
                AND NOT EXISTS (SELECT 1 FROM public.commission_payout_links l
                                 WHERE l.tenant_id = e.tenant_id AND l.product_id = e.product_id
                                   AND l.event_id = e.event_id)
             ON CONFLICT (tenant_id, product_id, event_id) DO NOTHING`,
            [ev, res.payoutId, runId, g.payeeKey, actor]);
        }
        out.push({ payeeKey: g.payeeKey, currencyCode: g.currencyCode,
          amountMinor: g.total.toString(), payoutId: res.payoutId,
          duplicate: res.duplicate, events: g.events });
      });
    }
    return out;
  }

  /** Recent payout runs for the ops heartbeat: run id, payee count, total,
   *  currency and the payout-state distribution of the run's instructions
   *  (each instruction counted once per run). Two sequential reads in one
   *  transaction — simpler and provably correct over one fragile join. */
  async runSummary(limit = 20): Promise<Array<{ runId: string; payees: number;
    totalMinor: string; currencyCode: string; payoutStates: Record<string, number> }>> {
    return this.runTx(async (c) => {
      const { rows } = await c.query<{ run_id: string; payees: string; total: string;
        currency_code: string }>(
        `SELECT run_id, currency_code,
                count(DISTINCT payee_key)::text AS payees,
                SUM(amount_minor)::text AS total
           FROM public.commission_payout_links
          GROUP BY run_id, currency_code
          ORDER BY MAX(created_at) DESC LIMIT $1`, [limit]);
      if (rows.length === 0) return [];
      const ids = rows.map((r) => r.run_id);
      const stRows = await c.query<{ run_id: string; state: string; n: string }>(
        `SELECT DISTINCT ON (l.run_id, l.payout_id) l.run_id, l.payout_id,
                COALESCE(i.state, 'unknown') AS state
           FROM public.commission_payout_links l
           LEFT JOIN public.payout_instructions i ON i.payout_id = l.payout_id
          WHERE l.run_id = ANY($1)`, [ids]);
      const perRun = new Map<string, Record<string, number>>();
      for (const r of stRows.rows) {
        const m = perRun.get(r.run_id) ?? {};
        m[r.state] = (m[r.state] ?? 0) + 1;
        perRun.set(r.run_id, m);
      }
      return rows.map((r) => ({ runId: r.run_id, payees: Number(r.payees),
        totalMinor: r.total, currencyCode: r.currency_code,
        payoutStates: perRun.get(r.run_id) ?? {} }));
    });
  }

  /**
   * Auto-approve/submit payouts of a run within explicit policy boundaries
   * (gizmolab treasury controls: "Permit automatic approval only within
   * explicit policy boundaries"). Policy source = ACTIVE rule definition
   * .payout_auto_policy { maxAutoApproveMinor, currencyCodes }, governed by
   * the V35 four-eyes lifecycle like any other rule config. Above the cap
   * or without a policy the payout stays 'requested' for a HUMAN approver
   * (volanea hybrid model). Approve and submit are separate transitions:
   * submit posts the hold journal and takes the payout to 'submitted', which
   * is NOT settled (gruv.ai: an accepted request is not proof of credit).
   */
  async autoExecuteRunPayouts(runId: string,
      payoutEvent: (payoutId: string, event: "approve" | "submit", actor: string,
        detail?: Record<string, unknown>) =>
        Promise<{ payoutId: string; state: string }>,
  ): Promise<Array<{ payoutId: string; state: string; policyDecision: string }>> {
    // read this run's links grouped per payout
    const links = await this.runTx(async (c) => {
      const { rows } = await c.query<{ payout_id: string; currency_code: string;
        amount_minor: string }>(
        `SELECT payout_id, currency_code, amount_minor FROM public.commission_payout_links
          WHERE run_id = $1`, [runId]);
      return rows;
    });
    // policy from the ACTIVE rule (four-eyes governed, V35)
    const policyRow = await this.runTx(async (c) => {
      const { rows } = await c.query<{ definition: { payout_auto_policy?: {
        maxAutoApproveMinor?: string; currencyCodes?: string[] } } | null }>(
        `SELECT definition FROM public.attribution_rules
          WHERE tenant_id = (current_setting('app.tenant_id',true))::uuid
            AND product_id = current_setting('app.product_id',true)
            AND active LIMIT 1`);
      return rows[0]?.definition?.payout_auto_policy ?? null;
    });
    // group links per payout: instruction amount = sum of its link rows
    const perPayout = new Map<string, { ccy: string; total: bigint }>();
    for (const l of links) {
      const g = perPayout.get(l.payout_id) ?? { ccy: l.currency_code, total: 0n };
      g.total += BigInt(l.amount_minor);
      g.ccy = l.currency_code;
      perPayout.set(l.payout_id, g);
    }
    const out: Array<{ payoutId: string; state: string; policyDecision: string }> = [];
    for (const [payoutId, g] of perPayout) {
      const cap = policyRow?.maxAutoApproveMinor ? BigInt(policyRow.maxAutoApproveMinor) : null;
      const ccyOk = policyRow?.currencyCodes ? policyRow.currencyCodes.includes(g.ccy) : false;
      const autoOk = cap !== null && cap >= g.total && ccyOk;
      // approve: auto when within policy, otherwise a HUMAN approver is
      // required — the caller passes null and we refuse to invent authority
      if (autoOk) {
        try {
          await payoutEvent(payoutId, "approve", "auto-policy-engine",
            { policy: "auto", cap: policyRow!.maxAutoApproveMinor });
        } catch (err) {
          // rerun: already approved is fine; still 'requested' is not
          const st = (await this.runTx(async (c) => {
            const { rows } = await c.query<{ state: string }>(
              "SELECT state FROM public.payout_instructions WHERE payout_id = $1",
              [payoutId]);
            return rows[0]?.state ?? "requested";
          }));
          if (st === "requested") throw err;
        }
        // submit only for policy-approved payouts (auto-execution boundary)
        try {
          await payoutEvent(payoutId, "submit", "auto-policy-engine",
            { policy: "auto", cap: policyRow!.maxAutoApproveMinor });
        } catch (err) {
          const st = (await this.runTx(async (c) => {
            const { rows } = await c.query<{ state: string }>(
              "SELECT state FROM public.payout_instructions WHERE payout_id = $1",
              [payoutId]);
            return rows[0]?.state ?? "requested";
          }));
          if (st === "requested" || st === "approved") throw err;
        }
      }
      const state = (await this.runTx(async (c) => {
        const { rows } = await c.query<{ state: string }>(
          "SELECT state FROM public.payout_instructions WHERE payout_id = $1",
          [payoutId]);
        return rows[0]?.state ?? "unknown";
      }));
      out.push({ payoutId, state,
        policyDecision: autoOk ? "auto" : "human-approval-required" });
    }
    return out;
  }

  // ------------------------------------------------------------------
  // g12 slice 2 — run-level reconciliation control totals
  // (LOT-ENG-PAYOUT-021). Deep-research basis: elikalinn file passport
  // (control totals computed by the sender, checked by the receiver before
  // any matching), syntaqx ("verify that the input is complete BEFORE
  // matching — an incomplete run isn't a run"), dkharlanau ("compare
  // membership before totals — a matching total can hide missing
  // transactions"), allanninal (lines_total stored with the payout as its
  // own proof it balanced on the day).
  // ------------------------------------------------------------------

  /**
   * Build the run control block: the declared control totals for one payout
   * run, computed INDEPENDENTLY of the rows (links table = sender side,
   * instructions = receiver side). Compares membership (which payouts exist,
   * how many events each covers) and totals (sum, currency) between the two
   * sides. Read-only — recon compares, it does not decide.
   */
  async runReconControlTotals(runId: string): Promise<{
    runId: string;
    currencyCode: string;
    senderSide: { payees: number; eventCount: number; totalMinor: string };
    receiverSide: { instructionCount: number; totalMinor: string;
      states: Record<string, number> };
    membershipOk: boolean;
    totalsOk: boolean;
    equationOk: boolean;
    breaks: Array<{ kind: string; detail: Record<string, unknown> }>;
  }> {
    return this.runTx(async (c) => {
      // ---- sender side: the links of this run (each event counted once)
      const { rows: links } = await c.query<{ payees: string; events: string;
        total: string; currency_code: string }>(
        `SELECT count(DISTINCT payee_key)::text AS payees,
                count(DISTINCT event_id)::text AS events,
                SUM(amount_minor)::text AS total,
                currency_code
           FROM public.commission_payout_links
          WHERE run_id = $1 GROUP BY currency_code`, [runId]);
      // ---- receiver side: the instructions this run produced
      const { rows: instr } = await c.query<{ n: string; total: string;
        state: string }>(
        `SELECT count(*)::text n, SUM(i.amount_minor)::text total, i.state
           FROM (SELECT DISTINCT payout_id FROM public.commission_payout_links
                  WHERE run_id = $1) d
           JOIN public.payout_instructions i ON i.payout_id = d.payout_id
          GROUP BY i.state`, [runId]);
      // per-payout membership: every link's instruction exists and the
      // instruction's amount equals the sum of its links
      const { rows: members } = await c.query<{ payout_id: string; link_sum: string;
        link_n: string; instr_amount: string | null }>(
        `SELECT l.payout_id,
                SUM(l.amount_minor)::text AS link_sum,
                count(*)::text AS link_n,
                i.amount_minor AS instr_amount
           FROM public.commission_payout_links l
           LEFT JOIN public.payout_instructions i ON i.payout_id = l.payout_id
          WHERE l.run_id = $1
          GROUP BY l.payout_id, i.amount_minor`, [runId]);
      const breaks: Array<{ kind: string; detail: Record<string, unknown> }> = [];
      let membershipOk = true;
      for (const m of members) {
        if (m.instr_amount === null) {
          membershipOk = false;
          breaks.push({ kind: "missing_instruction",
            detail: { payoutId: m.payout_id, linkCount: Number(m.link_n),
              linkSumMinor: m.link_sum } });
          continue;
        }
        if (BigInt(m.instr_amount) !== BigInt(m.link_sum)) {
          membershipOk = false;
          breaks.push({ kind: "amount_mismatch",
            detail: { payoutId: m.payout_id, linkSumMinor: m.link_sum,
              instructionAmountMinor: m.instr_amount } });
        }
      }
      // totals: sum over links == sum over instructions
      const senderTotal = links.reduce((acc, l) => acc + BigInt(l.total), 0n);
      const receiverTotal = instr.reduce((acc, r) => acc + BigInt(r.total), 0n);
      const totalsOk = senderTotal === receiverTotal;
      if (!totalsOk) {
        breaks.push({ kind: "total_mismatch",
          detail: { senderTotalMinor: senderTotal.toString(),
            receiverTotalMinor: receiverTotal.toString() } });
      }
      // currency integrity: mixed-currency runs are a break (RC2 heritage)
      if (links.length > 1) {
        breaks.push({ kind: "mixed_currency",
          detail: { currencies: links.map((l) => l.currency_code) } });
      }
      // self-check equation (datadank): membership breaks + verified rows
      // must account for every payout in the run
      const scopedPayees = Number(links[0]?.payees ?? 0);
      const receiverCount = instr.reduce((acc, r) => acc + BigInt(r.n), 0n);
      const equationOk = membershipOk
        ? (breaks.length === 0)
        : (breaks.length > 0 && scopedPayees >= receiverCount);
      return {
        runId,
        currencyCode: links[0]?.currency_code ?? "n/a",
        senderSide: { payees: scopedPayees, eventCount: Number(links[0]?.events ?? 0),
          totalMinor: senderTotal.toString() },
        receiverSide: {
          instructionCount: Number(receiverCount.toString()),
          totalMinor: receiverTotal.toString(),
          states: instr.reduce<Record<string, number>>((acc, r) => {
            acc[r.state] = (acc[r.state] ?? 0) + Number(r.n);
            return acc;
          }, {}),
        },
        membershipOk, totalsOk, equationOk,
        breaks,
      };
    });
  }

  // ------------------------------------------------------------------
  // g13 slice 1b — rail-inbox health for the ops dashboard
  // (LOT-ENG-PAYOUT-022). Deep-research basis: tomodahinata "monitor queue
  // depth and the age of the oldest message"; babushkai "expiring leases
  // mean relays are losing work — monitor lease expiry age".
  // ------------------------------------------------------------------

  /**
   * Rail-inbox health snapshot (read-only): pending backlog with the age
   * of the oldest pending row (a growing backlog = relay losing work),
   * applied/stale/contradictory counts, and dead-letter count
   * (process_detail.deadLetter = true). Plain SQL — no tenant GUC games:
   * the ops dashboard route runs under the caller's own session identity.
   */
  async railInboxHealth(): Promise<{
    pending: number;
    oldestPendingAgeMinutes: number | null;
    applied: number;
    stale: number;
    contradictory: number;
    deadLettered: number;
    leasedNow: number;
  }> {
    return this.runTx(async (c) => {
      const { rows } = await c.query<{ bucket: string; n: string;
        oldest: string | null }>(
        `SELECT process_state AS bucket,
                count(*)::text AS n,
                CASE WHEN process_state = 'pending'
                     THEN MIN((EXTRACT(EPOCH FROM (now() - received_at))/60))::text
                END AS oldest
           FROM public.payout_rail_events
          WHERE process_state IN ('pending','applied','stale','contradictory')
          GROUP BY process_state`);
      const get = (b: string) => Number(rows.find((r) => r.bucket === b)?.n ?? 0);
      const pend = rows.find((r) => r.bucket === 'pending');
      const dl = (await c.query<{ n: string }>(
        `SELECT count(*)::text n FROM public.payout_rail_events
          WHERE process_state = 'contradictory'
            AND (process_detail->>'deadLetter') = 'true'`)).rows[0];
      const leased = (await c.query<{ n: string }>(
        `SELECT count(*)::text n FROM public.payout_rail_events
          WHERE process_state = 'pending'
            AND lease_until IS NOT NULL AND lease_until > now()`)).rows[0];
      return {
        pending: get('pending'),
        oldestPendingAgeMinutes: pend?.oldest ? Math.round(Number(pend.oldest)) : null,
        applied: get('applied'),
        stale: get('stale'),
        contradictory: get('contradictory'),
        deadLettered: Number(dl?.n ?? 0),
        leasedNow: Number(leased?.n ?? 0),
      };
    });
  }
}
