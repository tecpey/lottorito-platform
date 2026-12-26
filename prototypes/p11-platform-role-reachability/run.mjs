import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(resolve(process.cwd(), "package.json"));
const { Client } = require("pg");
const ADMIN_DATABASE_URL = process.env.ADMIN_DATABASE_URL;
if (!ADMIN_DATABASE_URL) throw new Error("ADMIN_DATABASE_URL is required");
const migrationsDir = resolve(process.cwd(), "db/migrations");
const migrationFiles = readdirSync(migrationsDir)
  .filter((name) => /^V[0-9]+__.*\.sql$/.test(name))
  .sort((a, b) => Number(a.match(/^V([0-9]+)/)[1]) - Number(b.match(/^V([0-9]+)/)[1]));
const expectedVersions = [1,2,3,4,5,6,7,8,9,10,12,13,14,15,16];
assert.deepEqual(
  migrationFiles.map((name) => Number(name.match(/^V([0-9]+)/)[1])),
  expectedVersions,
  "Review the migration set before using this pinned diagnostic harness.",
);

const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TENANT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PRODUCT = "lottery";
const PASSWORDS = {
  app: "p11-app-password-only",
  creds: "p11-creds-password-only",
  tenantA: "p11-tenant-a-password-only",
  tenantB: "p11-tenant-b-password-only",
};
const quoteIdent = (value) => '"' + String(value).replaceAll('"', '""') + '"';
const passwordLiteral = (value) => "'" + value.replaceAll("'", "''") + "'";
const admin = new Client({ connectionString: ADMIN_DATABASE_URL });
const findings = [];
const migrationManifest = [];
let app;
let tenantA;
let tenantB;
let creds;

