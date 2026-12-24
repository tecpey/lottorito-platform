/**
 * Outbox observability + dead-letter requeue suite — stage-8 fixes
 * OB-1/2/3 (LDR-100), sections 8.1/8.3 of the governance directive.
 * Mirrors outbox.relay.test.ts patterns (real PGlite semantics).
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

async function makeDb() {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await db.exec(MIG("V1__tenant_rls_baseline.sql"));
  await db.exec(MIG("V2__ledger_baseline.sql"));
  await db.exec(MIG("V3__outbox_delivery_baseline.sql"));
  await db.exec(MIG("V16__outbox_observability_and_requeue.sql"));
  await db.exec(`
    INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code, account_type) VALUES
      ('${TENANT_A}', 'affiliate_agent', '11111111-1111-4111-8111-111111111101', 'A-USD-CASH', 'USD', 'asset'),
      ('${TENANT_A}', 'affiliate_agent', '11111111-1111-4111-8111-111111111102', 'A-USD-CLEARING', 'USD', 'clearing');
  `);
  return db;
}

async function postJournal(db: PGlite, idempotencyKey: string): Promise<string> {
  await db.exec("BEGIN");
  await db.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", TENANT_A, "app.product_id", "affiliate_agent"]);
  await db.query(
    "SELECT post_journal($1::text,$2::uuid,$3::uuid,$4::jsonb) AS journal_id",
    [idempotencyKey, crypto.randomUUID(), crypto.randomUUID(),
     JSON.stringify([
       { line_no: 1, account_id: "11111111-1111-4111-8111-111111111101", currency_code: "USD", direction: "debit", amount_minor: "5000" },
       { line_no: 2, account_id: "11111111-1111-4111-8111-111111111102", currency_code: "USD", direction: "credit", amount_minor: "5000" },
     ])]);
  const r = await db.query<{ event_id: string }>(
    "SELECT event_id FROM public.ledger_outbox WHERE tenant_id = $1::uuid ORDER BY created_at DESC LIMIT 1",
    [TENANT_A]);
  await db.exec("COMMIT");
  return r.rows[0]!.event_id;
}

async function withCtx<T>(db: PGlite, fn: (c: PGlite) => Promise<T>): Promise<T> {
  await db.exec("BEGIN");
  await db.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", TENANT_A, "app.product_id", "affiliate_agent"]);
  try { return await fn(db); } finally { await db.exec("COMMIT"); }
}

const SQL = {
  nack: "SELECT nack_outbox_event($1,$2,$3,$4) AS outcome",
  metrics: "SELECT outbox_delivery_metrics() AS m",
  requeue: "SELECT requeue_dead_outbox_event($1,$2,$3) AS r",
  state: "SELECT status, attempts FROM outbox_delivery_state WHERE tenant_id=$1 AND product_id=$2 AND event_id=$3",
};

test("OB1. metrics: born-at counts + ages; dead/pending visible to operators", async () => {
  const db = await makeDb();
  const ev1 = await postJournal(db, "ob1-a");
  const ev2 = await postJournal(db, "ob1-b");
  const m = await withCtx(db, async (c) =>
    ((await c.query(SQL.metrics, [])).rows[0] as any).m);
  assert.equal(m.pending, 2);
  assert.equal(m.dead, 0);
  assert.equal(typeof m.oldest_pending_seconds, "number");
  await db.close();
});

test("OB2. nack to exhaustion dead-letters; metrics show dead + age", async () => {
  const db = await makeDb();
  const ev = await postJournal(db, "ob2-a");
  // claim + nack until dead (max_attempts = 3)
  for (let i = 0; i < 3; i++) {
    await withCtx(db, async (c) => {
      const claimed = await c.query("SELECT * FROM claim_outbox_events($1,$2,$3)", [1, 30, "w1"]);
      const row = claimed.rows[0] as any;
      await c.query(SQL.nack, [row.event_id, row.lease_token, "consumer bug", 0]);
    });
  }
  const m = await withCtx(db, async (c) =>
    ((await c.query(SQL.metrics, [])).rows[0] as any).m);
  assert.equal(m.dead, 1);
  assert.equal(m.pending, 0);
  assert.ok(m.oldest_dead_seconds >= 0);
  await db.close();
});

test("OB3. requeue resurrects a dead event (audited); it is claimable again", async () => {
  const db = await makeDb();
  const ev = await postJournal(db, "ob3-a");
  for (let i = 0; i < 3; i++) {
    await withCtx(db, async (c) => {
      const claimed = await c.query("SELECT * FROM claim_outbox_events($1,$2,$3)", [1, 30, "w1"]);
      const row = claimed.rows[0] as any;
      await c.query(SQL.nack, [row.event_id, row.lease_token, "consumer bug", 0]);
    });
  }
  // requeue with mandatory actor + note
  const rq = await withCtx(db, async (c) =>
    ((await c.query(SQL.requeue, [ev, "ops-1", "consumer bug fixed in v2.3.1"])).rows[0] as any).r);
  assert.equal(rq.status, "pending");
  assert.equal(rq.requeued_by, "ops-1");
  const st = await withCtx(db, async (c) =>
    ((await c.query(SQL.state, [TENANT_A, "affiliate_agent", ev])).rows[0]));
  assert.equal((st as any).status, "pending");
  assert.equal((st as any).attempts, 0);
  // the event is claimable again (delivery path restored)
  const re = await withCtx(db, async (c) => {
    const claimed = await c.query("SELECT * FROM claim_outbox_events($1,$2,$3)", [1, 30, "w2"]);
    return (claimed.rows as any[]).map(r2 => r2.event_id);
  });
  assert.ok(re.includes(ev));
  // audit record survives (append-only)
  const audit = (await withCtx(db, async (c) =>
    (await c.query("SELECT actor, note FROM outbox_requeue_audit WHERE event_id = $1", [ev])).rows)) as any[];
  assert.equal(audit.length, 1);
  assert.equal(audit[0]!.actor, "ops-1");
  assert.match(String(audit[0]!.note), /v2\.3\.1/);
  await db.close();
});

test("OB4. requeue requires actor + note; only dead rows are requeueable", async () => {
  const db = await makeDb();
  const ev = await postJournal(db, "ob4-a");
  await assert.rejects(() => withCtx(db, async (c) =>
    (await c.query(SQL.requeue, [ev, "", "note"])).rows), /actor identity is required/);
  await assert.rejects(() => withCtx(db, async (c) =>
    (await c.query(SQL.requeue, [ev, "ops-1", "   "])).rows), /note is required/);
  // a PENDING row is not requeueable
  await assert.rejects(() => withCtx(db, async (c) =>
    (await c.query(SQL.requeue, [ev, "ops-1", "not dead yet"])).rows), /only dead events/);
  await db.close();
});

test("OB5. requeue audit is append-only (immutable trigger)", async () => {
  const db = await makeDb();
  const ev = await postJournal(db, "ob5-a");
  for (let i = 0; i < 3; i++) {
    await withCtx(db, async (c) => {
      const claimed = await c.query("SELECT * FROM claim_outbox_events($1,$2,$3)", [1, 30, "w1"]);
      const row = claimed.rows[0] as any;
      await c.query(SQL.nack, [row.event_id, row.lease_token, "bug", 0]);
    });
  }
  await withCtx(db, async (c) => {
    await c.query(SQL.requeue, [ev, "ops-1", "fixed"]);
  });
  // re-requeue (dead again after more nacks) creates a SECOND audit row
  for (let i = 0; i < 3; i++) {
    await withCtx(db, async (c) => {
      const claimed = await c.query("SELECT * FROM claim_outbox_events($1,$2,$3)", [1, 30, "w1"]);
      const row = claimed.rows[0] as any;
      await c.query(SQL.nack, [row.event_id, row.lease_token, "bug2", 0]);
    });
  }
  await withCtx(db, async (c) => {
    await c.query(SQL.requeue, [ev, "ops-2", "fixed again"]);
  });
  const audit = await withCtx(db, async (c) =>
    (await c.query("SELECT actor FROM outbox_requeue_audit WHERE event_id = $1 ORDER BY requeued_at", [ev])).rows);
  assert.equal(audit.length, 2);
  // UPDATE/DELETE on the audit is refused (immutable)
  await assert.rejects(() => withCtx(db, async (c) =>
    (await c.query("UPDATE public.outbox_requeue_audit SET note = 'tampered' WHERE event_id = $1", [ev])).rows),
    /immutable/);
  await db.close();
});

test("OB6. metrics is tenant-confined: tenant B sees nothing of tenant A", async () => {
  const db = await makeDb();
  await postJournal(db, "ob6-a");
  const m = await withCtx(db, async (c) =>
    ((await c.query(SQL.metrics, [])).rows[0] as any).m);
  assert.ok(m.pending >= 1);
  // tenant B's context sees zero rows (no cross-tenant leak)
  await db.exec("BEGIN");
  await db.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "app.product_id", "affiliate_agent"]);
  const mB = ((await db.query(SQL.metrics, [])).rows[0] as any).m;
  assert.equal(mB.pending, 0);
  assert.equal(mB.dead, 0);
  await db.exec("COMMIT");
  await db.close();
});
