/**
 * Ledger error mapping — DB errors to HTTP status codes.
 * Ordered list: first matching pattern wins.
 */
export const LEDGER_ERRORS: [RegExp, number, string][] = [
  [/duplicate key value .*ledger_journal_idem/, 409, 'duplicate idempotency key'],
  [/Journal must balance/, 422, 'journal does not balance'],
  [/2\.\.100/, 422, 'journal needs 2..100 lines'],
  [/unknown account|not available|does not exist/, 404, 'unknown account'],
  [/currency/, 422, 'currency mismatch'],
];
