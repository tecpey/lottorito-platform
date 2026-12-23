/**
 * Outbox relay integration tests — real PostgreSQL semantics via PGlite.
 * Scenarios (per deep-research best practice + P-03D pattern):
 *  - delivery state born with the outbox row (trigger)
 *  - claim/ack happy path with lease token
 *  - stale ack rejected (fencing token mismatch)
 *  - nack retries with backoff, then dead-letter at attempt limit
 *  - expired lease reclaimed by another worker (crash recovery)
 *  - concurrent claims: single winner (SKIP LOCKED + lease)
 *  - consumer inbox idempotency (duplicate consume returns false)
 *  - tenant isolation of delivery state
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { OutboxRelay, type OutboxClaim } from "../src/outbox/relay.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TENANT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

async function makeDb() {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await db.exec(MIG("V1__tenant_rls_baseline.sql"));
  await db.exec(MIG("V2__ledger_baseline.sql"));
  await db.exec(MIG("V3__outbox_delivery_baseline.sql"));
  await db.exec(`
    INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code, account_type) VALUES
      ('${TENANT_A}', 'affiliate_agent', '11111111-1111-4111-8111-111111111101', 'A-USD-CASH', 'USD', 'asset'),
      ('${TENANT_A}', 'affiliate_agent', '11111111-1111-4111-8111-111111111102', 'A-USD-CLEARING', 'USD', 'clearing');
  `);
  return db;
}

/** Post a journal through post_journal — outbox row (and delivery state) born via trigger. */
async function postJournal(db: PGlite, idempotencyKey: string): Promise<void> {
  await db.exec("BEGIN");
  await db.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", TENANT_A, "app.product_id", "affiliate_agent"]);
  await db.query("SELECT post_journal($1,$2,$3,$4::jsonb)", [
    idempotencyKey, crypto.randomUUID(), crypto.randomUUID(),
    JSON.stringify([
      { line_no: 1, account_id: "11111111-1111-4111-8111-111111111101", currency_code: "USD", direction: "debit", amount_minor: "5000" },
      { line_no: 2, account_id: "11111111-1111-4111-8111-111111111102", currency_code: "USD", direction: "credit", amount_minor: "5000" },
    ])]);
  await db.exec("COMMIT");
}

// The OutboxRelay expects connect()/release(). For PGlite, wrap db.exec with
// GUC context via dedicated helper functions instead of the class plumbing.
async function withCtx<T>(db: PGlite, fn: (c: PGlite) => Promise<T>): Promise<T> {
  await db.exec("BEGIN");
  await db.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", TENANT_A, "app.product_id", "affiliate_agent"]);
  try { return await fn(db); } finally { await db.exec("COMMIT"); }
}

const SQL = {
  claim: "SELECT * FROM claim_outbox_events($1,$2,$3)",
  ack: "SELECT ack_outbox_event($1,$2) AS acknowledged",
  nack: "SELECT nack_outbox_event($1,$2,$3,$4) AS outcome",
  consume: "SELECT consume_outbox_event($1,$2) AS applied",
  state: "SELECT * FROM outbox_delivery_state WHERE tenant_id=$1 AND product_id=$2 AND event_id=$3",
};

test("delivery state is born with the outbox row (trigger, same transaction)", async () => {
  const db = await makeDb();
  await postJournal(db, "ob-001");
  const ob = await db.query<{ event_id: string }>("SELECT event_id FROM ledger_outbox WHERE tenant_id=$1", [TENANT_A]);
  assert.equal(ob.rows.length, 1);
  const st = await db.query<{ status: string; attempts: number }>(SQL.state, [TENANT_A, "affiliate_agent", ob.rows[0]!.event_id]);
  assert.equal(st.rows.length, 1);
  assert.equal(st.rows[0]!.status, "pending");
  await db.close();
});

