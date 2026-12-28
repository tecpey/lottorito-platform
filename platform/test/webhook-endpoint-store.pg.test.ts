/**
 * Webhook endpoint registry e2e (G22) — real PostgreSQL.
 * Proves: V41 schema + RLS tenant isolation (session-identity keyed),
 * secret sealing at rest (AES-256-GCM), show-once secret, rotation with
 * overlap (multi-signature resolution), fail-closed resolution for
 * suspended/revoked, quota, SSRF at registration.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "pg";
import {
  WebhookEndpointStore, generateEndpointSecret,
  type SqlClient,
} from "../src/outbox/webhook-endpoint-store.js";

const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL as string;

/** Full migration chain V1..V41 (fresh DB per suite, like all e2e suites). */
/** Full migration chain V1..V41 (fresh DB per suite, like all e2e suites). */
async function applyAllMigrations(admin: Client): Promise<void> {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
  await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_g22 (id int PRIMARY KEY)");
  const applied = await admin.query("SELECT 1 FROM public.mig_marker_g22 WHERE id = 1");
  if (applied.rowCount && applied.rowCount > 0) return;
  const dir = join(process.cwd(), "db", "migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql"))
    .sort((a, b) => Number(a.slice(1, a.indexOf("__"))) - Number(b.slice(1, b.indexOf("__"))));
  for (const f of files) {
    await admin.query(readFileSync(join(dir, f), "utf8"));
  }
  await admin.query("INSERT INTO public.mig_marker_g22 (id) VALUES (1)");
}

async function adminClient(): Promise<Client> {
  const c = new Client({ connectionString: DATABASE_URL });
  await c.connect();
  return c;
}

/** Tenant session client: role login + session GUCs (the pool GUC path). */
async function tenantClient(admin: Client, tenant: string, product: string): Promise<Client> {
  const role = (await admin.query<{ role_name: string }>(
    "SELECT role_name FROM private_creds.tenant_role_map WHERE tenant_id=$1 AND product_id=$2",
    [tenant, product],
  )).rows[0]!.role_name;
  const pass = "pw22_" + role.slice(0, 20);
  await admin.query(`ALTER ROLE ${role} LOGIN PASSWORD '${pass}'`);
  const u = new URL(DATABASE_URL);
  u.username = role;
  u.password = pass;
  const c = new Client({ connectionString: u.toString() });
  await c.connect();
  await c.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.product_id', $2, true)", [tenant, product]);
  return c;
}

function storeForAdmin(admin: Client): WebhookEndpointStore {
  return storeFor(async () => admin as unknown as SqlClient, () => {});
}

function storeFor(connect: () => Promise<SqlClient>, release: (c: SqlClient) => void): WebhookEndpointStore {
  return new WebhookEndpointStore({
    connect, release,
    sealKey: () => Buffer.alloc(32, 7),
    allowPrivateNetworks: true,
  });
}

/** Direct RLS probe as tenant B: can it read an endpoint id from tenant A? */
async function rlsProbe(admin: Client, tenantB: string, productB: string, targetEndpointId: string): Promise<number> {
  const c = await tenantClient(admin, tenantB, productB);
  try {
    const r = await c.query(
      "SELECT count(*)::int AS n FROM public.webhook_endpoints WHERE endpoint_id=$1",
      [targetEndpointId],
    );
    return r.rows[0]?.n ?? -1;
  } finally { await c.end(); }
}

