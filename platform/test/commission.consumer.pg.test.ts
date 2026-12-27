import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client, type PoolClient } from "pg";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parse } from "pg-connection-string";
import { runWithTenant } from "../src/tenants/context.js";
import { consumeConversionEvent, conversionIdempotencyKey } from "../src/commission/consumer.js";
import type { CommissionTxRunner } from "../src/commission/service.js";

// Consumer tests: at-least-once delivery of the SAME conversion produces
// exactly ONE commission event (read-and-keep), cross-tenant isolation holds,
// and the idempotency key shape matches CommissionService's (D3).
const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL;

const T_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const T_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROD = "affiliate_agent";
const PW = "consumer-pw-0123456789-0123456789-0123456789-0123456789";

const MIGS_DIR = join(HERE, "..", "..", "db", "migrations");
const MIGS = readdirSync(MIGS_DIR).filter((f) => f.endsWith(".sql"))
  .sort((a, b) => Number(a.slice(1, a.indexOf("__"))) - Number(b.slice(1, b.indexOf("__"))));

function cfg() {
  const c = parse(DATABASE_URL!) as unknown as import("pg").ClientConfig;
  return { host: c.host!, port: Number(c.port || 5432), database: c.database! };
}

const CTX_A = { tenantId: T_A, subject: "consumer-a@x", productScope: "affiliate_agent" as const };
const CTX_B = { tenantId: T_B, subject: "consumer-b@x", productScope: "affiliate_agent" as const };

/** Direct tenant-identity tx runner (real SCRAM login, dual GUCs stamped). */
async function makeRunner(): Promise<(ctx: typeof CTX_A | typeof CTX_B) => Promise<CommissionTxRunner>> {
  const role = `lot_${T_A.replace(/-/g, "")}_affiliate_agent`;
  return async (ctx) => {
    const m = new Client({ connectionString: DATABASE_URL });
    await m.connect();
    const pw = `cx-${ctx.tenantId.slice(0, 4)}-${Date.now()}-0123456789-0123456789`;
    await m.query("SELECT private_creds.issue_tenant_credential($1,$2,$3)", [ctx.tenantId, PROD, pw]);
    await m.end();
    const roleName = ctx.tenantId === T_A ? role : `lot_${T_B.replace(/-/g, "")}_affiliate_agent`;
    const c = new Client({ ...cfg(), user: roleName, password: pw });
    await c.connect();
    return async (fn) => {
      return runWithTenant(ctx, async () => {
        await c.query("BEGIN");
        try {
          const r = await fn(c as unknown as PoolClient);
          await c.query("COMMIT");
          return r;
        } catch (e) { await c.query("ROLLBACK"); throw e; }
      }).finally(() => { /* pool client stays for the test lifetime */ });
    };
  };
}

let runnerFor: Awaited<ReturnType<typeof makeRunner>>;
let clientA: Client;
let clientB: Client;
let pwA: string;
let pwB: string;

