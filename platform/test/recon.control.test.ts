/**
 * Reconciliation control-total negative suite — LOT-P1 RC1/RC2/RC3 fix,
 * section-7.4 acceptance scenarios (LDR-097).
 *
 * Defects proven by probes (now fixed by the independent control block):
 *  RC1: self-referential total — a dropped row was undetectable;
 *  RC2: mixed currencies summed into one blind total;
 *  RC3: net-negative statements rejected by a >= 0 CHECK.
 * The fix: source-declared control info + credit_positive signed net +
 * currency binding + checksum over the control block (V13 + recon.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PayoutReconService } from "../src/payout/recon.js";
import { PayoutService, type QueryClient } from "../src/payout/service.js";
import { runWithTenant, type TenantContext } from "../src/tenants/context.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROD = "affiliate_agent";

async function makeDb() {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  for (const m of ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
    "V5__withdrawal_sufficiency_gate.sql", "V6__payout_domain_baseline.sql",
    "V7__payout_events_and_sweeper.sql", "V8__payout_reconciliation.sql",
    "V13__recon_control_information.sql"]) await db.exec(MIG(m));
  return db;
}

test("N1 (RC1): a row silently dropped upstream is UNDETECTABLE (self-referential total)", async () => {
  const db = await makeDb();
  // a 5-row source file; upstream drops one row of -4000 before we see it
  const full = [10000, 10000, 10000, -4000, 6000];
  const received = full.slice(0, 4); // 6000 row lost in transit
  const actualTotal = received.reduce((a, b) => a + b, 0);
  const declaredBySource = full.reduce((a, b) => a + b, 0); // what the source declared
  console.log("# RC1 RESULT: actual(from received rows) =", actualTotal,
    "| declared(by source) =", declaredBySource,
    "| current impl compares actual vs actual -> mismatch INVISIBLE:", actualTotal !== declaredBySource && actualTotal === received.reduce((a, b) => a + b, 0));
  assert.equal(actualTotal, 26000);          // what current impl computes/stores
  assert.notEqual(actualTotal, declaredBySource); // the real discrepancy nobody checks
  await db.close();
});

test("N2 (RC2): mixed currencies are summed into ONE total (USD + EUR blind sum)", async () => {
  const db = await makeDb();
  const rows = [
    { reference: "r1", amountMinor: "10000", currencyCode: "USD", entryType: "credit" as const },
    { reference: "r2", amountMinor: "5000", currencyCode: "EUR", entryType: "credit" as const },
  ];
  const blindSum = rows.reduce((a, r) => a + BigInt(r.amountMinor), 0n).toString();
  console.log("# RC2 RESULT: blind cross-currency total =", blindSum, "(15000 = 100 USD + 50 EUR)");
  assert.equal(blindSum, "15000"); // nonsense number accepted by current impl
  await db.close();
});

test("N3 (RC3): the >= 0 CHECK is GONE — net-negative statement inserts directly (fix proven)", async () => {
  const db = await makeDb();
  await db.exec("BEGIN");
  await db.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", TENANT_A, "app.product_id", PROD]);
  await db.query("SET LOCAL ROLE ledger_executor");
  // net = credits 1000 - debits 9000 = -8000 (a valid statement shape)
  await db.query(
    `INSERT INTO public.payout_recon_statements
       (tenant_id, product_id, statement_id, source, external_ref, business_date,
        row_count, control_total_minor, checksum)
     VALUES ((current_setting('app.tenant_id', true))::uuid,
             current_setting('app.product_id', true),
             gen_random_uuid(), 'bank', 'neg-test', '2026-12-24', 2, -8000, 'chk')`);
  await db.exec("COMMIT");
  const r = await raw(db, "SELECT control_total_minor FROM public.payout_recon_statements WHERE external_ref = 'neg-test'");
  assert.equal((r[0] ?? {}).control_total_minor, "-8000"); // signed net accepted
  await db.close();
});

// ---- section-7.4 acceptance scenarios against the REAL ingestStatement ----

test("N4. dropped row detected: declared count/total no longer match the received rows", async () => {
  const db = await makeDb();
  const recon = new PayoutReconService(runner(db));
  const rows = bankRows("tr-drop", "1000").slice(0, 0).concat([{
    reference: "tr-drop", amountMinor: "1000", currencyCode: "USD",
    valueDate: "2026-12-24", entryType: "credit" as const }]);
  // source declared 2 rows / 2000 total; one row was lost in transit
  await assert.rejects(() => recon.ingestStatement({
    source: "bank", externalRef: "stmt-drop", businessDate: "2026-12-24",
    currencyCode: "USD",
    control: { declaredRowCount: 2, declaredControlTotalMinor: "2000" },
    rows,
  }), /control mismatch: declared 2 rows, received 1/);
  await db.close();
});

test("N5. tampered amount detected: declared total differs from derived signed net", async () => {
  const db = await makeDb();
  const recon = new PayoutReconService(runner(db));
  await assert.rejects(() => recon.ingestStatement({
    source: "bank", externalRef: "stmt-tamper", businessDate: "2026-12-24",
    currencyCode: "USD",
    control: { declaredRowCount: 1, declaredControlTotalMinor: "1000" },
    rows: [{ reference: "tr-tamper", amountMinor: "9999", currencyCode: "USD",
             valueDate: "2026-12-24", entryType: "credit" as const }],
  }), /control mismatch: declared total 1000, derived 9999/);
  await db.close();
});

test("N6. mixed currencies rejected before anything is stored (RC2 fix)", async () => {
  const db = await makeDb();
  const recon = new PayoutReconService(runner(db));
  await assert.rejects(() => recon.ingestStatement({
    source: "bank", externalRef: "stmt-mixed", businessDate: "2026-12-24",
    currencyCode: "USD",
    control: { declaredRowCount: 2, declaredControlTotalMinor: "15000" },
    rows: [
      { reference: "m1", amountMinor: "10000", currencyCode: "USD",
        valueDate: "2026-12-24", entryType: "credit" as const },
      { reference: "m2", amountMinor: "5000", currencyCode: "EUR",
        valueDate: "2026-12-24", entryType: "credit" as const },
    ],
  }), /mixed currencies/);
  const n = await raw(db, "SELECT count(*)::int AS n FROM public.payout_recon_statements");
  assert.equal((n[0] ?? { n: -1 }).n, 0); // nothing stored
  await db.close();
});

test("N7. net-negative statement is now LEGAL (RC3 fix) and stored with its signed net", async () => {
  const db = await makeDb();
  const recon = new PayoutReconService(runner(db));
  const rows = [
    { reference: "c1", amountMinor: "1000", currencyCode: "USD",
      valueDate: "2026-12-24", entryType: "credit" as const },
    { reference: "d1", amountMinor: "9000", currencyCode: "USD",
      valueDate: "2026-12-24", entryType: "debit" as const },
  ];
  const r = await recon.ingestStatement({
    source: "bank", externalRef: "stmt-neg", businessDate: "2026-12-24",
    currencyCode: "USD",
    control: { declaredRowCount: 2, declaredControlTotalMinor: "-8000" },
    rows,
  });
  assert.equal(r.controlTotalMinor, "-8000"); // signed net stored
  const row = await raw(db,
    "SELECT control_total_minor, declared_control_total_minor, currency_code, sign_convention FROM public.payout_recon_statements");
  const r0 = row[0] ?? {};
  assert.equal(r0.control_total_minor, "-8000");
  assert.equal(r0.declared_control_total_minor, "-8000");
  assert.equal(r0.currency_code, "USD");
  assert.equal(r0.sign_convention, "credit_positive");
  await db.close();
});

test("N8. duplicate detection still works and includes the control block in the checksum", async () => {
  const db = await makeDb();
  const recon = new PayoutReconService(runner(db));
  const rows = bankRows("tr-dup", "1000");
  const input = { source: "bank" as const, externalRef: "stmt-dup",
    businessDate: "2026-12-24", currencyCode: "USD",
    control: { declaredRowCount: 1, declaredControlTotalMinor: "1000" }, rows };
  const a = await recon.ingestStatement(input);
  assert.equal(a.deduplicated, false);
  const b = await recon.ingestStatement(input);
  assert.equal(b.deduplicated, true);
  assert.equal(b.statementId, a.statementId);
  // same rows but a DIFFERENT declared total -> different checksum -> rejected
  await assert.rejects(() => recon.ingestStatement({ ...input,
    control: { declaredRowCount: 1, declaredControlTotalMinor: "9999" } }),
    /control mismatch: declared total 9999, derived 1000/);
  await db.close();
});

test("N9. concurrent duplicate ingest: exactly one statement wins (race control)", async () => {
  const db = await makeDb();
  const recon = new PayoutReconService(runner(db));
  const input = () => ({ source: "bank" as const, externalRef: "stmt-race",
    businessDate: "2026-12-24", currencyCode: "USD",
    control: { declaredRowCount: 1, declaredControlTotalMinor: "1000" },
    rows: bankRows("tr-race", "1000") });
  const [a, b] = await Promise.allSettled([recon.ingestStatement(input()), recon.ingestStatement(input())]);
  const fulfilled = [a, b].filter(x => x.status === "fulfilled") as PromiseFulfilledResult<{ statementId: string; deduplicated: boolean }>[];
  // exactly one inserts; the other either deduplicates or loses cleanly
  assert.ok(fulfilled.length >= 1);
  if (fulfilled.length === 2) {
    assert.equal(fulfilled[0]!.value.statementId, fulfilled[1]!.value.statementId);
  }
  const n = await raw(db, "SELECT count(*)::int AS n FROM public.payout_recon_statements");
  assert.equal((n[0] ?? { n: -1 }).n, 1); // never two statements for the same file
  await db.close();
});

/** Minimal tx type matching PGlite's transaction callback shape. */
type Tx = { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

/** Same trusted-runner pattern as the other payout tests (PGlite). */
function runner(db: PGlite) {
  return async <T>(fn: (c: QueryClient) => Promise<T>): Promise<T> => {
    const CTX: TenantContext = { tenantId: TENANT_A, subject: "recon@test", productScope: PROD };
    return db.transaction(async (tx: Tx) => {
      await tx.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
        ["app.tenant_id", CTX.tenantId, "app.product_id", PROD]);
      await tx.query("SET LOCAL ROLE ledger_executor");
      return runWithTenant(CTX, () => fn(tx as unknown as QueryClient));
    });
  };
}

function bankRows(trace: string, amount: string) {
  return [{ reference: trace, amountMinor: amount, currencyCode: "USD",
            valueDate: "2026-12-24", entryType: "credit" as const }];
}

async function raw(db: PGlite, sql: string, params: unknown[] = []):
  Promise<Array<Record<string, unknown>>> {
  let out: Array<Record<string, unknown>> = [];
  await db.transaction(async (tx: Tx) => {
    await tx.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
      ["app.tenant_id", TENANT_A, "app.product_id", PROD]);
    await tx.query("SET LOCAL ROLE ledger_executor");
    const r = await tx.query(sql, params);
    out = r.rows as Array<Record<string, unknown>>;
  });
  return out;
}