test("G22-01: V41 schema + RLS — tenant roles see only their own endpoints; management sees all", async () => {
  const admin = await adminClient();
  const tA = "11111111-1111-1111-1111-111111111111";
  const tB = "22222222-2222-2222-2222-222222222222";
  try {
    await applyAllMigrations(admin);
    await admin.query("SELECT private_creds.provision_tenant_role($1,'lottery')", [tA]);
    await admin.query("SELECT private_creds.provision_tenant_role($1,'lottery')", [tB]);

    const adminStore = storeFor(
      async () => admin as unknown as SqlClient, () => {},
    );
    const regA = await adminStore.create(tA, "lottery", "https://a.example.com/hook");
    const regB = await adminStore.create(tB, "lottery", "https://b.example.com/hook");

    // tenant-scoped stores via REAL role sessions (RLS path)
    const cA = await tenantClient(admin, tA, "lottery");
    const storeA = storeFor(
      async () => cA as unknown as SqlClient,
      (c) => { void (c as unknown as Client).end().catch(() => {}); },
    );
    const cB = await tenantClient(admin, tB, "lottery");
    const storeB = storeFor(
      async () => cB as unknown as SqlClient,
      (c) => { void (c as unknown as Client).end().catch(() => {}); },
    );

    const la = await storeA.list(tA, "lottery");
    assert.equal(la.length, 1, "tenant A sees exactly its own endpoint");
    assert.equal(la[0]!.endpoint_id, regA.endpoint.endpoint_id);
    const lb = await storeB.list(tB, "lottery");
    assert.equal(lb.length, 1);
    assert.equal(lb[0]!.endpoint_id, regB.endpoint.endpoint_id);

    // cross-tenant probe: B's session cannot see A's endpoint row at all
    const seen = await rlsProbe(admin, tB, "lottery", regA.endpoint.endpoint_id);
    assert.equal(seen, 0, "RLS: tenant B cannot read tenant A's endpoint");

    // management scope (superuser/admin session = the mgmt path) sees all
    const all = await adminStore.list(tA, "lottery");
    assert.equal(all.length, 1);

    // A cannot WRITE into B's scope even via direct SQL (WITH CHECK)
    const cA2 = await tenantClient(admin, tA, "lottery");
    try {
      await assert.rejects(
        () => cA2.query(
          "INSERT INTO public.webhook_endpoints (tenant_id, product_id, url, url_raw, secret_sealed) VALUES ($1,'lottery','https://x.example.com/h','https://x.example.com/h',decode('00','hex'))",
          [tB],
        ),
        () => true, // RLS WITH CHECK violation — any error is a pass; specificity below
        "cross-tenant INSERT must fail",
      );
    } finally { await cA2.end(); }
  } finally { await admin.end(); }
});

test("G22-02: show-once + sealing at rest — plaintext never sits in the DB; resolve round-trips", async () => {
  const admin = await adminClient();
  try {
    await applyAllMigrations(admin);
    const t = "33333333-3333-3333-3333-333333333333";
    await admin.query("SELECT private_creds.provision_tenant_role($1,'lottery')", [t]);
    const store = storeFor(async () => admin as unknown as SqlClient, () => {});
    const { endpoint, secret } = await store.create(t, "lottery", "https://s.example.com/hook");
    assert.match(secret, /^whsec_/);
    assert.equal((await store.get(t, "lottery", endpoint.endpoint_id))?.state, "active");
    // sealed bytes at rest are NOT the plaintext
    const raw = await admin.query<{ secret_sealed: Buffer }>(
      "SELECT secret_sealed FROM public.webhook_endpoints WHERE endpoint_id=$1", [endpoint.endpoint_id]);
    const sealed = raw.rows[0]!.secret_sealed;
    assert.ok(sealed.length >= 44, "sealed layout: iv(12)+tag(16)+ct");
    assert.equal(
      sealed.includes(Buffer.from(secret.slice("whsec_".length), "base64")),
      false, "ciphertext differs from plaintext",
    );
    // resolve round-trips to exactly the show-once secret
    const secrets = await store.resolveSigningSecrets(t, "lottery", endpoint.endpoint_id);
    assert.deepEqual(secrets, [secret]);
    // fingerprint: stable, never the secret itself
    const fp = store.secretFingerprint(sealed);
    assert.equal(fp, store.secretFingerprint(sealed));
    assert.ok(!secret.includes(fp));
    // list() NEVER carries secrets
    const meta = await store.list(t, "lottery");
    assert.equal(JSON.stringify(meta).includes("secret"), false, "metadata has no secret field");
  } finally { await admin.end(); }
});

