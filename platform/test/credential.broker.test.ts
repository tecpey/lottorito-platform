/**
 * Credential Broker integration tests — real PostgreSQL semantics via PGlite.
 *
 * Covers the 2026 research invariants for session_user-keyed per-tenant RLS
 * (practicaldev/herokuapp 2026-12, now-next.nl 2026-10, skycloak 2026-12):
 *   1. per-tenant role provisioning is deterministic, idempotent, fail-closed;
 *   2. the map is tamper-protected (no direct DML grants);
 *   3. policies key on session_user — a forged GUC gains NOTHING;
 *   4. tenant roles cannot read each other (no identity-sharing memberships);
 *   5. SET ROLE cannot cross tenants (only a real login can);
 *   6. write constraints: WITH CHECK rejects cross-tenant row stamping;
 *   7. executor (trusted-backend) path still works under the OR-combined
 *      permissive policies.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { tenantRoleName, resolveTenantRole } from "../src/tenants/credential-broker.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");

const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TENANT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

async function makeDb() {
  const db = new PGlite();
  await db.exec("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await db.exec(MIG("V1__tenant_rls_baseline.sql"));
  await db.exec(MIG("V2__ledger_baseline.sql"));
  await db.exec(MIG("V4__tenant_credential_broker.sql"));
  await db.exec(`
    INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code, account_type) VALUES
      ('${TENANT_A}', 'affiliate_agent', '11111111-1111-4111-8111-111111111101', 'A-CASH', 'USD', 'asset'),
      ('${TENANT_A}', 'affiliate_agent', '11111111-1111-4111-8111-111111111102', 'A-CLEAR', 'USD', 'clearing');
  `);
  return db;
}

/** Provision roles for A/B and emulate per-tenant LOGIN sessions. */
async function provisionBoth(db: PGlite) {
  await db.exec("BEGIN");
  await db.query("SET LOCAL ROLE lottorito_app");
  await db.query("SELECT private_creds.provision_tenant_role($1,$2)", [TENANT_A, "affiliate_agent"]);
  await db.query("SELECT private_creds.provision_tenant_role($1,$2)", [TENANT_B, "affiliate_agent"]);
  await db.exec("COMMIT");
}

const LINES = [
  { line_no: 1, account_id: "11111111-1111-4111-8111-111111111101", currency_code: "USD", direction: "debit", amount_minor: "10000" },
  { line_no: 2, account_id: "11111111-1111-4111-8111-111111111102", currency_code: "USD", direction: "credit", amount_minor: "10000" },
];

/** Emulate a per-tenant login session (PGlite has no password auth; the
 * SET LOCAL ROLE-equivalent SESSION AUTHORIZATION is superuser-only — the
 * same immutability guarantee production logins rely on). */
async function asTenant(db: PGlite, tenantId: string, fn: () => Promise<void>) {
  const role = tenantRoleName(tenantId, "affiliate_agent");
  await db.exec("BEGIN");
  // PGlite runs as superuser; SESSION AUTHORIZATION to a NOLOGIN role works
  await db.query(`SET LOCAL SESSION AUTHORIZATION ${role}`);
  try {
    await fn();
  } finally {
    await db.exec("ROLLBACK");
  }
}

// ---------- 1. provisioning ----------
test("provisioning is deterministic, idempotent and fail-closed on bad product", async () => {
  const db = await makeDb();
  await db.exec("BEGIN");
  await db.query("SET LOCAL ROLE lottorito_app");
  const r1 = await db.query<{ v: string }>("SELECT private_creds.provision_tenant_role($1,$2) AS v", [TENANT_A, "affiliate_agent"]);
  const r2 = await db.query<{ v: string }>("SELECT private_creds.provision_tenant_role($1,$2) AS v", [TENANT_A, "affiliate_agent"]);
  assert.equal(r1.rows[0]!.v, tenantRoleName(TENANT_A, "affiliate_agent"));
  assert.equal(r2.rows[0]!.v, r1.rows[0]!.v);
  await db.exec("COMMIT");
  await assert.rejects(() =>
    db.query("SELECT private_creds.provision_tenant_role($1,$2)", [TENANT_A, "DROP; --"]),
  );
  await db.close();
});

test("TS broker resolves existing bindings and fails closed on unknown ones", async () => {
  const db = await makeDb();
  await provisionBoth(db);
  await db.exec("BEGIN");
  await db.query("SET LOCAL ROLE lottorito_app");
  const cred = await resolveTenantRole(db as never, TENANT_A, "affiliate_agent");
  assert.equal(cred.roleName, tenantRoleName(TENANT_A, "affiliate_agent"));
  await assert.rejects(() => resolveTenantRole(db as never, TENANT_B, "lottery"));
  await db.exec("COMMIT");
  await db.close();
});

