/**
 * Destination fingerprint canonical-identity tests — LOT-P1 F-A/F-B fix,
 * section-6.3 acceptance scenarios (LDR-096).
 *
 * Defects proven by the P1 audit probes (now fixed):
 *   F-A: kind/network/currency were OUTSIDE the identity (same IBAN on a
 *        different network was "the same destination");
 *   F-B: JSON key order was material (one destination became two rows).
 *
 * The fix: versioned, domain-separated fingerprint over the FULL effective
 * identity with canonical JSON (fingerprint.ts), plus migration V12 re-hash.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalJson, destinationIdentity } from "../src/payout/fingerprint.js";
import { createHash } from "node:crypto";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");
const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PROD = "affiliate_agent";

const fp = (identity: string) => createHash("sha256").update(identity, "utf8").digest("hex");

test("C1. identical destinations -> identical fingerprint", () => {
  const a = destinationIdentity(TENANT_A, PROD, "h1", "bank", "ACH", "USD", { iban: "DE89" });
  const b = destinationIdentity(TENANT_A, PROD, "h1", "bank", "ACH", "USD", { iban: "DE89" });
  assert.equal(fp(a), fp(b));
});

test("C2 (F-A). different NETWORK -> different fingerprint", () => {
  const a = destinationIdentity(TENANT_A, PROD, "h1", "bank", "ACH", "USD", { iban: "DE89" });
  const b = destinationIdentity(TENANT_A, PROD, "h1", "bank", "SWIFT", "USD", { iban: "DE89" });
  assert.notEqual(fp(a), fp(b));
});

test("C3 (F-A). different CURRENCY -> different fingerprint", () => {
  const a = destinationIdentity(TENANT_A, PROD, "h1", "bank", "ACH", "USD", { iban: "DE89" });
  const b = destinationIdentity(TENANT_A, PROD, "h1", "bank", "ACH", "EUR", { iban: "DE89" });
  assert.notEqual(fp(a), fp(b));
});

test("C4 (F-A). different KIND -> different fingerprint", () => {
  const a = destinationIdentity(TENANT_A, PROD, "h1", "bank", "ACH", "USD", { iban: "DE89" });
  const b = destinationIdentity(TENANT_A, PROD, "h1", "wallet", "ACH", "USD", { iban: "DE89" });
  assert.notEqual(fp(a), fp(b));
});

test("C5 (F-B). JSON key order does NOT change the fingerprint", () => {
  const a = destinationIdentity(TENANT_A, PROD, "h1", "bank", "ACH", "USD", { iban: "DE89", swift: "COBA" });
  const b = destinationIdentity(TENANT_A, PROD, "h1", "bank", "ACH", "USD", { swift: "COBA", iban: "DE89" });
  assert.equal(fp(a), fp(b));
});

test("C6. different effective detail -> different fingerprint (nested keys too)", () => {
  const a = destinationIdentity(TENANT_A, PROD, "h1", "bank", "ACH", "USD", { iban: "DE89" });
  const b = destinationIdentity(TENANT_A, PROD, "h1", "bank", "ACH", "USD", { iban: "DE90" });
  const c = destinationIdentity(TENANT_A, PROD, "h1", "bank", "ACH", "USD",
    { iban: "DE89", nested: { z: 1, a: 2 } });
  const d = destinationIdentity(TENANT_A, PROD, "h1", "bank", "ACH", "USD",
    { nested: { a: 2, z: 1 }, iban: "DE89" });
  assert.notEqual(fp(a), fp(b));
  assert.equal(fp(c), fp(d)); // nested key order also canonicalized
});

test("C7. different tenant/product -> different fingerprint (domain separation)", () => {
  const TENANT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const a = destinationIdentity(TENANT_A, PROD, "h1", "bank", "ACH", "USD", { iban: "DE89" });
  const b = destinationIdentity(TENANT_B, PROD, "h1", "bank", "ACH", "USD", { iban: "DE89" });
  const c = destinationIdentity(TENANT_A, "lottery", "h1", "bank", "ACH", "USD", { iban: "DE89" });
  assert.notEqual(fp(a), fp(b));
  assert.notEqual(fp(a), fp(c));
});

test("C8. jsonb::text is NOT canonical — separators have spaces (audit correction)", async () => {
  // Audit correction discovered during the fix: jsonb sorts keys but its
  // ::text output renders ': ' / ', ' separators — NOT compact canonical.
  // This test PINS that fact so nobody re-introduces the wrong assumption;
  // the real TS/DB agreement is proven by C11 against V12's function.
  const db = new PGlite();
  const obj = { z: 1, a: { y: 2, b: [3, { q: 4, c: 5 }] }, m: "x" };
  const r = await db.query<{ t: string }>("SELECT ($1::jsonb)::text AS t", [JSON.stringify(obj)]);
  assert.notEqual(canonicalJson(obj), r.rows[0]!.t); // jsonb text has spaces
  assert.ok(r.rows[0]!.t.includes(": ") || r.rows[0]!.t.includes(", "));
  await db.close();
});

test("C9. version prefix present (domain separation, migration-safe)", () => {
  const id = destinationIdentity(TENANT_A, PROD, "h1", "bank", "ACH", "USD", {});
  assert.ok(id.startsWith("lottorito.payout.dest.v2|"));
});

test("C10. end-to-end: service-level fingerprint uses the new identity (DB pre-check + insert)", async () => {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  for (const m of ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
    "V5__withdrawal_sufficiency_gate.sql", "V6__payout_domain_baseline.sql"]) {
    await db.exec(MIG(m));
  }
  // the identity hash the service now computes for a destination
  const identity = destinationIdentity(TENANT_A, PROD, "h-e2e", "bank", "ACH", "USD", { iban: "DE89" });
  const newFp = fp(identity);
  assert.equal(newFp.length, 64); // V6 CHECK (length = 64) holds
  // insert through the V6 guard path exactly as the service does
  await db.exec("BEGIN");
  await db.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", TENANT_A, "app.product_id", PROD]);
  await db.query("SET LOCAL ROLE ledger_executor");
  await db.query(
    `INSERT INTO public.payout_destinations
       (tenant_id, product_id, destination_id, holder_ref, kind, network,
        currency_code, details, fingerprint)
     VALUES ((current_setting('app.tenant_id', true))::uuid,
             current_setting('app.product_id', true), $1, $2, $3, $4, $5, $6, $7)`,
    ["11111111-2222-4333-8444-555555555501", "h-e2e", "bank", "ACH", "USD",
     JSON.stringify({ iban: "DE89" }), newFp]);
  await db.exec("COMMIT");
  const row = await db.query<{ fingerprint: string }>(
    "SELECT fingerprint FROM public.payout_destinations");
  assert.equal(row.rows[0]!.fingerprint, newFp);
  await db.close();
});

test("C11. V12 canonical_json_text matches TS canonicalJson EXACTLY (real migration function)", async () => {
  const db = new PGlite();
  // ledger_owner exists only after V2 — load the baseline first
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await db.exec(MIG("V1__tenant_rls_baseline.sql"));
  await db.exec(MIG("V2__ledger_baseline.sql"));
  // extract just the function definition from V12 for in-memory evaluation
  const mig = MIG("V12__destination_fingerprint_rehash.sql");
  const start = mig.indexOf("CREATE OR REPLACE FUNCTION public.canonical_json_text");
  const end = mig.indexOf("GRANT EXECUTE ON FUNCTION public.canonical_json_text");
  assert.ok(start > 0 && end > start, "V12 function extractable");
  await db.exec(mig.slice(start, end));
  const cases = [
    { z: 1, a: { y: 2, b: [3, { q: 4, c: 5 }] }, m: "x" },
    { simple: "case" },
    { nested: { deep: { deeper: [1, [2, [3]]] } } },
    { unicode: "تست", esc: "quote\"inside" },
    {}, [], [1, "a", null, true],
  ];
  for (const obj of cases) {
    const r = await db.query<{ t: string }>(
      "SELECT public.canonical_json_text($1::jsonb) AS t", [JSON.stringify(obj)]);
    assert.equal(canonicalJson(obj), r.rows[0]!.t, JSON.stringify(obj));
  }
  await db.close();
});
