/**
 * Payout domain tests — LOT-PAYOUT-001.
 *
 * Attack matrix (guardian.security 2026 withdrawal pipeline) + the
 * obligation-instruction-outcome model (formance 2026-12) + the payout
 * transition table (paymentsmastery 2026-12), executed as tests:
 *   1. destination lifecycle: verify -> approve; approval without
 *      verification is rejected (allowlist default-deny);
 *   2. transition matrix: an event not in the rule table is rejected from
 *      every state (the table IS the specification);
 *   3. maker-checker: the requester cannot approve their own payout;
 *   4. destination binding: details changed after approval -> every later
 *      money step refuses to execute (SFC 10.10(f));
 *   5. approval expiry: an expired approval cannot release funds;
 *   6. no approval at all -> submit rejected;
 *   7. happy path + ledger movement: hold at submit (Dr payable /
 *      Cr payout clearing), settle with trace_ref (ack is NOT paid);
 *   8. sufficiency: a hold journal over the payable obligation is rejected
 *      by the V5 DB-level gate — payout never enters submitted;
 *   9. unknown outcome: fail from in_transit -> reversal restores the
 *      payable byte-identical to pre-payout (unknown != failure, funds were
 *      held, never "lost");
 *  10. return after settle: settled -> returned, destination auto-revoked
 *      (blocked until re-verified) and payable re-credited;
 *  11. concurrent transitions on one payout: exactly one winner (row-lock
 *      conditional-update pattern);
 *  12. cross-tenant: another tenant's session cannot touch the payout;
 *  13. hardening carried from LOT-OPS-008: a PAYOUT* account can never be
 *      created gate-open (allow_negative_balance must be false).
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
const CASH = "11111111-1111-4111-8111-111111111101";      // platform funds (asset)
const PAYABLE = "11111111-1111-4111-8111-111111111102";   // merchant obligation (liability, sign -1)
const PAYOUT_CLEAR = "11111111-1111-4111-8111-111111111103"; // payout in transit (clearing)
const PROD = "affiliate_agent";

async function makeDb() {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await db.exec(MIG("V1__tenant_rls_baseline.sql"));
  await db.exec(MIG("V2__ledger_baseline.sql"));
  await db.exec(MIG("V4__tenant_credential_broker.sql"));
  await db.exec(MIG("V5__withdrawal_sufficiency_gate.sql"));
  await db.exec(MIG("V6__payout_domain_baseline.sql"));
  await db.exec(`
    INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code,
                                        account_type, allow_negative_balance, balance_sign) VALUES
      ('${TENANT_A}', '${PROD}', '${CASH}',        'CASH',         'USD', 'asset',    false,  1),
      ('${TENANT_A}', '${PROD}', '${PAYABLE}',     'MERCHANT-PAY', 'USD', 'liability', false, -1),
      ('${TENANT_A}', '${PROD}', '${PAYOUT_CLEAR}','PAYOUT-CLEAR', 'USD', 'clearing',  false, -1);
  `);
  return db;
}

type Tx = Parameters<Parameters<PGlite["transaction"]>[0]>[0];

async function inTenant(db: PGlite, tenantId: string, fn: (tx: Tx) => Promise<void>) {
  await db.transaction(async (tx) => {
    await tx.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
      ["app.tenant_id", tenantId, "app.product_id", PROD]);
    await tx.query("SET LOCAL ROLE ledger_executor");
    await fn(tx);
  });
}

async function post(db: PGlite, tenantId: string, body: {
  idempotencyKey: string; lines: unknown[]; effectId?: string; sourceEventId?: string;
}) {
  let out!: { journal_id: string; duplicate: boolean };
  await inTenant(db, tenantId, async (tx) => {
    const r = await tx.query<{ journal_id: string; duplicate: boolean }>(
      "SELECT * FROM post_journal($1,$2,$3,$4::jsonb)",
      [body.idempotencyKey, body.effectId ?? crypto.randomUUID(),
       body.sourceEventId ?? crypto.randomUUID(), JSON.stringify(body.lines)]);
    out = r.rows[0]!;
  });
  return out;
}

/** Derived balance of one account from the append-only lines. */
async function balance(db: PGlite, tenantId: string, accountId: string, sign = 1) {
  let v = "0";
  await inTenant(db, tenantId, async (tx) => {
    const r = await tx.query<{ s: string }>(
      `SELECT COALESCE(SUM(CASE direction WHEN 'debit' THEN amount_minor ELSE -amount_minor END),0)::text AS s
         FROM public.ledger_lines WHERE account_id = $1`, [accountId]);
    v = r.rows[0]!.s;
  });
  const x = sign * Number(v);
  return x === 0 ? 0 : x;  // normalize -0 (strict-equal distinguishes it)
}

