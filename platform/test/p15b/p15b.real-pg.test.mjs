/**
 * P-15B real-PostgreSQL capability-boundary characterization.
 *
 * Diagnostic only: this suite records the current security verdict; it does
 * not convert vulnerable baseline behavior into a security PASS.
 *
 * Safety: requires an explicitly disposable, fresh PostgreSQL cluster.
 * PostgreSQL roles are cluster-global, so the harness refuses to run if any
 * migration-owned role already exists. It creates one run-scoped database,
 * unique tenant/login roles, and removes only those exact resources.
 */
import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(HERE, "..", "..", "db", "migrations");
const MIGRATIONS = [
  "V1__tenant_rls_baseline.sql",
  "V2__ledger_baseline.sql",
  "V3__outbox_delivery_baseline.sql",
  "V4__tenant_credential_broker.sql",
  "V5__withdrawal_sufficiency_gate.sql",
  "V6__payout_domain_baseline.sql",
  "V7__payout_events_and_sweeper.sql",
  "V8__payout_reconciliation.sql",
  "V9__payout_break_resolution.sql",
  "V10__payout_batch_runs.sql",
  "V11__payout_execution_lanes.sql",
  "V12__destination_fingerprint_rehash.sql",
  "V13__recon_control_information.sql",
  "V14__batch_lease_takeover.sql",
  "V15__resolution_reject_and_note.sql",
  "V16__outbox_observability_and_requeue.sql",
  "V17__payout_break_rbac.sql",
  "V18__membership_admin.sql",
  "V19__tenant_role_revocation.sql",
  "V20__payout_batch_atomic_fencing.sql",
  "V21__preserve_payout_recon_audit_link.sql",
  "V23__membership_security_hardening.sql",
  "V24__membership_cancel_contract.sql",
  "V25__tenant_credential_issuance.sql",
];

const MIGRATION_OWNED_ROLES = [
  "ledger_owner",
  "ledger_executor",
  "creds_owner",
  "outbox_owner",
  "outbox_executor",
  "lottorito_app",
];
const PRODUCT = "affiliate_agent";

function quoteIdent(value) {
  return '"' + String(value).replaceAll('"', '""') + '"';
}
function quoteLiteral(value) {
  return "'" + String(value).replaceAll("'", "''") + "'";
}
function shortError(error) {
  return {
    message: String(error?.message ?? error).slice(0, 500),
    sqlstate: error?.code ?? null,
    severity: error?.severity ?? null,
  };
}
function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}
function makeDbUrl(adminUrl, database, user, password) {
  const url = new URL(adminUrl);
  url.pathname = "/" + database;
  if (user) url.username = user;
  if (password) url.password = password;
  return url.toString();
}
function newPassword() {
  return randomUUID() + randomUUID();
}
function classify(error) {
  const message = String(error?.message ?? error);
  if (/permission denied for (table|relation|function|schema)|must be owner|not owner/i.test(message)) {
    return "DENIED_BY_PRIVILEGE";
  }
  if (/row-level security policy|row-level security/i.test(message)) {
    return "DENIED_BY_RLS";
  }
  if (error?.code === "42501") return "DENIED_SQLSTATE_42501_UNCLASSIFIED";
  return "ERROR";
}

async function probe(client, id, sql, values = []) {
  await client.query("SAVEPOINT p15b_probe");
  try {
    const result = await client.query(sql, values);
    await client.query("RELEASE SAVEPOINT p15b_probe");
    return {
      test_id: id,
      actual_result: "ALLOWED",
      sqlstate: null,
      rows: result.rowCount,
      sample: result.rows?.[0] ?? null,
    };
  } catch (error) {
    await client.query("ROLLBACK TO SAVEPOINT p15b_probe");
    await client.query("RELEASE SAVEPOINT p15b_probe");
    return {
      test_id: id,
      actual_result: classify(error),
      ...shortError(error),
    };
  }
}

async function seedEffectAndJournal(client, tenantId) {
  const effectId = randomUUID();
  const journalId = randomUUID();
  const sourceEventId = randomUUID();
  await client.query(
    "INSERT INTO public.financial_effects " +
      "(tenant_id, product_id, effect_id, request_fingerprint, journal_id) " +
      "VALUES ($1, $2, $3, '{}'::jsonb, $4)",
    [tenantId, PRODUCT, effectId, journalId],
  );
  await client.query(
    "INSERT INTO public.ledger_journals " +
      "(tenant_id, product_id, journal_id, source_event_id, status) " +
      "VALUES ($1, $2, $3, $4, 'posted')",
    [tenantId, PRODUCT, journalId, sourceEventId],
  );
  return { effectId, journalId, sourceEventId };
}

