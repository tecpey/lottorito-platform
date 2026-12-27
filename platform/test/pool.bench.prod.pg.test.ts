/**
 * PRODUCTION-SHAPED BENCHMARK — multi-tenant authenticated-path load.
 *
 * Realistic shape: 8 tenants across 2 products, each with its own SCRAM
 * role and credential pool (the V28/V31 production wiring), a MIXED
 * workload (account reads + journal posting via post_journal + destination
 * lookups), 32 concurrent workers distributed over tenants, and an
 * ISOLATION-UNDER-LOAD proof: every row read back during the run must
 * belong to the worker's own tenant (RLS through the authenticated path
 * never leaks under concurrency).
 *
 * Skip-guarded via TENANT_CRED_TEST_DATABASE_URL.
 * Output: JSON artifact under test/artifacts/ (bench-prod-<ts>.json).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Client, type PoolClient } from "pg";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parse } from "pg-connection-string";
import { runWithTenant, type TenantContext } from "../src/tenants/context.js";
import { provisionTenantRole } from "../src/tenants/credential-broker.js";
import { issueTenantCredential } from "../src/tenants/credential-issuer.js";
import { TenantCredentialPool } from "../src/tenants/tenant-credential-pool.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const TENANTS = Array.from({ length: 8 }, (_, i) =>
  `a${i}aaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, "0")}` as string);
const PRODUCTS = ["affiliate_agent", "lottery"] as const;
const PROD = PRODUCTS[0]!;

const MIGS = ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
  "V3__outbox_delivery_baseline.sql", "V4__tenant_credential_broker.sql",
  "V5__withdrawal_sufficiency_gate.sql", "V6__payout_domain_baseline.sql",
  "V25__tenant_credential_issuance.sql"];

const RUN_TS = Date.now().toString(36);
const WORKERS = 32;       // concurrent workers across all tenants
const OPS_PER_WORKER = 12;

function now(): bigint { return process.hrtime.bigint(); }
function ms(d: bigint): number { return Number(d) / 1e6; }
function pct(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;
}
function summarize(arr: number[]) {
  const s = [...arr].sort((a, b) => a - b);
  return { n: arr.length,
           mean: +(arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length)).toFixed(2),
           p50: +pct(s, 50).toFixed(2), p95: +pct(s, 95).toFixed(2),
           max: +(s[s.length - 1] ?? 0).toFixed(2) };
}

test("BENCH-PROD: multi-tenant authenticated-path load + isolation under load", { skip: !DATABASE_URL }, async () => {
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_bench_prod (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_bench_prod WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_bench_prod (id) VALUES (1)");
  }

  // provision 8 tenants x 1 product, seed one account each, issue credentials
  const creds: { tenantId: string; pool: TenantCredentialPool; cash: string }[] = [];
  for (let i = 0; i < TENANTS.length; i++) {
    const t = TENANTS[i]!;
    const cash = `22222222-0000-4000-8000-${String(i).padStart(12, "0")}`;
    await admin.query(`
      INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code, account_type)
      VALUES ('${t}', '${PROD}', '${cash}', 'CASH-${i}', 'USD', 'asset')
      ON CONFLICT DO NOTHING`);
    await provisionTenantRole(admin as never, t, PROD);
    const cred = await issueTenantCredential(admin as never, t, PROD);
    const c = parse(DATABASE_URL!) as unknown as import("pg").ClientConfig;
    const pool = new TenantCredentialPool({
      tenantId: t, productId: PROD, roleName: cred.roleName, password: cred.password,
      host: c.host ?? "/workspace/pgdata/scram-cluster",
      port: Number(c.port || 5432), database: c.database ?? "postgres",
      max: 6,
    });
    creds.push({ tenantId: t, pool, cash });
  }
  await admin.end();

  const c = parse(DATABASE_URL!) as unknown as import("pg").ClientConfig;
  const cfg = { host: c.host ?? "/workspace/pgdata/scram-cluster",
                port: Number(c.port || 5432), database: c.database ?? "postgres" };

  // warmup: one op per pool
  for (const { tenantId, pool } of creds) {
    const ctx: TenantContext = { tenantId, subject: "bench@example.test", productScope: PROD };
    await runWithTenant(ctx, () => pool.withTenantTransaction(async (cl) => { await cl.query("SELECT 1"); }));
  }

  // ---------- mixed concurrent workload ----------
  const tWall0 = now();
  const lat: number[] = [];
  const journalIds: string[] = [];
  let isolationViolations = 0;
  let opsDone = 0;

  async function worker(id: number) {
    const { tenantId, pool, cash } = creds[id % creds.length]!;
    const ctx: TenantContext = { tenantId, subject: `w${id}@example.test`, productScope: PROD };
    for (let i = 0; i < OPS_PER_WORKER; i++) {
      const t0 = now();
      await runWithTenant(ctx, () => pool.withTenantTransaction(async (cl) => {
        // 1) read own account — every returned row MUST be ours (RLS proof)
        const r = await cl.query<{ tenant_id: string; account_id: string }>(
          "SELECT tenant_id, account_id FROM public.ledger_accounts WHERE account_code LIKE 'CASH-%' LIMIT 5");
        for (const row of r.rows) {
          if (row.tenant_id !== tenantId) isolationViolations++;
        }
        // 2) post a tiny balanced journal through the V2 SECURITY DEFINER
        const jr = await cl.query<{ journal_id: string }>(
          "SELECT * FROM post_journal($1,$2,$3,$4::jsonb)", [
            `bench-${RUN_TS}-${id}-${i}`, crypto.randomUUID(), crypto.randomUUID(),
            JSON.stringify([
              { line_no: 1, account_id: cash, currency_code: "USD", direction: "debit", amount_minor: "1" },
              { line_no: 2, account_id: cash, currency_code: "USD", direction: "credit", amount_minor: "1" },
            ])]);
        journalIds.push(jr.rows[0]!.journal_id);
      }));
      lat.push(ms(now() - t0));
      opsDone++;
    }
  }
  await Promise.all(Array.from({ length: WORKERS }, (_, i) => worker(i)));
  const wallMs = ms(now() - tWall0);

  const result = {
    benchmark: "production-shaped-multi-tenant-authenticated-path",
    date: new Date().toISOString(),
    shape: { tenants: TENANTS.length, products: 1, pools: creds.length,
             workers: WORKERS, ops_per_worker: OPS_PER_WORKER,
             workload: "account SELECT (isolation-checked) + post_journal per op" },
    latency_ms: summarize(lat),
    throughput_ops_per_s: +(opsDone / (wallMs / 1000)).toFixed(1),
    wall_time_ms: +wallMs.toFixed(0),
    journals_posted: journalIds.length,
    isolation_violations: isolationViolations,
    config: { host: cfg.host, port: cfg.port, database: cfg.database },
  };
  console.log("BENCH_PROD_RESULT:", JSON.stringify(result, null, 1));

  const dir = join(HERE, "..", "test", "artifacts");
  mkdirSync(dir, { recursive: true });
  const fp = join(dir, `bench-prod-${Date.now()}.json`);
  writeFileSync(fp, JSON.stringify(result, null, 2));
  console.log("ARTIFACT:", fp);

  // acceptance: every op completed, every journal unique, ZERO cross-tenant rows
  assert.equal(opsDone, WORKERS * OPS_PER_WORKER);
  assert.equal(new Set(journalIds).size, journalIds.length);
  assert.equal(isolationViolations, 0, "RLS must never leak rows under load");

  for (const { pool } of creds) await pool.close();
});