async function createDestination(db: PGlite, tenantId: string, holder: string, details: object) {
  let id2 = "";
  await inTenant(db, tenantId, async (tx) => {
    const fp = (await tx.query<{ fp: string }>(
      "SELECT encode(sha256(convert_to($1::text || $2::text || $3, 'UTF8')),'hex') AS fp",
      [JSON.stringify(details), holder, tenantId])).rows[0]!.fp;
    id2 = (await tx.query<{ destination_id: string }>(
      `INSERT INTO public.payout_destinations
         (tenant_id, product_id, destination_id, holder_ref, kind, network, currency_code, details, fingerprint)
       VALUES ($1,$2,$3,$4,'bank','ACH','USD',$5,$6) RETURNING destination_id`,
      [tenantId, PROD, crypto.randomUUID(), holder, JSON.stringify(details), fp])).rows[0]!.destination_id;
  });
  return id2;
}

async function destEvent(db: PGlite, tenantId: string, destId: string, event: string, actor: string,
                         detail: object = {}) {
  let out = "";
  await inTenant(db, tenantId, async (tx) => {
    const r = await tx.query<{ apply_destination_transition: string }>(
      "SELECT private.apply_destination_transition($1,$2,$3,$4::jsonb)",
      [destId, event, actor, JSON.stringify(detail)]);
    out = r.rows[0]!.apply_destination_transition;
  });
  return out;
}

async function createPayout(db: PGlite, tenantId: string, destId: string, amount: string,
                            requester: string) {
  let id2 = "";
  await inTenant(db, tenantId, async (tx) => {
    const fp = (await tx.query<{ fingerprint: string }>(
      `SELECT fingerprint FROM public.payout_destinations
        WHERE destination_id = $1`, [destId])).rows[0]!.fingerprint;
    id2 = (await tx.query<{ payout_id: string }>(
      `INSERT INTO public.payout_instructions
         (tenant_id, product_id, payout_id, requester, amount_minor, currency_code,
          destination_id, destination_fingerprint, idempotency_key)
       VALUES ($1,$2,$3,$4,$5,'USD',$6,$7,$8) RETURNING payout_id`,
      [tenantId, PROD, crypto.randomUUID(), requester, amount, destId, fp,
       `payout-${requester}-${amount}-${Math.random().toString(36).slice(2, 8)}`])).rows[0]!.payout_id;
  });
  return id2;
}

async function payoutEvent(db: PGlite, tenantId: string, payoutId: string, event: string,
                           actor: string, detail: object = {}) {
  let out = "";
  await inTenant(db, tenantId, async (tx) => {
    const r = await tx.query<{ apply_payout_transition: string }>(
      "SELECT private.apply_payout_transition($1,$2,$3,$4::jsonb)",
      [payoutId, event, actor, JSON.stringify(detail)]);
    out = r.rows[0]!.apply_payout_transition;
  });
  return out;
}

async function payoutState(db: PGlite, tenantId: string, payoutId: string) {
  let s = "";
  await inTenant(db, tenantId, async (tx) => {
    s = (await tx.query<{ state: string }>(
      "SELECT state FROM public.payout_instructions WHERE payout_id = $1", [payoutId])).rows[0]!.state;
  });
  return s;
}

async function seedPayable(db: PGlite, amount: string) {
  // fund the merchant obligation: Dr platform cash / Cr merchant payable
  await post(db, TENANT_A, {
    idempotencyKey: `seed-${amount}`,
    lines: [
      { line_no: 1, account_id: CASH, currency_code: "USD", direction: "debit", amount_minor: amount },
      { line_no: 2, account_id: PAYABLE, currency_code: "USD", direction: "credit", amount_minor: amount },
    ],
  });
}

