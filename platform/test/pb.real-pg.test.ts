/**
 * PB1 + PB4 on REAL PostgreSQL — LOT-P3-STAGE-15.
 *
 * Closes the two owner-gated gaps from the stage-13 readiness review:
 *   PB1  broker<->runtime wiring: the per-tenant DB role the broker
 *        provisions must be the identity the RLS policies actually
 *        authenticate — session_user resolves to the right tenant AND
 *        product, per-connection, no forging.
 *   PB4  revocation: complete revocation (V19: map row + grants + role
 *        drop) must kill access on live sessions — fail closed.
 *
 * Harness note (learned the hard way, see PB4.3): DB roles are
 * CLUSTER-GLOBAL in PostgreSQL. Re-provisioning the same deterministic
 * role name in a fresh per-test database leaves grants behind in the
 * old databases and blocks DROP ROLE (2BP01). Fix: every test uses
 * UNIQUE tenant uuids -> unique role names, and stale test databases
 * are reaped on startup.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIG = (f: string) => readFileSync(join(HERE, "..", "..", "db", "migrations", f), "utf8");

const PROD = "affiliate_agent";
// PB_REAL_SOCKET is a unix-socket DIRECTORY (sandbox default) or a TCP
// host like "localhost" (CI service container) — pg distinguishes them.
const PB_HOST = process.env.PB_REAL_SOCKET || "/workspace/pgdata/lottorito-pg";
const ADMIN: pg.ClientConfig = { host: PB_HOST, user: "postgres", database: "postgres" };

/** Reap stale test databases from previous runs (they hold role grants). */
async function reapStale(): Promise<void> {
  const a = new pg.Client(ADMIN);
  await a.connect();
  const r = await a.query("SELECT datname FROM pg_database WHERE datname ~ '^pb1[1-5]_|^pb4[1-5]_')");
  for (const row of r.rows) {
    await a.query(`DROP DATABASE IF EXISTS "${row.datname}"`).catch(() => {});
  }
  await a.end();
}

interface Env {
  dbName: string;
  tenA: string; tenB: string;
  roleA: string; roleB: string;
  accA: string; accB: string;
}

/** Fresh isolated database per test, UNIQUE tenants -> UNIQUE role names. */
async function makeRealDb(dbName: string): Promise<Env> {
  const tenA = randomUUID();
  const tenB = randomUUID();
  const accA = randomUUID();
  const accB = randomUUID();
  const admin = new pg.Client(ADMIN);
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  const c = new pg.Client({ ...ADMIN, database: dbName });
  await c.connect();
  await c.query("CREATE SCHEMA platform; CREATE SCHEMA app_data; CREATE SCHEMA private;");
  for (const f of ["V1__tenant_rls_baseline.sql", "V2__ledger_baseline.sql",
                   "V4__tenant_credential_broker.sql", "V5__withdrawal_sufficiency_gate.sql",
                   "V6__payout_domain_baseline.sql", "V19__tenant_role_revocation.sql"]) {
    await c.query(MIG(f));
  }
  for (const [t, acc] of [[tenA, accA], [tenB, accB]] as const) {
    await c.query("INSERT INTO platform.tenants (id, legal_name) VALUES ($1, $2)", [t, "T"]);
    await c.query(
      `INSERT INTO public.ledger_accounts (tenant_id, product_id, account_id, account_code,
        currency_code, account_type, allow_negative_balance, balance_sign)
       VALUES ($1, $2, $3, 'CASH', 'USD', 'asset', false, 1)`, [t, PROD, acc]);
  }
  const roleA = (await c.query("SELECT private_creds.provision_tenant_role($1, $2)", [tenA, PROD])).rows[0].provision_tenant_role;
  const roleB = (await c.query("SELECT private_creds.provision_tenant_role($1, $2)", [tenB, PROD])).rows[0].provision_tenant_role;
  await c.end();
  return { dbName, tenA, tenB, roleA, roleB, accA, accB };
}

