/**
 * Ledger route validation schemas — fastify JSON-schema on every route
 * (per the server skeleton pattern). Amounts are NUMERIC(38,0) strings
 * (amount_minor, strictly positive) and lines carry explicit line_no.
 */
export const journalLineSchema = {
  type: 'object',
  required: ['line_no', 'account_id', 'currency_code', 'direction', 'amount_minor'],
  additionalProperties: false,
  properties: {
    line_no: { type: 'integer', minimum: 1, maximum: 100 },
    account_id: { type: 'string', format: 'uuid' },
    currency_code: { type: 'string', pattern: '^[A-Z]{3}$' },
    direction: { enum: ['debit', 'credit'] },
    // NUMERIC(38,0), strictly positive — money is never a JS number
    amount_minor: { type: 'string', pattern: '^[1-9][0-9]{0,37}$' },
  },
} as const;

export const postJournalSchema = {
  type: 'object',
  required: ['idempotencyKey', 'effectId', 'sourceEventId', 'lines'],
  additionalProperties: false,
  properties: {
    idempotencyKey: { type: 'string', pattern: '^[A-Za-z0-9._:-]{1,128}$' },
    effectId: { type: 'string', format: 'uuid' },
    sourceEventId: { type: 'string', format: 'uuid' },
    lines: { type: 'array', minItems: 2, maxItems: 100, items: journalLineSchema },
  },
} as const;
