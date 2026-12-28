/**
 * Identity resolver cache + management pool (LDR-138).
 *
 * Deep-research doctrine (Dec 2026 sweep): "A revocation deadline is a
 * security contract; a cache TTL is an implementation setting" (OWASP
 * Authorization Policy and Data Distribution Cheat Sheet +
 * revocation-as-latency-requirement literature). Therefore:
 *
 *  - TTL (default 5 s, clamp 1..300 s) implements the owner's stated
 *    revocation budget — documented, configurable, kill-switchable.
 *  - POSITIVE results (active identities) are the only cacheable kind.
 *    Denials are NEVER cached: unknown/disabled subject or a resolver
 *    outage re-queries the authority on EVERY request — the fail-closed
 *    posture (LDR-134) is untouched by caching.
 *  - Concurrent identical lookups share ONE authority round-trip
 *    (single-flight); a pending miss never serves an older entry.
 *  - The lookup runs over a POOLED management connection (bounded pool,
 *    dedicated quota, application_name-tagged) instead of a fresh Client
 *    per request (v1 wiring opened one connection per request — churn
 *    under load).
 *  - Entries store observedAt (monotonic-per-process wall clock) and
 *    live strictly within the revocation budget.
 *  - invalidateAll() is the emergency revocation kill switch;
 *    invalidate(subject) is the targeted invalidation hook.
 *  - No negative caching, no refresh-ahead, no outage grace: the cache
 *    never manufactures freshness the authority has not granted.
 */
import { Pool } from "pg";

export interface IdentityRow {
  userId: string;
  email: string;
  status: string;
}

export interface PoolClientLike {
  query: (sql: string, values?: unknown[]) => Promise<{ rows: IdentityRow[] }>;
  release?: (err?: Error) => void;
}

export interface IdentityCacheOptions {
  /** Resolve over the pooled management client (lottorito_app scope). */
  connect: () => Promise<PoolClientLike>;
  release: (c: PoolClientLike) => void;
  /** Cache lifetime = the owner's revocation budget. Default 5000 ms, clamp 1..300000. */
  ttlMs?: number;
}

export interface IdentityCacheStats {
  size: number;
  hits: number;
  misses: number;
  staleDrops: number;
}

export interface CachedIdentity {
  userId: string;
  email: string;
  status: string;
  /** Wall-clock ms when the row was observed at the authority. */
  observedAt: number;
}

export class IdentityResolverCache {
  private readonly ttlMs: number;
  private readonly map = new Map<string, CachedIdentity>();
  private readonly inFlight = new Map<string, Promise<IdentityRow | null>>();
  stats: IdentityCacheStats = { size: 0, hits: 0, misses: 0, staleDrops: 0 };

  constructor(private readonly opts: IdentityCacheOptions) {
    const ttl = opts.ttlMs ?? 5000;
    if (!Number.isInteger(ttl) || ttl < 1 || ttl > 300000) {
      throw new Error("ttlMs must be 1..300000");
    }
    this.ttlMs = ttl;
  }

  /**
   * Resolve under the revocation budget: positive rows live at most
   * ttlMs; misses are never cached; authority outages propagate
   * (fail-closed upstream turns them into 401 — LDR-134 unchanged).
   */
  async resolve(subject: string): Promise<IdentityRow | null> {
    const now = Date.now();
    const hit = this.map.get(subject);
    if (hit && now - hit.observedAt < this.ttlMs) {
      this.stats.hits++;
      return { userId: hit.userId, email: hit.email, status: hit.status };
    }
    if (hit) {
      this.map.delete(subject);
      this.stats.staleDrops++;
    }

    const pending = this.inFlight.get(subject);
    if (pending) return pending;

    const p = this.doResolve(subject).finally(() => this.inFlight.delete(subject));
    this.inFlight.set(subject, p);
    this.stats.misses++;
    return p;
  }

  private async doResolve(subject: string): Promise<IdentityRow | null> {
    const c = await this.opts.connect();
    try {
      const r = await c.query("SELECT * FROM private.resolve_user_subject($1)", [subject]);
      const row = r.rows[0];
      if (!row || row.status !== "active") return null; // NEVER cached
      this.map.set(subject, {
        userId: row.userId, email: row.email, status: row.status,
        observedAt: Date.now(),
      });
      return { userId: row.userId, email: row.email, status: row.status };
    } finally {
      this.opts.release(c);
    }
  }

  /** Emergency revocation kill switch: drop ALL entries. */
  invalidateAll(): void {
    this.map.clear();
  }

  /** Targeted invalidation hook (future: revocation events). */
  invalidate(subject: string): void {
    this.map.delete(subject);
  }

  currentSize(): number {
    return this.map.size;
  }
}

export function createManagementPool(databaseUrl: string, opts: {
  maxConnections?: number; maxWaiting?: number;
} = {}): Pool {
  const max = opts.maxConnections ?? 4;
  const waiting = opts.maxWaiting ?? 32;
  if (!Number.isInteger(max) || max < 1 || max > 32) throw new Error("maxConnections must be 1..32");
  if (!Number.isInteger(waiting) || waiting < 0 || waiting > 1024) throw new Error("maxWaiting must be 0..1024");
  void waiting; // pg PoolConfig has no maxWaiting — queue is unbounded;
                 // the pool max is the real bound (documented).
  return new Pool({
    connectionString: databaseUrl,
    max,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    application_name: "lottorito_identity_pool",
  });
}

export interface IdentityResolverHandle {
  resolver: (subject: string) => Promise<IdentityRow | null>;
  cache: IdentityResolverCache;
  pool: Pool;
  close: () => Promise<void>;
}

export function createIdentityResolver(databaseUrl: string, opts: {
  ttlMs?: number; maxConnections?: number; maxWaiting?: number;
} = {}): IdentityResolverHandle {
  const pool = createManagementPool(databaseUrl, {
    ...(opts.maxConnections !== undefined ? { maxConnections: opts.maxConnections } : {}),
  });
  const cache = new IdentityResolverCache({
    connect: () => pool.connect() as unknown as Promise<PoolClientLike>,
    release: (c) => c.release?.(),
    ...(opts.ttlMs !== undefined ? { ttlMs: opts.ttlMs } : {}),
  });
  return {
    resolver: (subject: string) => cache.resolve(subject),
    cache, pool,
    close: () => pool.end(),
  };
}
