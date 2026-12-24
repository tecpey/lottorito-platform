import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(resolve(process.cwd(), "package.json"));
const { Client } = require("pg");
const DATABASE_URL = process.env.ADMIN_DATABASE_URL;
if (!DATABASE_URL) throw new Error("ADMIN_DATABASE_URL is required");

const EXPECTED_MIGRATIONS = {
  "V1__tenant_rls_baseline.sql": "251dd71d8853e99db059c6d7a6e52e82a146695fcdab3279fe034865b59acc59",
  "V2__ledger_baseline.sql": "780e0f4711d54cd6faf78f4752412f069b6d8b09f92dded1a7206c301aa58bfc",
  "V3__outbox_delivery_baseline.sql": "d1e849966504dc5ab7d7d2b8c9482390fefacc635c78e3653de19bdcb076e93f",
  "V4__tenant_credential_broker.sql": "d291c263093d1eacaa992fea4bb3a61090a8ab04e8834c685b9b5b49f00ddf35",
  "V5__withdrawal_sufficiency_gate.sql": "c60605ceda173b9ae44fec6eb1335e1db6800aa57556ca609b5800eca05f574f",
  "V6__payout_domain_baseline.sql": "876123ccad023c3825df00e89a934ccd820d7c0d6e948a2f33444b62ca032073",
  "V7__payout_events_and_sweeper.sql": "2263daa5a13b3b8cd40693a6bf58b6f959498ac243601aaaa8dbd753c63779f9",
  "V8__payout_reconciliation.sql": "9f405b9d477a8409081025faa43f83e394c611822a61a6d4920128db2c744fe3",
  "V9__payout_break_resolution.sql": "d0a7b7bd437dd86923a99bd44394f2320714b14aaab5dc17d170aadb360e77a5",
  "V10__payout_batch_runs.sql": "60c30ed3117d86737e2f54b19d60d027b3e964f4bc2256b81871eb5b47978fb3",
  "V12__destination_fingerprint_rehash.sql": "8bdf8a05ad3bc8993eac47fe996aa13a3eebe656f28a48107447bbb90d432567",
  "V13__recon_control_information.sql": "8fa79b42ea49ecf9ea3747fe2c04d2d12106b5a255e11cceeaaf957ee27cd318",
  "V14__batch_lease_takeover.sql": "ceb369aa6b9b9399048ae967d5439d9031c5bf6a7ff5c98069b5eb12c8404b64",
  "V15__resolution_reject_and_note.sql": "bf2b9dfb987178dc23d98af3917231f7abc25b9a5d5fc17d4f22fbe466950477",
  "V16__outbox_observability_and_requeue.sql": "a754f300ba7401b59b5817fca905d46395ef8d865bf317da578ba8684fe4e242"
};
const EXPECTED_PAYOUT_FUNCTIONS = [
  ["private", "apply_break_resolution", "p_resolution_id uuid, p_operator text"],
  ["private", "apply_destination_transition", "p_destination_id uuid, p_event text, p_actor text, p_detail jsonb"],
  ["private", "apply_payout_transition", "p_payout_id uuid, p_event text, p_actor text, p_detail jsonb"],
  ["private", "approve_break_resolution", "p_resolution_id uuid, p_approver text, p_ttl_minutes integer, p_note text"],
  ["private", "finish_payout_batch", "p_batch_id uuid, p_status text, p_stages jsonb, p_counters jsonb, p_oldest jsonb, p_attempt integer"],
  ["private", "flag_payout_escalation", "p_payout_id uuid, p_reason text, p_observed_state text, p_age_seconds bigint, p_detail jsonb"],
  ["private", "propose_break_resolution", "p_break_id uuid, p_decision text, p_trace_ref text, p_evidence jsonb, p_maker text, p_intent_version integer"],
  ["private", "record_payout_recon_run", "p_batch_id uuid, p_recon_run_id uuid, p_rule_version integer, p_scoped integer, p_matched integer, p_pending integer, p_breaks_new integer"],
  ["private", "reject_break_resolution", "p_resolution_id uuid, p_actor text, p_reason text"],
  ["private", "run_payout_reconciliation", "p_run_id uuid, p_rule_version integer"],
  ["private", "start_payout_batch", "p_run_date date, p_kind text, p_started_by text"],
];
const MIGRATION_VERSIONS = [1,2,3,4,5,6,7,8,9,10,12,13,14,15,16];
const migrationDir = resolve(process.cwd(), "db/migrations");
const migrationFiles = readdirSync(migrationDir)
  .filter((name) => /^V[0-9]+__.*\.sql$/.test(name))
  .sort((a,b) => Number(a.match(/^V([0-9]+)/)[1]) - Number(b.match(/^V([0-9]+)/)[1]));