async function connectAs(role, password) {
  const url = new URL(ADMIN_DATABASE_URL);
  url.username = role;
  url.password = password;
  return new Client({ connectionString: url.toString() });
}
async function withTx(client, tenantId, productId, fn) {
  await client.query("BEGIN");
  try {
    await client.query(
      "SELECT set_config('app.tenant_id', $1, true), set_config('app.product_id', $2, true)",
      [tenantId, productId],
    );
    const value = await fn();
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
async function captureError(fn) {
  try { await fn(); return null; } catch (error) { return error; }
}
function record(id, classification, detail) {
  findings.push({ id, classification, detail });
}

await admin.connect();
try {
  const server = await admin.query(
    "SELECT current_setting('server_version') AS version, current_setting('server_version_num') AS version_num, current_setting('createrole_self_grant') AS createrole_self_grant",
  );
  const serverVersion = server.rows[0].version;
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform");
  assert.match(serverVersion, /^18\.7(?:\s|$)/, "Experiment is pinned to PostgreSQL 18.7.");
  const lock = JSON.parse(readFileSync(resolve(process.cwd(), "package-lock.json"), "utf8"));
  const pgVersion = lock.packages?.["node_modules/pg"]?.version ?? "unknown";
  let commit = process.env.GITHUB_SHA ?? "local-unresolved";
  try { commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(); } catch {}
  const manifest = {
    experiment: "LOT-PROT-P11-001",
    database_version: serverVersion,
    database_version_num: server.rows[0].version_num,
    createrole_self_grant: server.rows[0].createrole_self_grant,
    node_version: process.version,
    node_pg_version: pgVersion,
    source_commit: commit,
    source_ref: process.env.GITHUB_HEAD_REF || process.env.GITHUB_REF || "local",
    test_source_sha256: createHash("sha256").update(readFileSync(new URL(import.meta.url))).digest("hex"),
    migrations: [],
    synthetic_only: true,
    production_database_used: false,
    external_network_used: false,
  };

  for (const name of migrationFiles) {
    const sql = readFileSync(resolve(migrationsDir, name), "utf8");
    const sha256 = createHash("sha256").update(sql).digest("hex");
    await admin.query(sql);
    const item = { file: name, sha256 };
    migrationManifest.push(item);
    manifest.migrations.push(item);
  }

  const baseRoleAttributes = await admin.query(
    "SELECT rolname, rolcanlogin, rolsuper, rolcreaterole, rolinherit, rolbypassrls FROM pg_roles WHERE rolname = ANY($1::text[]) ORDER BY rolname",
    [["lottorito_app", "creds_owner", "ledger_executor", "outbox_executor"]],
  );
  const baseRoles = Object.fromEntries(baseRoleAttributes.rows.map((row) => [row.rolname, row]));
  assert.equal(baseRoles.lottorito_app.rolcanlogin, false);
  assert.equal(baseRoles.creds_owner.rolcanlogin, true);
  assert.equal(baseRoles.creds_owner.rolcreaterole, true);
  assert.equal(baseRoles.ledger_executor.rolcanlogin, false);
  assert.equal(baseRoles.outbox_executor.rolcanlogin, false);
  manifest.base_role_attributes = baseRoleAttributes.rows;
  record("P11-CATALOG-02", "OBSERVED", "Before test-only LOGIN changes, lottorito_app, ledger_executor and outbox_executor are NOLOGIN; creds_owner is LOGIN + CREATEROLE + NOINHERIT. The test records this migration-defined baseline before enabling synthetic test logins.");

  await admin.query("ALTER ROLE lottorito_app LOGIN PASSWORD " + passwordLiteral(PASSWORDS.app));
  await admin.query("ALTER ROLE creds_owner PASSWORD " + passwordLiteral(PASSWORDS.creds));
  app = await connectAs("lottorito_app", PASSWORDS.app);
  await app.connect();
  const roleA = (await app.query(
    "SELECT private_creds.provision_tenant_role($1::uuid, $2::text) AS role_name",
    [TENANT_A, PRODUCT],
  )).rows[0].role_name;
  const roleB = (await app.query(
    "SELECT private_creds.provision_tenant_role($1::uuid, $2::text) AS role_name",
    [TENANT_B, PRODUCT],
  )).rows[0].role_name;
  await app.end();
  app = null;

  await admin.query("ALTER ROLE " + quoteIdent(roleA) + " LOGIN PASSWORD " + passwordLiteral(PASSWORDS.tenantA));
  await admin.query("ALTER ROLE " + quoteIdent(roleB) + " LOGIN PASSWORD " + passwordLiteral(PASSWORDS.tenantB));

  const ids = {
    aDebit: randomUUID(), aCredit: randomUUID(), aProtected: randomUUID(),
    bDebit: randomUUID(), bCredit: randomUUID(),
  };
  const accountSeeds = [
    [TENANT_A, ids.aDebit, "A-DEBIT", true],
    [TENANT_A, ids.aCredit, "A-CREDIT", true],
    [TENANT_A, ids.aProtected, "A-PROTECTED", false],
    [TENANT_B, ids.bDebit, "B-DEBIT", true],
    [TENANT_B, ids.bCredit, "B-CREDIT", true],
  ];
  for (const [tenantId, accountId, code, allowNegative] of accountSeeds) {
    await admin.query(
      "INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code, currency_code, account_type, allow_negative_balance, balance_sign) VALUES ($1::uuid, $2, $3::uuid, $4, 'USD', 'asset', $5, 1)",
      [tenantId, PRODUCT, accountId, code, allowNegative],
    );
  }

  tenantA = await connectAs(roleA, PASSWORDS.tenantA);
  tenantB = await connectAs(roleB, PASSWORDS.tenantB);
  creds = await connectAs("creds_owner", PASSWORDS.creds);
  app = await connectAs("lottorito_app", PASSWORDS.app);
  await Promise.all([tenantA.connect(), tenantB.connect(), creds.connect(), app.connect()]);

  const TENANT_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const roleC = (await app.query(
    "SELECT private_creds.provision_tenant_role($1::uuid, $2::text) AS role_name",
    [TENANT_C, PRODUCT],
  )).rows[0].role_name;
  const brokerProvision = await admin.query(
    "SELECT r.rolcanlogin, r.rolsuper, r.rolbypassrls, m.tenant_id::text, m.product_id FROM pg_roles r JOIN private_creds.tenant_role_map m ON m.role_name=r.rolname WHERE r.rolname=$1",
    [roleC],
  );
  assert.equal(brokerProvision.rowCount, 1);
  assert.equal(brokerProvision.rows[0].rolcanlogin, false);
  assert.equal(brokerProvision.rows[0].rolsuper, false);
  assert.equal(brokerProvision.rows[0].rolbypassrls, false);
  assert.equal(brokerProvision.rows[0].tenant_id, TENANT_C);
  assert.equal(brokerProvision.rows[0].product_id, PRODUCT);
  record("P11-BROKER-01", "EXPOSURE_CONFIRMED", "lottorito_app can directly execute the V4 credential-broker provisioning function for an arbitrary Tenant C UUID, creating a NOLOGIN role and tenant_role_map binding. This is provisioning authority/resource and namespace control, not credential takeover or authenticated access to Tenant C.");

  const roleNames = ["lottorito_app", "creds_owner", "ledger_executor", "outbox_executor", roleA, roleB, roleC];
  const roleSnapshot = await admin.query(
    "SELECT rolname, rolcanlogin, rolsuper, rolcreaterole, rolinherit, rolbypassrls FROM pg_roles WHERE rolname = ANY($1::text[]) ORDER BY rolname",
    [roleNames],
  );
  const memberships = await admin.query(
    "SELECT member.rolname AS member_role, granted.rolname AS granted_role, am.admin_option, am.inherit_option, am.set_option, grantor.rolname AS grantor_role FROM pg_auth_members am JOIN pg_roles member ON member.oid = am.member JOIN pg_roles granted ON granted.oid = am.roleid JOIN pg_roles grantor ON grantor.oid = am.grantor WHERE member.rolname = ANY($1::text[]) OR granted.rolname = ANY($1::text[]) ORDER BY member.rolname, granted.rolname",
    [roleNames],
  );
  const roleChecks = await admin.query(
    "SELECT r.rolname, pg_has_role(r.rolname, 'ledger_executor'::name, 'MEMBER') AS ledger_member, pg_has_role(r.rolname, 'ledger_executor'::name, 'USAGE') AS ledger_usage, pg_has_role(r.rolname, 'ledger_executor'::name, 'SET') AS ledger_set, pg_has_role(r.rolname, 'outbox_executor'::name, 'MEMBER') AS outbox_member, pg_has_role(r.rolname, 'outbox_executor'::name, 'SET') AS outbox_set FROM pg_roles r WHERE r.rolname = ANY($1::text[]) ORDER BY r.rolname",
    [["lottorito_app", "creds_owner", roleA, roleB, roleC]],
  );
  const functionSnapshot = await admin.query(
    "SELECT n.nspname AS schema_name, p.proname AS function_name, pg_get_function_identity_arguments(p.oid) AS identity_arguments, owner.rolname AS owner_role, p.proconfig, has_function_privilege('lottorito_app'::name, p.oid, 'EXECUTE') AS app_execute, has_function_privilege($1::name, p.oid, 'EXECUTE') AS tenant_a_execute, has_function_privilege($2::name, p.oid, 'EXECUTE') AS tenant_b_execute, has_function_privilege('ledger_executor'::name, p.oid, 'EXECUTE') AS ledger_executor_execute, has_function_privilege('outbox_executor'::name, p.oid, 'EXECUTE') AS outbox_executor_execute FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace JOIN pg_roles owner ON owner.oid = p.proowner WHERE p.prosecdef ORDER BY n.nspname, p.proname, p.oid",
    [roleA, roleB],
  );
  const tablePrivileges = await admin.query(
    "SELECT r.role_name, t.table_name, has_table_privilege(r.role_name::name, t.table_name::text, 'SELECT') AS can_select, has_table_privilege(r.role_name::name, t.table_name::text, 'INSERT') AS can_insert, has_table_privilege(r.role_name::name, t.table_name::text, 'UPDATE') AS can_update, has_table_privilege(r.role_name::name, t.table_name::text, 'DELETE') AS can_delete FROM unnest($1::text[]) AS r(role_name) CROSS JOIN unnest(ARRAY['public.ledger_accounts','public.financial_effects','public.posting_requests','public.ledger_journals','public.ledger_lines','public.ledger_outbox','public.outbox_delivery_state','public.outbox_requeue_audit']) AS t(table_name) ORDER BY r.role_name, t.table_name",
    [["lottorito_app", roleA, roleB, roleC, "ledger_executor", "outbox_executor", "creds_owner"]],
  );
  const policies = await admin.query(
    "SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('ledger_accounts','financial_effects','posting_requests','ledger_journals','ledger_lines','ledger_outbox','outbox_delivery_state','outbox_requeue_audit') ORDER BY tablename, policyname",
  );
  record("P11-CATALOG-01", "OBSERVED", "Captured role attributes, membership edges, role reachability, SECURITY DEFINER ownership/EXECUTE ACLs, table ACLs and RLS policy composition.");

  const credsMembership = await admin.query(
    "SELECT am.admin_option, am.inherit_option, am.set_option FROM pg_auth_members am JOIN pg_roles member ON member.oid = am.member JOIN pg_roles granted ON granted.oid = am.roleid WHERE member.rolname = 'creds_owner' AND granted.rolname = $1",
    [roleA],
  );
  assert.equal(credsMembership.rowCount, 1);
  assert.deepEqual(credsMembership.rows[0], { admin_option: true, inherit_option: false, set_option: false });
  assert.equal(server.rows[0].createrole_self_grant, "");
  await creds.query("BEGIN");
  await creds.query("GRANT " + quoteIdent(roleA) + " TO creds_owner WITH SET TRUE");
  await creds.query("SET ROLE " + quoteIdent(roleA));
  const selfGrant = (await creds.query("SELECT session_user, current_user")).rows[0];
  assert.equal(selfGrant.session_user, "creds_owner");
  assert.equal(selfGrant.current_user, roleA);
  await creds.query("ROLLBACK");
  const postRollback = await admin.query("SELECT pg_has_role('creds_owner'::name, $1::name, 'SET') AS can_set", [roleA]);
  assert.equal(postRollback.rows[0].can_set, false);
  record("P11-ROLE-01", "EXPOSURE_CONFIRMED", "CREATEROLE provisioning creates an implicit ADMIN membership for creds_owner (ADMIN=true, INHERIT=false, SET=false). creds_owner can grant itself SET=true and successfully SET ROLE to its newly-created Tenant Role; the temporary grant is rolled back.");

  for (const [client, label] of [[tenantA, "Tenant A"], [app, "lottorito_app"]]) {
    for (const executor of ["ledger_executor", "outbox_executor"]) {
      const error = await captureError(() => client.query("SET ROLE " + quoteIdent(executor)));
      assert.equal(error?.code, "42501", label + " must not SET ROLE " + executor + ".");
    }
  }
  const appCapabilities = await admin.query(
    "SELECT has_function_privilege('lottorito_app'::name, 'public.post_journal(text,uuid,uuid,jsonb)'::text, 'EXECUTE') AS post_journal, has_function_privilege('lottorito_app'::name, 'private_creds.provision_tenant_role(uuid,text)'::text, 'EXECUTE') AS provision_tenant, has_function_privilege('lottorito_app'::name, 'public.outbox_delivery_metrics()'::text, 'EXECUTE') AS outbox_metrics, has_function_privilege('lottorito_app'::name, 'public.requeue_dead_outbox_event(uuid,text,text)'::text, 'EXECUTE') AS outbox_requeue",
  );
  assert.deepEqual(appCapabilities.rows[0], { post_journal: true, provision_tenant: true, outbox_metrics: true, outbox_requeue: true });
  const switchError = await captureError(() => tenantA.query("SET ROLE " + quoteIdent(roleB)));
  assert.equal(switchError?.code, "42501");
  const reachability = await admin.query(
    "SELECT pg_has_role($1::name, 'ledger_executor'::name, 'MEMBER') AS member, pg_has_role($1::name, 'ledger_executor'::name, 'SET') AS can_set, pg_has_role($1::name, $2::name, 'SET') AS can_set_tenant_b, has_function_privilege($1::name, 'public.post_journal(text,uuid,uuid,jsonb)'::text, 'EXECUTE') AS post_journal_execute",
    [roleA, roleB],
  );
  assert.deepEqual(reachability.rows[0], { member: false, can_set: false, can_set_tenant_b: false, post_journal_execute: true });
  record("P11-ROLE-02", "NEGATIVE_CONTROL_PASS", "Tenant A and lottorito_app cannot SET ROLE ledger_executor or outbox_executor; Tenant A cannot SET ROLE Tenant B. Tenant A and lottorito_app nevertheless have direct EXECUTE on post_journal; lottorito_app also has broker provisioning and V16 Outbox capabilities.");

  const directRead = await withTx(tenantA, TENANT_B, PRODUCT, async () =>
    (await tenantA.query("SELECT DISTINCT tenant_id::text FROM public.ledger_accounts ORDER BY tenant_id")).rows.map((row) => row.tenant_id),
  );
  assert.deepEqual(directRead, [TENANT_A]);
  record("P11-RLS-01", "NEGATIVE_CONTROL_PASS", "A direct Tenant A SELECT with forged Tenant B GUC remains scoped to Tenant A; the executor GUC policy is not applicable before entering SECURITY DEFINER.");

  const crossTenant = {
    effect: randomUUID(), source: randomUUID(), key: "p11-a-to-b-" + randomUUID(),
  };
  const bLines = [
    { line_no: 1, account_id: ids.bDebit, currency_code: "USD", direction: "debit", amount_minor: "100" },
    { line_no: 2, account_id: ids.bCredit, currency_code: "USD", direction: "credit", amount_minor: "100" },
  ];
  const crossResult = await withTx(tenantA, TENANT_B, PRODUCT, async () =>
    (await tenantA.query(
      "SELECT journal_id::text, duplicate FROM public.post_journal($1, $2::uuid, $3::uuid, $4::jsonb)",
      [crossTenant.key, crossTenant.effect, crossTenant.source, JSON.stringify(bLines)],
    )).rows[0],
  );
  const crossStored = await admin.query(
    "SELECT tenant_id::text FROM public.ledger_journals WHERE journal_id = $1::uuid",
    [crossResult.journal_id],
  );
  assert.equal(crossStored.rowCount, 1);
  assert.equal(crossStored.rows[0].tenant_id, TENANT_B);
  record("P11-RLS-02", "EXPOSURE_CONFIRMED", "Tenant A's direct SELECT is session_user-scoped, but Tenant A can set GUC B and invoke SECURITY DEFINER post_journal; current_user becomes ledger_executor, its permissive GUC policy ORs with the PUBLIC session_user policy, and a balanced journal is written under Tenant B. This contradicts V4's cross-neutralisation comment.");

  const directEffect = randomUUID();
  const directJournal = randomUUID();
  await withTx(tenantA, TENANT_A, PRODUCT, async () => {
    await tenantA.query(
      "INSERT INTO public.financial_effects (tenant_id, product_id, effect_id, request_fingerprint, journal_id) VALUES ($1::uuid, $2, $3::uuid, $4::jsonb, $5::uuid)",
      [TENANT_A, PRODUCT, directEffect, JSON.stringify({ direct_insert: true }), directJournal],
    );
    await tenantA.query(
      "INSERT INTO public.ledger_journals (tenant_id, product_id, journal_id, source_event_id, status) VALUES ($1::uuid, $2, $3::uuid, $4::uuid, 'posted')",
      [TENANT_A, PRODUCT, directJournal, randomUUID()],
    );
  });
  const deniedOverdraft = await captureError(() => withTx(tenantA, TENANT_A, PRODUCT, async () => {
    await tenantA.query(
      "INSERT INTO public.ledger_lines (tenant_id, product_id, journal_id, line_no, account_id, currency_code, direction, amount_minor) VALUES ($1::uuid, $2, $3::uuid, 1, $4::uuid, 'USD', 'credit', 100)",
      [TENANT_A, PRODUCT, directJournal, ids.aProtected],
    );
  }));
  assert.equal(deniedOverdraft?.code, "22023");
  const gateUpdate = await withTx(tenantA, TENANT_A, PRODUCT, async () =>
    tenantA.query(
      "UPDATE public.ledger_accounts SET allow_negative_balance = true WHERE tenant_id=$1::uuid AND product_id=$2 AND account_id=$3::uuid",
      [TENANT_A, PRODUCT, ids.aProtected],
    ),
  );
  assert.equal(gateUpdate.rowCount, 1);
  await withTx(tenantA, TENANT_A, PRODUCT, async () => {
    await tenantA.query(
      "INSERT INTO public.ledger_lines (tenant_id, product_id, journal_id, line_no, account_id, currency_code, direction, amount_minor) VALUES ($1::uuid, $2, $3::uuid, 1, $4::uuid, 'USD', 'credit', 100)",
      [TENANT_A, PRODUCT, directJournal, ids.aProtected],
    );
  });
  const unbalanced = await admin.query(
    "SELECT COUNT(*)::int AS line_count, COALESCE(SUM(amount_minor) FILTER (WHERE direction='debit'),0)::text AS debits, COALESCE(SUM(amount_minor) FILTER (WHERE direction='credit'),0)::text AS credits FROM public.ledger_lines WHERE tenant_id=$1::uuid AND product_id=$2 AND journal_id=$3::uuid",
    [TENANT_A, PRODUCT, directJournal],
  );
  assert.equal(unbalanced.rows[0].line_count, 1);
  assert.equal(unbalanced.rows[0].debits, "0");
  assert.equal(unbalanced.rows[0].credits, "100");
  record("P11-LEDGER-01", "EXPOSURE_CONFIRMED", "Tenant A can directly INSERT financial_effects and ledger_journals, bypassing post_journal; it can UPDATE allow_negative_balance from false to true, then insert a credit-only ledger line with a negative derived balance. V5 correctly rejected the first attempt with SQLSTATE 22023.");

  const events = await admin.query(
    "SELECT event_id::text FROM public.ledger_outbox WHERE tenant_id=$1::uuid AND product_id=$2 AND journal_id=$3::uuid ORDER BY event_id",
    [TENANT_B, PRODUCT, crossResult.journal_id],
  );
  assert.ok(events.rowCount >= 1);
  const eventId = events.rows[0].event_id;
  await admin.query(
    "UPDATE public.outbox_delivery_state SET status='dead', attempts=max_attempts, lease_owner=NULL, lease_token=NULL, lease_until=NULL, published_at=NULL, last_error='synthetic P11 dead-letter fixture' WHERE tenant_id=$1::uuid AND product_id=$2 AND event_id=$3::uuid",
    [TENANT_B, PRODUCT, eventId],
  );
  const outbox = await withTx(app, TENANT_B, PRODUCT, async () => {
    const metrics = (await app.query("SELECT public.outbox_delivery_metrics() AS metrics")).rows[0].metrics;
    const requeue = (await app.query(
      "SELECT public.requeue_dead_outbox_event($1::uuid, $2, $3) AS result",
      [eventId, "caller-asserted-not-authenticated", "synthetic P11 provenance test"],
    )).rows[0].result;
    return { metrics, requeue };
  });
  assert.ok(Number(outbox.metrics.dead) >= 1);
  assert.equal(outbox.requeue.requeued_by, "caller-asserted-not-authenticated");
  const audit = await admin.query(
    "SELECT actor, note FROM public.outbox_requeue_audit WHERE tenant_id=$1::uuid AND product_id=$2 AND event_id=$3::uuid ORDER BY requeued_at DESC LIMIT 1",
    [TENANT_B, PRODUCT, eventId],
  );
  assert.equal(audit.rows[0].actor, "caller-asserted-not-authenticated");
  record("P11-OUTBOX-01", "EXPOSURE_CONFIRMED", "lottorito_app can execute V16 metrics/requeue with a caller-set Tenant B GUC; it reads Tenant B metrics and persists the caller-supplied actor verbatim. This confirms GUC trust and actor-provenance gaps at the SQL boundary, not a production API exploit.");

  const report = {
    ...manifest,
    tenant_roles: { tenant_a: roleA, tenant_b: roleB, tenant_c: roleC },
    broker_provisioning: brokerProvision.rows[0],
    app_capabilities: appCapabilities.rows[0],
    migration_hashes: migrationManifest,
    base_role_attributes: baseRoleAttributes.rows,
    role_attributes: roleSnapshot.rows,
    memberships: memberships.rows,
    role_reachability: roleChecks.rows,
    security_definer_functions: functionSnapshot.rows,
    table_privileges: tablePrivileges.rows,
    rls_policies: policies.rows,
    findings,
    interpretation: "A green run means the harness reproduced the expected current-state exposures and negative controls. It is NOT a security approval, remediation, production credential proof, or release-gate clearance.",
  };
  const serialized = JSON.stringify(report, null, 2);
  const evidenceDir = resolve(process.cwd(), "../evidence/p11");
  mkdirSync(evidenceDir, { recursive: true });
  writeFileSync(resolve(evidenceDir, "p11-report.json"), serialized + "\n");
  writeFileSync(resolve(evidenceDir, "p11-provenance.txt"), [
    "source_commit=" + commit,
    "source_ref=" + manifest.source_ref,
    "test_source_sha256=" + manifest.test_source_sha256,
    "postgresql_server=" + serverVersion,
    "postgresql_server_version_num=" + server.rows[0].version_num,
    "node_version=" + process.version,
    "node_pg_version=" + pgVersion,
    "createrole_self_grant=" + server.rows[0].createrole_self_grant,
    ...migrationManifest.map((item) => item.file + " sha256=" + item.sha256),
  ].join("\n") + "\n");
  console.log(serialized);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      "## LOT-PROT-P11-001 — PostgreSQL role reachability\n\n" +
      "- PostgreSQL: " + serverVersion + "\n" +
      "- Source commit: " + commit + "\n" +
      "- Migrations applied: " + migrationManifest.length + " (V1–V10, V12–V16; V11 absent on this base)\n" +
      "- Exposures reproduced: " + findings.filter((x) => x.classification === "EXPOSURE_CONFIRMED").length + "\n" +
      "- Negative controls: " + findings.filter((x) => x.classification === "NEGATIVE_CONTROL_PASS").length + "\n\n" +
      "A green run reproduces documented exposures; it is not a security pass.\n\n" +
      serialized + "\n");
  }
} finally {
  for (const client of [tenantA, tenantB, creds, app, admin]) {
    if (client) { try { await client.end(); } catch {} }
  }
}
