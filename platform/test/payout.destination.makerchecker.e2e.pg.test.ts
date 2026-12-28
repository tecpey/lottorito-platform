/**
 * Destination-level maker-checker e2e (G25) — V42 closes the actor gap:
 * the actor who verified a destination cannot also approve it. Real
 * PostgreSQL, fresh DB, full V1..V42 chain, tenant RLS live.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client } from "pg";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL as string;
const T_A = "aaaa5555-5555-4555-8555-555555555555";
const MIGS_DIR = join(HERE, "..", "..", "db", "migrations");
const MIG_FILE = (f: string) => readFileSync(join(MIGS_DIR, f), "utf8");
const MIGS = readdirSync(MIGS_DIR).filter((f) => f.endsWith(".sql"))
  .sort((a, b) => Number(a.slice(1, a.indexOf("__"))) - Number(b.slice(1, b.indexOf("__"))));

let admin: Client;

async function mgmt(): Promise<Client> {
  const c = new Client({ connectionString: DATABASE_URL });
  await c.connect();
  return c;
}

before(async () => {
  if (!DATABASE_URL) return;
  admin = await mgmt();
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_g25 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_g25 WHERE id = 1");
  if (!applied.rowCount) {
    for (const m of MIGS) await admin.query(MIG_FILE(m));
    await admin.query("INSERT INTO public.mig_marker_g25 (id) VALUES (1)");
  }
  await admin.query("INSERT INTO platform.tenants (id, legal_name) VALUES ($1,'A') ON CONFLICT DO NOTHING", [T_A]);
});

after(async () => {
  if (!DATABASE_URL) return;
  await admin.end();
  setTimeout(() => process.exit(0), 1500).unref();
});

async function asTenant(fn: (c: Client) => Promise<unknown>) {
  const c = new Client({ connectionString: DATABASE_URL });
  await c.connect();
  await c.query("BEGIN");
  await c.query("SELECT set_config('app.tenant_id', $1, true)", [T_A]);
  await c.query("SELECT set_config('app.product_id', 'lottery', true)");
  try {
    return await fn(c);
  } finally {
    await c.query("ROLLBACK").catch(() => {});
    await c.end();
  }
}

async function expectFail(c: Client, sql: string, params: unknown[], re: RegExp) {
  await c.query("SAVEPOINT neg");
  try {
    await assert.rejects(c.query(sql, params), re);
  } finally {
    await c.query("ROLLBACK TO SAVEPOINT neg");
    await c.query("RELEASE SAVEPOINT neg");
  }
}

async function createDestination(c: Client, actor: string): Promise<string> {
  const r = await c.query<{ destination_id: string }>(
    `INSERT INTO public.payout_destinations
       (tenant_id, product_id, destination_id, holder_ref, kind, network, currency_code, details, fingerprint)
     VALUES ((current_setting('app.tenant_id', true))::uuid, current_setting('app.product_id', true), $1, $2, 'bank', 'internal', 'IRR', $3::jsonb,
             encode(sha256(convert_to($3::text || (current_setting('app.tenant_id', true))::text || current_setting('app.product_id', true), 'UTF8')), 'hex'))
     RETURNING destination_id`,
    [randomUUID(), actor, JSON.stringify({ iban: "IR" + actor.slice(0, 6) })],
  );
  return r.rows[0]!.destination_id;
}

test("G25-01: same actor verify→approve REJECTED (destination maker-checker, V42)", { skip: !DATABASE_URL }, async () => {
  await asTenant(async (c) => {
    const id = await createDestination(c, "maker-g25");
    await c.query("SELECT private.apply_destination_transition($1, 'verify', 'maker-g25')", [id]);
    await assert.rejects(
      c.query("SELECT private.apply_destination_transition($1, 'approve', 'maker-g25')", [id]),
      /maker-checker violation/,
      "the verifier must not be able to approve",
    );
  });
});

test("G25-02: different actor verify→approve ACCEPTED; approval recorded with approver", { skip: !DATABASE_URL }, async () => {
  await asTenant(async (c) => {
    const id = await createDestination(c, "maker-g25b");
    await c.query("SELECT private.apply_destination_transition($1, 'verify', 'maker-g25b')", [id]);
    const r = await c.query<{ apply_destination_transition: string }>(
      "SELECT private.apply_destination_transition($1, 'approve', 'checker-g25b')", [id]);
    assert.equal(r.rows[0]!.apply_destination_transition, "approved");
    const appr = await c.query<{ actor: string }>(
      "SELECT actor FROM public.payout_destination_transitions WHERE destination_id = $1 AND event = 'approve' ORDER BY seq DESC LIMIT 1", [id]);
    assert.equal(appr.rows[0]!.actor, "checker-g25b");
  });
});

test("G25-03: LAST verify actor governs — a re-verify rebinds the separation", { skip: !DATABASE_URL }, async () => {
  await asTenant(async (c) => {
    const id = await createDestination(c, "mk");
    await c.query("SELECT private.apply_destination_transition($1, 'verify', 'v1')", [id]);
    await expectFail(c, "SELECT private.apply_destination_transition($1, 'approve', 'v1')", [id], /maker-checker violation/);
    // v2 becomes the LAST verify actor -> v2 is now blocked, v3 approves
    await c.query("SELECT private.apply_destination_transition($1, 'verify', 'v2')", [id]);
    await expectFail(c, "SELECT private.apply_destination_transition($1, 'approve', 'v2')", [id], /maker-checker violation/);
    const r = await c.query<{ apply_destination_transition: string }>(
      "SELECT private.apply_destination_transition($1, 'approve', 'v3')", [id]);
    assert.equal(r.rows[0]!.apply_destination_transition, "approved");
  });
});

test("G25-04: invariant survives the lifecycle round-trip (revoke → update_details → verify → approve)", { skip: !DATABASE_URL }, async () => {
  await asTenant(async (c) => {
    const id = await createDestination(c, "mkr");
    await c.query("SELECT private.apply_destination_transition($1, 'verify', 'mkr')", [id]);
    await c.query("SELECT private.apply_destination_transition($1, 'approve', 'checker')", [id]);
    await c.query("SELECT private.apply_destination_transition($1, 'revoke', 'checker')", [id]);
    // update_details from revoked returns to pending_verification
    await c.query("SELECT private.apply_destination_transition($1, 'update_details', 'v9', $2)", [id, JSON.stringify({ details: { iban: "IRY" } })]);
    await c.query("SELECT private.apply_destination_transition($1, 'verify', 'mkr')", [id]);
    await expectFail(c, "SELECT private.apply_destination_transition($1, 'approve', 'mkr')", [id], /maker-checker violation/);
    const r = await c.query<{ apply_destination_transition: string }>(
      "SELECT private.apply_destination_transition($1, 'approve', 'v9')", [id]);
    assert.equal(r.rows[0]!.apply_destination_transition, "approved");
  });
});

test("G25-05: history untouched — existing transitions readable, immutable trigger still active", { skip: !DATABASE_URL }, async () => {
  await asTenant(async (c) => {
    const id = await createDestination(c, "mkh");
    await c.query("SELECT private.apply_destination_transition($1, 'verify', 'a')", [id]);
    await c.query("SELECT private.apply_destination_transition($1, 'approve', 'b')", [id]);
    await assert.rejects(
      c.query("UPDATE public.payout_destination_transitions SET actor = 'hacked' WHERE destination_id = $1", [id]),
      /immutable|permission/,
      "audit trail must stay immutable",
    );
  });
});