test("claim → publish → ack happy path", async () => {
  const db = await makeDb();
  await postJournal(db, "ob-002");
  const claimed = await withCtx(db, (c) => c.query<OutboxClaim>(SQL.claim, [10, 30, "worker-1"]));
  assert.equal(claimed.rows.length, 1);
  const ev = claimed.rows[0]!;
  assert.equal(ev.event_type, "ledger.journal.posted");
  assert.equal(ev.attempt, 1);
  // simulate publish (external, outside tx) then fenced ack
  const acked = await withCtx(db, (c) => c.query<{ acknowledged: boolean }>(SQL.ack, [ev.event_id, ev.lease_token]));
  assert.equal(acked.rows[0]!.acknowledged, true);
  const st = await db.query<{ status: string; published_at: string | null }>(SQL.state, [TENANT_A, "affiliate_agent", ev.event_id]);
  assert.equal(st.rows[0]!.status, "published");
  assert.ok(st.rows[0]!.published_at);
  await db.close();
});

test("stale ack is rejected (fencing: wrong lease token)", async () => {
  const db = await makeDb();
  await postJournal(db, "ob-003");
  const claimed = await withCtx(db, (c) => c.query<OutboxClaim>(SQL.claim, [10, 30, "worker-1"]));
  const ev = claimed.rows[0]!;
  const acked = await withCtx(db, (c) => c.query<{ acknowledged: boolean }>(SQL.ack, [ev.event_id, crypto.randomUUID()]));
  assert.equal(acked.rows[0]!.acknowledged, false); // fence holds
  await db.close();
});

test("nack retries with backoff then dead-letters at attempt limit (poison message)", async () => {
  const db = await makeDb();
  await postJournal(db, "ob-004");
  for (let round = 1; round <= 3; round++) {
    const claimed = await withCtx(db, (c) => c.query<OutboxClaim>(SQL.claim, [10, 5, "worker-1"]));
    assert.equal(claimed.rows.length, 1);
    const ev = claimed.rows[0]!;
    const outcome = await withCtx(db, (c) => c.query<{ outcome: string }>(SQL.nack, [ev.event_id, ev.lease_token, "publish failed", 0]));
    if (round < 3) assert.equal(outcome.rows[0]!.outcome, "pending");
    else assert.equal(outcome.rows[0]!.outcome, "dead");
  }
  // after dead, claim returns nothing
  const after = await withCtx(db, (c) => c.query<OutboxClaim>(SQL.claim, [10, 5, "worker-1"]));
  assert.equal(after.rows.length, 0);
  const st = await db.query<{ status: string; attempts: number; last_error: string }>(SQL.state, [TENANT_A, "affiliate_agent",
    (await db.query<{ event_id: string }>("SELECT event_id FROM ledger_outbox WHERE tenant_id=$1", [TENANT_A])).rows[0]!.event_id]);
  assert.equal(st.rows[0]!.status, "dead");
  assert.equal(st.rows[0]!.attempts, 3);
  assert.equal(st.rows[0]!.last_error, "publish failed");
  await db.close();
});

test("expired lease is reclaimed by another worker (crash recovery, fencing token rotates)", async () => {
  const db = await makeDb();
  await postJournal(db, "ob-005");
  const w1 = await withCtx(db, (c) => c.query<OutboxClaim>(SQL.claim, [10, 1, "worker-1"]));
  const ev1 = w1.rows[0]!;
  // lease expires (1s) — worker-1 crashed before ack
  await new Promise((r) => setTimeout(r, 1100));
  const w2 = await withCtx(db, (c) => c.query<OutboxClaim>(SQL.claim, [10, 30, "worker-2"]));
  assert.equal(w2.rows.length, 1);
  const ev2 = w2.rows[0]!;
  assert.equal(ev2.event_id, ev1.event_id);
  assert.equal(ev2.attempt, 2);
  assert.notEqual(ev2.lease_token, ev1.lease_token); // new fencing token
  // old worker tries to ack with its stale token → rejected
  const staleAck = await withCtx(db, (c) => c.query<{ acknowledged: boolean }>(SQL.ack, [ev1.event_id, ev1.lease_token]));
  assert.equal(staleAck.rows[0]!.acknowledged, false);
  // new worker succeeds
  const ok = await withCtx(db, (c) => c.query<{ acknowledged: boolean }>(SQL.ack, [ev2.event_id, ev2.lease_token]));
  assert.equal(ok.rows[0]!.acknowledged, true);
  await db.close();
});

