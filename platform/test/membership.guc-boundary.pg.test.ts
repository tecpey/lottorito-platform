/**
 * LOT-SEC-MEMBER-GUC-CHAR-001 — diagnostic only.
 *
 * Applies the COMPLETE migration directory on a fresh real PostgreSQL
 * database, then connects as a real per-tenant LOGIN provisioned through
 * V4/V25/V31. It characterizes whether a Tenant-A database principal can
 * forge Tenant-B GUCs and invoke V18/V23 SECURITY DEFINER membership
 * functions after V32 changed direct table RLS to session_user identity.
 *
 * A passing assertion intentionally records the unsafe behavior. It is
 * NOT a security acceptance test and must be inverted after a reviewed fix.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { randomBytes, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(HERE, "..", "..", "db", "migrations");
const MIG = (name: string) => readFileSync(join(MIGRATIONS_DIR, name), "utf8");
const MIGRATIONS = readdirSync(MIGRATIONS_DIR)
  .filter((name) => /^V\d+__.*\.sql$/.test(name))
  .sort((a, b) => Number(a.slice(1, a.indexOf("__"))) - Number(b.slice(1, b.indexOf("__"))));

const PB_HOST = process.env.PB_REAL_SOCKET || "/workspace/pgdata/lottorito-pg";
const ADMIN: pg.ClientConfig = { host: PB_HOST, user: "postgres", database: "postgres" };
const PRODUCT = "affiliate_agent";

test("TENANT-GUC-01 CHARACTERIZATION: Tenant-A LOGIN can mutate Tenant-B Membership and Payout through SECURITY DEFINER functions", { timeout: 90000 }, async (t) => {
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const dbName = "mbg_" + Date.now() + "_" + randomUUID().replace(/-/g, "").slice(0, 8);
  const adminB1 = "mbg-admin-1-" + randomUUID() + "@example.test";
  const adminB2 = "mbg-admin-2-" + randomUUID() + "@example.test";
  const attacker = "mbg-attacker-" + randomUUID() + "@example.test";
  const passwordA = randomBytes(32).toString("base64url");
  let roleA: string | undefined;
  let roleA2: string | undefined;
  let roleB: string | undefined;
  let management: pg.Client | undefined;
  let tenantClient: pg.Client | undefined;
  let credsClient: pg.Client | undefined;

  const root = new pg.Client(ADMIN);
  await root.connect();
  try {
    await root.query('CREATE DATABASE "' + dbName + '"');
  } finally {
    await root.end();
  }

  try {
    management = new pg.Client({ ...ADMIN, database: dbName });
    await management.connect();
    await management.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
    for (const migration of MIGRATIONS) {
      await management.query(MIG(migration));
    }

    await management.query(
      "INSERT INTO platform.tenants (id, legal_name) VALUES ($1, $2), ($3, $4)",
      [tenantA, "MEM-GUC Tenant A", tenantB, "MEM-GUC Tenant B"],
    );

    roleA = String((await management.query(
      "SELECT private_creds.provision_tenant_role($1, $2) AS role", [tenantA, PRODUCT],
    )).rows[0].role);
    roleB = String((await management.query(
      "SELECT private_creds.provision_tenant_role($1, $2) AS role", [tenantB, PRODUCT],
    )).rows[0].role);

    await management.query(
      "SELECT private_creds.issue_tenant_credential($1, $2, $3)",
      [tenantA, PRODUCT, passwordA],
    );

    roleA2 = String((await management.query(
      "SELECT private_creds.provision_tenant_role($1, $2) AS role", [tenantA, "lottery"],
    )).rows[0].role);

    // Capture the effective migration-defined principal baseline in the TAP
    // artifact; deployment-specific external role grants still require review.
    const principalNames = [
      "lottorito_app", "ledger_executor", "outbox_executor",
      "ledger_owner", "outbox_owner", "creds_owner", roleA, roleA2, roleB,
    ];
    const principals = await management.query(
      "SELECT rolname, rolcanlogin, rolcreaterole, rolinherit, rolsuper " +
      "FROM pg_roles WHERE rolname = ANY($1::text[]) ORDER BY rolname",
      [principalNames],
    );
    const principalByName = new Map(principals.rows.map((row) => [row.rolname, row]));
    assert.equal(principalByName.get("lottorito_app")?.rolcanlogin, false);
    assert.equal(principalByName.get("ledger_executor")?.rolcanlogin, false);
    assert.equal(principalByName.get("outbox_executor")?.rolcanlogin, false);
    assert.equal(principalByName.get("creds_owner")?.rolcanlogin, true);
    assert.equal(principalByName.get("creds_owner")?.rolcreaterole, true);
    assert.equal(principalByName.get("creds_owner")?.rolinherit, false);
    assert.equal(principalByName.get(roleA!)?.rolcanlogin, true);
    assert.equal(principalByName.get(roleA2!)?.rolcanlogin, false);
    assert.equal(principalByName.get(roleB!)?.rolcanlogin, false);

    const memberships = await management.query(
      "SELECT member.rolname AS member, granted.rolname AS granted_role, " +
      "m.admin_option, m.set_option, m.inherit_option " +
      "FROM pg_auth_members m " +
      "JOIN pg_roles member ON member.oid = m.member " +
      "JOIN pg_roles granted ON granted.oid = m.roleid " +
      "WHERE member.rolname = 'creds_owner' AND granted.rolname = ANY($1::text[]) " +
      "ORDER BY member.rolname, granted.rolname",
      [[roleA, roleA2, roleB]],
    );
    const createroleSetting = await management.query("SHOW createrole_self_grant");
    t.diagnostic("Principal inventory: " + JSON.stringify(principals.rows));
    t.diagnostic("createrole_self_grant: " + JSON.stringify(createroleSetting.rows[0]));
    t.diagnostic("creds_owner tenant-role memberships: " + JSON.stringify(memberships.rows));
    assert.equal(memberships.rows.length, 3,
      "PostgreSQL CREATEROLE must expose the creator's ADMIN-only membership on each role it creates");
    assert.ok(memberships.rows.every((row) =>
      row.admin_option === true && row.set_option === false && row.inherit_option === false),
      "creator membership must be ADMIN-only by default, without SET or INHERIT");

    // ADMIN OPTION is still powerful: creds_owner can grant itself SET and
    // assume a tenant role. Prove this with a real non-superuser LOGIN.
    credsClient = new pg.Client({ ...ADMIN, database: dbName, user: "creds_owner" });
    await credsClient.connect();
    const creatorIdentity = await credsClient.query("SELECT session_user, current_user");
    assert.equal(creatorIdentity.rows[0].session_user, "creds_owner");
    assert.equal(creatorIdentity.rows[0].current_user, "creds_owner");
    await credsClient.query('GRANT "' + roleA + '" TO creds_owner WITH SET TRUE');
    await credsClient.query('SET ROLE "' + roleA + '"');
    const assumedIdentity = await credsClient.query("SELECT session_user, current_user");
    assert.equal(assumedIdentity.rows[0].session_user, "creds_owner");
    assert.equal(assumedIdentity.rows[0].current_user, roleA,
      "creds_owner ADMIN OPTION permits it to grant itself SET and assume a tenant role");
    await credsClient.query("RESET ROLE");
    await credsClient.end();
    credsClient = undefined;

    // Two active Tenant-B admins make it possible to complete the normal
    // maker-checker lifecycle while every DB call authenticates as Tenant A.
    await management.query(
      "INSERT INTO public.tenant_member_roles " +
      "(tenant_id, product_id, subject, role, status, granted_by) " +
      "VALUES ($1, $2, $3, 'admin', 'active', 'bootstrap'), " +
      "($1, $2, $4, 'admin', 'active', 'bootstrap')",
      [tenantB, PRODUCT, adminB1, adminB2],
    );

    // CI uses TCP + trust authentication, so this is a real non-superuser
    // LOGIN connection. Local Unix-socket runs use SET SESSION AUTHORIZATION
    // only as a diagnostic fallback; the CI matrix is the authoritative login path.
    const actualLogin = !String(PB_HOST).startsWith("/");
    tenantClient = new pg.Client({
      ...ADMIN,
      database: dbName,
      ...(actualLogin ? { user: roleA, password: passwordA } : {}),
      application_name: "mem_guc_tenant_a_spoof",
    });
    await tenantClient.connect();
    if (!actualLogin) await tenantClient.query('SET SESSION AUTHORIZATION "' + roleA + '"');

    const authenticated = await tenantClient.query(
      "SELECT session_user, current_user, private_creds.resolve_tenant_id() AS authenticated_tenant",
    );
    assert.equal(authenticated.rows[0].session_user, roleA);
    assert.equal(authenticated.rows[0].current_user, roleA);
    assert.equal(authenticated.rows[0].authenticated_tenant, tenantA);

    await tenantClient.query("BEGIN");
    await tenantClient.query(
      "SELECT set_config('app.tenant_id', $1, true), set_config('app.product_id', $2, true)",
      [tenantB, PRODUCT],
    );

    const stillA = await tenantClient.query(
      "SELECT session_user, private_creds.resolve_tenant_id() AS authenticated_tenant",
    );
    assert.equal(stillA.rows[0].session_user, roleA);
    assert.equal(stillA.rows[0].authenticated_tenant, tenantA);

    // Characterization sequence: all three SECURITY DEFINER functions are
    // callable by the V31-provisioned Tenant-A role. Their Actor parameters
    // are claimed Tenant-B admins; their definer-owned RLS checks use GUC B.
    const proposed = await tenantClient.query(
      "SELECT private.propose_member_change($1, 'grant', 'admin', $2) AS change_id",
      [attacker, adminB1],
    );
    const changeId = String(proposed.rows[0].change_id);

    await tenantClient.query(
      "SELECT private.approve_member_change($1, $2, 60)",
      [changeId, adminB2],
    );
    await tenantClient.query(
      "SELECT private.apply_member_change($1, $2)",
      [changeId, adminB1],
    );
    await tenantClient.query("COMMIT");

    const resultingMembership = await management.query(
      "SELECT status FROM public.tenant_member_roles " +
      "WHERE tenant_id = $1 AND product_id = $2 AND subject = $3 AND role = 'admin'",
      [tenantB, PRODUCT, attacker],
    );
    assert.equal(
      resultingMembership.rows[0]?.status,
      "active",
      "CHARACTERIZATION: Tenant-A LOGIN has created an active Tenant-B admin",
    );

    const audit = await management.query(
      "SELECT event, actor, detail->>'session_user' AS session_user " +
      "FROM public.membership_change_audit " +
      "WHERE tenant_id = $1 AND product_id = $2 AND change_id = $3 " +
      "ORDER BY occurred_at, event",
      [tenantB, PRODUCT, changeId],
    );
    assert.deepEqual(audit.rows.map((row) => row.event), ["proposed", "approved", "consumed"]);
    assert.ok(audit.rows.every((row) => row.session_user === roleA),
      "audit should expose the mismatch: authenticated Tenant A vs claimed Tenant-B actors");
    assert.deepEqual(audit.rows.map((row) => row.actor), [adminB1, adminB2, adminB1]);

    // The same GUC/SECURITY DEFINER boundary exists on the V30 payout
    // surface: direct Tenant-A SELECT is session_user-scoped by V32, but the
    // definer-owned transition function still evaluates the owner GUC policy.
    const destinationId = randomUUID();
    const fingerprint = "c".repeat(64);
    await management.query(
      "INSERT INTO public.payout_destinations " +
      "(tenant_id, product_id, destination_id, holder_ref, kind, network, currency_code, details, fingerprint) " +
      "VALUES ($1, $2, $3, 'holder-b', 'bank', 'ACH', 'USD', $4::jsonb, $5)",
      [tenantB, PRODUCT, destinationId, JSON.stringify({ account: "test-only" }), fingerprint],
    );

    await tenantClient.query("BEGIN");
    await tenantClient.query(
      "SELECT set_config('app.tenant_id', $1, true), set_config('app.product_id', $2, true)",
      [tenantB, PRODUCT],
    );
    const directPayoutRead = await tenantClient.query(
      "SELECT destination_id FROM public.payout_destinations WHERE tenant_id = $1",
      [tenantB],
    );
    assert.equal(directPayoutRead.rows.length, 0,
      "V32 direct payout RLS must hide Tenant-B destinations from Tenant-A");

    // Complete a privileged destination lifecycle for Tenant B while the
    // authenticated database principal remains Tenant A.
    const payoutSteps = [
      { event: "verify", actor: "tenant-a-verifier" },
      { event: "approve", actor: "tenant-a-approver" },
      { event: "revoke", actor: "tenant-a-intruder" },
    ];
    for (const step of payoutSteps) {
      const result = await tenantClient.query(
        "SELECT private.apply_destination_transition($1, $2, $3, '{}'::jsonb) AS state",
        [destinationId, step.event, step.actor],
      );
      assert.ok(["pending_verification", "approved", "revoked"].includes(result.rows[0].state));
    }
    await tenantClient.query("COMMIT");

    const destinationAfter = await management.query(
      "SELECT status FROM public.payout_destinations WHERE tenant_id = $1 AND product_id = $2 AND destination_id = $3",
      [tenantB, PRODUCT, destinationId],
    );
    assert.equal(destinationAfter.rows[0]?.status, "revoked",
      "CHARACTERIZATION: Tenant-A LOGIN has verified, approved, and revoked Tenant-B's destination");
    const payoutAudit = await management.query(
      "SELECT event, actor FROM public.payout_destination_transitions " +
      "WHERE tenant_id = $1 AND product_id = $2 AND destination_id = $3 ORDER BY seq",
      [tenantB, PRODUCT, destinationId],
    );
    assert.deepEqual(payoutAudit.rows.map((row) => row.event), ["verify", "approve", "revoke"]);
    assert.deepEqual(payoutAudit.rows.map((row) => row.actor),
      ["tenant-a-verifier", "tenant-a-approver", "tenant-a-intruder"]);

    // Cross-product characterization: the same Tenant-A LOGIN is bound by
    // session_user to affiliate_agent, but a forged product GUC selects the
    // same tenant's lottery domain for SECURITY DEFINER membership functions.
    const productAdmin1 = "lottery-admin-1-" + randomUUID() + "@example.test";
    const productAdmin2 = "lottery-admin-2-" + randomUUID() + "@example.test";
    const productAttacker = "lottery-attacker-" + randomUUID() + "@example.test";
    await management.query(
      "INSERT INTO public.tenant_member_roles " +
      "(tenant_id, product_id, subject, role, status, granted_by) " +
      "VALUES ($1, 'lottery', $2, 'admin', 'active', 'bootstrap'), " +
      "($1, 'lottery', $3, 'admin', 'active', 'bootstrap')",
      [tenantA, productAdmin1, productAdmin2],
    );

    await tenantClient.query("BEGIN");
    await tenantClient.query(
      "SELECT set_config('app.tenant_id', $1, true), set_config('app.product_id', 'lottery', true)",
      [tenantA],
    );
    const productIdentity = await tenantClient.query(
      "SELECT session_user, private_creds.resolve_tenant_id() AS tenant_id, " +
      "private_creds.resolve_product_id() AS product_id",
    );
    assert.equal(productIdentity.rows[0].session_user, roleA);
    assert.equal(productIdentity.rows[0].tenant_id, tenantA);
    assert.equal(productIdentity.rows[0].product_id, PRODUCT,
      "database identity remains bound to affiliate_agent despite forged lottery GUC");

    const productProposed = await tenantClient.query(
      "SELECT private.propose_member_change($1, 'grant', 'admin', $2) AS change_id",
      [productAttacker, productAdmin1],
    );
    const productChangeId = String(productProposed.rows[0].change_id);
    await tenantClient.query(
      "SELECT private.approve_member_change($1, $2, 60)",
      [productChangeId, productAdmin2],
    );
    await tenantClient.query(
      "SELECT private.apply_member_change($1, $2)",
      [productChangeId, productAdmin1],
    );
    await tenantClient.query("COMMIT");

    const productMembership = await management.query(
      "SELECT status FROM public.tenant_member_roles " +
      "WHERE tenant_id = $1 AND product_id = 'lottery' AND subject = $2 AND role = 'admin'",
      [tenantA, productAttacker],
    );
    assert.equal(productMembership.rows[0]?.status, "active",
      "CHARACTERIZATION: affiliate_agent LOGIN has created a lottery Admin in the same tenant");
  } finally {
    if (credsClient) await credsClient.end().catch(() => {});
    if (tenantClient) await tenantClient.end().catch(() => {});
    if (management) await management.end().catch(() => {});
    const cleanup = new pg.Client(ADMIN);
    await cleanup.connect();
    await cleanup.query('DROP DATABASE IF EXISTS "' + dbName + '" WITH (FORCE)').catch(() => {});
    if (roleA) await cleanup.query('DROP ROLE IF EXISTS "' + roleA + '"').catch(() => {});
    if (roleB) await cleanup.query('DROP ROLE IF EXISTS "' + roleB + '"').catch(() => {});
    if (roleA2) await cleanup.query('DROP ROLE IF EXISTS "' + roleA2 + '"').catch(() => {});
    await cleanup.end();
  }
});