// ---------- 2. tamper protection ----------
test("map is tamper-protected: no direct DML on tenant_role_map", async () => {
  const db = await makeDb();
  await provisionBoth(db);
  await db.exec("BEGIN");
  await db.query(`SET LOCAL SESSION AUTHORIZATION ${tenantRoleName(TENANT_A, "affiliate_agent")}`);
  await assert.rejects(() =>
    db.query(`UPDATE private_creds.tenant_role_map SET role_name = 'lot_x' WHERE tenant_id = $1`, [TENANT_A]),
  );
  await db.exec("ROLLBACK");
  await db.close();
});

// ---------- 3. forged GUC gains nothing ----------
test("forged app.tenant_id GUC gains NOTHING for a tenant login (session_user is the identity)", async () => {
  const db = await makeDb();
  await provisionBoth(db);
  await asTenant(db, TENANT_A, async () => {
    // attacker forges tenant B's GUC inside their own A-authenticated session
    await db.query("SELECT set_config($1,$2,true)", ["app.tenant_id", TENANT_B]);
    const vis = await db.query<{ c: number }>("SELECT count(*)::int AS c FROM public.ledger_accounts");
    assert.equal(vis.rows[0]!.c, 2); // still only tenant A's rows — forged label ignored
  });
  await db.close();
});

// ---------- 4. cross-tenant invisibility ----------
test("tenant roles cannot read each other (identity isolation)", async () => {
  const db = await makeDb();
  await provisionBoth(db);
  await asTenant(db, TENANT_A, async () => {
    const vis = await db.query<{ c: number }>("SELECT count(*)::int AS c FROM public.ledger_accounts");
    assert.equal(vis.rows[0]!.c, 2);
  });
  await asTenant(db, TENANT_B, async () => {
    const vis = await db.query<{ c: number }>("SELECT count(*)::int AS c FROM public.ledger_accounts");
    assert.equal(vis.rows[0]!.c, 0);
  });
  await db.close();
});

// ---------- 5. SET ROLE cannot cross tenants ----------
test("SET ROLE to another tenant's role is refused (no identity-sharing membership)", async () => {
  const db = await makeDb();
  await provisionBoth(db);
  const roleA = tenantRoleName(TENANT_A, "affiliate_agent");
  const roleB = tenantRoleName(TENANT_B, "affiliate_agent");
  await asTenant(db, TENANT_A, async () => {
    await assert.rejects(() => db.query(`SET LOCAL ROLE ${roleB}`), /permission|member|not a member/i);
  });
  // sanity: superuser CAN (that is the harness, not the app)
  await db.close();
});

// ---------- 6. write constraints ----------
test("WITH CHECK rejects stamping a row with another tenant's ids", async () => {
  const db = await makeDb();
  await provisionBoth(db);
  await asTenant(db, TENANT_A, async () => {
    await assert.rejects(() =>
      db.query(
        `INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code, account_type)
         VALUES ($1,$2,$3,'X','USD','asset')`,
        [TENANT_B, "affiliate_agent", "99999999-9999-4999-8999-999999999999"],
      ),
    );
  });
  await db.close();
});

// ---------- 7. trusted executor path still works ----------
test("trusted executor path (ledger_executor + GUC) still functions alongside tenant-login policies", async () => {
  const db = await makeDb();
  await provisionBoth(db);
  // post a journal for tenant A through the executor path
  await db.exec("BEGIN");
  await db.query("SELECT set_config($1,$2,true), set_config($3,$4,true)",
    ["app.tenant_id", TENANT_A, "app.product_id", "affiliate_agent"]);
  await db.query("SET LOCAL ROLE ledger_executor");
  const r = await db.query<{ journal_id: string }>("SELECT * FROM post_journal($1,$2,$3,$4::jsonb)",
    ["cb1", crypto.randomUUID(), crypto.randomUUID(), JSON.stringify(LINES)]);
  assert.ok(r.rows[0]!.journal_id);
  await db.exec("COMMIT");
  // tenant A login now sees the journal evidence
  await asTenant(db, TENANT_A, async () => {
    const vis = await db.query<{ c: number }>("SELECT count(*)::int AS c FROM public.ledger_journals");
    assert.equal(vis.rows[0]!.c, 1);
  });
  await db.close();
});