test("concurrent claims: single winner per row (SKIP LOCKED + lease)", async () => {
  const db = await makeDb();
  await postJournal(db, "ob-006"); await postJournal(db, "ob-006b");
  const [a, b] = await Promise.all([
    withCtx(db, (c) => c.query<OutboxClaim>(SQL.claim, [10, 30, "worker-a"])),
    withCtx(db, (c) => c.query<OutboxClaim>(SQL.claim, [10, 30, "worker-b"])),
  ]);
  const idsA = a.rows.map((r) => r.event_id).sort();
  const idsB = b.rows.map((r) => r.event_id).sort();
  // no overlap between the two workers' claims
  for (const id of idsA) assert.ok(!idsB.includes(id), "row claimed by two workers");
  assert.equal(idsA.length + idsB.length, 2);
  await db.close();
});

test("consumer inbox idempotency: duplicate consume returns false, one effect row", async () => {
  const db = await makeDb();
  await postJournal(db, "ob-007");
  const ev = (await db.query<{ event_id: string }>("SELECT event_id FROM ledger_outbox WHERE tenant_id=$1", [TENANT_A])).rows[0]!;
  const first = await withCtx(db, (c) => c.query<{ applied: boolean }>(SQL.consume, ["commission-engine", ev.event_id]));
  assert.equal(first.rows[0]!.applied, true);
  const second = await withCtx(db, (c) => c.query<{ applied: boolean }>(SQL.consume, ["commission-engine", ev.event_id]));
  assert.equal(second.rows[0]!.applied, false); // deduplicated
  const effects = await db.query<{ c: number }>("SELECT count(*)::int AS c FROM consumer_effects WHERE tenant_id=$1 AND consumer_name=$2", [TENANT_A, "commission-engine"]);
  assert.equal(effects.rows[0]!.c, 1);
  // different consumer is a separate receipt
  const other = await withCtx(db, (c) => c.query<{ applied: boolean }>(SQL.consume, ["notification", ev.event_id]));
  assert.equal(other.rows[0]!.applied, true);
  await db.close();
});

test("tenant isolation: tenant B context sees no tenant A delivery rows", async () => {
  const db = await makeDb();
  await postJournal(db, "ob-008");
  await db.exec("BEGIN");
  await db.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", TENANT_B, "app.product_id", "affiliate_agent"]);
  await db.query("SET ROLE outbox_executor");
  const vis = await db.query<{ c: number }>("SELECT count(*)::int AS c FROM outbox_delivery_state");
  await db.exec("RESET ROLE");
  await db.exec("ROLLBACK");
  assert.equal(vis.rows[0]!.c, 0);
  await db.close();
});

test("invalid claim parameters rejected fail-closed (batchSize/leaseSeconds/workerId)", async () => {
  const db = await makeDb();
  await postJournal(db, "ob-009");
  const assertClaimFails = async (args: unknown[], why: string) => {
    await db.exec("BEGIN");
    await db.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
      ["app.tenant_id", TENANT_A, "app.product_id", "affiliate_agent"]);
    await assert.rejects(() => db.query(SQL.claim, args), /invalid outbox claim/);
    await db.exec("ROLLBACK"); // discard aborted tx between cases
  void why;
  };
  await assertClaimFails([0, 30, "worker-1"], "batchSize");
  await assertClaimFails([10, 0, "worker-1"], "leaseSeconds");
  await assertClaimFails([10, 30, "bad worker id!"], "workerId");
  await db.close();
});

test("relay class validates options fail-closed before touching the DB", async () => {
  const relay = new OutboxRelay(async () => { throw new Error("should not connect"); }, () => {});
  await assert.rejects(() => relay.claim({ workerId: "bad id!" }), /workerId is invalid/);
  await assert.rejects(() => relay.claim({ workerId: "w", batchSize: 0 }), /batchSize/);
  await assert.rejects(() => relay.claim({ workerId: "w", leaseSeconds: 301 }), /leaseSeconds/);
});