test("PB0 harness sanity: migrations apply on a real server", async () => {
  const env = await makeRealDb("pb10_" + Date.now());
  const c = new pg.Client({ ...ADMIN, database: env.dbName });
  await c.connect();
  const r = await c.query("SELECT count(*)::int AS n FROM pg_policies WHERE schemaname = 'public'");
  assert.ok(r.rows[0].n >= 6, "tenant-login + GUC policies present");
  await c.end();
});

test("PB1.1 broker-provisioned role resolves session_user -> correct tenant AND product", async () => {
  const env = await makeRealDb("pb11_" + Date.now());
  const c = new pg.Client({ ...ADMIN, database: env.dbName });
  await c.connect();
  await c.query(`SET SESSION AUTHORIZATION ${env.roleA}`);
  const r = await c.query(
    `SELECT private_creds.resolve_tenant_id() AS t, private_creds.resolve_product_id() AS p,
            session_user AS su`);
  assert.equal(r.rows[0].t, env.tenA);
  assert.equal(r.rows[0].p, PROD);
  assert.equal(r.rows[0].su, env.roleA);
  await c.end();
});

test("PB1.2 tenant-A role cannot read tenant-B rows through the tenant policy (real RLS)", async () => {
  const env = await makeRealDb("pb12_" + Date.now());
  const c = new pg.Client({ ...ADMIN, database: env.dbName });
  await c.connect();
  await c.query(`SET SESSION AUTHORIZATION ${env.roleA}`);
  const r = await c.query("SELECT account_id FROM ledger_accounts");
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].account_id, env.accA);
  await c.end();
});

test("PB1.3 forged GUC gains nothing for a tenant login (attack paths cross-neutralise)", async () => {
  const env = await makeRealDb("pb13_" + Date.now());
  const c = new pg.Client({ ...ADMIN, database: env.dbName });
  await c.connect();
  await c.query(`SET SESSION AUTHORIZATION ${env.roleA}`);
  await c.query("SELECT set_config('app.tenant_id', $1, false)", [env.tenB]);
  await c.query("SELECT set_config('app.product_id', $1, false)", [PROD]);
  const r = await c.query("SELECT account_id, tenant_id FROM ledger_accounts");
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].tenant_id, env.tenA, "forged GUC must not reveal tenant B");
  await c.end();
});

test("PB1.4 SET ROLE cannot cross tenants (no identity memberships between tenant roles)", async () => {
  const env = await makeRealDb("pb14_" + Date.now());
  const c = new pg.Client({ ...ADMIN, database: env.dbName });
  await c.connect();
  await c.query(`SET SESSION AUTHORIZATION ${env.roleA}`);
  await assert.rejects(
    () => c.query(`SET ROLE ${env.roleB}`),
    (e: Error) => /permission denied|member/i.test(e.message),
    "SET ROLE cross-tenant must fail",
  );
  await c.end();
});

test("PB1.5 unmapped session_user resolves NULL -> default-deny (fail closed)", async () => {
  const env = await makeRealDb("pb15_" + Date.now());
  const c = new pg.Client({ ...ADMIN, database: env.dbName });
  await c.connect();
  const tenC = randomUUID();
  const roleC = (await c.query("SELECT private_creds.provision_tenant_role($1, $2)",
    [tenC, PROD])).rows[0].provision_tenant_role;
  await c.query("DELETE FROM private_creds.tenant_role_map WHERE role_name = $1", [roleC]);
  await c.query(`SET SESSION AUTHORIZATION ${roleC}`);
  const r = await c.query("SELECT account_id FROM ledger_accounts");
  assert.equal(r.rows.length, 0, "unmapped session_user must resolve NULL -> 0 rows");
  await c.end();
});

test("PB4.1 revocation: deleting the map binding kills access on an EXISTING session's next query", async () => {
  const env = await makeRealDb("pb41_" + Date.now());
  const c = new pg.Client({ ...ADMIN, database: env.dbName });
  await c.connect();
  await c.query(`SET SESSION AUTHORIZATION ${env.roleA}`);
  assert.equal((await c.query("SELECT count(*)::int AS n FROM ledger_accounts")).rows[0].n, 1);
  const admin2 = new pg.Client({ ...ADMIN, database: env.dbName });
  await admin2.connect();
  await admin2.query("DELETE FROM private_creds.tenant_role_map WHERE tenant_id = $1 AND product_id = $2", [env.tenA, PROD]);
  await admin2.end();
  const r = await c.query("SELECT account_id FROM ledger_accounts");
  assert.equal(r.rows.length, 0, "revoked tenant must see nothing on the SAME session");
  await c.end();
});

