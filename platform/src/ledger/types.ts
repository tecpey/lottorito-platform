export interface JournalLineInput {
  line_no: number;         // 1..100, unique
  account_id: string;      // uuid of an active ledger account
  currency_code: string;   // ISO-4217 alpha-3
  direction: "debit" | "credit";
  amount_minor: string;    // NUMERIC(38,0) as string (never JS number for money)
  }
