/**
 * Ledger integration tests — real PostgreSQL semantics via PGlite.
 * Covers the P-02 invariants on the V2 production migration:
 * balanced-per-currency posting, two-layer idempotency, immutability,
 * outbox write, negative cross-tenant isolation under GUC context.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");

const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TENANT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ACC_A_CASH = "11111111-1111-4111-8111-111111111101";
const ACC_A_CLEAR = "11111111-1111-4111-8111-111111111102";

async function makeDb() {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  // minimal V1 dependencies (tenants table referenced by nothing in V2, but keep parity)
  await db.exec(MIG("V1__tenant_rls_baseline.sql"));
  await db.exec(MIG("V2__ledger_baseline.sql"));
  // seed ledger accounts (P-02 fixture subset, platform-owner inserts)
  await db.exec(`
    INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code, account_type) VALUES
      ('${TENANT_A}', 'affiliate_agent', '${ACC_A_CASH}', 'A-USD-CASH', 'USD', 'asset'),
      ('${TENANT_A}', 'affiliate_agent', '${ACC_A_CLEAR}', 'A-USD-CLEARING', 'USD', 'clearing'),
      ('${TENANT_A}', 'lottery', '${ACC_A_CASH}', 'A-USD-CASH', 'USD', 'asset'),
      ('${TENANT_A}', 'lottery', '${ACC_A_CLEAR}', 'A-USD-CLEARING', 'USD', 'clearing');
  `);
  return db;
}

/** Run post_journal as an executor would, inside GUC-scoped transaction. */
async function post(db: PGlite, tenantId: string, productId: string, body: {
  idempotencyKey: string; effectId: string; sourceEventId: string; lines: unknown[];
}) {
  await db.exec("BEGIN");
  await db.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", tenantId, "app.product_id", productId]);
  try {
    const r = await db.query<{ journal_id: string; duplicate: boolean }>(
      "SELECT * FROM post_journal($1,$2,$3,$4::jsonb)",
      [body.idempotencyKey, body.effectId, body.sourceEventId, JSON.stringify(body.lines)]);
    await db.exec("COMMIT");
    return r.rows[0] as { journal_id: string; duplicate: boolean } | undefined;
  } catch (e) { await db.exec("ROLLBACK"); throw e; }
}

const LINES = [
  { line_no: 1, account_id: ACC_A_CASH, currency_code: "USD", direction: "debit", amount_minor: "10000" },
  { line_no: 2, account_id: ACC_A_CLEAR, currency_code: "USD", direction: "credit", amount_minor: "10000" },
];

test("posts a balanced journal and writes outbox row", async () => {
  const db = await makeDb();
  const r = await post(db, TENANT_A, "affiliate_agent", {
    idempotencyKey: "req-001", effectId: crypto.randomUUID(),
    sourceEventId: crypto.randomUUID(), lines: LINES,
  });
  assert.ok(r && !r.duplicate);
  const outbox = await db.query<{ c: number }>("SELECT count(*)::int AS c FROM public.ledger_outbox");
  assert.equal(outbox.rows[0]!.c, 1);
  await db.close();
});

test("same idempotency key returns duplicate, no second effect", async () => {
  const db = await makeDb();
  const effect = crypto.randomUUID(); const evt = crypto.randomUUID();
  const a = await post(db, TENANT_A, "affiliate_agent", { idempotencyKey: "k1", effectId: effect, sourceEventId: evt, lines: LINES });
  const b = await post(db, TENANT_A, "affiliate_agent", { idempotencyKey: "k1", effectId: effect, sourceEventId: evt, lines: LINES });
  assert.ok(a && b);
  assert.equal(b.duplicate, true);
  assert.equal(b.journal_id, a.journal_id);
  const fx = await db.query<{ c: number }>("SELECT count(*)::int AS c FROM public.financial_effects");
  assert.equal(fx.rows[0]!.c, 1);
  await db.close();
});

test("same effect id with different fingerprint is rejected", async () => {
  const db = await makeDb();
  const effect = crypto.randomUUID();
  await post(db, TENANT_A, "affiliate_agent", { idempotencyKey: "a1", effectId: effect, sourceEventId: crypto.randomUUID(), lines: LINES });
  await assert.rejects(() => post(db, TENANT_A, "affiliate_agent", {
    idempotencyKey: "a2", effectId: effect, sourceEventId: crypto.randomUUID(),
    lines: [{ ...LINES[0], amount_minor: "20000" }, { ...LINES[1], amount_minor: "20000" }],
  }), /different economic content|reused/);
  await db.close();
});

test("unbalanced per-currency journal is rejected", async () => {
  const db = await makeDb();
  await assert.rejects(() => post(db, TENANT_A, "affiliate_agent", {
    idempotencyKey: "u1", effectId: crypto.randomUUID(), sourceEventId: crypto.randomUUID(),
    lines: [{ ...LINES[0], amount_minor: "9999" }, LINES[1]],
  }), /balanced/);
  await db.close();
});

test("posted records are immutable (UPDATE/DELETE blocked)", async () => {
  const db = await makeDb();
  const r = await post(db, TENANT_A, "affiliate_agent", {
    idempotencyKey: "i1", effectId: crypto.randomUUID(), sourceEventId: crypto.randomUUID(), lines: LINES,
  });
  await assert.rejects(() => db.query(`UPDATE public.ledger_lines SET amount_minor = 1 WHERE journal_id = $1`, [r!.journal_id]), /immutable/);
  await assert.rejects(() => db.query(`DELETE FROM public.ledger_journals WHERE journal_id = $1`, [r!.journal_id]), /immutable/);
  await db.close();
});

test("negative cross-tenant: GUC context is mandatory (fail closed)", async () => {
  const db = await makeDb();
  await db.exec("BEGIN");
  await assert.rejects(() =>
    db.query("SELECT post_journal($1,$2,$3,$4::jsonb)", ["x1", crypto.randomUUID(), crypto.randomUUID(), JSON.stringify(LINES)]),
  /tenant context is not set|permission denied|not set/);
  await db.exec("ROLLBACK");
  await db.close();
});

test("tenant A effect is invisible to a tenant B-scoped session (RLS defense-in-depth)", async () => {
  const db = await makeDb();
  await post(db, TENANT_A, "affiliate_agent", { idempotencyKey: "t1", effectId: crypto.randomUUID(), sourceEventId: crypto.randomUUID(), lines: LINES });
  // grant tenant_b mapping exists only in P-02; here we prove GUC-scoped visibility:
  // lottorito_app has no direct grants to public tables except via executor policies;
  // run as ledger_executor with B context
  await db.exec("BEGIN");
  await db.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", TENANT_B, "app.product_id", "affiliate_agent"]);
  await db.query("SET ROLE ledger_executor");
  const vis = await db.query<{ c: number }>("SELECT count(*)::int AS c FROM public.financial_effects");
  await db.exec("RESET ROLE");
  await db.exec("ROLLBACK");
  assert.equal(vis.rows[0]!.c, 0); // tenant B sees nothing of tenant A
  await db.close();
});

test("wrong-product account reference is rejected (product isolation)", async () => {
  const db = await makeDb();
  // ACC accounts exist for lottery product too, but an affiliate_agent request
  // referencing an account only seeded for another tenant/product fails:
  await assert.rejects(() => post(db, TENANT_B, "affiliate_agent", {
    idempotencyKey: "p1", effectId: crypto.randomUUID(), sourceEventId: crypto.randomUUID(), lines: LINES,
  }), /unavailable|permission/);
  await db.close();
});
