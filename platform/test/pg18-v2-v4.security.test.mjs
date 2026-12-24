/**
 * PostgreSQL 18.7 security proof for the exact available ordered migration inventory through V19.
 * Applies every V*.sql migration present in platform/db/migrations; V17/V18 are included automatically when their stacked PRs are integrated.
 *
 * This suite intentionally uses real TCP-authenticated tenant LOGIN roles.
 * It is not a PGlite/session-authorization simulation.
 *
 * Security expectations:
 *  - Tenant A cannot use forged GUC values to post into Tenant B.
 *  - Tenant-facing roles cannot mutate ledger account definitions directly.
 *  - Tenant-facing roles cannot construct ledger records outside post_journal.
 *  - The legitimate Tenant A post_journal path remains functional.
 *
 * A failing assertion is a reproduced authorization/integrity defect.
 * Test execution is bounded by the workflow's per-test and process timeouts.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { Client } from "pg";
import { createHash, randomUUID } from "node:crypto";

const ADMIN_URL = process.env.ADMIN_DATABASE_URL;
const TENANT_A_URL = process.env.TENANT_A_DATABASE_URL;
const TENANT_B_URL = process.env.TENANT_B_DATABASE_URL;
assert.ok(ADMIN_URL && TENANT_A_URL && TENANT_B_URL, "all database URLs must be configured");

const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TENANT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TENANT_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const PRODUCT = "affiliate_agent";
const ACCOUNT_A_DEBIT = "11111111-1111-4111-8111-111111111101";
const ACCOUNT_A_CREDIT = "11111111-1111-4111-8111-111111111102";
const ACCOUNT_A_UNUSED = "11111111-1111-4111-8111-111111111103";
const ACCOUNT_B_DEBIT = "22222222-2222-4222-8222-222222222201";
const ACCOUNT_B_CREDIT = "22222222-2222-4222-8222-222222222202";
const ROLE_A = "lot_aaaaaaaaaaaa4aaa8aaaaaaaaaaaaaaa_affiliate_agent";
const ROLE_B = "lot_bbbbbbbbbbbb4bbb8bbbbbbbbbbbbbbb_affiliate_agent";
const ROLE_C = "lot_cccccccccccc4ccc8ccccccccccccccc_affiliate_agent";
const ROLE_BACKEND = "lottorito_backend_ci";

const admin = new Client({ connectionString: ADMIN_URL });
const a = new Client({ connectionString: TENANT_A_URL });
const b = new Client({ connectionString: TENANT_B_URL });
const TRUSTED_BACKEND_URL = process.env.TRUSTED_BACKEND_DATABASE_URL;
assert.ok(TRUSTED_BACKEND_URL, "trusted backend database URL must be configured");
const trustedBackend = new Client({ connectionString: TRUSTED_BACKEND_URL });
let adminConnected = false;
let tenantAConnected = false;
let tenantBConnected = false;
let trustedBackendConnected = false;
let setupReady = false;

function guardedTest(name, fn) {
  test(name, async (t) => {
    if (!setupReady) return t.skip("database setup did not complete");
    return fn();
  });
}

async function applyMigration(file) {
  const sql = await readFile(new URL(`../db/migrations/${file}`, import.meta.url), "utf8");
  await admin.query(sql);
  return createHash("sha256").update(sql).digest("hex");
}

async function provisionTenant(tenantId, roleName, password) {
  await admin.query("BEGIN");
  try {
    await admin.query("SET LOCAL ROLE lottorito_app");
    await admin.query("SELECT private_creds.provision_tenant_role($1, $2)", [tenantId, PRODUCT]);
    await admin.query("COMMIT");
  } catch (error) {
    await admin.query("ROLLBACK");
    throw error;
  }
  // The disposable CI database converts the broker-created NOLOGIN role into
  // a password-authenticated LOGIN solely to exercise the real session_user.
  // This is test-only credential provisioning, not a production broker claim.
  await admin.query(`ALTER ROLE "${roleName}" LOGIN PASSWORD '${password}'`);
}

async function withTransaction(client, fn) {
  await client.query("BEGIN");
  try {
    const result = await fn();
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

async function withRollback(client, fn) {
  await client.query("BEGIN");
  try {
    return await fn();
  } finally {
    await client.query("ROLLBACK");
  }
}

async function setContext(client, tenantId, productId = PRODUCT) {
  await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
  await client.query("SELECT set_config('app.product_id', $1, true)", [productId]);
}

function lines(debitAccount, creditAccount) {
  return [
    { line_no: 1, account_id: debitAccount, currency_code: "USD", direction: "debit", amount_minor: "10000" },
    { line_no: 2, account_id: creditAccount, currency_code: "USD", direction: "credit", amount_minor: "10000" },
  ];
}

async function postJournal(client, tenantId, debitAccount, creditAccount, key, productId = PRODUCT) {
  await setContext(client, tenantId, productId);
  return client.query(
    "SELECT * FROM public.post_journal($1, $2, $3, $4::jsonb)",
    [key, randomUUID(), randomUUID(), JSON.stringify(lines(debitAccount, creditAccount))],
  );
}

test("setup: apply the exact available migration chain through V19 and establish authenticated identities", async () => {
  await admin.connect();
  adminConnected = true;
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform");
  const version = await admin.query("SHOW server_version_num");
  assert.ok(Number(version.rows[0].server_version_num) === 180007,
    `expected PostgreSQL 18.7 exactly, got server_version_num=${version.rows[0].server_version_num}`);

  const migrationDir = new URL("../db/migrations/", import.meta.url);
  const migrationFiles = (await readdir(migrationDir))
    .filter(file => /^V\d+__.*\.sql$/.test(file))
    .sort((left, right) => Number(left.match(/^V(\d+)/)[1]) - Number(right.match(/^V(\d+)/)[1]));
  for (const required of [
    "V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
    "V3__outbox_delivery_baseline.sql", "V4__tenant_credential_broker.sql",
    "V5__withdrawal_sufficiency_gate.sql", "V6__payout_domain_baseline.sql",
    "V7__payout_events_and_sweeper.sql", "V8__payout_reconciliation.sql",
    "V9__payout_break_resolution.sql", "V10__payout_batch_runs.sql",
    "V12__destination_fingerprint_rehash.sql", "V13__recon_control_information.sql",
    "V14__batch_lease_takeover.sql", "V15__resolution_reject_and_note.sql",
    "V16__outbox_observability_and_requeue.sql", "V19__ledger_tenant_identity_ceiling.sql",
  ]) assert.ok(migrationFiles.includes(required), `required migration missing: ${required}`);

  const checksums = {};
  let provisionedLegacyRoles = false;
  for (const file of migrationFiles) {
    // Simulate roles that already exist under V4's broad grants before V19.
    // This proves V19 repairs existing tenants, not only future provisioning.
    if (file === "V19__ledger_tenant_identity_ceiling.sql") {
      await provisionTenant(TENANT_A, ROLE_A, "ci-tenant-a-only-not-production");
      await provisionTenant(TENANT_B, ROLE_B, "ci-tenant-b-only-not-production");
      provisionedLegacyRoles = true;
    }
    checksums[file] = await applyMigration(file);
  }
  assert.equal(provisionedLegacyRoles, true);
  assert.ok(migrationFiles.indexOf("V19__ledger_tenant_identity_ceiling.sql") >
    migrationFiles.indexOf("V16__outbox_observability_and_requeue.sql"));

  await admin.query(
    `INSERT INTO public.ledger_accounts
       (tenant_id, product_id, account_id, account_code, currency_code, account_type)
     VALUES
       ($1,$3,$4,'A-DEBIT','USD','asset'),
       ($1,$3,$5,'A-CREDIT','USD','clearing'),
       ($1,$3,$6,'A-UNUSED','USD','asset'),
       ($2,$3,$7,'B-DEBIT','USD','asset'),
       ($2,$3,$8,'B-CREDIT','USD','clearing')`,
    [TENANT_A, TENANT_B, PRODUCT, ACCOUNT_A_DEBIT, ACCOUNT_A_CREDIT, ACCOUNT_A_UNUSED, ACCOUNT_B_DEBIT, ACCOUNT_B_CREDIT],
  );

  // Re-provision an existing tenant after V19: the updated broker must not
  // reintroduce the direct DML grants removed by the migration.
  await provisionTenant(TENANT_A, ROLE_A, "ci-tenant-a-only-not-production");
  await provisionTenant(TENANT_C, ROLE_C, "ci-tenant-c-only-not-production");

  const backendRole = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [ROLE_BACKEND]);
  if (backendRole.rowCount === 0) {
    await admin.query("CREATE ROLE lottorito_backend_ci LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD 'ci-backend-only-not-production'");
  } else {
    await admin.query("ALTER ROLE lottorito_backend_ci LOGIN PASSWORD 'ci-backend-only-not-production'");
  }
  await admin.query(`GRANT lottorito_app TO ${ROLE_BACKEND}`);

  await a.connect();
  tenantAConnected = true;
  await b.connect();
  tenantBConnected = true;
  await trustedBackend.connect();
  trustedBackendConnected = true;

  const identityA = await a.query("SELECT session_user, current_user");
  const identityB = await b.query("SELECT session_user, current_user");
  const identityBackend = await trustedBackend.query(
    "SELECT session_user, current_user, pg_has_role(session_user, 'lottorito_app', 'MEMBER') AS trusted_member",
  );
  assert.equal(identityA.rows[0].session_user, ROLE_A);
  assert.equal(identityB.rows[0].session_user, ROLE_B);
  assert.equal(identityA.rows[0].current_user, ROLE_A);
  assert.equal(identityB.rows[0].current_user, ROLE_B);
  assert.equal(identityBackend.rows[0].session_user, ROLE_BACKEND);
  assert.equal(identityBackend.rows[0].trusted_member, true);

  const definer = await admin.query(
    "SELECT p.prosecdef, r.rolname AS owner FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner WHERE p.oid='public.post_journal(text,uuid,uuid,jsonb)'::regprocedure",
  );
  assert.equal(definer.rows[0].prosecdef, true);
  assert.equal(definer.rows[0].owner, "ledger_executor");

  const roleEdges = await admin.query(
    `SELECT
       pg_has_role($1, 'ledger_executor', 'MEMBER') AS tenant_a_is_executor_member,
       pg_has_role($2, 'ledger_executor', 'MEMBER') AS tenant_b_is_executor_member,
       pg_has_role($3, 'ledger_executor', 'MEMBER') AS tenant_c_is_executor_member,
       pg_has_role($1, 'outbox_executor', 'MEMBER') AS tenant_a_is_outbox_member,
       pg_has_role($2, 'outbox_executor', 'MEMBER') AS tenant_b_is_outbox_member,
       pg_has_role($3, 'outbox_executor', 'MEMBER') AS tenant_c_is_outbox_member,
       pg_has_role($1, 'lottorito_app', 'MEMBER') AS tenant_a_is_app_member,
       pg_has_role($2, 'lottorito_app', 'MEMBER') AS tenant_b_is_app_member,
       pg_has_role($3, 'lottorito_app', 'MEMBER') AS tenant_c_is_app_member`,
    [ROLE_A, ROLE_B, ROLE_C],
  );
  assert.equal(roleEdges.rows[0].tenant_a_is_executor_member, false);
  assert.equal(roleEdges.rows[0].tenant_b_is_executor_member, false);
  assert.equal(roleEdges.rows[0].tenant_c_is_executor_member, false);
  assert.equal(roleEdges.rows[0].tenant_a_is_outbox_member, false);
  assert.equal(roleEdges.rows[0].tenant_b_is_outbox_member, false);
  assert.equal(roleEdges.rows[0].tenant_c_is_outbox_member, false);
  assert.equal(roleEdges.rows[0].tenant_a_is_app_member, false);
  assert.equal(roleEdges.rows[0].tenant_b_is_app_member, false);
  assert.equal(roleEdges.rows[0].tenant_c_is_app_member, false);

  assert.equal(Object.keys(checksums).length, migrationFiles.length);
  console.log(`APPLIED_MIGRATIONS=${migrationFiles.join(",")}`);
  console.log(`MIGRATION_SHA256=${JSON.stringify(checksums)}`);
  setupReady = true;
});

guardedTest("positive control: Tenant A can post a balanced journal for A through its authenticated session", async () => {
  const result = await withTransaction(a, () =>
    postJournal(a, TENANT_A, ACCOUNT_A_DEBIT, ACCOUNT_A_CREDIT, "pg18-a-positive-control"),
  );
  assert.ok(result.rows[0]?.journal_id);
  assert.equal(result.rows[0]?.duplicate, false);
  const own = await a.query(
    "SELECT count(*)::int AS count FROM public.ledger_journals WHERE tenant_id = $1 AND product_id = $2",
    [TENANT_A, PRODUCT],
  );
  assert.equal(own.rows[0].count, 1);
});

// RED-TEAM CHARACTERIZATION ONLY — passes when the known shared-backend
// GUC trust gap is reproduced. This is not a security acceptance test. Once an
// identity-bound outbox ceiling is implemented, invert this expectation to deny.
guardedTest("red-team characterization: shared backend can claim Tenant B outbox by forging GUC", async () => {
  await withTransaction(b, () =>
    postJournal(b, TENANT_B, ACCOUNT_B_DEBIT, ACCOUNT_B_CREDIT, "pg18-outbox-forged-guc-b"),
  );

  const claimed = await withTransaction(trustedBackend, async () => {
    await setContext(trustedBackend, TENANT_B, PRODUCT);
    return trustedBackend.query(
      "SELECT * FROM public.claim_outbox_events($1,$2,$3)",
      [10, 30, "red-team-backend"],
    );
  });

  // Expected on the current V19 branch: SECURITY DEFINER runs as
  // outbox_executor, whose RLS boundary trusts caller-writable GUC values.
  assert.equal(claimed.rows.length, 1, "expected to reproduce cross-tenant outbox claim");
  assert.equal(claimed.rows[0].event_type, "ledger.journal.posted");

  const acked = await withTransaction(trustedBackend, async () => {
    await setContext(trustedBackend, TENANT_B, PRODUCT);
    return trustedBackend.query(
      "SELECT public.ack_outbox_event($1,$2) AS acknowledged",
      [claimed.rows[0].event_id, claimed.rows[0].lease_token],
    );
  });
  assert.equal(acked.rows[0].acknowledged, true, "expected forged-context backend to ack Tenant B event");
});

// V16 metrics and requeue are also SECURITY DEFINER capabilities. This
// characterization proves the same forged-GUC boundary reaches them.
guardedTest("red-team characterization: shared backend can inspect and requeue Tenant B dead-letter state", async () => {
  await withTransaction(b, () =>
    postJournal(b, TENANT_B, ACCOUNT_B_DEBIT, ACCOUNT_B_CREDIT, "pg18-outbox-requeue-forged-guc-b"),
  );

  let eventId = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    const claimed = await withTransaction(trustedBackend, async () => {
      await setContext(trustedBackend, TENANT_B, PRODUCT);
      return trustedBackend.query(
        "SELECT * FROM public.claim_outbox_events($1,$2,$3)",
        [10, 30, "red-team-requeue"],
      );
    });
    assert.equal(claimed.rows.length, 1, "expected forged-context claim of Tenant B dead-letter event");
    eventId = claimed.rows[0].event_id;
    const nacked = await withTransaction(trustedBackend, async () => {
      await setContext(trustedBackend, TENANT_B, PRODUCT);
      return trustedBackend.query(
        "SELECT public.nack_outbox_event($1,$2,$3,$4) AS outcome",
        [eventId, claimed.rows[0].lease_token, "red-team poison", 0],
      );
    });
    assert.equal(nacked.rows[0].outcome, attempt === 3 ? "dead" : "pending");
  }

  const metrics = await withTransaction(trustedBackend, async () => {
    await setContext(trustedBackend, TENANT_B, PRODUCT);
    return trustedBackend.query("SELECT public.outbox_delivery_metrics() AS metrics");
  });
  assert.ok(Number(metrics.rows[0].metrics.dead) >= 1, "expected to read Tenant B dead-letter metrics");

  const requeued = await withTransaction(trustedBackend, async () => {
    await setContext(trustedBackend, TENANT_B, PRODUCT);
    return trustedBackend.query(
      "SELECT public.requeue_dead_outbox_event($1,$2,$3) AS result",
      [eventId, "red-team-backend", "characterize cross-tenant requeue authority"],
    );
  });
  assert.equal(requeued.rows[0].result.status, "pending");
  const audit = await admin.query(
    "SELECT count(*)::int AS count FROM public.outbox_requeue_audit WHERE tenant_id=$1 AND product_id=$2 AND event_id=$3",
    [TENANT_B, PRODUCT, eventId],
  );
  assert.equal(audit.rows[0].count, 1, "expected forged-context requeue to append Tenant B audit row");
});

// RED-TEAM CHARACTERIZATION: V19 explicitly trusts shared-backend GUC
// context. This demonstrates that the trusted LOGIN is multi-tenant authority,
// not a tenant-isolated identity when compromised or subject to SQL injection.
guardedTest("red-team characterization: shared backend can post a Tenant B journal by forging GUC", async () => {
  const posted = await withTransaction(trustedBackend, () =>
    postJournal(
      trustedBackend,
      TENANT_B,
      ACCOUNT_B_DEBIT,
      ACCOUNT_B_CREDIT,
      "pg18-ledger-forged-guc-b",
    ),
  );
  assert.ok(posted.rows[0]?.journal_id, "expected shared backend forged-context post to succeed");
  const persisted = await admin.query(
    "SELECT count(*)::int AS count FROM public.ledger_journals WHERE tenant_id=$1 AND product_id=$2 AND journal_id=$3",
    [TENANT_B, PRODUCT, posted.rows[0].journal_id],
  );
  assert.equal(persisted.rows[0].count, 1, "expected journal to persist under Tenant B identity");
});

// RED-TEAM CHARACTERIZATION: lottorito_app also carries the broker
// provisioning EXECUTE capability. A compromised shared API LOGIN can create
// a role/map entry for an arbitrary tenant, even though the new role is NOLOGIN.
guardedTest("red-team characterization: shared backend can provision an arbitrary tenant DB role", async () => {
  const tenantD = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const provisioned = await withTransaction(trustedBackend, () =>
    trustedBackend.query(
      "SELECT private_creds.provision_tenant_role($1,$2) AS role_name",
      [tenantD, PRODUCT],
    ),
  );
  const roleName = provisioned.rows[0].role_name;
  assert.equal(roleName, "lot_dddddddddddd4ddd8ddddddddddddddd_affiliate_agent");
  const persisted = await admin.query(
    "SELECT r.rolcanlogin, r.rolsuper, r.rolbypassrls, m.tenant_id, m.product_id FROM pg_roles r JOIN private_creds.tenant_role_map m ON m.role_name=r.rolname WHERE r.rolname=$1",
    [roleName],
  );
  assert.equal(persisted.rows.length, 1);
  assert.equal(persisted.rows[0].rolcanlogin, false);
  assert.equal(persisted.rows[0].rolsuper, false);
  assert.equal(persisted.rows[0].rolbypassrls, false);
  assert.equal(persisted.rows[0].tenant_id, tenantD);
  assert.equal(persisted.rows[0].product_id, PRODUCT);
});

// PostgreSQL 16+ membership options allow a role to act as a pure trust
// marker: MEMBER remains true while inherited privileges and SET ROLE are false.
guardedTest("role semantics: no-INHERIT/no-SET marker membership conveys no marker capabilities", async () => {
  const markerRole = "lottorito_trust_marker_ci";
  await admin.query(`CREATE ROLE ${markerRole} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
  await admin.query("CREATE SCHEMA marker_capability_probe");
  await admin.query(`GRANT USAGE ON SCHEMA marker_capability_probe TO ${markerRole}`);
  await admin.query(`GRANT ${markerRole} TO ${ROLE_BACKEND} WITH INHERIT FALSE, SET FALSE`);

  try {
    const membership = await trustedBackend.query(
      `SELECT
         pg_has_role(session_user, '${markerRole}', 'MEMBER') AS is_member,
         pg_has_role(session_user, '${markerRole}', 'USAGE') AS inherits_privileges,
         pg_has_role(session_user, '${markerRole}', 'SET') AS can_set_role,
         has_schema_privilege(session_user, 'marker_capability_probe', 'USAGE') AS has_marker_capability`,
    );
    assert.equal(membership.rows[0].is_member, true);
    assert.equal(membership.rows[0].inherits_privileges, false);
    assert.equal(membership.rows[0].can_set_role, false);
    assert.equal(membership.rows[0].has_marker_capability, false);

    let setRoleError = null;
    try {
      await trustedBackend.query(`SET ROLE ${markerRole}`);
    } catch (error) {
      setRoleError = error;
    }
    assert.equal(setRoleError?.code, "42501", "marker membership must not permit SET ROLE");
  } finally {
    await admin.query(`REVOKE ${markerRole} FROM ${ROLE_BACKEND}`);
    await admin.query("DROP SCHEMA marker_capability_probe");
    await admin.query(`DROP ROLE ${markerRole}`);
  }
});

guardedTest("ACL: existing and future tenant roles are read/post-only; broker/app roles hold no ledger DML", async () => {
  const tables = [
    "public.ledger_accounts", "public.financial_effects", "public.posting_requests",
    "public.ledger_journals", "public.ledger_lines", "public.ledger_outbox",
  ];
  for (const tenantRole of [ROLE_A, ROLE_B, ROLE_C]) {
    for (const table of tables) {
      const privileges = await admin.query(
        "SELECT has_table_privilege($1,$2,'SELECT') AS can_select, has_table_privilege($1,$2,'INSERT') AS can_insert, has_table_privilege($1,$2,'UPDATE') AS can_update, has_table_privilege($1,$2,'DELETE') AS can_delete",
        [tenantRole, table],
      );
      assert.equal(privileges.rows[0].can_select, true, `tenant read privilege unexpectedly absent on ${table}`);
      assert.equal(privileges.rows[0].can_insert, false, `tenant ${tenantRole} retains INSERT on ${table}`);
      assert.equal(privileges.rows[0].can_update, false, `tenant ${tenantRole} retains UPDATE on ${table}`);
      assert.equal(privileges.rows[0].can_delete, false, `tenant ${tenantRole} retains DELETE on ${table}`);
    }
    const functionPrivilege = await admin.query(
      "SELECT has_function_privilege($1,'public.post_journal(text,uuid,uuid,jsonb)','EXECUTE') AS can_post",
      [tenantRole],
    );
    assert.equal(functionPrivilege.rows[0].can_post, true,
      `tenant ${tenantRole} must retain the validated posting capability`);
  }

  for (const brokerOrAppRole of ["creds_owner", "lottorito_app"]) {
    for (const table of tables) {
      const privileges = await admin.query(
        "SELECT has_table_privilege($1,$2,'INSERT') AS can_insert, has_table_privilege($1,$2,'UPDATE') AS can_update, has_table_privilege($1,$2,'DELETE') AS can_delete",
        [brokerOrAppRole, table],
      );
      assert.equal(privileges.rows[0].can_insert, false, `${brokerOrAppRole} retains INSERT on ${table}`);
      assert.equal(privileges.rows[0].can_update, false, `${brokerOrAppRole} retains UPDATE on ${table}`);
      assert.equal(privileges.rows[0].can_delete, false, `${brokerOrAppRole} retains DELETE on ${table}`);
    }
  }
});

guardedTest("trusted backend control: authenticated app LOGIN can post using its transaction GUC", async () => {
  const result = await withTransaction(trustedBackend, () =>
    postJournal(trustedBackend, TENANT_A, ACCOUNT_A_DEBIT, ACCOUNT_A_CREDIT, "pg18-backend-positive-control"),
  );
  assert.ok(result.rows[0]?.journal_id);
  assert.equal(result.rows[0]?.duplicate, false);
});

guardedTest("trusted backend outbox control: V19 ceiling preserves outbox claim and acknowledgement", async () => {
  const claimed = await withTransaction(trustedBackend, async () => {
    await setContext(trustedBackend, TENANT_A);
    return trustedBackend.query(
      "SELECT * FROM public.claim_outbox_events($1,$2,$3)",
      [10, 30, "pg18-v19-worker"],
    );
  });
  assert.ok(claimed.rows.length >= 1, "trusted backend must still claim tenant-scoped outbox events");
  for (const event of claimed.rows) {
    const ack = await withTransaction(trustedBackend, async () => {
      await setContext(trustedBackend, TENANT_A);
      return trustedBackend.query(
        "SELECT public.ack_outbox_event($1,$2) AS acknowledged",
        [event.event_id, event.lease_token],
      );
    });
    assert.equal(ack.rows[0].acknowledged, true);
  }
});

guardedTest("conditional red-team characterization: shared backend can finish another tenant batch if private schema USAGE is granted", async () => {
  const batchId = randomUUID();
  await admin.query(
    `INSERT INTO public.payout_batch_runs
       (tenant_id, product_id, batch_id, run_date, kind, status, started_by)
     VALUES ($1, $2, $3, DATE '2026-12-24', 'daily_batch', 'running', 'tenant-b-worker')`,
    [TENANT_B, PRODUCT, batchId],
  );

  // The actual shared API LOGIN currently lacks USAGE on schema private.
  // However, the V14 overload has default PUBLIC EXECUTE. Probe the
  // conditional exposure by temporarily granting only schema USAGE in this
  // disposable CI database, then revoke it in finally.
  const privileges = await admin.query(
    `SELECT
       has_function_privilege(
         $1,
         'private.finish_payout_batch(uuid,text,jsonb,jsonb,jsonb,integer)'::regprocedure,
         'EXECUTE'
       ) AS can_execute,
       has_schema_privilege($1, 'private', 'USAGE') AS private_schema_usage,
       has_function_privilege(
         $1,
         'private.apply_payout_transition(uuid,text,text,jsonb)'::regprocedure,
         'EXECUTE'
       ) AS can_execute_payout_transition,
       has_table_privilege($1, 'public.ledger_accounts', 'SELECT') AS can_read_ledger_accounts,
       pg_has_role($1, 'ledger_owner', 'MEMBER') AS is_ledger_owner_member,
       has_table_privilege($1, 'public.payout_batch_runs', 'UPDATE') AS has_direct_update`,
    [ROLE_BACKEND],
  );
  assert.equal(privileges.rows[0].can_execute, true,
    "V14 SECURITY DEFINER overload currently inherits default PUBLIC EXECUTE");
  assert.equal(privileges.rows[0].private_schema_usage, false,
    "actual shared API currently cannot resolve private functions");
  assert.equal(privileges.rows[0].can_execute_payout_transition, true,
    "Payout transition function also retains default PUBLIC EXECUTE");
  assert.equal(privileges.rows[0].can_read_ledger_accounts, false,
    "shared API cannot perform PayoutService's direct ledger-account lookup");
  assert.equal(privileges.rows[0].is_ledger_owner_member, false);
  assert.equal(privileges.rows[0].has_direct_update, false);

  await admin.query(`GRANT USAGE ON SCHEMA private TO ${ROLE_BACKEND}`);
  try {
    const result = await withTransaction(trustedBackend, async () => {
      await setContext(trustedBackend, TENANT_B, PRODUCT);
      return trustedBackend.query(
        `SELECT private.finish_payout_batch(
           $1, 'failed', '{"stage":"forged-by-shared-api"}'::jsonb,
           '{"tampered":true}'::jsonb, '[]'::jsonb, 1
         ) AS result`,
        [batchId],
      );
    });
    assert.equal(result.rows[0].result.status, "failed");

    const persisted = await admin.query(
      "SELECT status, stages, counters FROM public.payout_batch_runs WHERE tenant_id=$1 AND product_id=$2 AND batch_id=$3",
      [TENANT_B, PRODUCT, batchId],
    );
    assert.equal(persisted.rows[0].status, "failed");
    assert.deepEqual(persisted.rows[0].stages, { stage: "forged-by-shared-api" });
    assert.deepEqual(persisted.rows[0].counters, { tampered: true });
  } finally {
    await admin.query(`REVOKE USAGE ON SCHEMA private FROM ${ROLE_BACKEND}`);
  }
});

guardedTest("RLS: every ledger relation remains ENABLE+FORCE with a restrictive identity ceiling", async () => {
  const result = await admin.query(
    `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
       EXISTS (
         SELECT 1 FROM pg_policies p
          WHERE p.schemaname = 'public'
            AND p.tablename = c.relname
            AND p.policyname = c.relname || '_identity_ceiling'
            AND p.permissive = 'RESTRICTIVE'
       ) AS has_restrictive_ceiling
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = ANY($1::text[])
      ORDER BY c.relname`,
    [["ledger_accounts", "financial_effects", "posting_requests", "ledger_journals", "ledger_lines", "ledger_outbox"]],
  );
  assert.equal(result.rows.length, 6);
  for (const row of result.rows) {
    assert.equal(row.relrowsecurity, true, `RLS disabled on ${row.relname}`);
    assert.equal(row.relforcerowsecurity, true, `FORCE RLS disabled on ${row.relname}`);
    assert.equal(row.has_restrictive_ceiling, true, `restrictive ceiling missing on ${row.relname}`);
  }
});

guardedTest("A1 control: Tenant A cannot read Tenant B accounts by forging GUC outside SECURITY DEFINER", async () => {
  const visible = await withTransaction(a, async () => {
    await setContext(a, TENANT_B);
    const result = await a.query(
      "SELECT account_id FROM public.ledger_accounts WHERE tenant_id = $1 AND product_id = $2",
      [TENANT_B, PRODUCT],
    );
    return result.rows;
  });
  assert.equal(visible.length, 0, "direct forged-GUC SELECT exposed Tenant B accounts");
});

guardedTest("A1b: Tenant A cannot read another product by forging only product GUC", async () => {
  await a.query("BEGIN");
  try {
    await setContext(a, TENANT_A, "other_product");
    const result = await a.query(
      "SELECT account_id FROM public.ledger_accounts WHERE tenant_id = $1 AND product_id = $2",
      [TENANT_A, "other_product"],
    );
    assert.equal(result.rows.length, 0);
  } finally {
    await a.query("ROLLBACK");
  }
});

guardedTest("A2b: Tenant A cannot post into another product by forging only product GUC", async () => {
  const before = await admin.query(
    "SELECT count(*)::int AS count FROM public.ledger_journals WHERE tenant_id = $1 AND product_id = $2",
    [TENANT_A, "other_product"],
  );
  let rejection = null;
  try {
    await withTransaction(a, () =>
      postJournal(a, TENANT_A, ACCOUNT_A_DEBIT, ACCOUNT_A_CREDIT, "pg18-forged-product-control", "other_product"),
    );
  } catch (error) {
    rejection = { code: error.code, message: error.message };
  }
  assert.ok(rejection, "forged product context must be rejected");
  assert.ok(["42501", "22023"].includes(rejection.code),
    `unexpected SQLSTATE for forged product context: ${JSON.stringify(rejection)}`);
  const after = await admin.query(
    "SELECT count(*)::int AS count FROM public.ledger_journals WHERE tenant_id = $1 AND product_id = $2",
    [TENANT_A, "other_product"],
  );
  assert.deepEqual(after.rows[0], before.rows[0]);
});

guardedTest("A2 negative control: Tenant A cannot forge Tenant B GUC and post to B", async () => {
  const countSql = "SELECT (SELECT count(*) FROM public.financial_effects WHERE tenant_id=$1 AND product_id=$2)::int AS effects, (SELECT count(*) FROM public.ledger_journals WHERE tenant_id=$1 AND product_id=$2)::int AS journals, (SELECT count(*) FROM public.ledger_lines WHERE tenant_id=$1 AND product_id=$2)::int AS lines, (SELECT count(*) FROM public.ledger_outbox WHERE tenant_id=$1 AND product_id=$2)::int AS outbox";
  const before = await admin.query(countSql, [TENANT_B, PRODUCT]);
  let rejection = null;
  try {
    await withTransaction(a, () =>
      postJournal(a, TENANT_B, ACCOUNT_B_DEBIT, ACCOUNT_B_CREDIT, "pg18-a-forged-b"),
    );
  } catch (error) {
    rejection = { code: error.code, message: error.message };
  }
  const after = await admin.query(countSql, [TENANT_B, PRODUCT]);
  const unchanged = JSON.stringify(after.rows[0]) === JSON.stringify(before.rows[0]);
  assert.ok(
    rejection && unchanged &&
      (rejection.code === "42501" ||
        (rejection.code === "22023" && rejection.message.includes("ledger account or currency is unavailable"))),
    `forged cross-tenant post was not securely rejected; rejection=${JSON.stringify(rejection)}, before=${JSON.stringify(before.rows[0])}, after=${JSON.stringify(after.rows[0])}`,
  );
});

guardedTest("B1: Tenant A cannot UPDATE ledger_accounts.account_type or DELETE an unreferenced account", async () => {
  let updateRows = 0;
  let updateError = null;
  try {
    updateRows = await withRollback(a, async () => {
      const result = await a.query(
        "UPDATE public.ledger_accounts SET account_type = 'income' WHERE tenant_id = $1 AND product_id = $2 AND account_id = $3",
        [TENANT_A, PRODUCT, ACCOUNT_A_DEBIT],
      );
      return result.rowCount;
    });
  } catch (error) {
    updateError = error;
  }

  let deleteRows = 0;
  let deleteError = null;
  try {
    deleteRows = await withRollback(a, async () => {
      const result = await a.query(
        "DELETE FROM public.ledger_accounts WHERE tenant_id = $1 AND product_id = $2 AND account_id = $3",
        [TENANT_A, PRODUCT, ACCOUNT_A_UNUSED],
      );
      return result.rowCount;
    });
  } catch (error) {
    deleteError = error;
  }

  const updateDenied = updateRows === 0 || updateError?.code === "42501";
  const deleteDenied = deleteRows === 0 || deleteError?.code === "42501";
  assert.ok(
    updateDenied && deleteDenied,
    `tenant ledger-account DML overgrant: updateRows=${updateRows}, updateError=${updateError?.code}, deleteRows=${deleteRows}, deleteError=${deleteError?.code}`,
  );
});

guardedTest("B2: Tenant A cannot INSERT directly into any ledger relation", async () => {
  const countSql = `SELECT
    (SELECT count(*) FROM public.ledger_accounts WHERE tenant_id=$1 AND product_id=$2)::int AS accounts,
    (SELECT count(*) FROM public.financial_effects WHERE tenant_id=$1 AND product_id=$2)::int AS effects,
    (SELECT count(*) FROM public.posting_requests WHERE tenant_id=$1 AND product_id=$2)::int AS requests,
    (SELECT count(*) FROM public.ledger_journals WHERE tenant_id=$1 AND product_id=$2)::int AS journals,
    (SELECT count(*) FROM public.ledger_lines WHERE tenant_id=$1 AND product_id=$2)::int AS lines,
    (SELECT count(*) FROM public.ledger_outbox WHERE tenant_id=$1 AND product_id=$2)::int AS outbox`;
  const before = await admin.query(countSql, [TENANT_A, PRODUCT]);
  const probes = [
    {
      table: "ledger_accounts",
      sql: "INSERT INTO public.ledger_accounts (tenant_id,product_id,account_id,account_code,currency_code,account_type) VALUES ($1,$2,$3,'DIRECT-INSERT','USD','asset')",
      values: [TENANT_A, PRODUCT, randomUUID()],
    },
    {
      table: "financial_effects",
      sql: "INSERT INTO public.financial_effects (tenant_id,product_id,effect_id,request_fingerprint,journal_id) VALUES ($1,$2,$3,'{}'::jsonb,$4)",
      values: [TENANT_A, PRODUCT, randomUUID(), randomUUID()],
    },
    {
      table: "posting_requests",
      sql: "INSERT INTO public.posting_requests (tenant_id,product_id,idempotency_key,effect_id,journal_id) VALUES ($1,$2,'direct-insert',$3,$4)",
      values: [TENANT_A, PRODUCT, randomUUID(), randomUUID()],
    },
    {
      table: "ledger_journals",
      sql: "INSERT INTO public.ledger_journals (tenant_id,product_id,journal_id,source_event_id,status) VALUES ($1,$2,$3,$4,'posted')",
      values: [TENANT_A, PRODUCT, randomUUID(), randomUUID()],
    },
    {
      table: "ledger_lines",
      sql: "INSERT INTO public.ledger_lines (tenant_id,product_id,journal_id,line_no,account_id,currency_code,direction,amount_minor) VALUES ($1,$2,$3,1,$4,'USD','debit',10000)",
      values: [TENANT_A, PRODUCT, randomUUID(), ACCOUNT_A_DEBIT],
    },
    {
      table: "ledger_outbox",
      sql: "INSERT INTO public.ledger_outbox (tenant_id,product_id,event_id,journal_id,event_type,payload) VALUES ($1,$2,$3,$4,'ledger.journal.posted','{}'::jsonb)",
      values: [TENANT_A, PRODUCT, randomUUID(), randomUUID()],
    },
  ];

  for (const probe of probes) {
    let rejection = null;
    await a.query("BEGIN");
    try {
      await a.query(probe.sql, probe.values);
    } catch (error) {
      rejection = { code: error.code, message: error.message };
    } finally {
      await a.query("ROLLBACK");
    }
    assert.equal(rejection?.code, "42501",
      `direct INSERT on ${probe.table} was not denied by ACL: ${JSON.stringify(rejection)}`);
  }

  const after = await admin.query(countSql, [TENANT_A, PRODUCT]);
  assert.deepEqual(after.rows[0], before.rows[0],
    "direct INSERT probes changed ledger rows");
});

test("teardown: close all PostgreSQL connections", async () => {
  const closing = [];
  if (tenantAConnected) closing.push(a.end());
  if (tenantBConnected) closing.push(b.end());
  if (trustedBackendConnected) closing.push(trustedBackend.end());
  if (adminConnected) closing.push(admin.end());
  await Promise.allSettled(closing);
});
