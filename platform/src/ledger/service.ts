/**
 * Ledger posting service — per LOT-005 / LOT-TECH-ADR-002 ADR-002/003.
 * Thin TypeScript wrapper over the CI-verified P-02 post_journal
 * SECURITY DEFINER function (V2 migration), called inside the tenant pool.
 * Money is never a JS number: amounts are NUMERIC(38,0) strings end-to-end.
 */
import type { PoolClient } from "pg";
import { requireTenant } from "../tenants/context.js";
import type { JournalLineInput } from "./types.js";

export interface PostJournalInput {
  idempotencyKey: string;   // transport retry identity, /^[A-Za-z0-9._:-]{1,128}$/
  effectId: string;         // business economic-effect identity (uuid)
  sourceEventId: string;    // upstream event identity (uuid)
  lines: JournalLineInput[];
}

export interface PostJournalResult {
  journalId: string;
  duplicate: boolean;
}

export class LedgerService {
  constructor(private readonly clientProvider: () => Promise<PoolClient>,
              private readonly clientReleaser: (c: PoolClient) => void) {}

  /**
   * Post a double-entry journal inside the current tenant transaction.
   * The function itself enforces: 2..100 lines, per-currency balancing,
   * two-layer idempotency, account availability, immutability, outbox write.
   * Tenant identity comes from the pool GUCs — never from arguments.
   */
  async postJournal(input: PostJournalInput, txClient: PoolClient): Promise<PostJournalResult> {
    requireTenant(); // repository code must run inside tenant scope
    const { rows } = await txClient.query<{ journal_id: string; duplicate: boolean }>(
      "SELECT * FROM post_journal($1, $2, $3, $4::jsonb)",
      [input.idempotencyKey, input.effectId, input.sourceEventId, JSON.stringify(input.lines)],
    );
    const row = rows[0];
    if (!row) throw new Error("post_journal returned no row");
    return { journalId: String(row.journal_id), duplicate: row.duplicate === true };
  }
}
