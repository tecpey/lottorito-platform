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
import { assertBatchLease, heartbeatBatchLease, type BatchLeaseContext } from "./lease.js";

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
                    detail: Record<string, unknown> = {}):
    Promise<{ payoutId: string; state: string }> {
    return this.runTx(async (client) => {
      await this.setProduct(client);
      return this.applyPayoutEventInTransaction(client, payoutId, event, actor, detail);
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

  // ------------------------------------------------------------------
  // g12 slice 1 — provider rail-event intake (LOT-ENG-PAYOUT-020)
  // Deep-research basis: seeitflow (verify -> persist -> ACK -> process),
  // CockroachDB cookbook (inbox keyed by provider+event id; replay = a
  // successful no-op; compare-and-set so a late event only moves FORWARD),
  // unpay (dedupe on the EVENT id, not the transaction id; DB constraint
  // over cache; contradictory evidence parks for review).
  // ------------------------------------------------------------------

  /**
   * Intake one provider rail event. Atomic per delivery:
   *   INSERT (dedupe by (provider, provider_event_id)) -> guarded transition
   *   -> inbox state update, all in ONE transaction. A duplicate delivery
   *   resolves to the same inbox row and reports duplicate=true without
   *   touching the payout. A stale/regressive event is stored as 'stale'
   *   (audit keeps the evidence) without touching the payout. A valid
   *   forward transition applies through private.apply_payout_transition —
   *   the same guarded state machine the manual path uses, so journals,
   *   approvals and trace_ref rules stay intact.
   */
  async intakeRailEvent(input: {
    provider: string;
    providerEventId: string;
    payoutId: string;
    eventKind: "approve" | "submit" | "ack" | "settle" | "fail" | "return" | "cancel";
    providerStatusAt?: string;
    payload?: Record<string, unknown>;
    receivedBy: string;
  }): Promise<{ eventId: string; duplicate: boolean; outcome: string;
               payoutState: string; detail?: Record<string, unknown> }> {
    const ctx = requireTenant();
    return this.runTx(async (c) => {
      await this.setProduct(c);
      // ---- 1. durable intake: one row per (provider, provider_event_id).
      // Pre-SELECT + INSERT (not INSERT..ON CONFLICT tricks): the UNIQUE
      // constraint is the final arbiter; a lost race falls back to the
      // duplicate path.
      const pre = (await c.query<{ event_id: string; process_state: string }>(
        `SELECT event_id, process_state FROM public.payout_rail_events
          WHERE provider = $1 AND provider_event_id = $2`,
        [input.provider, input.providerEventId])).rows[0];
      if (pre) {
        // duplicate delivery: a successful no-op (Cockroach cookbook) —
        // the earlier delivery owns the processing
        return { eventId: String(pre.event_id), duplicate: true,
          outcome: "duplicate", payoutState: await this.payoutState(c, input.payoutId),
          detail: { note: "duplicate delivery acknowledged, no effect" } };
      }
      // pre-check the payout BEFORE insert so a bogus reference surfaces as
      // a clean 404 rather than an FK violation mid-transaction
      const payoutExists = (await c.query<{ n: string }>(
        `SELECT count(*)::text n FROM public.payout_instructions WHERE payout_id = $1`,
        [input.payoutId])).rows[0];
      if (Number(payoutExists!.n) === 0) {
        throw new Error("payout not found");
      }
      const ins = await c.query<{ event_id: string }>(
        `INSERT INTO public.payout_rail_events
           (tenant_id, product_id, event_id, provider, provider_event_id,
            payout_id, event_kind, provider_status_at, payload,
            received_by, received_sess)
         VALUES ((current_setting('app.tenant_id',true))::uuid,
                 current_setting('app.product_id',true),
                 gen_random_uuid(), $1, $2, $3, $4,
                 $5::timestamptz, $6::jsonb, $7, session_user)
         ON CONFLICT (tenant_id, product_id, provider, provider_event_id)
         DO NOTHING RETURNING event_id`,
        [input.provider, input.providerEventId, input.payoutId, input.eventKind,
         input.providerStatusAt ?? null, JSON.stringify(input.payload ?? {}),
         input.receivedBy]);
      if (!ins.rows[0]) {
        // lost a pre-check race with a concurrent identical delivery
        const dup = (await c.query<{ event_id: string }>(
          `SELECT event_id FROM public.payout_rail_events
            WHERE provider = $1 AND provider_event_id = $2`,
          [input.provider, input.providerEventId])).rows[0];
        if (!dup) throw new Error("rail event insert failed unexpectedly");
        return { eventId: String(dup.event_id), duplicate: true,
          outcome: "duplicate", payoutState: await this.payoutState(c, input.payoutId),
          detail: { note: "duplicate delivery acknowledged, no effect" } };
      }
      const eventId = String(ins.rows[0].event_id);

      // ---- 2. guarded forward-only application
      // current state of the target payout
      const cur = (await c.query<{ state: string }>(
        `SELECT state FROM public.payout_instructions
          WHERE payout_id = $1`, [input.payoutId])).rows[0];
      if (!cur) {
        await this.markInbox(c, eventId, "contradictory",
          { reason: "payout not found" });
        return { eventId, duplicate: false, outcome: "contradictory",
          payoutState: "unknown", detail: { reason: "payout not found" } };
      }
      const forward = this.isForwardTransition(cur.state, input.eventKind);
      if (forward === "reject") {
        await this.markInbox(c, eventId, "stale",
          { reason: `event ${input.eventKind} is regressive from ${cur.state}` });
        return { eventId, duplicate: false, outcome: "stale",
          payoutState: cur.state,
          detail: { reason: `event ${input.eventKind} is regressive from ${cur.state}` } };
      }
      if (forward === "contradictory") {
        // parked for human review — never guessed (unpay: park, don't guess)
        await this.markInbox(c, eventId, "contradictory",
          { reason: `event ${input.eventKind} from ${cur.state} contradicts the lifecycle` });
        return { eventId, duplicate: false, outcome: "contradictory",
          payoutState: cur.state,
          detail: { reason: `event ${input.eventKind} from ${cur.state} contradicts the lifecycle` } };
      }

      // ---- 3. apply through the SAME guarded transition the manual path uses
      // provider payload fields (e.g. trace_ref for settle) pass through to
      // the transition detail — the DB enforces trace_ref on settle
      const res = await this.applyPayoutEventInTransaction(c, input.payoutId,
        input.eventKind, input.receivedBy, {
          rail: input.provider, railEventId: input.providerEventId,
          providerStatusAt: input.providerStatusAt ?? null,
          ...input.payload,
        });
      await this.markInbox(c, eventId, "applied",
        { fromState: cur.state, toState: res.state });
      return { eventId, duplicate: false, outcome: "applied",
        payoutState: res.state };
    });
  }

  private async payoutState(c: QueryClient, payoutId: string): Promise<string> {
    const r = (await c.query<{ state: string }>(
      "SELECT state FROM public.payout_instructions WHERE payout_id = $1",
      [payoutId])).rows[0];
    return r?.state ?? "unknown";
  }

  private async markInbox(c: QueryClient, eventId: string,
      state: "applied" | "stale" | "contradictory", detail: Record<string, unknown>):
    Promise<void> {
      await c.query(
        `UPDATE public.payout_rail_events
            SET process_state = $2, processed_at = now(), process_detail = $3::jsonb
          WHERE event_id = $1`, [eventId, state, JSON.stringify(detail)]);
  }

  /**
   * Forward-only lifecycle judgement (monotonic progression — SIBS C.7):
   * returns 'apply' | 'reject' (stale) | 'contradictory' (park for review).
   * The legal transition table lives in private.payout_transition_rules and
   * is enforced again at apply time by apply_payout_transition.
   */
  private isForwardTransition(fromState: string, event: string):
    "apply" | "reject" | "contradictory" {
    const legal: Record<string, string> = {
      "requested:approve": "apply", "requested:cancel": "apply",
      "approved:submit": "apply", "approved:cancel": "apply",
      "submitted:ack": "apply", "submitted:fail": "apply", "submitted:cancel": "apply",
      "in_transit:settle": "apply", "in_transit:fail": "apply",
      "settled:return": "apply",
    };
    const key = `${fromState}:${event}`;
    if (legal[key] === "apply") return "apply";
    // the same-state redelivery of a terminal path (e.g. settle twice) is
    // stale, not contradictory; truly impossible paths are contradictory
    const terminal: Record<string, string[]> = {
      settled: ["settle"], failed: ["fail"], returned: ["return"], canceled: ["cancel"],
    };
    if (terminal[fromState]?.includes(event)) return "reject";
    // submitted settle / in_transit ack / requested settle: contradiction
    const impossible: Record<string, string[]> = {
      requested: ["settle", "ack", "return"],
      approved: ["settle", "ack", "return"],
      submitted: ["settle", "return"],
      in_transit: ["ack", "return"],
      settled: ["fail", "cancel", "approve", "submit", "ack"],
      failed: ["settle", "ack", "cancel", "approve", "submit"],
      returned: ["fail", "cancel", "approve", "submit", "ack"],
      canceled: ["settle", "fail", "ack", "return", "approve", "submit"],
    };
    if (impossible[fromState]?.includes(event)) return "contradictory";
    return "reject";
  }

  /**
   * Scheduled sweep for in-transit silence (rzifi: sweep pending payments
   * past their expected window). Read-only report for ops — the sweep NEVER
   * mutates payouts; it lists instructions in submitted/in_transit older
   * than the window so the ops heartbeat can route them for review.
   */
  async sweepStaleInTransit(windowMinutes = 60): Promise<Array<{
    payoutId: string; state: string; ageMinutes: number; amountMinor: string;
    currencyCode: string; requester: string }>> {
    return this.runTx(async (c) => {
      await this.setProduct(c);
      const { rows } = await c.query<{ payout_id: string; state: string;
        age: string; amount_minor: string; currency_code: string; requester: string }>(
        `SELECT payout_id, state,
                (EXTRACT(EPOCH FROM (now() - updated_at))/60)::text AS age,
                amount_minor, currency_code, requester
           FROM public.payout_instructions
          WHERE state IN ('submitted', 'in_transit')
            AND updated_at < now() - make_interval(mins => $1::int)
          ORDER BY updated_at ASC`, [windowMinutes]);
      return rows.map((r) => ({ payoutId: String(r.payout_id), state: r.state,
        ageMinutes: Math.floor(Number(r.age)), amountMinor: r.amount_minor,
        currencyCode: r.currency_code, requester: r.requester }));
    });
  }

  // ------------------------------------------------------------------
  // g13 slice 1 — automatic rail-inbox relay (LOT-ENG-PAYOUT-022).
  // Deep-research basis (Dec 2026):
  // - tomodahinata: SKIP LOCKED alone is not ownership — ownership that
  //   survives COMMIT must be persisted (lease_until + lease_version);
  //   finalize only when lease_version still matches (fencing token);
  //   batch × worst-case per-item time must fit the lease; failures in
  //   four classes with jittered backoff + dead-lettering.
  // - babushkai: claim fencing — completion conditioned on the current
  //   generation; stale worker cannot mark another worker's row.
  // - azad: claim commits BEFORE the work; rows are re-delivered after a
  //   crash — expected, made harmless by idempotent processing.
  // - darshanakhichi: keep the claim transaction SHORT; the work happens
  //   after the claim commits; bounded batch.
  // Our twist vs a generic outbox relay: the "external API" here is the
  // SAME database — intakeRailEvent is already exactly-once per
  // (provider, provider_event_id), so a lease expiry + re-claim delivers
  // a duplicate that intake ACKs as a successful no-op (proven by
  // G12-02). Downstream idempotency is already in place.
  // ------------------------------------------------------------------

  /**
   * Process ONE already-persisted pending inbox row: same guarded semantics
   * as intakeRailEvent steps 2-3 (forward-only judgement + apply through
   * the DB transition machine + inbox mark), minus the dedupe insert path
   * (the row exists — the relay IS its processor).
   */
  private async processPendingRailEvent(eventId: string, ev: {
    provider: string; providerEventId: string; payoutId: string;
    eventKind: "approve" | "submit" | "ack" | "settle" | "fail" | "return" | "cancel";
    payload: Record<string, unknown>; receivedBy: string;
  }, providerStatusAt?: string): Promise<{ outcome: string; payoutState: string }> {
    return this.runTx(async (c) => {
      await this.setProduct(c);
      const cur = (await c.query<{ state: string }>(
        `SELECT state FROM public.payout_instructions
          WHERE payout_id = $1`, [ev.payoutId])).rows[0];
      if (!cur) {
        await this.markInbox(c, eventId, "contradictory", { reason: "payout not found" });
        return { outcome: "contradictory", payoutState: "unknown" };
      }
      const forward = this.isForwardTransition(cur.state, ev.eventKind);
      if (forward === "reject") {
        await this.markInbox(c, eventId, "stale",
          { reason: `event ${ev.eventKind} is regressive from ${cur.state}` });
        return { outcome: "stale", payoutState: cur.state };
      }
      if (forward === "contradictory") {
        await this.markInbox(c, eventId, "contradictory",
          { reason: `event ${ev.eventKind} from ${cur.state} contradicts the lifecycle` });
        return { outcome: "contradictory", payoutState: cur.state };
      }
      const res = await this.applyPayoutEventInTransaction(c, ev.payoutId,
        ev.eventKind, ev.receivedBy, {
          rail: ev.provider, railEventId: ev.providerEventId,
          providerStatusAt: providerStatusAt ?? null,
          ...ev.payload,
        });
      await this.markInbox(c, eventId, "applied",
        { fromState: cur.state, toState: res.state });
      return { outcome: "applied", payoutState: res.state };
    });
  }

  /**
   * Relay one batch of pending rail-inbox events.
   *
   * claim: short tx — SELECT pending rows ordered by received_at, stamp
   * lease_owner/lease_until/lease_version, commit. Then apply each event
   * through intakeRailEvent (one tx per event). finalize (mark processed)
   * only if the lease_version still matches — a stale worker's finalize is
   * a 0-row update and its result is discarded.
   *
   * Returns the batch outcome; never throws for per-event business
   * outcomes (applied/stale/contradictory are normal intake semantics —
   * each parks or applies with full audit).
   */
  async relayInboxBatch(input: {
    workerId: string;
    batchSize?: number;
    leaseSeconds?: number;
  }): Promise<{
    claimed: number;
    applied: number;
    stale: number;
    contradictory: number;
    failed: number;
    results: Array<{ eventId: string; provider: string; providerEventId: string;
      outcome: string; payoutId: string }>;
    deadLettered: Array<{ eventId: string; attempts: number }>;
  }> {
    const ctx = requireTenant();
    const batchSize = Math.min(Math.max(input.batchSize ?? 10, 1), 50);
    const leaseSeconds = Math.min(Math.max(input.leaseSeconds ?? 120, 30), 600);
    const workerId = input.workerId.trim();
    if (!workerId || workerId.length > 128) {
      throw new Error("relay workerId required (max 128 chars)");
    }

    // ---- claim (short tx): stamp lease on up to batchSize pending rows
    type ClaimRow = { eventId: string; leaseVersion: string; row: {
      event_id: string; provider: string; provider_event_id: string;
      payout_id: string; event_kind: string; provider_status_at: string | null;
      payload: unknown; attempts: number; lease_version: string } };
    const claimed = await this.runTx(async (c): Promise<ClaimRow[]> => {
      await this.setProduct(c);
      const rows = (await c.query<{ event_id: string; provider: string;
        provider_event_id: string; payout_id: string; event_kind: string;
        provider_status_at: string | null; payload: unknown; attempts: number;
        lease_version: string }>(
        `SELECT event_id, provider, provider_event_id, payout_id, event_kind,
                provider_status_at, payload, attempts, lease_version
           FROM public.payout_rail_events
          WHERE process_state = 'pending'
            AND (lease_until IS NULL OR lease_until < now())
          ORDER BY received_at, event_id
          LIMIT $1`, [batchSize])).rows;
      if (rows.length === 0) return [];
      const ids = rows.map((r) => String(r.event_id));
      const upds: ClaimRow[] = [];
      for (const id of ids) {
        const u = (await c.query<{ event_id: string; lease_version: string }>(
          `UPDATE public.payout_rail_events
              SET lease_owner = $2, lease_until = now() + ($3 || ' seconds')::interval,
                  lease_version = lease_version + 1, attempts = attempts + 1
            WHERE event_id = $1
              AND process_state = 'pending'
              AND (lease_until IS NULL OR lease_until < now())
            RETURNING event_id, lease_version`,
          [id, workerId, String(leaseSeconds)])).rows[0];
        const src = rows.find((r) => String(r.event_id) === id);
        if (u && src) upds.push({ eventId: String(u.event_id),
          leaseVersion: String(u.lease_version), row: src });
      }
      return upds;
    });

    if (claimed.length === 0) {
      return { claimed: 0, applied: 0, stale: 0, contradictory: 0,
        failed: 0, results: [], deadLettered: [] };
    }

    // ---- apply each event through the SAME intake path (one tx per event;
    // downstream exactly-once per (provider, provider_event_id) is already
    // guaranteed, so a lease expiry + re-claim delivers a duplicate that
    // intake ACKs as a successful no-op)
    const results: Array<{ eventId: string; provider: string; providerEventId: string;
      outcome: string; payoutId: string }> = [];
    let applied = 0, stale = 0, contradictory = 0, failed = 0;
    for (const item of claimed) {
      try {
        // apply DIRECTLY (not through intakeRailEvent): the row is already
        // persisted, so intake's dedupe pre-SELECT would see it and return
        // "duplicate" forever. The relay is the processor of persisted rows.
        const out = await this.processPendingRailEvent(item.eventId, {
          provider: String(item.row.provider),
          providerEventId: String(item.row.provider_event_id),
          payoutId: String(item.row.payout_id),
          eventKind: item.row.event_kind as "approve" | "submit" | "ack" | "settle" | "fail" | "return" | "cancel",
          payload: (item.row.payload ?? {}) as Record<string, unknown>,
          receivedBy: `relay:${workerId}`,
        }, item.row.provider_status_at === null ? undefined : String(item.row.provider_status_at));
        results.push({ eventId: item.eventId,
          provider: String(item.row.provider),
          providerEventId: String(item.row.provider_event_id),
          outcome: out.outcome, payoutId: String(item.row.payout_id) });
        if (out.outcome === "applied") applied++;
        else if (out.outcome === "stale") stale++;
        else if (out.outcome === "contradictory") contradictory++;
        else failed++;
        // ---- fenced finalize: mark processed ONLY if this worker's
        // lease_version still matches (babushkai claim fencing). The row's
        // process_state already moved to terminal at intake time; this
        // fence check guards against a takeover race that re-pends the row.
        const fin = await this.runTx(async (c) => {
          await this.setProduct(c);
          const r = (await c.query<{ n: string }>(
            `WITH fenced AS (
               SELECT 1 FROM public.payout_rail_events
                WHERE event_id = $1 AND lease_owner = $2
                  AND lease_version = $3::bigint
             )
             UPDATE public.payout_rail_events e
                SET process_detail = e.process_detail || $4::jsonb
               FROM fenced
              WHERE e.event_id = $1 RETURNING 1 AS ok`,
            [item.eventId, workerId, item.leaseVersion,
             JSON.stringify({ relayFinalizedBy: workerId })])).rows;
          return r.length > 0;
        });
        if (!fin) {
          // lease lost mid-flight: the row may have been re-claimed; our
          // intake result is still valid (downstream dedupe) but we do not
          // stamp finalize evidence
          const last = results.at(-1);
          if (last) last.outcome += ";lease_lost";
        }
      } catch (err) {
        // ---- failure classification (tomodahinata four classes):
        // count attempts; at the dead-letter threshold park for ops review
        // instead of retrying forever (visible failure path)
        failed++;
        results.push({ eventId: item.eventId,
          provider: String(item.row.provider),
          providerEventId: String(item.row.provider_event_id),
          outcome: "error", payoutId: String(item.row.payout_id) });
        await this.runTx(async (c) => {
          await this.setProduct(c);
          const MAX_ATTEMPTS = 3;
          const cur = (await c.query<{ attempts: number; process_state: string }>(
            `SELECT attempts, process_state FROM public.payout_rail_events
              WHERE event_id = $1`, [item.eventId])).rows[0];
          if (!cur) return;
          if (cur.attempts >= MAX_ATTEMPTS && cur.process_state === 'pending') {
            await c.query(
              `UPDATE public.payout_rail_events
                  SET process_state = 'contradictory',
                      process_detail = process_detail || $2::jsonb,
                      lease_until = NULL, lease_owner = NULL
                WHERE event_id = $1`,
              [item.eventId, JSON.stringify({ deadLetter: true,
                reason: `relay failed ${cur.attempts} times` })]);
          }
        });
      }
    }

    // dead-letter report: rows parked by this batch
    const deadLettered: Array<{ eventId: string; attempts: number }> = [];
    for (const r of results) {
      if (r.outcome === "error") {
        const dl = await this.runTx(async (c) => {
          await this.setProduct(c);
          return (await c.query<{ attempts: number }>(
            `SELECT attempts FROM public.payout_rail_events
              WHERE event_id = $1 AND (process_detail->>'deadLetter') = 'true'`,
            [r.eventId])).rows;
        });
        if (dl.length > 0 && dl[0]) deadLettered.push({ eventId: r.eventId, attempts: dl[0].attempts });
      }
    }

    return { claimed: claimed.length, applied, stale, contradictory, failed,
      results, deadLettered };
  }
}