test("PB4.2 re-provisioning after map revocation re-binds the SAME role (documented honestly)", async () => {
  const env = await makeRealDb("pb42_" + Date.now());
  const c = new pg.Client({ ...ADMIN, database: env.dbName });
  await c.connect();
  await c.query(`SET SESSION AUTHORIZATION ${env.roleA}`);
  assert.equal((await c.query("SELECT count(*)::int AS n FROM ledger_accounts")).rows[0].n, 1);
  const admin2 = new pg.Client({ ...ADMIN, database: env.dbName });
  await admin2.connect();
  await admin2.query("DELETE FROM private_creds.tenant_role_map WHERE tenant_id = $1 AND product_id = $2", [env.tenA, PROD]);
  const newRole = (await admin2.query("SELECT private_creds.provision_tenant_role($1, $2)",
    [env.tenA, PROD])).rows[0].provision_tenant_role;
  assert.equal(newRole, env.roleA, "deterministic role name");
  await admin2.end();
  assert.equal((await c.query("SELECT count(*)::int AS n FROM ledger_accounts")).rows[0].n, 1);
  await c.end();
});

test("PB4.3 complete revocation (V19): map row + grants + role drop — old sessions fail closed", async () => {
  const env = await makeRealDb("pb43_" + Date.now());
  const c = new pg.Client({ ...ADMIN, database: env.dbName, application_name: "pb_live_43" });
  // the terminate below kills this physical connection: swallow the
  // driver's async 'error' event so the test (not the client) asserts it
  c.on("error", () => { /* expected: 57P01 admin termination */ });
  await c.connect();
  await c.query(`SET SESSION AUTHORIZATION ${env.roleA}`);
  assert.equal((await c.query("SELECT count(*)::int AS n FROM ledger_accounts")).rows[0].n, 1);
  const admin2 = new pg.Client({ ...ADMIN, database: env.dbName });
  await admin2.connect();
  const revoked = (await admin2.query("SELECT private_creds.revoke_tenant_role($1, $2)",
    [env.tenA, PROD])).rows[0].revoke_tenant_role;
  assert.equal(revoked, env.roleA, "revocation returns the dropped role name");
  await admin2.end();
  // REAL PostgreSQL semantics, documented honestly: a pre-existing
  // session keeps a snapshot of its role at login — the identity plane
  // (map row) is gone, so every data query now returns ZERO rows
  // (fail closed at the data layer), but the session object survives
  // until terminated. Hard-kill: pg_terminate_backend() on the role's
  // live connections.
  // BOTH observed real-PG behaviors are fail closed: either the query
  // errors out (invalid role OID / permission denied) or it returns zero
  // rows — never data.
  let sawData = true;
  try {
    const r0 = await c.query("SELECT count(*)::int AS n FROM ledger_accounts");
    sawData = r0.rows[0].n !== 0;
  } catch (err) {
    sawData = false; // erroring out IS fail closed
    const msg = err instanceof Error ? err.message : String(err);
    assert.match(msg, /invalid role|does not exist|permission denied|terminat/i);
  }
  assert.ok(!sawData, "dropped-role session must see no data (fail closed)");
  const admin3 = new pg.Client({ ...ADMIN, database: env.dbName });
  await admin3.connect();
  const killed = await admin3.query(
    `SELECT pg_terminate_backend(pid) AS ok FROM pg_stat_activity
     WHERE application_name = 'pb_live_43' AND pid <> pg_backend_pid()`);
  assert.ok((killed.rows.length) >= 1 && killed.rows[0].ok === true,
    "live sessions of the dropped role can be terminated");
  await admin3.end();
  await assert.rejects(() => c.query("SELECT 1"), /terminat|connection/i,
    "terminated connection rejects further queries");
  await c.end();
});

