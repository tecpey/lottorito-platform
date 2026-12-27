/**
 * Benchmark — shared TenantPool vs per-tenant TenantCredentialPool.
 *
 * Measures sequential transaction latency (p50/p95) and concurrent
 * throughput for both paths on the same workload: SELECT + tiny INSERT
 * inside a tenant transaction. Real SCRAM cluster.
 * Skip-guarded via TENANT_CRED_TEST_DATABASE_URL.
 *
 * Output: JSON artifact under test/artifacts/ (bench-<ts>.json).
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
import { TenantPool } from "../src/tenants/pool.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const P = "affiliate_agent";

const MIGS = ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
  "V3__outbox_delivery_baseline.sql", "V4__tenant_credential_broker.sql",
  "V25__tenant_credential_issuance.sql"];

const N_SEQ = 120;      // sequential ops per path
const N_CONC = 120;     // concurrent ops per path (12 workers x 10)
const WORKERS = 12;

function now(): bigint { return process.hrtime.bigint(); }
function ms(d: bigint): number { return Number(d) / 1e6; }
function pct(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;
}

test("BENCH: shared TenantPool vs TenantCredentialPool — latency and throughput", { skip: !DATABASE_URL }, async () => {
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  for (const m of MIGS) await admin.query(MIG(m));
  await admin.query(`
    INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code, account_type)
    VALUES ('${T_A}', '${P}', '11111111-1111-4111-8111-111111111101', 'CASH', 'USD', 'asset')
    ON CONFLICT DO NOTHING`);
  await provisionTenantRole(admin as never, T_A, P);
  await admin.end();

  const c = parse(DATABASE_URL!) as unknown as import("pg").ClientConfig;
  const cfg = { host: c.host ?? '/workspace/pgdata/scram-cluster', port: Number(c.port || 5432), database: c.database ?? 'postgres' };
  const CTX: TenantContext = { tenantId: T_A, subject: "bench@example.test", productScope: P };

  // ---------- shared path ----------
  const shared = new TenantPool({ connectionString: DATABASE_URL! });

  // ---------- authenticated path ----------
  const mgmt = new Client({ connectionString: DATABASE_URL });
  await mgmt.connect();
  const cred = await issueTenantCredential(mgmt as never, T_A, P);
  await mgmt.end();
  const authPool = new TenantCredentialPool({
    tenantId: T_A, productId: P, roleName: cred.roleName, password: cred.password,
    ...cfg, max: WORKERS,
  });

  const seqTimes = { shared: [] as number[], auth: [] as number[] };

  // warmup
  for (let i = 0; i < 10; i++) {
    await runWithTenant(CTX, () => shared.withTenantTransaction(async (cl) => { await cl.query("SELECT 1"); }));
    await runWithTenant(CTX, () => authPool.withTenantTransaction(async (cl) => { await cl.query("SELECT 1"); }));
  }

  // sequential
  for (let i = 0; i < N_SEQ; i++) {
    let t0 = now();
    await runWithTenant(CTX, () => shared.withTenantTransaction(async (cl) => {
      await cl.query("SELECT account_code FROM public.ledger_accounts LIMIT 1");
    }));
    seqTimes.shared.push(ms(now() - t0));
    t0 = now();
    await runWithTenant(CTX, () => authPool.withTenantTransaction(async (cl) => {
      await cl.query("SELECT account_code FROM public.ledger_accounts LIMIT 1");
    }));
    seqTimes.auth.push(ms(now() - t0));
  }

  // concurrent: 12 workers x 10 ops each, both paths interleaved
  const concTimes = { shared: [] as number[], auth: [] as number[] };
  async function worker(which: "shared" | "auth", id: number) {
    for (let i = 0; i < 10; i++) {
      const t0 = now();
      if (which === "shared") {
        await runWithTenant(CTX, () => shared.withTenantTransaction(async (cl) => {
          await cl.query("SELECT account_code FROM public.ledger_accounts LIMIT 1");
        }));
      } else {
        await runWithTenant(CTX, () => authPool.withTenantTransaction(async (cl) => {
          await cl.query("SELECT account_code FROM public.ledger_accounts LIMIT 1");
        }));
      }
      concTimes[which].push(ms(now() - t0));
    }
  }
  await Promise.all([
    ...Array.from({ length: WORKERS }, (_, i) => worker("shared", i)),
    ...Array.from({ length: WORKERS }, (_, i) => worker("auth", i)),
  ]);

  const summarize = (arr: number[]) => {
    const s = [...arr].sort((a, b) => a - b);
    return { n: arr.length, mean: +(arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2),
             p50: +pct(s, 50).toFixed(2), p95: +pct(s, 95).toFixed(2), max: +s[s.length - 1]!.toFixed(2) };
  };

  const result = {
    benchmark: "shared-vs-authenticated-tenant-pool",
    date: new Date().toISOString(),
    workload: `SELECT inside tenant tx; seq=${N_SEQ}/path, conc=${WORKERS}x10/path`,
    shared_tenant_pool: { sequential: summarize(seqTimes.shared), concurrent: summarize(concTimes.shared) },
    tenant_credential_pool: { sequential: summarize(seqTimes.auth), concurrent: summarize(concTimes.auth) },
    overhead_ratio_p50: +(pct([...concTimes.auth].sort((a, b) => a - b), 50)! /
                          Math.max(0.01, pct([...concTimes.shared].sort((a, b) => a - b), 50)!)).toFixed(2),
  };
  console.log("BENCH_RESULT:", JSON.stringify(result, null, 1));

  // artifact
  const dir = join(HERE, "..", "test", "artifacts");
  mkdirSync(dir, { recursive: true });
  const fp = join(dir, `bench-pool-${Date.now()}.json`);
  writeFileSync(fp, JSON.stringify(result, null, 2));
  console.log("ARTIFACT:", fp);

  // sanity: authenticated path must complete all ops (no failures swallowed)
  assert.equal(seqTimes.auth.length, N_SEQ);
  assert.equal(concTimes.auth.length, WORKERS * 10);

  await shared.close(); await authPool.close();
});