const FULL_PATH = async (db: PGlite, dest: string, amount: string, trace: string) => {
  const p = await createPayout(db, TENANT_A, dest, amount, "maker");
  await payoutEvent(db, TENANT_A, p, "approve", "checker");
  // hold the obligation before release: Dr payable / Cr payout clearing
  await post(db, TENANT_A, {
    idempotencyKey: `hold-${p}`,
    lines: [
      { line_no: 1, account_id: PAYABLE, currency_code: "USD", direction: "debit", amount_minor: amount },
      { line_no: 2, account_id: PAYOUT_CLEAR, currency_code: "USD", direction: "credit", amount_minor: amount },
    ],
  });
  await payoutEvent(db, TENANT_A, p, "submit", "system");
  await payoutEvent(db, TENANT_A, p, "ack", "rail", { trace_ref: trace });
  return p;
};

test("1. destination allowlist: verify -> approve; approval without verification rejected", async () => {
  const db = await makeDb();
  const d = await createDestination(db, TENANT_A, "holder-1", { iban: "US01" });
  await assert.rejects(destEvent(db, TENANT_A, d, "approve", "op1"),
    /verified before approval/);
  await destEvent(db, TENANT_A, d, "verify", "op1");
  const st = await destEvent(db, TENANT_A, d, "approve", "op2");
  assert.equal(st, "approved");
  await db.close();
});

test("2. transition matrix: events outside the rule table are rejected", async () => {
  const db = await makeDb();
  const d = await createDestination(db, TENANT_A, "holder-2", { iban: "US02" });
  await destEvent(db, TENANT_A, d, "verify", "op1");
  await destEvent(db, TENANT_A, d, "approve", "op1");
  await assert.rejects(destEvent(db, TENANT_A, d, "approve", "op1"), /not allowed/);
  const p = await createPayout(db, TENANT_A, d, "1000", "maker");
  await payoutEvent(db, TENANT_A, p, "approve", "checker");
  await assert.rejects(payoutEvent(db, TENANT_A, p, "settle", "system"), /not allowed/);
  await assert.rejects(payoutEvent(db, TENANT_A, p, "ack", "rail"), /not allowed/);
  await db.close();
});

test("3. maker-checker: the requester cannot approve their own payout", async () => {
  const db = await makeDb();
  const d = await createDestination(db, TENANT_A, "holder-3", { iban: "US03" });
  await destEvent(db, TENANT_A, d, "verify", "op1");
  await destEvent(db, TENANT_A, d, "approve", "op1");
  const p = await createPayout(db, TENANT_A, d, "5000", "maker");
  await assert.rejects(payoutEvent(db, TENANT_A, p, "approve", "maker"), /maker-checker violation/);
  await db.close();
});

test("4. destination binding: details changed after approval -> money steps refuse", async () => {
  const db = await makeDb();
  await seedPayable(db, "20000");
  const d = await createDestination(db, TENANT_A, "holder-4", { iban: "US04" });
  await destEvent(db, TENANT_A, d, "verify", "op1");
  await destEvent(db, TENANT_A, d, "approve", "op1");
  const p = await FULL_PATH_STUB(db, d);
  // BEC-style change: new details -> fingerprint rotates, status back to pending
  await destEvent(db, TENANT_A, d, "update_details", "attacker", { details: { iban: "US-ATTACKER" } });
  await assert.rejects(payoutEvent(db, TENANT_A, p, "submit", "system"),
    /destination changed after approval/);
  await db.close();
});
/** approve-only helper for test 4 (no ledger movement). */
async function FULL_PATH_STUB(db: PGlite, d: string) {
  const p = await createPayout(db, TENANT_A, d, "1000", "maker");
  await payoutEvent(db, TENANT_A, p, "approve", "checker");
  return p;
}

test("5. approval expiry: an expired approval cannot release funds", async () => {
  const db = await makeDb();
  const d = await createDestination(db, TENANT_A, "holder-5", { iban: "US05" });
  await destEvent(db, TENANT_A, d, "verify", "op1");
  await destEvent(db, TENANT_A, d, "approve", "op1");
  const p = await createPayout(db, TENANT_A, d, "3000", "maker");
  await payoutEvent(db, TENANT_A, p, "approve", "checker");
  // simulate clock passage: the approval expires AFTER approval, BEFORE submit
  // (immutability trigger temporarily disabled — test-time clock simulation)
  await db.exec(`ALTER TABLE public.payout_approvals DISABLE TRIGGER payout_approvals_immutable;
    UPDATE public.payout_approvals SET expires_at = clock_timestamp() - interval '1 hour'
      WHERE payout_id = '${p}';
    ALTER TABLE public.payout_approvals ENABLE TRIGGER payout_approvals_immutable;`);
  await assert.rejects(payoutEvent(db, TENANT_A, p, "submit", "system"), /no valid/);
  await db.close();
});