test("PB4.4 V19 revocation is idempotent (unknown binding -> NULL, no error)", async () => {
  const env = await makeRealDb("pb44_" + Date.now());
  const c = new pg.Client({ ...ADMIN, database: env.dbName });
  await c.connect();
  const r = await c.query("SELECT private_creds.revoke_tenant_role($1, $2)",
    [randomUUID(), PROD]);
  assert.equal(r.rows[0].revoke_tenant_role, null);
  const admin2 = new pg.Client({ ...ADMIN, database: env.dbName });
  await admin2.connect();
  await admin2.query("SELECT private_creds.revoke_tenant_role($1, $2)", [env.tenB, PROD]);
  const again = await admin2.query("SELECT private_creds.revoke_tenant_role($1, $2)", [env.tenB, PROD]);
  assert.equal(again.rows[0].revoke_tenant_role, null);
  await admin2.end();
  await c.end();
});

test("PB4.5 concurrent A/B isolation under real connection churn (pool-safe)", async () => {
  const env = await makeRealDb("pb45_" + Date.now());
  const results: string[] = [];
  for (let i = 0; i < 6; i++) {
    const role = i % 2 === 0 ? env.roleA : env.roleB;
    const c = new pg.Client({ ...ADMIN, database: env.dbName });
    await c.connect();
    await c.query(`SET SESSION AUTHORIZATION ${role}`);
    const r = await c.query("SELECT tenant_id FROM ledger_accounts");
    assert.equal(r.rows.length, 1);
    results.push(r.rows[0].tenant_id);
    await c.end();
  }
  assert.equal(results.filter(t => t === env.tenA).length, 3);
  assert.equal(results.filter(t => t === env.tenB).length, 3);
});


/* -------------------------------------------------------------------------
 * P-13 — Membership security characterization (REAL PostgreSQL).
 *
 * These are intentionally diagnostic tests, not security acceptance tests.
 * A PASS records that the current Main behavior is reproducible. The tests
 * must be inverted into secure negative assertions when a separately
 * reviewed remediation migration is introduced.
 * ---------------------------------------------------------------------- */

interface P13Env {
  dbName: string;
  tenantId: string;
  productId: string;
  adminA: string;
  adminB: string;
}