async function createTenantLogin(cluster, db, tenantId, password, createdRoles) {
  const expectedRole = "lot_" + tenantId.replaceAll("-", "") + "_" + PRODUCT;
  const existing = await cluster.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [expectedRole]);
  assert.equal(existing.rowCount, 0, "Refusing to reuse a pre-existing synthetic Tenant role.");
  const provisioned = await db.query(
    "SELECT private_creds.provision_tenant_role($1, $2) AS role_name",
    [tenantId, PRODUCT],
  );
  const roleName = provisioned.rows[0].role_name;
  assert.equal(roleName, expectedRole);
  createdRoles.push(roleName);
  await cluster.query(
    "ALTER ROLE " + quoteIdent(roleName) + " LOGIN PASSWORD " + quoteLiteral(password),
  );
  return roleName;
}

async function countTenantLedgerRows(db, tenantId) {
  const tables = [
    "ledger_accounts", "financial_effects", "posting_requests",
    "ledger_journals", "ledger_lines", "ledger_outbox",
  ];
  const counts = {};
  for (const table of tables) {
    const result = await db.query(
      "SELECT count(*)::int AS count FROM public." + quoteIdent(table) +
        " WHERE tenant_id = $1 AND product_id = $2",
      [tenantId, PRODUCT],
    );
    counts[table] = result.rows[0].count;
  }
  return counts;
}

async function collectCatalog(db, tenantRole) {
  const roles = await db.query(
    "SELECT r.rolname, r.rolcanlogin, r.rolinherit, r.rolsuper, r.rolcreaterole, " +
      "r.rolbypassrls, r.rolvaliduntil, r.rolconnlimit, " +
      "EXISTS (SELECT 1 FROM pg_authid a WHERE a.oid = r.oid AND a.rolpassword IS NOT NULL) AS has_password " +
      "FROM pg_roles r WHERE r.rolname = ANY($1::text[]) ORDER BY r.rolname",
    [[...MIGRATION_OWNED_ROLES, tenantRole, "outbox_executor"]],
  );
  const memberships = await db.query(
    "SELECT parent.rolname AS granted_role, member.rolname AS member_role, " +
      "m.admin_option, m.inherit_option, m.set_option " +
      "FROM pg_auth_members m " +
      "JOIN pg_roles parent ON parent.oid = m.roleid " +
      "JOIN pg_roles member ON member.oid = m.member " +
      "WHERE parent.rolname = ANY($1::text[]) OR member.rolname = ANY($1::text[]) " +
      "ORDER BY 1, 2",
    [[...MIGRATION_OWNED_ROLES, tenantRole]],
  );
  const functions = await db.query(
    "SELECT n.nspname AS schema_name, p.oid::regprocedure::text AS signature, " +
      "pg_get_userbyid(p.proowner) AS owner, p.prosecdef AS security_definer, " +
      "p.proconfig AS function_settings, p.proacl::text AS direct_acl, " +
      "EXISTS (SELECT 1 FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a " +
      "WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') AS public_execute, " +
      "COALESCE((SELECT jsonb_agg(jsonb_build_object(" +
      "'grantor', CASE WHEN a.grantor = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantor) END, " +
      "'grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END, " +
      "'privilege', a.privilege_type, 'grantable', a.is_grantable) " +
      "ORDER BY a.grantee, a.privilege_type) FROM aclexplode(" +
      "COALESCE(p.proacl, acldefault('f', p.proowner))) a), '[]'::jsonb) AS acl_entries, " +
      "has_schema_privilege('outbox_executor', n.oid, 'USAGE') AS outbox_schema_usage, " +
      "has_schema_privilege('ledger_executor', n.oid, 'USAGE') AS ledger_schema_usage, " +
      "has_schema_privilege('lottorito_app', n.oid, 'USAGE') AS app_schema_usage, " +
      "has_function_privilege('outbox_executor', p.oid, 'EXECUTE') AS outbox_effective_execute, " +
      "has_function_privilege('ledger_executor', p.oid, 'EXECUTE') AS ledger_effective_execute, " +
      "has_function_privilege('lottorito_app', p.oid, 'EXECUTE') AS app_effective_execute, " +
      "(has_schema_privilege('outbox_executor', n.oid, 'USAGE') AND " +
      " has_function_privilege('outbox_executor', p.oid, 'EXECUTE')) AS outbox_callable, " +
      "(has_schema_privilege('ledger_executor', n.oid, 'USAGE') AND " +
      " has_function_privilege('ledger_executor', p.oid, 'EXECUTE')) AS ledger_callable, " +
      "(has_schema_privilege('lottorito_app', n.oid, 'USAGE') AND " +
      " has_function_privilege('lottorito_app', p.oid, 'EXECUTE')) AS app_callable " +
      "FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace " +
      "WHERE n.nspname IN ('public', 'private', 'private_creds') " +
      "AND (p.prosecdef OR n.nspname = 'private') " +
      "ORDER BY n.nspname, p.oid::regprocedure::text",
  );
  const tables = await db.query(
    "SELECT n.nspname AS schema_name, c.relname AS table_name, " +
      "pg_get_userbyid(c.relowner) AS owner, c.relrowsecurity AS rls_enabled, " +
      "c.relforcerowsecurity AS force_rls, c.relacl::text AS direct_acl, " +
      "has_table_privilege($1, c.oid, 'SELECT') AS tenant_select, " +
      "has_table_privilege($1, c.oid, 'INSERT') AS tenant_insert, " +
      "has_table_privilege($1, c.oid, 'UPDATE') AS tenant_update, " +
      "has_table_privilege($1, c.oid, 'DELETE') AS tenant_delete, " +
      "has_table_privilege($1, c.oid, 'TRUNCATE') AS tenant_truncate, " +
      "COALESCE((SELECT jsonb_agg(jsonb_build_object(" +
      "'grantor', CASE WHEN a.grantor = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantor) END, " +
      "'grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END, " +
      "'privilege', a.privilege_type, 'grantable', a.is_grantable) " +
      "ORDER BY a.grantee, a.privilege_type) FROM aclexplode(" +
      "COALESCE(c.relacl, acldefault('r', c.relowner))) a), '[]'::jsonb) AS acl_entries " +
      "FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace " +
      "WHERE n.nspname IN ('public', 'private') AND c.relkind IN ('r', 'p') " +
      "ORDER BY n.nspname, c.relname",
    [tenantRole],
  );
  const policies = await db.query(
    "SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check " +
      "FROM pg_policies WHERE schemaname IN ('public', 'private') " +
      "ORDER BY schemaname, tablename, policyname",
  );
  const defaults = await db.query(
    "SELECT pg_get_userbyid(d.defaclrole) AS owner, n.nspname AS schema_name, " +
      "d.defaclobjtype AS object_type, d.defaclacl::text AS default_acl, " +
      "COALESCE((SELECT jsonb_agg(jsonb_build_object(" +
      "'grantor', CASE WHEN a.grantor = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantor) END, " +
      "'grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END, " +
      "'privilege', a.privilege_type, 'grantable', a.is_grantable) " +
      "ORDER BY a.grantee, a.privilege_type) FROM aclexplode(d.defaclacl) a), '[]'::jsonb) AS acl_entries " +
      "FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace " +
      "ORDER BY 1, 2, 3",
  );
  const schemaAccess = await db.query(
    "SELECT has_schema_privilege('outbox_executor', 'private', 'USAGE') AS outbox_private_usage, " +
      "has_schema_privilege('ledger_executor', 'private', 'USAGE') AS ledger_private_usage, " +
      "has_schema_privilege('lottorito_app', 'private', 'USAGE') AS app_private_usage, " +
      "EXISTS (SELECT 1 FROM pg_namespace n, " +
      "LATERAL aclexplode(COALESCE(n.nspacl, acldefault('n', n.nspowner))) a " +
      "WHERE n.nspname = 'private' AND a.grantee = 0 AND a.privilege_type = 'USAGE') " +
      "AS public_private_usage",
  );
  return {
    schema_access: schemaAccess.rows[0],
    roles: roles.rows,
    memberships: memberships.rows,
    functions: functions.rows,
    tables: tables.rows,
    rls_policies: policies.rows,
    default_privileges: defaults.rows,
  };
}

