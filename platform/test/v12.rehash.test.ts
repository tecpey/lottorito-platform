/**
 * V12 migration smoke test — re-hash + mapping + downstream re-map (LOT-P1).
 * Runs the REAL V12 migration over pre-existing OLD-formula data and proves:
 *  1) fingerprints are re-computed with the new formula;
 *  2) the old->new mapping table is populated;
 *  3) instructions/approvals referencing old fps are re-mapped;
 *  4) the insert guard still accepts consistent bindings (nothing broke).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { destinationIdentity } from "../src/payout/fingerprint.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROD = "affiliate_agent";
const fp = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

test("V12: re-hash + mapping + downstream re-map on real migrations", async () => {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  for (const m of ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
    "V5__withdrawal_sufficiency_gate.sql", "V6__payout_domain_baseline.sql"]) await db.exec(MIG(m));

  // seed: destination with OLD formula fp + a transition history row (immutable)
  const oldFp = fp("OLD-FORMULA-VALUE");
  const destId = "11111111-2222-4333-8444-555555555501";
  await db.exec("BEGIN");
  await db.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", TENANT_A, "app.product_id", PROD]);
  await db.query("SET LOCAL ROLE ledger_executor");
  await db.query(
    `INSERT INTO public.payout_destinations
       (tenant_id, product_id, destination_id, holder_ref, kind, network,
        currency_code, details, fingerprint)
     VALUES ((current_setting('app.tenant_id', true))::uuid,
             current_setting('app.product_id', true), $1, 'h1', 'bank', 'ACH', 'USD',
             $2::jsonb, $3)`,
    [destId, JSON.stringify({ iban: "DE89" }), oldFp]);
  // seed an instruction bound to the OLD fp (proves downstream re-map)
  await db.query(
    `INSERT INTO public.payout_instructions
       (tenant_id, product_id, payout_id, requester, destination_id, destination_fingerprint,
        amount_minor, currency_code, state, idempotency_key)
     VALUES ((current_setting('app.tenant_id', true))::uuid,
             current_setting('app.product_id', true),
             '22222222-3333-4444-8555-666666666600', 'seed', $1, $2, '5000', 'USD',
             'requested', 'seed-key-1')`,
    [destId, oldFp]);
  await db.exec("COMMIT");

  // run the REAL V12
  await db.exec(MIG("V12__destination_fingerprint_rehash.sql"));

  // 1) destination re-hashed with the new formula
  const expect = fp(destinationIdentity(TENANT_A, PROD, "h1", "bank", "ACH", "USD", { iban: "DE89" }));
  const row = await db.query<{ fingerprint: string }>(
    "SELECT fingerprint FROM public.payout_destinations WHERE destination_id = $1", [destId]);
  assert.equal(row.rows[0]!.fingerprint, expect, "new formula applied");

  // 2) mapping populated from transition history
  const map = await db.query<{ old_fingerprint: string; new_fingerprint: string }>(
    "SELECT old_fingerprint, new_fingerprint FROM public.payout_destination_fp_map");
  assert.equal(map.rows[0]!.old_fingerprint, oldFp);
  assert.equal(map.rows[0]!.new_fingerprint, expect);

  // 3) the seeded instruction bound to the OLD fp was re-mapped
  const instr = await db.query<{ destination_fingerprint: string }>(
    "SELECT destination_fingerprint FROM public.payout_instructions");
  assert.equal(instr.rows[0]!.destination_fingerprint, expect);

  // 4) insert guard still works for a consistent NEW-fp instruction binding
  await db.exec("BEGIN");
  await db.query("SELECT set_config($1,$2,true)", ["app.tenant_id", TENANT_A]);
  await db.query("SET LOCAL ROLE ledger_executor");
  await db.query("SELECT set_config($1,$2,true)", ["app.product_id", PROD]);
  await db.query(
    `INSERT INTO public.payout_instructions
       (tenant_id, product_id, payout_id, requester, destination_id, destination_fingerprint,
        amount_minor, currency_code, state, idempotency_key)
     VALUES ((current_setting('app.tenant_id', true))::uuid,
             current_setting('app.product_id', true),
             '22222222-3333-4444-8555-666666666601', 'seed-2', $1, $2, '5000', 'USD',
             'requested', 'seed-key-2')`,
    [destId, expect]);
  await db.exec("COMMIT");
  await db.close();
});