async function p13MakeDb(): Promise<P13Env> {
  const tenantId = randomUUID();
  const productId = "affiliate_agent";
  const adminA = "p13-admin-a@example.test";
  const adminB = "p13-admin-b@example.test";
  const dbName = `p13_${Date.now()}_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
  const root = new pg.Client(ADMIN);
  await root.connect();
  const stale = await root.query("SELECT datname FROM pg_database WHERE datname LIKE 'p13\\_%'");
  for (const row of stale.rows) {
    await root.query(`DROP DATABASE IF EXISTS "${row.datname}"`).catch(() => {});
  }
  await root.query(`CREATE DATABASE "${dbName}"`);
  await root.end();

  const db = new pg.Client({ ...ADMIN, database: dbName });
  await db.connect();
  // V2 must create private with ledger_owner as its owner.
  await db.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  const migrations = [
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
    "V12__destination_fingerprint_rehash.sql",
    "V13__recon_control_information.sql",
    "V14__batch_lease_takeover.sql",
    "V15__resolution_reject_and_note.sql",
    "V16__outbox_observability_and_requeue.sql",
    "V17__payout_break_rbac.sql",
    "V18__membership_admin.sql",
    "V19__tenant_role_revocation.sql",
  ];
  try {
    for (const migration of migrations) await db.query(MIG(migration));
    await db.query(
      "INSERT INTO platform.tenants (id, legal_name) VALUES ($1, $2)",
      [tenantId, "P-13 synthetic tenant"],
    );
    await db.query(
      `INSERT INTO public.tenant_member_roles
         (tenant_id, product_id, subject, role, status, granted_by)
       VALUES
         ($1, $2, $3, 'admin', 'active', 'p13-bootstrap'),
         ($1, $2, $4, 'admin', 'active', 'p13-bootstrap')`,
      [tenantId, productId, adminA, adminB],
    );
  } finally {
    await db.end();
  }
  return { dbName, tenantId, productId, adminA, adminB };
}

async function p13AsExecutor<T>(
  env: P13Env,
  fn: (client: pg.Client) => Promise<T>,
  applicationName = "p13_executor",
): Promise<T> {
  const client = new pg.Client({
    ...ADMIN,
    database: env.dbName,
    application_name: applicationName,
  });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL ROLE ledger_executor");
    await client.query(
      "SELECT set_config('app.tenant_id', $1, true), set_config('app.product_id', $2, true)",
      [env.tenantId, env.productId],
    );
    const value = await fn(client);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

async function p13ProposeRevoke(
  env: P13Env,
  target: string,
  proposer: string,
): Promise<string> {
  return p13AsExecutor(env, async (client) => {
    const result = await client.query(
      "SELECT private.propose_member_change($1, 'revoke', 'admin', $2) AS id",
      [target, proposer],
    );
    return result.rows[0].id as string;
  });
}

async function p13Approve(env: P13Env, changeId: string, approver: string): Promise<void> {
  await p13AsExecutor(env, async (client) => {
    await client.query(
      "SELECT private.approve_member_change($1, $2, 10)",
      [changeId, approver],
    );
  });
}

async function p13Apply(
  env: P13Env,
  changeId: string,
  operator: string,
  applicationName: string,
): Promise<void> {
  await p13AsExecutor(env, async (client) => {
    await client.query(
      "SELECT private.apply_member_change($1, $2)",
      [changeId, operator],
    );
  }, applicationName);
}

test("P13-01 CHARACTERIZATION: proposer can reject their own pending membership change", { timeout: 30000 }, async () => {
  const env = await p13MakeDb();
  const changeId = await p13AsExecutor(env, async (client) => {
    const result = await client.query(
      "SELECT private.propose_member_change($1, 'grant', 'maker', $2) AS id",
      ["p13-new-maker@example.test", env.adminA],
    );
    return result.rows[0].id as string;
  });

  // Known gap: V18 documents "any admin except the proposer", but the
  // function never compares p_actor with proposed_by. This test passes only
  // to preserve a reproducible characterization; it is NOT an acceptance.
  const rejected = await p13AsExecutor(env, async (client) => {
    const result = await client.query(
      "SELECT private.reject_member_change($1, $2, $3) AS result",
      [changeId, env.adminA, "P13 characterization: proposer self-reject"],
    );
    return result.rows[0].result as { status: string; rejected_by: string };
  });
  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.rejected_by, env.adminA);
});

test("P13-02 CHARACTERIZATION: executor-capable LOGIN can supply another active admin as actor", { timeout: 30000 }, async () => {
  const env = await p13MakeDb();
  const changeId = await p13AsExecutor(env, async (client) => {
    const result = await client.query(
      "SELECT private.propose_member_change($1, $2, $3, $4) AS id",
      ["p13-spoof-target@example.test", "grant", "maker", env.adminA],
    );
    return result.rows[0].id as string;
  });

  const loginRole = `p13_exec_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const root = new pg.Client({ ...ADMIN, database: env.dbName });
  await root.connect();
  await root.query(`CREATE ROLE "${loginRole}" LOGIN NOINHERIT`);
  await root.query(`GRANT ledger_executor TO "${loginRole}"`);
  await root.end();

  // CI uses a TCP service with trust auth, so connect as the synthetic
  // non-superuser LOGIN itself. For local Unix-socket runs, peer auth may
  // bind to the OS user; use the superuser-only session-authorization
  // fallback there while keeping the same database role semantics.
  const actualLogin = !PB_HOST.startsWith("/");
  const client = new pg.Client({
    ...ADMIN,
    ...(actualLogin ? { user: loginRole } : {}),
    database: env.dbName,
    application_name: "p13_actor_spoof",
  });
  try {
    await client.connect();
    if (!actualLogin) await client.query(`SET SESSION AUTHORIZATION "${loginRole}"`);
    await client.query("BEGIN");
    await client.query("SET LOCAL ROLE ledger_executor");
    await client.query(
      "SELECT set_config($$app.tenant_id$$, $1, true), set_config($$app.product_id$$, $2, true)",
      [env.tenantId, env.productId],
    );
    const identity = await client.query("SELECT session_user, current_user");
    assert.equal(identity.rows[0].session_user, loginRole);
    assert.equal(identity.rows[0].current_user, "ledger_executor");

    // The authenticated database principal is p13_exec_..., but the
    // function accepts adminB as p_actor because it validates membership,
    // not the caller-to-actor binding.
    await client.query(
      "SELECT private.reject_member_change($1, $2, $3)",
      [changeId, env.adminB, "P13 characterization: actor argument mismatch"],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }

  try {
    const audit = new pg.Client({ ...ADMIN, database: env.dbName });
    await audit.connect();
    const row = await audit.query(
      "SELECT actor FROM public.membership_change_audit WHERE change_id = $1 AND event = $2",
      [changeId, "rejected"],
    );
    assert.equal(row.rows[0]?.actor, env.adminB);
    await audit.end();
  } finally {
    const cleanup = new pg.Client(ADMIN);
    await cleanup.connect();
    await cleanup.query(`REVOKE ledger_executor FROM "${loginRole}"`).catch(() => {});
    await cleanup.query(`DROP ROLE IF EXISTS "${loginRole}"`).catch(() => {});
    await cleanup.end();
  }
});

