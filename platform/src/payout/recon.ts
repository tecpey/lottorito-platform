/**
 * Payout reconciliation service — LOT-PAYOUT-001-RECON.
 *
 * Research basis (2026 deep search):
 *   - "Reconciliation compares; it does not decide" (orangepill 2026-10):
 *     the service NEVER mutates payout_instructions, never posts journals,
 *     never resolves an unknown. It ingests evidence and runs the
 *     read-only three-way match; every break lands in the queue for a human.
 *   - Statements are checksummed with control totals before parsing
 *     (datadank 2026-10, arinits 2026-09); dedupe by content hash — a
 *     re-sent file cannot double-count (idempotent ingestion).
 *   - Money is integer minor units end to end (trio.dev 2026-05); exact
 *     reference matching first (rzifi 2026-05 match keys); rule_version is
 *     recorded on every run and break so replaying a new version never
 *     rewrites history; replay idempotence via ON CONFLICT DO NOTHING.
 *   - The self-check equation (datadank 2026-10): matched + pending + breaks
 *     must equal the scoped population; the run row stores equation_ok.
 */
import { randomUUID, createHash } from "node:crypto";
import type { PayoutService, QueryClient } from "./service.js";
import { requireTenant } from "../tenants/context.js";
import { assertBatchLease, type BatchLeaseContext } from "./lease.js";

export type ReconRunner = PayoutService["runTx"];

export interface StatementInput {
  source: "psp" | "bank";
  externalRef: string;
  businessDate: string; // ISO date
  /** Single currency for the whole file — mixed-currency files are rejected (RC2). */
  currencyCode: string;
  /**
   * Independent control information DECLARED BY THE SOURCE (section 7.2):
   * compared against the derived values from the received rows. A dropped
   * or duplicated row is now detectable (RC1) because these numbers come
   * from outside the received data, not from it.
   */
  control: {
    declaredRowCount: number;
    /** Signed net under credit_positive: credit +, debit - (section 7.2.4). */
    declaredControlTotalMinor: string;
  };
  rows: Array<{ reference: string; amountMinor: string; currencyCode: string;
                valueDate?: string; entryType: "credit" | "debit" }>;
}

export interface IngestResult {
  statementId: string;
  rowCount: number;
  controlTotalMinor: string;
  checksum: string;
  deduplicated: boolean;
}

export interface ReconRunResult {
  runId: string;
  ruleVersion: number;
  scoped: number;
  matched: number;
  pending: number;
  breaks: number;
}

export const RULE_VERSION = 1;

export class PayoutReconService {
  constructor(private readonly runner: ReconRunner) {}

  /**
   * Idempotent statement ingestion: checksum (SHA-256 over the canonical
   * row serialization) + control totals validated BEFORE matching; a
   * re-sent file is recognised by its checksum and returns the existing
   * statement without re-inserting rows.
   */
  async ingestStatement(input: StatementInput): Promise<IngestResult> {
    // ---- LOT-P1 fix (RC1/RC2/RC3, LDR-097): independent control information.
    // The declared control block comes from the SOURCE; the derived values
    // come from the received rows. They are compared here, before matching
    // or posting — any inconsistency fails closed.
    for (const r of input.rows) {
      if (r.currencyCode !== input.currencyCode) {
        throw new Error("control mismatch: mixed currencies in one statement file");
      }
    }
    // signed net under credit_positive: credit +, debit - (section 7.2.4)
    const signedNet = input.rows
      .reduce((acc, r) => acc + BigInt(r.amountMinor) * (r.entryType === "credit" ? 1n : -1n), 0n)
      .toString();
    const rowCount = input.rows.length;
    if (input.control.declaredRowCount !== rowCount) {
      throw new Error(`control mismatch: declared ${input.control.declaredRowCount} rows, received ${rowCount}`);
    }
    if (input.control.declaredControlTotalMinor !== signedNet) {
      throw new Error(`control mismatch: declared total ${input.control.declaredControlTotalMinor}, derived ${signedNet}`);
    }
    // checksum covers the control block too (tamper evidence, section 7.2.5)
    const canonical = JSON.stringify({
      source: input.source, externalRef: input.externalRef,
      businessDate: input.businessDate, currency: input.currencyCode,
      control: input.control,
      rows: [...input.rows].map(r => [r.reference, r.amountMinor, r.currencyCode,
                                      r.valueDate ?? null, r.entryType]).sort(),
    });
    const checksum = createHash("sha256").update(canonical).digest("hex");
    const controlTotal = signedNet;
    return this.runner(async (client) => {
      await setProductScope(client);
      const existing = await client.query<{ statement_id: string }>(
        `SELECT statement_id FROM public.payout_recon_statements
          WHERE checksum = $1`, [checksum]);
      if (existing.rows.length > 0) {
        return { statementId: existing.rows[0]!.statement_id, rowCount,
                 controlTotalMinor: controlTotal, checksum, deduplicated: true };
      }
      const statementId = randomUUID();
      await client.query(
        `INSERT INTO public.payout_recon_statements
           (tenant_id, product_id, statement_id, source, external_ref,
            business_date, row_count, control_total_minor, checksum,
            currency_code, declared_row_count, declared_control_total_minor,
            sign_convention)
         VALUES ((current_setting('app.tenant_id', true))::uuid,
                 current_setting('app.product_id', true),
                 $1, $2, $3, $4::date, $5, $6, $7, $8, $9, $10, $11)`,
        [statementId, input.source, input.externalRef, input.businessDate,
         rowCount, controlTotal, checksum, input.currencyCode,
         input.control.declaredRowCount, input.control.declaredControlTotalMinor,
         "credit_positive"]);
      for (const r of input.rows) {
        await client.query(
          `INSERT INTO public.payout_recon_entries
             (tenant_id, product_id, entry_id, statement_id, side, reference,
              amount_minor, currency_code, value_date, entry_type)
           VALUES ((current_setting('app.tenant_id', true))::uuid,
                   current_setting('app.product_id', true), $1, $2, $3,
                   $4, $5, $6, $7::date, $8)`,
          [randomUUID(), statementId, input.source, r.reference,
           r.amountMinor, r.currencyCode, r.valueDate ?? null, r.entryType]);
      }
      return { statementId, rowCount, controlTotalMinor: controlTotal,
               checksum, deduplicated: false };
    });
  }