before(async () => {
  if (!DATABASE_URL) return;
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_cx (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_cx WHERE id = 1");
  if (applied.rowCount === 0) {
    for (const m of MIGS) await admin.query(MIG(m));
    await admin.query("INSERT INTO public.mig_marker_cx (id) VALUES (1)");
  }
  // seed attribution rules for both tenants
  for (const t of [T_A, T_B]) {
    await admin.query(`INSERT INTO public.attribution_rules (tenant_id, product_id, version, definition, active)
      VALUES ($1,$2,1,'{"model":"last_reliable_touch"}',true) ON CONFLICT DO NOTHING`, [t, PROD]);
  }
  await admin.end();

  pwA = `cxA-${Date.now()}-0123456789-0123456789-0123456789-01`;
  pwB = `cxB-${Date.now()}-0123456789-0123456789-0123456789-01`;
  const m = new Client({ connectionString: DATABASE_URL });
  await m.connect();
  await m.query("SELECT private_creds.provision_tenant_role($1,$2)", [T_A, PROD]);
  await m.query("SELECT private_creds.provision_tenant_role($1,$2)", [T_B, PROD]);
  await m.query("SELECT private_creds.issue_tenant_credential($1,$2,$3)", [T_A, PROD, pwA]);
  await m.query("SELECT private_creds.issue_tenant_credential($1,$2,$3)", [T_B, PROD, pwB]);
  await m.end();
  clientA = new Client({ ...cfg(), user: `lot_${T_A.replace(/-/g, "")}_affiliate_agent`, password: pwA });
  clientB = new Client({ ...cfg(), user: `lot_${T_B.replace(/-/g, "")}_affiliate_agent`, password: pwB });
  await clientA.connect(); await clientB.connect();
  runnerFor = async (ctx) => {
    const c = ctx.tenantId === T_A ? clientA : clientB;
    return async (fn) => runWithTenant(ctx, async () => {
      await c.query("BEGIN");
      try { const r = await fn(c as unknown as PoolClient); await c.query("COMMIT"); return r; }
      catch (e) { await c.query("ROLLBACK"); throw e; }
    });
  };
});

after(async () => {
  if (!DATABASE_URL) return;
  await clientA?.end(); await clientB?.end();
});

const conv = (attributionId: string, periodId = "2026-12") => ({
  attributionId, ruleVersion: 1, periodId, payeeRole: "partner",
  payeeRef: "partner-1", amountMinor: "20000", currencyCode: "USD",
});

test("CX-01: duplicate delivery of the same conversion -> ONE event (read-and-keep)", { skip: !DATABASE_URL }, async () => {
  const run = await runnerFor(CTX_A);
  const first = await runWithTenant(CTX_A, () => consumeConversionEvent(run, conv("cx-1")));
  assert.equal(first.duplicate, false);
  const redelivery = await runWithTenant(CTX_A, () => consumeConversionEvent(run, conv("cx-1")));
  assert.equal(redelivery.duplicate, true);
  assert.equal(redelivery.commissionEventId, first.commissionEventId);
});

test("CX-02: same conversion in a DIFFERENT period is NOT a duplicate (period in key, D3)", { skip: !DATABASE_URL }, async () => {
  const run = await runnerFor(CTX_A);
  const p1 = await runWithTenant(CTX_A, () => consumeConversionEvent(run, conv("cx-2", "2026-12")));
  const p2 = await runWithTenant(CTX_A, () => consumeConversionEvent(run, conv("cx-2", "2027-01")));
  assert.notEqual(p2.commissionEventId, p1.commissionEventId);
});

test("CX-03: key shape matches CommissionService.idempotencyKey (cross-module D3 contract)", { skip: !DATABASE_URL }, async () => {
  const run = await runnerFor(CTX_A);
  const r = await runWithTenant(CTX_A, () => consumeConversionEvent(run, conv("cx-3")));
  const m = new Client({ ...cfg(), user: `lot_${T_A.replace(/-/g, "")}_affiliate_agent`, password: pwA });
  await m.connect();
  const row = await m.query("SELECT idempotency_key FROM commission_events WHERE event_id = $1", [r.commissionEventId]);
  await m.end();
  assert.equal(row.rows[0].idempotency_key, conversionIdempotencyKey(T_A, PROD, conv("cx-3")));
});

test("CX-04: tenant isolation — B consuming its own conversion never touches A's events", { skip: !DATABASE_URL }, async () => {
  const runA = await runnerFor(CTX_A);
  await runWithTenant(CTX_A, () => consumeConversionEvent(runA, conv("cx-4")));
  const runB = await runnerFor(CTX_B);
  const b = await runWithTenant(CTX_B, () => consumeConversionEvent(runB, conv("cx-4"))); // same attribution id, DIFFERENT tenant
  assert.equal(b.duplicate, false); // B's own event, not A's read-and-keep
  const mB = new Client({ ...cfg(), user: `lot_${T_B.replace(/-/g, "")}_affiliate_agent`, password: pwB });
  await mB.connect();
  const nB = (await mB.query("SELECT count(*)::int n FROM commission_events WHERE attribution_id = 'cx-4'")).rows[0].n;
  await mB.end();
  assert.equal(nB, 1);
});
