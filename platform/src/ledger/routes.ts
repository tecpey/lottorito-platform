/**
 * Ledger HTTP routes — the FIRST route family migrated onto the
 * authenticated tenant path (tenantDbPlugin / request.tenantDb).
 *
 * Routes (all inside the authenticated scope, session-verified):
 *   GET  /ledger/accounts        — list the tenant's ledger accounts
 *   POST /ledger/journals        — post a double-entry journal
 *                                 (idempotencyKey, effectId, sourceEventId, lines)
 *
 * Money is never a JS number: amounts are NUMERIC(38,0) strings end-to-end
 * (validated by schema, posted via the P-02 SECURITY DEFINER function).
 * Tenant identity comes ONLY from the authenticated pool (session_user ->
 * private_creds.resolve_tenant_id()) — never from the body.
 */
import type { FastifyPluginAsync } from 'fastify';
import { postJournalSchema, journalLineSchema } from './schema.js';
import { LEDGER_ERRORS } from './errors.js';

export const ledgerRoutes: FastifyPluginAsync = async (scope) => {
  // list accounts — RLS-filtered by the authenticated session identity
  scope.get('/ledger/accounts', async (request) => {
    return await request.tenantDb!(async (c) => {
      const { rows } = await c.query(
        `SELECT account_id, account_code, currency_code, account_type
           FROM public.ledger_accounts ORDER BY account_code`);
      return { accounts: rows };
    });
  });

  // post a double-entry journal through the V2 SECURITY DEFINER function
  scope.post('/ledger/journals', { schema: { body: postJournalSchema } }, async (request, reply) => {
    const b = request.body as {
      idempotencyKey: string; effectId: string; sourceEventId: string;
      lines: import('./types.js').JournalLineInput[];
    };
    return await request.tenantDb!(async (c) => {
      try {
        const { rows } = await c.query<{ journal_id: string; duplicate: boolean }>(
          "SELECT * FROM post_journal($1, $2, $3, $4::jsonb)",
          [b.idempotencyKey, b.effectId, b.sourceEventId, JSON.stringify(b.lines)]);
        const row = rows[0];
        if (!row) return reply.code(500).send({ error: 'post_journal returned no row' });
        return { journalId: String(row.journal_id), duplicate: row.duplicate === true };
      } catch (err) {
        const msg = (err as Error).message ?? '';
        const known = LEDGER_ERRORS.find(([re]) => re.test(msg));
        if (known) return reply.code(known[1]).send({ error: known[2] });
        throw err;
      }
    });
  });
};