  /**
   * Batch-owned reconciliation. The database wrapper asserts the lease,
   * writes the run, links it to this exact batch attempt, and revalidates /
   * renews the lease before the transaction commits.
   */
  async runReconciliationWithLease(lease: BatchLeaseContext): Promise<ReconRunResult> {
    const runId = randomUUID();
    return this.runner(async (client) => {
      await setProductScope(client);
      const r = await client.query<{ result: {
        run_id: string; rule_version: number; scoped: number;
        matched: number; pending: number; breaks: number;
      } }>(
        `SELECT private.run_payout_reconciliation_v11(
          $1::uuid, $2::integer, $3, $4::uuid, $5::uuid, $6, $7::bigint
        ) AS result`,
        [runId, RULE_VERSION, lease.kind, lease.batchId, lease.attemptId,
          lease.workerId, lease.fencingToken],
      );
      const j = r.rows[0]?.result;
      if (!j) throw new Error("V11 reconciliation returned no result");
      if (j.matched + j.pending + j.breaks !== j.scoped) {
        throw new Error(`recon equation violated: matched(${j.matched}) + pending(${j.pending}) + breaks(${j.breaks}) != scoped(${j.scoped})`);
      }
      return {
        runId: j.run_id, ruleVersion: j.rule_version,
        scoped: j.scoped, matched: j.matched,
        pending: j.pending, breaks: j.breaks,
      };
    });
  }

  /**
   * One read-only reconciliation run: the definer function reads the payout
   * domain (SELECT only), applies ordered rule version RULE_VERSION and
   * writes only its own recon tables (runs + append-only breaks).
   */
  async runReconciliation(lease?: BatchLeaseContext): Promise<ReconRunResult> {
    const runId = randomUUID();
    return this.runner(async (client) => {
      await setProductScope(client);
      if (lease) await assertBatchLease(client, lease);
      const r = await client.query<{ result: {
        run_id: string; rule_version: number; scoped: number;
        matched: number; pending: number; breaks: number } }>(
        `SELECT private.run_payout_reconciliation($1, $2) AS result`,
        [runId, RULE_VERSION]);
      const j = r.rows[0]!.result;
      // self-check equation: matched + pending + breaks == scoped
      if (j.matched + j.pending + j.breaks !== j.scoped) {
        throw new Error(`recon equation violated: matched(${j.matched}) + pending(${j.pending}) + breaks(${j.breaks}) != scoped(${j.scoped})`);
      }
      return { runId: j.run_id, ruleVersion: j.rule_version,
               scoped: j.scoped, matched: j.matched,
               pending: j.pending, breaks: j.breaks };
    });
  }

  /** Open breaks for operator review (read-only view of the queue). */
  async openBreaks(): Promise<Array<{ breakId: string; payoutId: string | null;
    reference: string | null; reason: string; side: string; detail: Record<string, unknown> }>> {
    return this.runner(async (client) => {
      await setProductScope(client);
      const r = await client.query<Record<string, unknown>>(
        `SELECT break_id, payout_id, reference, reason, side, detail
           FROM public.payout_recon_breaks
          WHERE status = 'open'
          ORDER BY created_at`);
      return r.rows.map(row => ({
        breakId: row.break_id as string,
        payoutId: (row.payout_id as string | null) ?? null,
        reference: (row.reference as string | null) ?? null,
        reason: row.reason as string,
        side: row.side as string,
        detail: row.detail as Record<string, unknown>,
      }));
    });
  }

  /** Run summary rows (equation_ok flag included). */
  async runs(): Promise<Array<{ runId: string; ruleVersion: number; scoped: number;
    matched: number; pending: number; breaks: number; equationOk: boolean }>> {
    return this.runner(async (client) => {
      await setProductScope(client);
      const r = await client.query<Record<string, unknown>>(
        `SELECT run_id, rule_version, scoped, matched, pending, breaks, equation_ok
           FROM public.payout_recon_runs ORDER BY created_at DESC`);
      return r.rows.map(row => ({
        runId: row.run_id as string,
        ruleVersion: row.rule_version as number,
        scoped: row.scoped as number,
        matched: row.matched as number,
        pending: row.pending as number,
        breaks: row.breaks as number,
        equationOk: row.equation_ok as boolean,
      }));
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