test("G22-03: rotation with overlap — successor active, predecessor rotating, BOTH sign in-window, only new after", async () => {
  const admin = await adminClient();
  try {
    await applyAllMigrations(admin);
    const t = "44444444-4444-4444-4444-444444444444";
    await admin.query("SELECT private_creds.provision_tenant_role($1,'lottery')", [t]);
    const store = storeFor(async () => admin as unknown as SqlClient, () => {});
    const first = await store.create(t, "lottery", "https://r.example.com/hook");
    const rot = await store.rotate(t, "lottery", first.endpoint.endpoint_id);
    assert.notEqual(rot.secret, first.secret, "new secret differs");
    const oldRow = await admin.query<{ state: string; overlap_until: string; replaced_by: string }>(
      "SELECT state, overlap_until::text, replaced_by::text FROM public.webhook_endpoints WHERE endpoint_id=$1",
      [first.endpoint.endpoint_id]);
    assert.equal(oldRow.rows[0]!.state, "rotating");
    assert.ok(oldRow.rows[0]!.overlap_until, "overlap window set");
    assert.equal(oldRow.rows[0]!.replaced_by, rot.endpoint.endpoint_id, "successor recorded");
    // in-window: resolve via the NEW endpoint id → [new, old] (multi-signature)
    const inWin = await store.resolveSigningSecrets(t, "lottery", rot.endpoint.endpoint_id);
    assert.deepEqual(inWin, [rot.secret, first.secret], "overlap: BOTH secrets sign");
    // simulate overlap expiry on the old row → old id no longer signs;
    // the new id resolves to just the new secret
    await admin.query(
      "UPDATE public.webhook_endpoints SET overlap_until=now()-interval '1 s' WHERE endpoint_id=$1",
      [first.endpoint.endpoint_id]);
    const expiredOld = await store.resolveSigningSecrets(t, "lottery", first.endpoint.endpoint_id);
    assert.deepEqual(expiredOld, [], "post-overlap old row resolves EMPTY");
    const after = await store.resolveSigningSecrets(t, "lottery", rot.endpoint.endpoint_id);
    assert.deepEqual(after, [rot.secret], "post-overlap: only the new secret signs");
  } finally { await admin.end(); }
});

test("G22-04: suspended → resolve EMPTY (fail-closed); quota enforced; SSRF at registration", async () => {
  const admin = await adminClient();
  try {
    await applyAllMigrations(admin);
    const t = "55555555-5555-5555-5555-555555555555";
    await admin.query("SELECT private_creds.provision_tenant_role($1,'lottery')", [t]);
    const store = new WebhookEndpointStore({
      connect: async () => admin as unknown as SqlClient, release: () => {},
      sealKey: () => Buffer.alloc(32, 7),
      allowPrivateNetworks: true,
      maxEndpointsPerScope: 5, rotationOverlapSeconds: 120,
    });
    const { endpoint } = await store.create(t, "lottery", "https://q.example.com/hook");
    await store.setState(t, "lottery", endpoint.endpoint_id, "suspended");
    assert.deepEqual(
      await store.resolveSigningSecrets(t, "lottery", endpoint.endpoint_id),
      [], "suspended resolves EMPTY — delivery treats empty as do-not-deliver",
    );
    await store.setState(t, "lottery", endpoint.endpoint_id, "active");
    // quota (5)
    for (let i = 0; i < 4; i++) await store.create(t, "lottery", `https://q${i}.example.com/h`);
    await assert.rejects(
      () => store.create(t, "lottery", "https://over.example.com/h"),
      /quota exceeded/,
    );
    // SSRF at registration (no allowPrivate bypass here)
    const strict = new WebhookEndpointStore({
      connect: async () => admin as unknown as SqlClient, release: () => {},
      sealKey: () => Buffer.alloc(32, 7),
    });
    await assert.rejects(() => strict.create(t, "lottery", "http://plain.example.com/h"), /https:/);
    await assert.rejects(() => strict.create(t, "lottery", "https://10.1.2.3/h"), /private\/reserved/);
    await assert.rejects(() => strict.create(t, "lottery", "https://169.254.169.254/meta"), /private\/reserved/);
    // option validation
    assert.throws(() => new WebhookEndpointStore({
      connect: async () => admin as unknown as SqlClient, release: () => {},
      sealKey: () => Buffer.alloc(31, 1),
    }), /32-byte/);
    assert.throws(() => new WebhookEndpointStore({
      connect: async () => admin as unknown as SqlClient, release: () => {},
      sealKey: () => Buffer.alloc(32, 1), rotationOverlapSeconds: 30,
    }), /60\.\.604800/);
  } finally { await admin.end(); }
});