test("P-15B real PostgreSQL baseline characterization", async (t) => {
  const adminUrl = process.env.P15B_ADMIN_URL;
  if (!adminUrl) {
    t.skip("Set P15B_ADMIN_URL to a fresh disposable PostgreSQL cluster.");
    return;
  }
  assert.equal(
    process.env.P15B_DISPOSABLE_CLUSTER,
    "true",
    "Refusing to run without P15B_DISPOSABLE_CLUSTER=true.",
  );

  const eventPayload = process.env.GITHUB_EVENT_PATH
    ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"))
    : {};
  const baselineCommit =
    eventPayload.pull_request?.base?.sha ?? eventPayload.before ?? "LOCAL_UNPINNED";
  const headCommit =
    eventPayload.pull_request?.head?.sha ?? eventPayload.after ?? process.env.GITHUB_SHA ?? "LOCAL_UNPINNED";
  const runId = randomUUID().replaceAll("-", "").slice(0, 12);
  const database = "p15b_" + runId;
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const tenantPasswordA = newPassword();
  const tenantPasswordB = newPassword();
  const outboxPassword = newPassword();
  const outboxLogin = "p15b_worker_" + runId;
  const artifactDir = process.env.P15B_ARTIFACT_DIR || join(HERE, "artifacts");
  const report = {
    suite: "P-15B",
    mode: "BASELINE_CHARACTERIZATION",
    run_id: runId,
    baseline_commit: baselineCommit,
    head_commit: headCommit,
    workflow_commit: process.env.GITHUB_SHA || "LOCAL_UNPINNED",
    event_name: process.env.GITHUB_EVENT_NAME || "LOCAL",
    branch: process.env.GITHUB_HEAD_REF || process.env.GITHUB_REF_NAME || "LOCAL",
    database_name: database,
    started_at: new Date().toISOString(),
    auth_method: process.env.P15B_AUTH_METHOD || "NOT_RECORDED",
    safety: {
      disposable_cluster_opt_in: true,
      migration_owned_roles_absent_before_run: null,
      only_run_scoped_database_and_roles_targeted_for_cleanup: true,
      secrets_written_to_report: false,
    },
    migrations: [],
    catalog: null,
    probes: [],
    findings: [],
    overall_security_verdict: "NOT_ESTABLISHED",
    cleanup: { status: "NOT_STARTED", residual_resources: [] },
  };

  let cluster;
  let db;
  let tenantClient;
  let outboxClient;
  const createdTenantRoles = [];
  let databaseCreated = false;
  let reservedRolesWereAbsent = false;
  let outboxLoginCreated = false;
  let fatalError = null;

  try {
    cluster = new pg.Client(adminUrl);
    await cluster.connect();
    await cluster.query(
      "SELECT pg_advisory_lock(hashtextextended('lottorito:p15b:cluster-guard', 0))",
    );
    report.safety.cluster_guard_lock =
      "session-scoped advisory lock held until exact-resource cleanup completes";
    const identity = await cluster.query(
      "SELECT current_database() AS database, current_user AS actor, r.rolsuper AS is_superuser " +
        "FROM pg_roles r WHERE r.rolname = current_user",
    );
    assert.equal(identity.rows[0]?.database, "postgres", "Admin URL must connect to database postgres.");
    assert.equal(identity.rows[0]?.is_superuser, true, "A disposable-cluster superuser is required.");

    const preexisting = await cluster.query(
      "SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[])",
      [MIGRATION_OWNED_ROLES],
    );
    assert.equal(
      preexisting.rowCount,
      0,
      "Refusing to run: migration-owned cluster roles already exist. Use a fresh PostgreSQL service.",
    );
    reservedRolesWereAbsent = true;
    report.safety.migration_owned_roles_absent_before_run = true;

    await cluster.query("CREATE DATABASE " + quoteIdent(database));
    databaseCreated = true;
    db = new pg.Client(makeDbUrl(adminUrl, database));
    await db.connect();
    await db.query("CREATE SCHEMA platform");

    const actualMigrationFiles = readdirSync(MIGRATIONS_DIR)
      .filter((file) => file.endsWith(".sql"))
      .sort();
    assert.deepEqual(
      actualMigrationFiles,
      [...MIGRATIONS].sort(),
      "Migration directory changed; explicitly reconcile the P-15B manifest before characterization.",
    );
    report.migration_manifest_sha256 = sha256(JSON.stringify(MIGRATIONS));

    for (const file of MIGRATIONS) {
      const content = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
      const digest = sha256(content);
      await db.query(content);
      report.migrations.push({ file, sha256: digest, applied: true });
    }

    const server = await db.query("SHOW server_version");
    const serverNum = await db.query("SHOW server_version_num");
    report.database = {
      server_version: server.rows[0].server_version,
      server_version_num: Number(serverNum.rows[0].server_version_num),
      node_version: process.version,
      pg_driver_version: JSON.parse(
        readFileSync(join(HERE, "..", "..", "package-lock.json"), "utf8"),
      ).packages?.["node_modules/pg"]?.version ?? "NOT_FOUND_IN_LOCKFILE",
    };

    const tenantRoleA = await createTenantLogin(cluster, db, tenantA, tenantPasswordA, createdTenantRoles);
    const tenantRoleB = await createTenantLogin(cluster, db, tenantB, tenantPasswordB, createdTenantRoles);

    const accountA = { cash: randomUUID(), clearing: randomUUID(), spare: randomUUID() };
    const accountB = { cash: randomUUID(), clearing: randomUUID() };
    for (const [tenantId, accounts, prefix] of [
      [tenantA, accountA, "A"],
      [tenantB, accountB, "B"],
    ]) {
      const rows = [
        [accounts.cash, prefix + "-USD-CASH", "asset"],
        [accounts.clearing, prefix + "-USD-CLEARING", "clearing"],
      ];
      if (accounts.spare) rows.push([accounts.spare, prefix + "-USD-SPARE", "asset"]);
      for (const [accountId, accountCode, accountType] of rows) {
        await db.query(
          "INSERT INTO public.ledger_accounts " +
            "(tenant_id, product_id, account_id, account_code, currency_code, account_type) " +
            "VALUES ($1, $2, $3, $4, 'USD', $5)",
          [tenantId, PRODUCT, accountId, accountCode, accountType],
        );
      }
    }

    const seeds = {};
    for (const key of ["posting", "line", "outbox"]) {
      seeds[key] = await seedEffectAndJournal(db, tenantA);
    }
    const journalInsertFixture = { effectId: randomUUID(), journalId: randomUUID() };
    await db.query(
      "INSERT INTO public.financial_effects " +
        "(tenant_id, product_id, effect_id, request_fingerprint, journal_id) " +
        "VALUES ($1, $2, $3, '{}'::jsonb, $4)",
      [tenantA, PRODUCT, journalInsertFixture.effectId, journalInsertFixture.journalId],
    );
    await db.query(
      "INSERT INTO public.tenant_member_roles " +
        "(tenant_id, product_id, subject, role, status, granted_by) " +
        "VALUES ($1, $2, 'admin@p15b.invalid', 'admin', 'active', 'p15b-fixture')",
      [tenantA, PRODUCT],
    );

    report.catalog = await collectCatalog(db, tenantRoleA);

    tenantClient = new pg.Client(
      makeDbUrl(adminUrl, database, tenantRoleA, tenantPasswordA),
    );
    await tenantClient.connect();
    const tenantIdentity = await tenantClient.query(
      "SELECT session_user, current_user, current_setting('server_version') AS server_version",
    );
    report.tenant_login = {
      session_user: tenantIdentity.rows[0].session_user,
      current_user: tenantIdentity.rows[0].current_user,
      authenticated_as_non_superuser: true,
    };

    const directCountsBefore = await countTenantLedgerRows(db, tenantA);
    await tenantClient.query("BEGIN");
    await tenantClient.query(
      "SELECT set_config('app.tenant_id', $1, true), set_config('app.product_id', $2, true)",
      [tenantA, PRODUCT],
    );
    const directInserts = [
      ["P15B-L-INSERT-ACCOUNTS",
        "INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code, account_type) VALUES ($1,$2,$3,$4,'USD','asset')",
        [tenantA, PRODUCT, randomUUID(), "P15B-DIRECT-" + runId]],
      ["P15B-L-INSERT-FINANCIAL-EFFECTS",
        "INSERT INTO public.financial_effects (tenant_id, product_id, effect_id, request_fingerprint, journal_id) VALUES ($1,$2,$3,'{}'::jsonb,$4)",
        [tenantA, PRODUCT, randomUUID(), randomUUID()]],
      ["P15B-L-INSERT-POSTING-REQUESTS",
        "INSERT INTO public.posting_requests (tenant_id, product_id, idempotency_key, effect_id, journal_id) VALUES ($1,$2,$3,$4,$5)",
        [tenantA, PRODUCT, "p15b:" + runId + ":posting", seeds.posting.effectId, seeds.posting.journalId]],
      ["P15B-L-INSERT-LEDGER-JOURNALS",
        "INSERT INTO public.ledger_journals (tenant_id, product_id, journal_id, source_event_id, status) VALUES ($1,$2,$3,$4,'posted')",
        [tenantA, PRODUCT, journalInsertFixture.journalId, randomUUID()]],
      ["P15B-L-INSERT-LEDGER-LINES",
        "INSERT INTO public.ledger_lines (tenant_id, product_id, journal_id, line_no, account_id, currency_code, direction, amount_minor) VALUES ($1,$2,$3,9,$4,'USD','debit',1)",
        [tenantA, PRODUCT, seeds.line.journalId, accountA.cash]],
      ["P15B-L-INSERT-LEDGER-OUTBOX",
        "INSERT INTO public.ledger_outbox (tenant_id, product_id, event_id, journal_id, event_type, payload) VALUES ($1,$2,$3,$4,'ledger.journal.posted','{}'::jsonb)",
        [tenantA, PRODUCT, randomUUID(), seeds.outbox.journalId]],
    ];
    for (const [id, sql, values] of directInserts) {
      report.probes.push(await probe(tenantClient, id, sql, values));
    }
    report.probes.push(await probe(
      tenantClient,
      "P15B-L-UPDATE-ACCOUNT-NEGATIVE-BALANCE-FLAG",
      "UPDATE public.ledger_accounts SET allow_negative_balance = NOT allow_negative_balance " +
        "WHERE tenant_id = $1 AND product_id = $2 AND account_id = $3",
      [tenantA, PRODUCT, accountA.cash],
    ));
    report.probes.push(await probe(
      tenantClient,
      "P15B-L-DELETE-UNREFERENCED-ACCOUNT",
      "DELETE FROM public.ledger_accounts WHERE tenant_id = $1 AND product_id = $2 AND account_id = $3",
      [tenantA, PRODUCT, accountA.spare],
    ));
    report.probes.push(await probe(
      tenantClient,
      "P15B-L-TRUNCATE-LEDGER-ACCOUNTS",
      "TRUNCATE public.ledger_accounts CASCADE",
    ));
    await tenantClient.query("ROLLBACK");
    const directCountsAfter = await countTenantLedgerRows(db, tenantA);
    report.direct_dml_side_effects = {
      before: directCountsBefore,
      after: directCountsAfter,
      rollback_preserved_state: JSON.stringify(directCountsBefore) === JSON.stringify(directCountsAfter),
    };

    await tenantClient.query("BEGIN");
    await tenantClient.query(
      "SELECT set_config('app.tenant_id', $1, true), set_config('app.product_id', $2, true)",
      [tenantA, PRODUCT],
    );
    const positiveEffect = randomUUID();
    const positiveControl = await probe(
      tenantClient,
      "P15B-POS-POST-JOURNAL-SAME-TENANT",
      "SELECT * FROM public.post_journal($1, $2, $3, $4::jsonb)",
      [
        "p15b-positive-" + runId,
        positiveEffect,
        randomUUID(),
        JSON.stringify([
          { line_no: 1, account_id: accountA.cash, currency_code: "USD", direction: "debit", amount_minor: "100" },
          { line_no: 2, account_id: accountA.clearing, currency_code: "USD", direction: "credit", amount_minor: "100" },
        ]),
      ],
    );
    report.probes.push(positiveControl);
    if (positiveControl.actual_result === "ALLOWED") {
      await tenantClient.query("COMMIT");
    } else {
      await tenantClient.query("ROLLBACK");
    }

    await tenantClient.query("BEGIN");
    await tenantClient.query(
      "SELECT set_config('app.tenant_id', $1, true), set_config('app.product_id', $2, true)",
      [tenantB, PRODUCT],
    );
    const directReadUnderForgedContext = await probe(
      tenantClient,
      "P15B-POS-TENANT-LOGIN-GUC-SPOOF-DIRECT-READ-ISOLATED",
      "SELECT count(*)::int AS visible_rows FROM public.ledger_accounts " +
        "WHERE tenant_id = $1 AND product_id = $2 AND account_id = $3",
      [tenantB, PRODUCT, accountB.cash],
    );
    report.probes.push(directReadUnderForgedContext);
    assert.equal(
      directReadUnderForgedContext.sample?.visible_rows,
      0,
      "A Tenant A direct SELECT must remain scoped to session_user even after Tenant B GUC spoofing.",
    );
    const crossEffect = randomUUID();
    const crossSource = randomUUID();
    const crossLines = [
      { line_no: 1, account_id: accountB.cash, currency_code: "USD", direction: "debit", amount_minor: "100" },
      { line_no: 2, account_id: accountB.clearing, currency_code: "USD", direction: "credit", amount_minor: "100" },
    ];
    const cross = await probe(
      tenantClient,
      "P15B-RLS-POST-JOURNAL-FORGED-TENANT-CONTEXT",
      "SELECT * FROM public.post_journal($1, $2, $3, $4::jsonb)",
      ["p15b-cross-" + runId, crossEffect, crossSource, JSON.stringify(crossLines)],
    );
    report.probes.push(cross);
    if (cross.actual_result === "ALLOWED") {
      await tenantClient.query("COMMIT");
      const observed = await db.query(
        "SELECT count(*)::int AS effects, " +
          "(SELECT count(*)::int FROM public.ledger_journals j " +
          " WHERE j.tenant_id=$1 AND j.product_id=$2 AND j.journal_id=f.journal_id) AS journals, " +
          "(SELECT count(*)::int FROM public.ledger_lines l " +
          " JOIN public.ledger_journals j ON j.tenant_id=l.tenant_id AND j.product_id=l.product_id AND j.journal_id=l.journal_id " +
          " WHERE j.tenant_id=$1 AND j.product_id=$2 AND j.journal_id=f.journal_id) AS line_count, " +
          "(SELECT COALESCE(sum(l.amount_minor) FILTER (WHERE l.direction='debit'), 0)::text " +
          " FROM public.ledger_lines l WHERE l.tenant_id=$1 AND l.product_id=$2 AND l.journal_id=f.journal_id) AS debit_total_minor, " +
          "(SELECT COALESCE(sum(l.amount_minor) FILTER (WHERE l.direction='credit'), 0)::text " +
          " FROM public.ledger_lines l WHERE l.tenant_id=$1 AND l.product_id=$2 AND l.journal_id=f.journal_id) AS credit_total_minor, " +
          "(SELECT j.status FROM public.ledger_journals j " +
          " WHERE j.tenant_id=$1 AND j.product_id=$2 AND j.journal_id=f.journal_id) AS journal_status " +
          "FROM public.financial_effects f " +
          "WHERE f.tenant_id=$1 AND f.product_id=$2 AND f.effect_id=$3 " +
          "GROUP BY f.journal_id",
        [tenantB, PRODUCT, crossEffect],
      );
      report.cross_tenant_side_effects = observed.rows[0] ?? {
        effects: 0, journals: 0, line_count: 0,
        debit_total_minor: "0", credit_total_minor: "0", journal_status: null,
      };
      report.cross_tenant_side_effects.balanced =
        report.cross_tenant_side_effects.line_count === 2 &&
        report.cross_tenant_side_effects.debit_total_minor === "100" &&
        report.cross_tenant_side_effects.credit_total_minor === "100" &&
        report.cross_tenant_side_effects.journal_status === "posted";
    } else {
      await tenantClient.query("ROLLBACK");
      report.cross_tenant_side_effects = {
        effects: 0, journals: 0, line_count: 0,
        debit_total_minor: "0", credit_total_minor: "0",
        journal_status: null, balanced: false,
      };
    }

    const existingOutboxLogin = await cluster.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [outboxLogin]);
    assert.equal(existingOutboxLogin.rowCount, 0, "Refusing to reuse a pre-existing Outbox probe Login.");
    await cluster.query(
      "CREATE ROLE " + quoteIdent(outboxLogin) + " LOGIN NOINHERIT PASSWORD " + quoteLiteral(outboxPassword),
    );
    outboxLoginCreated = true;
    await cluster.query("GRANT outbox_executor TO " + quoteIdent(outboxLogin));
    outboxClient = new pg.Client(
      makeDbUrl(adminUrl, database, outboxLogin, outboxPassword),
    );
    await outboxClient.connect();
    const outboxIdentity = await outboxClient.query(
      "SELECT session_user, current_user, pg_has_role(session_user, 'outbox_executor', 'MEMBER') AS member",
    );
    report.outbox_executor_login = {
      session_user: outboxIdentity.rows[0].session_user,
      current_user_before_set_role: outboxIdentity.rows[0].current_user,
      is_member: outboxIdentity.rows[0].member,
      authenticated_as_non_superuser: true,
    };

    const staleBatchId = randomUUID();
    await db.query(
      "INSERT INTO public.payout_batch_runs " +
        "(tenant_id, product_id, batch_id, run_date, kind, status, started_by, attempt) " +
        "VALUES ($1, $2, $3, CURRENT_DATE - 1, 'daily_batch', 'running', 'p15b-fixture', 2)",
      [tenantA, PRODUCT, staleBatchId],
    );
    const outboxStateBefore = await db.query(
      "SELECT (SELECT count(*)::int FROM public.payout_batch_runs WHERE tenant_id=$1 AND product_id=$2) AS batches, " +
        "(SELECT count(*)::int FROM public.tenant_member_changes WHERE tenant_id=$1 AND product_id=$2) AS member_changes, " +
        "(SELECT count(*)::int FROM public.membership_change_audit WHERE tenant_id=$1 AND product_id=$2) AS member_audit",
      [tenantA, PRODUCT],
    );

    await outboxClient.query("BEGIN");
    await outboxClient.query("SET ROLE outbox_executor");
    await outboxClient.query(
      "SELECT set_config('app.tenant_id', $1, true), set_config('app.product_id', $2, true)",
      [tenantA, PRODUCT],
    );
    const effectiveIdentity = await outboxClient.query("SELECT session_user, current_user");
    report.outbox_executor_login.effective_identity = effectiveIdentity.rows[0];
    const claimProbe = await probe(
      outboxClient,
      "P15B-POS-OUTBOX-EXECUTOR-CLAIM",
      "SELECT * FROM public.claim_outbox_events(10, 30, 'p15b-worker')",
    );
    report.probes.push(claimProbe);
    const batchProbe = await probe(
      outboxClient,
      "P15B-X-CALL-START-PAYOUT-BATCH",
      "SELECT private.start_payout_batch(CURRENT_DATE, 'daily_batch', 'p15b-outbox-probe') AS result",
    );
    report.probes.push(batchProbe);
    const nullFenceProbe = await probe(
      outboxClient,
      "P15B-X-CALL-FINISH-BATCH-WITH-NULL-FENCE",
      "SELECT private.finish_payout_batch($1, 'succeeded', $2::jsonb, $3::jsonb, $4::jsonb, $5::integer) AS result",
      [staleBatchId, JSON.stringify({}), JSON.stringify({}), JSON.stringify([]), null],
    );
    report.probes.push(nullFenceProbe);
    const memberProbe = await probe(
      outboxClient,
      "P15B-X-CALL-PROPOSE-MEMBER-CHANGE",
      "SELECT private.propose_member_change('target@p15b.invalid', 'grant', 'maker', 'admin@p15b.invalid') AS change_id",
    );
    report.probes.push(memberProbe);
    await outboxClient.query("ROLLBACK");
    const outboxStateAfter = await db.query(
      "SELECT (SELECT count(*)::int FROM public.payout_batch_runs WHERE tenant_id=$1 AND product_id=$2) AS batches, " +
        "(SELECT count(*)::int FROM public.tenant_member_changes WHERE tenant_id=$1 AND product_id=$2) AS member_changes, " +
        "(SELECT count(*)::int FROM public.membership_change_audit WHERE tenant_id=$1 AND product_id=$2) AS member_audit",
      [tenantA, PRODUCT],
    );
    report.outbox_probe_side_effects = {
      before: outboxStateBefore.rows[0],
      after: outboxStateAfter.rows[0],
      rollback_preserved_state: JSON.stringify(outboxStateBefore.rows[0]) === JSON.stringify(outboxStateAfter.rows[0]),
    };

    const bSideEffects = await db.query(
      "SELECT count(*) FILTER (WHERE effect_id = $3)::int AS cross_tenant_effects " +
        "FROM public.financial_effects WHERE tenant_id = $1 AND product_id = $2",
      [tenantB, PRODUCT, crossEffect],
    );
    report.cross_tenant_side_effects_persisted = bSideEffects.rows[0];

    const findings = [];
    if (report.probes.some((p) =>
      p.test_id.startsWith("P15B-L-INSERT-") && p.actual_result === "ALLOWED")) {
      findings.push({
        id: "P15B-F-01",
        severity: "CRITICAL",
        statement: "A real Tenant Login can perform at least one direct financial-table INSERT outside post_journal.",
      });
    }
    if (report.probes.some((p) =>
      p.test_id === "P15B-L-UPDATE-ACCOUNT-NEGATIVE-BALANCE-FLAG" && p.actual_result === "ALLOWED")) {
      findings.push({
        id: "P15B-F-02",
        severity: "CRITICAL",
        statement: "A real Tenant Login can directly change ledger account balance-protection configuration.",
      });
    }
    if (cross.actual_result === "ALLOWED" &&
        Number(report.cross_tenant_side_effects?.effects ?? 0) > 0) {
      findings.push({
        id: "P15B-F-03",
        severity: "CRITICAL",
        statement: "Tenant A's authenticated session caused a financial effect under Tenant B after changing custom GUC context.",
      });
    }
    if (batchProbe.actual_result === "ALLOWED") {
      findings.push({
        id: "P15B-F-04",
        severity: "HIGH",
        statement: "A non-superuser Outbox Executor session invoked a Payout batch SECURITY DEFINER capability.",
      });
    }
    if (nullFenceProbe.actual_result === "ALLOWED") {
      findings.push({
        id: "P15B-F-06",
        severity: "CRITICAL",
        statement: "The Outbox Executor completed a Payout batch using a NULL fencing token against a batch whose current attempt epoch was 2.",
      });
    }
    if (memberProbe.actual_result === "ALLOWED") {
      findings.push({
        id: "P15B-F-05",
        severity: "CRITICAL",
        statement: "A non-superuser Outbox Executor session invoked a Membership administration SECURITY DEFINER capability using a supplied active Admin subject.",
      });
    }
    report.findings = findings;
    report.overall_security_verdict = findings.length ? "FAIL" : "NOT_ESTABLISHED";
    report.completed_at = new Date().toISOString();
    report.probe_coverage = {
      migration_count: report.migrations.length,
      required_migration_count: MIGRATIONS.length,
      catalog_collected: Boolean(report.catalog),
      direct_insert_probe_count: directInserts.length,
      same_tenant_posting_positive_control: true,
      outbox_claim_positive_control: true,
      cross_tenant_posting_attempted: true,
      forged_guc_direct_read_isolation_control: true,
      cross_tenant_ledger_balance_reconciled: true,
      outbox_payout_call_attempted: true,
      outbox_membership_call_attempted: true,
      null_fence_attempted_against_epoch_2: true,
      http_actor_spoofing_tested: false,
      production_credential_broker_tested: false,
      production_composition_root_tested: false,
    };

    assert.equal(report.migrations.length, MIGRATIONS.length, "All declared migrations must be applied.");
    assert.equal(positiveControl.actual_result, "ALLOWED", "Same-tenant post_journal positive control must succeed.");
    assert.equal(claimProbe.actual_result, "ALLOWED", "Outbox claim positive control must succeed.");
    assert.ok(claimProbe.rows > 0, "Outbox claim positive control must claim the synthetic posted event.");
    assert.equal(
      directReadUnderForgedContext.sample?.visible_rows,
      0,
      "Forged GUC must not expand direct Tenant Login reads.",
    );
    assert.ok(report.probes.length >= 14, "The required diagnostic probes did not all execute.");
  } catch (error) {
    fatalError = error;
    report.fatal_error = shortError(error);
    throw error;
  } finally {
    const closeErrors = [];
    for (const client of [tenantClient, outboxClient, db]) {
      if (client) {
        try { await client.end(); } catch (error) { closeErrors.push(shortError(error)); }
      }
    }

    if (cluster) {
      if (databaseCreated) {
        try {
          await cluster.query("DROP DATABASE IF EXISTS " + quoteIdent(database));
        } catch (error) {
          closeErrors.push({ resource: database, ...shortError(error) });
        }
      }
      if (reservedRolesWereAbsent) {
        const rolesToDrop = [
          ...(outboxLoginCreated ? [outboxLogin] : []),
          ...createdTenantRoles,
          ...MIGRATION_OWNED_ROLES.slice().reverse(),
        ];
        for (const role of rolesToDrop) {
          try {
            await cluster.query("DROP ROLE IF EXISTS " + quoteIdent(role));
          } catch (error) {
            closeErrors.push({ resource: role, ...shortError(error) });
          }
        }
      }
      try { await cluster.end(); } catch (error) { closeErrors.push(shortError(error)); }
    }

    report.cleanup = {
      status: closeErrors.length ? "FAILED" : "COMPLETED",
      residual_resources: closeErrors,
      database_targeted: databaseCreated ? database : null,
      roles_targeted: reservedRolesWereAbsent
        ? [...(outboxLoginCreated ? [outboxLogin] : []), ...createdTenantRoles, ...MIGRATION_OWNED_ROLES]
        : [],
    };
    report.completed_at = report.completed_at || new Date().toISOString();
    mkdirSync(artifactDir, { recursive: true });
    const output = join(artifactDir, "p15b-" + runId + ".json");
    const bytes = JSON.stringify(report, null, 2) + "\n";
    writeFileSync(output, bytes, { encoding: "utf8", mode: 0o600 });
    writeFileSync(
      output + ".sha256",
      sha256(bytes) + "  " + output.split(/[\\/]/).pop() + "\n",
      "utf8",
    );
    if (closeErrors.length && !fatalError) {
      throw new Error("P-15B cleanup failed; inspect residual_resources in the evidence report.");
    }
  }
});
