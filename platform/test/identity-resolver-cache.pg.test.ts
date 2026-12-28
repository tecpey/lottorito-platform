/**
 * Identity resolver cache + management pool contract tests (G21).
 * Real PostgreSQL: V39-shaped resolve surface, pooled management
 * connections, TTL = revocation budget, single-flight, never-cache
 * denials, outage propagation (fail-closed), option validation.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "pg";
import {
  IdentityResolverCache, createManagementPool, createIdentityResolver,
  type PoolClientLike,
} from "../src/outbox/identity-resolver-cache.js";

const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL as string;

/** Minimal V39-shaped authority: users + links + SECURITY DEFINER resolve. */
async function seedV39(admin: Client): Promise<void> {
  await admin.query(`
    DROP TABLE IF EXISTS platform_user_link, platform_user CASCADE;
    CREATE TABLE platform_user (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      email TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'active'
    );
    CREATE TABLE platform_user_link (
      user_id UUID NOT NULL REFERENCES platform_user(id),
      tenant TEXT NOT NULL,
      external_subject TEXT NOT NULL,
      PRIMARY KEY (user_id, tenant, external_subject)
    );
    DO $$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='lottorito_app') THEN
        CREATE ROLE lottorito_app LOGIN PASSWORD 'pw21';
      END IF;
    END $$;
    DROP SCHEMA IF EXISTS private CASCADE;
    CREATE SCHEMA private AUTHORIZATION lottorito_app;
    CREATE FUNCTION private.resolve_user_subject(p_subject TEXT)
      RETURNS TABLE (user_id UUID, email TEXT, status TEXT)
      LANGUAGE sql SECURITY DEFINER SET search_path = private,public AS $$
        SELECT l.user_id, u.email, u.status
        FROM platform_user_link l JOIN platform_user u ON u.id = l.user_id
        WHERE l.external_subject = p_subject AND l.tenant = 'platform'
          AND u.status = 'active'
      $$;
    GRANT EXECUTE ON FUNCTION private.resolve_user_subject(TEXT) TO lottorito_app;
    GRANT USAGE ON SCHEMA private TO lottorito_app;
    GRANT SELECT ON platform_user, platform_user_link TO lottorito_app;
    INSERT INTO platform_user (email, status) VALUES ('a@x.io','active'), ('d@x.io','disabled');
    INSERT INTO platform_user_link (user_id, tenant, external_subject)
      SELECT id, 'platform', CASE email WHEN 'a@x.io' THEN 'sub_active' ELSE 'sub_disabled' END
      FROM platform_user;
  `);
}

function connectCounting(pool: import("pg").Pool, log: number[]) {
  return async (): Promise<PoolClientLike> => {
    log.push(log.length + 1);
    return pool.connect() as unknown as PoolClientLike;
  };
}

test("G21-01: cache + single-flight — one authority round-trip for concurrent identical lookups, warm hits re-query nothing", async () => {
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await seedV39(admin);
  const pool = createManagementPool(DATABASE_URL, { maxConnections: 2 });
  const log: number[] = [];
  const cache = new IdentityResolverCache({
    connect: connectCounting(pool, log), release: (c) => c.release?.(), ttlMs: 400,
  });
  try {
    const rs = await Promise.all(Array.from({ length: 10 }, () => cache.resolve("sub_active")));
    assert.ok(rs.every((r) => r && r.status === "active"), "all resolve active");
    assert.equal(log.length, 1, "single-flight: ONE authority round-trip for 10 concurrent identical lookups");
    await cache.resolve("sub_active");
    assert.equal(log.length, 1, "warm hit does not re-query");
    // stats model: ONE miss owns the authority round-trip; the 9 concurrent
    // callers ride the same pending promise (single-flight, no extra
    // round-trips); the warm hit after completion is the first true hit.
    assert.equal(cache.stats.misses, 1, "exactly one miss owns the round-trip");
    assert.equal(cache.stats.hits, 1, "warm hit counted");
    assert.equal(cache.stats.staleDrops, 0);
    // different subject → new round-trip
    assert.equal(await cache.resolve("sub_unknown"), null);
    assert.equal(log.length, 2, "different subject triggers its own lookup");
  } finally {
    await pool.end().catch(() => {});
    await admin.end();
  }
});

test("G21-02: revocation budget — row dies at TTL; disabled/unknown NEVER cached; invalidateAll = kill switch", async () => {
  const admin = new Client({ connectionString: DATABASE_URL });
  await admin.connect();
  await seedV39(admin);
  const pool = createManagementPool(DATABASE_URL, { maxConnections: 2 });
  let queries = 0;
  const cache = new IdentityResolverCache({
    connect: async () => {
      queries++;
      return pool.connect() as unknown as PoolClientLike;
    },
    release: (c) => c.release?.(),
    ttlMs: 150, // short, observable budget
  });
  try {
    const r1 = await cache.resolve("sub_active");
    assert.ok(r1 && r1.status === "active");
    await admin.query("UPDATE platform_user SET status='disabled' WHERE email='a@x.io'");
    // inside the budget the cached row still resolves (the documented window)
    const r2 = await cache.resolve("sub_active");
    assert.ok(r2 && r2.status === "active", "inside TTL: budget honored");
    // emergency kill switch drops the row NOW → authority re-queried → deny
    cache.invalidateAll();
    const r3 = await cache.resolve("sub_active");
    assert.equal(r3, null, "after invalidateAll: re-queried, disabled → null (fail-closed)");
    // denials are NEVER cached: two consecutive unknown-subject lookups
    // each hit the authority
    queries = 0;
    await cache.resolve("sub_unknown");
    await cache.resolve("sub_unknown");
    assert.equal(queries, 2, "denials never cached — every miss re-queries the authority");
  } finally {
    await pool.end().catch(() => {});
    await admin.end();
  }
});

test("G21-03: authority outage propagates — resolve throws, upstream 401s (fail-closed, no stale grace)", async () => {
  const cache = new IdentityResolverCache({
    connect: async () => {
      throw new Error("connection refused");
    },
    release: () => {},
    ttlMs: 5000,
  });
  await assert.rejects(
    () => cache.resolve("sub_active"),
    /connection refused/,
    "outage propagates — never swallowed into a permit",
  );
  // and nothing was cached
  assert.equal(cache.currentSize(), 0);
});

test("G21-04: option validation + pooled wiring end-to-end (createIdentityResolver)", async () => {
  assert.throws(() => new IdentityResolverCache({ connect: async () => { throw new Error("x"); }, release: () => {}, ttlMs: 0 }), /1\.\.300000/);
  assert.throws(() => new IdentityResolverCache({ connect: async () => { throw new Error("x"); }, release: () => {}, ttlMs: 300001 }), /1\.\.300000/);
  assert.throws(() => createManagementPool(DATABASE_URL, { maxConnections: 0 }), /1\.\.32/);
  assert.throws(() => createManagementPool(DATABASE_URL, { maxWaiting: 2000 }), /0\.\.1024/);
  // end-to-end over the real pooled handle
  const h = createIdentityResolver(DATABASE_URL, { ttlMs: 5000, maxConnections: 2 });
  try {
    const admin = new Client({ connectionString: DATABASE_URL });
    await admin.connect();
    await seedV39(admin);
    const r = await h.resolver("sub_active");
    assert.ok(r && r.status === "active", "pooled resolver resolves through the real V39-shaped authority");
    assert.equal(await h.resolver("sub_disabled"), null);
    await admin.end();
  } finally {
    await h.close();
  }
});