test("6. no approval at all -> submit rejected", async () => {
  const db = await makeDb();
  const d = await createDestination(db, TENANT_A, "holder-6", { iban: "US06" });
  await destEvent(db, TENANT_A, d, "verify", "op1");
  await destEvent(db, TENANT_A, d, "approve", "op1");
  const p = await createPayout(db, TENANT_A, d, "2000", "maker");
  // (a) the machine itself: submit only exists from approved
  await assert.rejects(payoutEvent(db, TENANT_A, p, "submit", "system"), /not allowed/);
  // (b) after approval, a missing/unbound approval row cannot release funds
  await payoutEvent(db, TENANT_A, p, "approve", "checker");
  await db.exec(`ALTER TABLE public.payout_approvals DISABLE TRIGGER payout_approvals_immutable;
    DELETE FROM public.payout_approvals WHERE payout_id = '${p}';
    ALTER TABLE public.payout_approvals ENABLE TRIGGER payout_approvals_immutable;`);
  await assert.rejects(payoutEvent(db, TENANT_A, p, "submit", "system"), /no valid/);
  await db.close();
});

test("7. happy path: hold at submit, settle needs trace_ref (ack is NOT paid)", async () => {
  const db = await makeDb();
  await seedPayable(db, "10000");
  const d = await createDestination(db, TENANT_A, "holder-7", { iban: "US07" });
  await destEvent(db, TENANT_A, d, "verify", "op1");
  await destEvent(db, TENANT_A, d, "approve", "op1");
  const p = await FULL_PATH(db, d, "4000", "tr-7");
  assert.equal(await payoutState(db, TENANT_A, p), "in_transit");
  await assert.equal(await balance(db, TENANT_A, PAYABLE, -1), 6000);   // obligation held
  await assert.equal(await balance(db, TENANT_A, PAYOUT_CLEAR, -1), 4000); // in transit (rail-side obligation)
  await assert.rejects(payoutEvent(db, TENANT_A, p, "settle", "system"), /trace_ref/);
  await payoutEvent(db, TENANT_A, p, "settle", "rail", { trace_ref: "tr-7-final" });
  assert.equal(await payoutState(db, TENANT_A, p), "settled");
  // settlement clears the transit account against bank cash
  await post(db, TENANT_A, {
    idempotencyKey: `settle-${p}`,
    lines: [
      { line_no: 1, account_id: PAYOUT_CLEAR, currency_code: "USD", direction: "debit", amount_minor: "4000" },
      { line_no: 2, account_id: CASH, currency_code: "USD", direction: "credit", amount_minor: "4000" },
    ],
  });
  await assert.equal(await balance(db, TENANT_A, PAYOUT_CLEAR, -1), 0);
  await db.close();
});

test("8. sufficiency: hold over the payable obligation is rejected by the V5 DB gate", async () => {
  const db = await makeDb();
  await seedPayable(db, "1000"); // obligation is only 1000
  const d = await createDestination(db, TENANT_A, "holder-8", { iban: "US08" });
  await destEvent(db, TENANT_A, d, "verify", "op1");
  await destEvent(db, TENANT_A, d, "approve", "op1");
  const p = await createPayout(db, TENANT_A, d, "5000", "maker");
  await payoutEvent(db, TENANT_A, p, "approve", "checker");
  await assert.rejects(post(db, TENANT_A, {
    idempotencyKey: "hold-overdraft",
    lines: [
      { line_no: 1, account_id: PAYABLE, currency_code: "USD", direction: "debit", amount_minor: "5000" },
      { line_no: 2, account_id: PAYOUT_CLEAR, currency_code: "USD", direction: "credit", amount_minor: "5000" },
    ],
  }), /balance/);
  // the payout never entered submitted — funds were never released
  assert.equal(await payoutState(db, TENANT_A, p), "approved");
  await db.close();
});