test("P13-03 CHARACTERIZATION: concurrent revocation can remove both active admins", { timeout: 30000 }, async () => {
  const env = await p13MakeDb();
  // Each target's revoke is proposed by the other active admin and approved
  // by the target. Both are valid under the current V18 state machine.
  const revokeA = await p13ProposeRevoke(env, env.adminA, env.adminB);
  await p13Approve(env, revokeA, env.adminA);
  const revokeB = await p13ProposeRevoke(env, env.adminB, env.adminA);
  await p13Approve(env, revokeB, env.adminB);

  const controller = new pg.Client({
    ...ADMIN,
    database: env.dbName,
    application_name: "p13_race_controller",
  });
  await controller.connect();
  const lockKeyA = 130013;
  const lockKeyB = 1;
  await controller.query(`
    CREATE FUNCTION public.p13_membership_update_gate()
    RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      PERFORM pg_advisory_xact_lock(${lockKeyA}, ${lockKeyB});
      RETURN NEW;
    END $$;
    CREATE TRIGGER p13_membership_update_gate
      BEFORE UPDATE OF status ON public.tenant_member_roles
      FOR EACH ROW
      WHEN (OLD.role = 'admin' AND OLD.status = 'active' AND NEW.status = 'revoked')
      EXECUTE FUNCTION public.p13_membership_update_gate();
  `);
  await controller.query("SELECT pg_advisory_lock($1, $2)", [lockKeyA, lockKeyB]);

  const taskA = p13Apply(env, revokeA, env.adminB, "p13_race_apply_a");
  const taskB = p13Apply(env, revokeB, env.adminA, "p13_race_apply_b");
  let waiters = 0;
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    const result = await controller.query(
      `SELECT count(*)::int AS n
         FROM pg_stat_activity
        WHERE application_name = ANY($1::text[])
          AND wait_event_type = 'Lock'
          AND wait_event = 'advisory'`,
      [["p13_race_apply_a", "p13_race_apply_b"]],
    );
    waiters = result.rows[0].n as number;
    if (waiters === 2) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  await controller.query("SELECT pg_advisory_unlock($1, $2)", [lockKeyA, lockKeyB]);
  const settled = await Promise.allSettled([taskA, taskB]);
  await controller.end();
  assert.equal(waiters, 2, "both transactions must pass the lockout count and reach the test gate");
  for (const result of settled) {
    assert.equal(result.status, "fulfilled", result.status === "rejected" ? String(result.reason) : "");
  }

  const verify = new pg.Client({ ...ADMIN, database: env.dbName });
  await verify.connect();
  const active = await verify.query(
    `SELECT count(*)::int AS n FROM public.tenant_member_roles
      WHERE tenant_id = $1 AND product_id = $2
        AND role = 'admin' AND status = 'active'`,
    [env.tenantId, env.productId],
  );
  await verify.end();
  // Characterization assertion: both transactions observed the other admin
  // before either UPDATE. This is the unsafe behavior the remediation must
  // prevent; the eventual security regression test must assert n >= 1.
  assert.equal(active.rows[0].n, 0);
});