assert.deepEqual(migrationFiles.map((name) => Number(name.match(/^V([0-9]+)/)[1])), MIGRATION_VERSIONS,
  "The P-12 diagnostic is pinned to Main V1-V10 and V12-V16; review before changing this set.");

const client = new Client({ connectionString: DATABASE_URL });
async function connectAs(role, password) {
  const url = new URL(DATABASE_URL);
  url.username = role;
  url.password = password;
  return new Client({ connectionString: url.toString() });
}
const evidenceDir = resolve(process.cwd(), "evidence/p12");
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const report = {
  experiment: "LOT-PROT-P12-001",
  phase: "P12-A+B1-effective-acl-and-direct-invocation",
  safety: { synthetic_only: true, production_database_used: false, production_credentials_used: false, migrations_modified: false },
  source: {},
  database: {},
  migrations: [],
  roles: [],
  memberships: [],
  function_inventory: [],
  function_acl_grants: [],
  schema_acl_grants: [],
  default_function_acls: [],
  role_capabilities: [],
  expected_payout_exposure: [],
  assertions: [],
};

await client.connect();
try {
  const db = (await client.query("SELECT current_database() AS database, current_user AS current_user, current_setting('server_version') AS version, current_setting('server_version_num') AS version_num")).rows[0];
  assert.match(db.version, /^18\.7(?:\s|$)/, "P-12 requires PostgreSQL 18.7.");
  assert.equal(process.version, "v26.13.0", "P-12 requires Node.js 26.13.0.");
  await client.query("CREATE SCHEMA IF NOT EXISTS platform");
  report.database = db;
  const lock = JSON.parse(readFileSync(resolve(process.cwd(), "package-lock.json"), "utf8"));
  const pgVersion = lock.packages?.["node_modules/pg"]?.version ?? "unknown";
  assert.equal(pgVersion, "8.23.1", "P-12 requires the exact locked node-postgres version from P-11.");
  let commit = process.env.GITHUB_SHA ?? "local-unresolved";
  try { commit = execFileSync("git", ["rev-parse","HEAD"], { encoding: "utf8" }).trim(); } catch {}
  report.source = {
    commit,
    ref: process.env.GITHUB_HEAD_REF || process.env.GITHUB_REF || "local",
    node_version: process.version,
    node_pg_version: pgVersion,
    runner_sha256: sha256(readFileSync(new URL(import.meta.url))),
  };

  for (const name of migrationFiles) {
    const sql = readFileSync(resolve(migrationDir,name), "utf8");
    const digest = sha256(sql);
    assert.equal(digest, EXPECTED_MIGRATIONS[name], "Pinned migration checksum mismatch: " + name);
    await client.query(sql);
    report.migrations.push({ file: name, sha256: digest });
  }
  report.assertions.push({ id:"P12-BASELINE-01", result:"PASS", detail:"Exact 15-file Main migration set applied; every file matched its P-11 evidence SHA-256." });

  await client.query('CREATE ROLE p12_tenant_a NOLOGIN');
  await client.query('CREATE ROLE p12_tenant_b NOLOGIN');
  const roleNames = ["PUBLIC","lottorito_app","creds_owner","ledger_executor","outbox_executor","p12_tenant_a","p12_tenant_b"];
  report.roles = (await client.query(
    "SELECT rolname, rolcanlogin, rolsuper, rolcreaterole, rolinherit, rolbypassrls FROM pg_roles WHERE rolname = ANY($1::text[]) ORDER BY rolname",
    [roleNames.filter(x => x !== "PUBLIC")],
  )).rows;
  report.memberships = (await client.query(
    "SELECT member.rolname AS member_role, granted.rolname AS granted_role, am.admin_option, am.inherit_option, am.set_option, grantor.rolname AS grantor_role FROM pg_auth_members am JOIN pg_roles member ON member.oid=am.member JOIN pg_roles granted ON granted.oid=am.roleid JOIN pg_roles grantor ON grantor.oid=am.grantor WHERE member.rolname = ANY($1::text[]) OR granted.rolname = ANY($1::text[]) ORDER BY 1,2",
    [roleNames.filter(x => x !== "PUBLIC")],
  )).rows;

  const functionRows = await client.query(
    `SELECT p.oid::bigint AS oid, n.nspname AS schema_name, p.proname AS function_name,
      pg_get_function_identity_arguments(p.oid) AS identity_arguments,
      owner.rolname AS owner_role, p.proconfig, p.proacl::text AS explicit_acl,
      has_function_privilege('lottorito_app',p.oid,'EXECUTE') AS app_execute,
      has_function_privilege('outbox_executor',p.oid,'EXECUTE') AS outbox_execute,
      has_function_privilege('ledger_executor',p.oid,'EXECUTE') AS ledger_execute,
      has_function_privilege('p12_tenant_a',p.oid,'EXECUTE') AS tenant_a_execute,
      has_function_privilege('p12_tenant_b',p.oid,'EXECUTE') AS tenant_b_execute
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    JOIN pg_roles owner ON owner.oid=p.proowner
    WHERE p.prosecdef ORDER BY n.nspname,p.proname,p.oid`,
  );
  report.function_inventory = functionRows.rows;

  const functionAcl = await client.query(
    `SELECT n.nspname AS schema_name, p.proname AS function_name,
      pg_get_function_identity_arguments(p.oid) AS identity_arguments,
      CASE WHEN acl.grantee=0 THEN 'PUBLIC' ELSE grantee.rolname END AS grantee,
      grantor.rolname AS grantor, acl.privilege_type, acl.is_grantable,
      p.proacl::text AS explicit_acl,
      has_function_privilege('outbox_executor',p.oid,'EXECUTE') AS outbox_effective,
      has_function_privilege('lottorito_app',p.oid,'EXECUTE') AS app_effective,
      has_function_privilege('p12_tenant_a',p.oid,'EXECUTE') AS tenant_a_effective
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl
    LEFT JOIN pg_roles grantee ON grantee.oid=acl.grantee
    JOIN pg_roles grantor ON grantor.oid=acl.grantor
    WHERE p.prosecdef AND acl.privilege_type='EXECUTE'
    ORDER BY n.nspname,p.proname,grantee.rolname NULLS FIRST,grantor.rolname`,
  );
  report.function_acl_grants = functionAcl.rows;

  const schemaAcl = await client.query(
    `SELECT n.nspname AS schema_name,
      CASE WHEN acl.grantee=0 THEN 'PUBLIC' ELSE grantee.rolname END AS grantee,
      grantor.rolname AS grantor, acl.privilege_type, acl.is_grantable,
      has_schema_privilege('outbox_executor',n.oid,'USAGE') AS outbox_usage,
      has_schema_privilege('lottorito_app',n.oid,'USAGE') AS app_usage,
      has_schema_privilege('p12_tenant_a',n.oid,'USAGE') AS tenant_a_usage
    FROM pg_namespace n
    CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl,acldefault('n',n.nspowner))) acl
    LEFT JOIN pg_roles grantee ON grantee.oid=acl.grantee
    JOIN pg_roles grantor ON grantor.oid=acl.grantor
    WHERE n.nspname IN ('public','private','private_creds')
      AND acl.privilege_type='USAGE'
    ORDER BY n.nspname,grantee.rolname NULLS FIRST,grantor.rolname`,
  );
  report.schema_acl_grants = schemaAcl.rows;

  const defaults = await client.query(
    `SELECT owner.rolname AS owner_role, COALESCE(n.nspname,'<global>') AS schema_name,
      d.defaclobjtype, acl.privilege_type,
      CASE WHEN acl.grantee=0 THEN 'PUBLIC' ELSE grantee.rolname END AS grantee,
      grantor.rolname AS grantor, acl.is_grantable
    FROM pg_default_acl d JOIN pg_roles owner ON owner.oid=d.defaclrole
    LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace
    CROSS JOIN LATERAL aclexplode(d.defaclacl) acl
    LEFT JOIN pg_roles grantee ON grantee.oid=acl.grantee
    JOIN pg_roles grantor ON grantor.oid=acl.grantor
    WHERE d.defaclobjtype='f'
    ORDER BY owner.rolname,schema_name,grantee.rolname NULLS FIRST,acl.privilege_type`,
  );
  report.default_function_acls = defaults.rows;

  const capabilityRows = await client.query(
    `SELECT r.rolname,
      has_schema_privilege(r.rolname,'private','USAGE') AS private_usage,
      has_schema_privilege(r.rolname,'private_creds','USAGE') AS private_creds_usage,
      pg_has_role(r.rolname,'ledger_executor','MEMBER') AS ledger_member,
      pg_has_role(r.rolname,'ledger_executor','USAGE') AS ledger_usage,
      pg_has_role(r.rolname,'ledger_executor','SET') AS ledger_set,
      pg_has_role(r.rolname,'outbox_executor','MEMBER') AS outbox_member,
      pg_has_role(r.rolname,'outbox_executor','USAGE') AS outbox_usage,
      pg_has_role(r.rolname,'outbox_executor','SET') AS outbox_set
    FROM pg_roles r WHERE r.rolname=ANY($1::text[]) ORDER BY r.rolname`,
    [roleNames.filter(x => x !== "PUBLIC")],
  );
  report.role_capabilities = capabilityRows.rows;

  const capabilityByRole = Object.fromEntries(capabilityRows.rows.map(row => [row.rolname, row]));
  const privateSchemaUsage = {
    ledger_executor: capabilityByRole.ledger_executor.private_usage,
    outbox_executor: capabilityByRole.outbox_executor.private_usage,
    lottorito_app: capabilityByRole.lottorito_app.private_usage,
    tenant_a: capabilityByRole.p12_tenant_a.private_usage,
    tenant_b: capabilityByRole.p12_tenant_b.private_usage,
  };
  const expected = EXPECTED_PAYOUT_FUNCTIONS.map(([schema,name,args]) => {
    const fn = functionRows.rows.find(row => row.schema_name===schema && row.function_name===name && row.identity_arguments===args);
    assert.ok(fn, "Expected pinned Payout SECURITY DEFINER function missing: " + schema + "." + name + "(" + args + ")");
    const grants = functionAcl.rows.filter(row => row.schema_name===schema && row.function_name===name && row.identity_arguments===args);
    const publicExecute = grants.some(row => row.grantee==="PUBLIC" && row.privilege_type==="EXECUTE");
    const functionExecute = {
      ledger_executor: fn.ledger_execute,
      outbox_executor: fn.outbox_execute,
      lottorito_app: fn.app_execute,
      tenant_a: fn.tenant_a_execute,
      tenant_b: fn.tenant_b_execute,
    };
    const directlyCallable = Object.fromEntries(Object.entries(functionExecute).map(([role, allowed]) => [
      role, allowed && privateSchemaUsage[role],
    ]));
    report.expected_payout_exposure.push({
      schema, name, identity_arguments:args, public_execute:publicExecute,
      function_execute:functionExecute, private_schema_usage:privateSchemaUsage,
      directly_callable:directlyCallable,
    });
    assert.equal(publicExecute,true,"Expected Main baseline PUBLIC EXECUTE exposure missing: "+name);
    for (const [role, allowed] of Object.entries(functionExecute)) {
      assert.equal(allowed,true,"Expected function-level EXECUTE missing for "+role+": "+name);
    }
    assert.equal(directlyCallable.ledger_executor,true,"ledger_executor should resolve and execute "+name);
    assert.equal(directlyCallable.outbox_executor,true,"outbox_executor should resolve and execute "+name);
    assert.equal(directlyCallable.lottorito_app,false,"lottorito_app must not resolve private."+name+" without private schema USAGE");
    assert.equal(directlyCallable.tenant_a,false,"Synthetic Tenant A must not resolve private."+name+" without private schema USAGE");
    assert.equal(directlyCallable.tenant_b,false,"Synthetic Tenant B must not resolve private."+name+" without private schema USAGE");
    return {name,publicExecute,functionExecute,directlyCallable};
  });
  assert.equal(expected.length,11);
  report.assertions.push({
    id:"P12-ACL-01", result:"EXPECTED_EXPOSURE_REPRODUCED",
    detail:"All 11 pinned private Payout SECURITY DEFINER functions have PUBLIC EXECUTE. Function-level EXECUTE is inherited by outbox_executor, lottorito_app and synthetic Tenant A/B roles; this does not by itself establish callability.",
  });
  report.assertions.push({
    id:"P12-SCHEMA-01", result:"CALLABILITY_BOUNDARY_CONFIRMED",
    detail:"private schema USAGE is granted to ledger_executor and outbox_executor, but not lottorito_app or the synthetic Tenant A/B roles. Combining function EXECUTE with schema USAGE shows direct name-resolution capability only for ledger_executor and outbox_executor.",
  });

  // Negative resolution controls prove that function-level EXECUTE alone is insufficient.
  const schemaNegativeTests = [];
  for (const [role,password] of [
    ["lottorito_app","p12-app-only-disposable"],
    ["p12_tenant_a","p12-tenant-a-only-disposable"],
  ]) {
    await client.query("ALTER ROLE "+role+" LOGIN PASSWORD '"+password+"'");
    const probe = await connectAs(role,password);
    await probe.connect();
    try {
      const identity = (await probe.query("SELECT session_user,current_user")).rows[0];
      let sqlstate = null;
      try {
        await probe.query("SELECT private.start_payout_batch(CURRENT_DATE,'daily_batch','p12-schema-negative')");
      } catch (error) {
        sqlstate = error.code ?? null;
      }
      assert.equal(sqlstate,"42501",role+" must be denied at private schema resolution without USAGE.");
      schemaNegativeTests.push({role,identity,expected_sqlstate:"42501",observed_sqlstate:sqlstate});
    } finally {
      await probe.end();
    }
  }
  report.schema_resolution_negative_tests = schemaNegativeTests;
  report.assertions.push({
    id:"P12-RESOLUTION-NEGATIVE-01", result:"DENIED_AS_EXPECTED",
    detail:"Disposable LOGIN sessions for lottorito_app and synthetic p12_tenant_a have function-level EXECUTE but no private schema USAGE; direct private.start_payout_batch resolution is denied with SQLSTATE 42501.",
  });

  // Phase B1: direct invocation of a real Payout SECURITY DEFINER function.
  // LOGIN is enabled only in this disposable database, after baseline capture.
  const baselineOutbox = report.roles.find(role => role.rolname === "outbox_executor");
  assert.ok(baselineOutbox, "outbox_executor baseline role must be present");
  assert.equal(baselineOutbox.rolcanlogin, false, "Migration baseline must keep outbox_executor NOLOGIN");
  await client.query("ALTER ROLE outbox_executor LOGIN PASSWORD 'p12-outbox-only-disposable'");
  const worker = await connectAs("outbox_executor", "p12-outbox-only-disposable");
  await worker.connect();
  const invocation = {
    session_role: null,
    set_role_ledger_executor_sqlstate: null,
    direct_table_select_sqlstate: null,
    function: "private.start_payout_batch(date,text,text)",
    function_owner: functionRows.rows.find(row => row.schema_name === "private" && row.function_name === "start_payout_batch")?.owner_role ?? null,
    tenant_calls: [],
    rollback_verified: false,
  };
  try {
    const identity = (await worker.query("SELECT session_user, current_user")).rows[0];
    invocation.session_role = identity;
    assert.deepEqual(identity, { session_user: "outbox_executor", current_user: "outbox_executor" });
    assert.equal(invocation.function_owner, "ledger_owner");

    try {
      await worker.query("SET ROLE ledger_executor");
    } catch (error) {
      invocation.set_role_ledger_executor_sqlstate = error.code ?? null;
    }
    assert.equal(invocation.set_role_ledger_executor_sqlstate, "42501",
      "Outbox Executor must not SET ROLE ledger_executor; direct EXECUTE is tested separately.");

    const runDate = (await worker.query("SELECT CURRENT_DATE::text AS run_date")).rows[0].run_date;
    await worker.query("BEGIN");
    for (const [label, tenantId] of [
      ["tenant_a", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"],
      ["tenant_b", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"],
    ]) {
      await worker.query(
        "SELECT set_config('app.tenant_id',$1,true), set_config('app.product_id',$2,true)",
        [tenantId, "lottery"],
      );
      const first = (await worker.query(
        "SELECT private.start_payout_batch($1::date,$2::text,$3::text) AS result",
        [runDate, "daily_batch", "p12-synthetic-outbox"],
      )).rows[0].result;
      assert.equal(first.status, "running");
      assert.equal(first.existing, false);
      assert.match(first.batchId, /^[0-9a-f-]{36}$/i);

      const replay = (await worker.query(
        "SELECT private.start_payout_batch($1::date,$2::text,$3::text) AS result",
        [runDate, "daily_batch", "p12-synthetic-outbox"],
      )).rows[0].result;
      assert.equal(replay.status, "running");
      assert.equal(replay.existing, true);
      assert.equal(replay.batchId, first.batchId);
      invocation.tenant_calls.push({
        tenant: label, tenant_id: tenantId, first_result: first,
        idempotent_replay_result: replay,
      });
    }

    try {
      await worker.query("SELECT count(*) FROM public.payout_batch_runs");
    } catch (error) {
      invocation.direct_table_select_sqlstate = error.code ?? null;
    }
    assert.equal(invocation.direct_table_select_sqlstate, "42501",
      "Outbox Executor must not have direct SELECT on payout_batch_runs.");

    await worker.query("ROLLBACK");
    const persisted = await client.query(
      "SELECT count(*)::integer AS count FROM public.payout_batch_runs WHERE tenant_id = ANY($1::uuid[]) AND product_id='lottery' AND run_date=$2::date AND kind='daily_batch'",
      [["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"], runDate],
    );
    assert.equal(persisted.rows[0].count, 0, "No synthetic Payout batch may survive the rollback.");
    invocation.rollback_verified = true;
    report.direct_invocation = invocation;
    report.assertions.push({
      id: "P12-DIRECT-01",
      result: "DIRECT_INVOCATION_CONFIRMED_ROLLED_BACK",
      detail: "A test-only LOGIN session as outbox_executor directly invoked private.start_payout_batch for synthetic Tenant A and B contexts; each call created a running batch and idempotent replay returned the same batch. SET ROLE ledger_executor and direct table SELECT were denied. The enclosing transaction was rolled back and no batch rows persisted.",
    });
  } finally {
    try { await worker.query("ROLLBACK"); } catch {}
    await worker.end();
  }


  mkdirSync(evidenceDir,{recursive:true});
  writeFileSync(resolve(evidenceDir,"p12-report.json"),JSON.stringify(report,null,2)+"\n");
  writeFileSync(resolve(evidenceDir,"p12-provenance.txt"),[
    "LOT-PROT-P12-001",
    "Phase: P12-A effective ACL attribution + P12-B1 direct invocation",
    "Source commit: "+commit,
    "PostgreSQL: "+db.version+" ("+db.version_num+")",
    "Node.js: "+process.version,
    "node-postgres: "+pgVersion,
    "Runner SHA-256: "+report.source.runner_sha256,
    "Migration set: "+report.migrations.length+" files; exact SHA-256 pinned to P-11 evidence",
    "Payout PUBLIC EXECUTE ACLs reproduced: "+report.expected_payout_exposure.length,
    "Direct function callability evaluated with schema USAGE: yes",
    "Production database/credentials used: no",
    "This is diagnostic evidence, not a remediation or production approval.",
    "",
  ].join("\n"));
  console.log(JSON.stringify({experiment:report.experiment,phase:report.phase,assertions:report.assertions,migrations:report.migrations.length,payoutFunctions:report.expected_payout_exposure.length,directInvocation:report.direct_invocation?.tenant_calls?.length ?? 0},null,2));
} finally {
  await client.end();
}