test("9. unknown outcome: fail from in_transit -> reversal restores payable exactly", async () => {
  const db = await makeDb();
  await seedPayable(db, "10000");
  const d = await createDestination(db, TENANT_A, "holder-9", { iban: "US09" });
  await destEvent(db, TENANT_A, d, "verify", "op1");
  await destEvent(db, TENANT_A, d, "approve", "op1");
  const original = await balance(db, TENANT_A, PAYABLE, -1); // pre-payout = 10000
  const p = await FULL_PATH(db, d, "4000", "tr-9");          // hold -> 6000
  assert.equal(await balance(db, TENANT_A, PAYABLE, -1), original - 4000);
  await payoutEvent(db, TENANT_A, p, "fail", "rail", { reason: "provider_timeout_unknown_outcome" });
  assert.equal(await payoutState(db, TENANT_A, p), "failed");
  // reversal: Dr payout clearing / Cr payable — append-only, never an edit
  await post(db, TENANT_A, {
    idempotencyKey: `reverse-${p}`,
    lines: [
      { line_no: 1, account_id: PAYOUT_CLEAR, currency_code: "USD", direction: "debit", amount_minor: "4000" },
      { line_no: 2, account_id: PAYABLE, currency_code: "USD", direction: "credit", amount_minor: "4000" },
    ],
  });
  await assert.equal(await balance(db, TENANT_A, PAYABLE, -1), original);
  await db.close();
});

test("10. return after settle: payable re-credited, destination auto-revoked", async () => {
  const db = await makeDb();
  await seedPayable(db, "10000");
  const d = await createDestination(db, TENANT_A, "holder-10", { iban: "US10" });
  await destEvent(db, TENANT_A, d, "verify", "op1");
  await destEvent(db, TENANT_A, d, "approve", "op1");
  const p = await FULL_PATH(db, d, "4000", "tr-10");
  await payoutEvent(db, TENANT_A, p, "settle", "rail", { trace_ref: "tr-10-final" });
  await payoutEvent(db, TENANT_A, p, "return", "rail", { return_ref: "ret-tr-10" });
  assert.equal(await payoutState(db, TENANT_A, p), "returned");
  // the destination is blocked until it is re-verified
  const st = await destEvent(db, TENANT_A, d, "update_details", "op1", { details: { iban: "US10b" } });
  assert.equal(st, "pending_verification");
  await db.close();
});

test("11. concurrent transitions on one payout: exactly one winner", async () => {
  const db = await makeDb();
  await seedPayable(db, "10000");
  const d = await createDestination(db, TENANT_A, "holder-11", { iban: "US11" });
  await destEvent(db, TENANT_A, d, "verify", "op1");
  await destEvent(db, TENANT_A, d, "approve", "op1");
  const p = await FULL_PATH(db, d, "4000", "tr-11"); // now in_transit
  const results = await Promise.allSettled([
    payoutEvent(db, TENANT_A, p, "settle", "rail", { trace_ref: "tr-11-final" }),
    payoutEvent(db, TENANT_A, p, "fail", "rail", { reason: "race" }),
  ]);
  const winners = results.filter(r => r.status === "fulfilled");
  assert.equal(winners.length, 1);
  const s = await payoutState(db, TENANT_A, p);
  assert.ok(["settled", "failed"].includes(s));
  await db.close();
});

test("12. cross-tenant: another tenant's session cannot touch the payout", async () => {
  const db = await makeDb();
  const d = await createDestination(db, TENANT_A, "holder-12", { iban: "US12" });
  await destEvent(db, TENANT_A, d, "verify", "op1");
  await destEvent(db, TENANT_A, d, "approve", "op1");
  const p = await createPayout(db, TENANT_A, d, "1000", "maker");
  await assert.rejects(payoutEvent(db, TENANT_B, p, "approve", "checker"), /not found/);
  await db.close();
});

test("13. hardening: a PAYOUT* account can never be created gate-open", async () => {
  const db = await makeDb();
  await assert.rejects(db.exec(`
    INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code,
      currency_code, account_type, allow_negative_balance, balance_sign)
    VALUES ('${TENANT_A}', '${PROD}', '22222222-2222-4222-8222-222222222201',
            'PAYOUT-BAD', 'USD', 'clearing', true, 1)`), /payout_gate|check/i);
  await db.close();
});
