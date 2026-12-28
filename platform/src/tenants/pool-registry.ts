/**
 * Tenant pool registry — server-side wiring for authenticated tenant access
 * (LOT-OPS-006 / V25 / V26).
 *
 * One registry per server process. For every (tenant, product) it lazily:
 *   1. resolves the provisioned role (V4 broker, fail-closed),
 *   2. issues a credential ONCE via V25 (cached in-memory for the pool),
 *   3. builds a TenantCredentialPool (V26) and reuses it across requests.
 *
 * Security policy (explicit, tested):
 *   - the credential is issued exactly once per registry lifetime per
 *     (tenant, product); repeat checkouts REUSE the pool — the issuance
 *     audit proves no silent re-minting;
 *   - `invalidate()` closes the pool and DROPS the cached credential;
 *     the next checkout re-issues ONLY when `reissue: true` is passed —
 *     after a revoke the default is fail-closed (blocked until an
 *     administrator re-enables), so a revoked tenant cannot silently
 *     regain access through the registry;
 *   - every transaction runs inside the V26 two-identity-gate pool;
 *   - `closeAll()` drains everything (graceful shutdown).
 */
import type { PoolClient } from "pg";
import { requireTenant } from "./context.js";
import { resolveTenantRole } from "./credential-broker.js";
import { issueTenantCredential, type IssuedTenantCredential } from "./credential-issuer.js";
import { TenantCredentialPool } from "./tenant-credential-pool.js";

export interface TenantPoolRegistryOptions {
  /** Management connection factory (lottorito_app scope) for broker calls. */
  managementConnect: () => Promise<PoolClient>;
  host: string;
  port: number;
  database: string;
  max?: number;
}

interface Entry {
  pool: TenantCredentialPool;
  credential: IssuedTenantCredential;
}

export class TenantPoolRegistry {
  private readonly entries = new Map<string, Entry>();
  private readonly blocked = new Set<string>();

  constructor(private readonly opts: TenantPoolRegistryOptions) {}

  private key(tenantId: string, productId: string): string {
    return `${tenantId}:${productId}`;
  }

  /**
   * Run `fn` inside the authenticated pool of the CONTEXT tenant.
   * Lazily provisions/issues/connects on first use; reuses afterwards.
   */
  async withTenantTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const ctx = requireTenant();
    const k = this.key(ctx.tenantId, ctx.productScope);
    if (this.blocked.has(k)) {
      throw new Error(`tenant ${ctx.tenantId}/${ctx.productScope} is blocked: credential revoked and reissue forbidden`);
    }
    let entry = this.entries.get(k);
    if (!entry) {
      entry = await this.open(ctx.tenantId, ctx.productScope);
      this.entries.set(k, entry);
    }
    return entry.pool.withTenantTransaction(fn);
  }

  /**
   * Acquire a pooled client for the CONTEXT tenant's own credential path
   * (no transaction — the caller drives statement-level work, e.g. the
   * outbox relay's claim/ack/nack). Lazily provisions/issues/connects on
   * first use; reuses the pool afterwards.
   */
  async acquireTenantClient(): Promise<PoolClient> {
    const ctx = requireTenant();
    const k = this.key(ctx.tenantId, ctx.productScope);
    if (this.blocked.has(k)) {
      throw new Error(`tenant ${ctx.tenantId}/${ctx.productScope} is blocked: credential revoked and reissue forbidden`);
    }
    let entry = this.entries.get(k);
    if (!entry) {
      entry = await this.open(ctx.tenantId, ctx.productScope);
      this.entries.set(k, entry);
    }
    return entry.pool.acquire();
  }

  /** Close the pool and forget the credential. Default: tenant is BLOCKED afterwards. */
  async invalidate(tenantId: string, productId: string, opts?: { reissue?: boolean }): Promise<void> {
    const k = this.key(tenantId, productId);
    const entry = this.entries.get(k);
    if (entry) {
      await entry.pool.close();
      this.entries.delete(k);
    }
    if (!opts?.reissue) this.blocked.add(k);
    else this.blocked.delete(k);
  }

  /** Drain every pool (graceful shutdown). */
  async closeAll(): Promise<void> {
    for (const [, e] of this.entries) await e.pool.close();
    this.entries.clear();
  }

  /** Number of live pools (observability). */
  get size(): number {
    return this.entries.size;
  }

  private async open(tenantId: string, productId: string): Promise<Entry> {
    const mgmt = await this.opts.managementConnect();
    try {
      // V4 resolver: fail-closed when the binding/role is missing
      const resolved = await resolveTenantRole(mgmt, tenantId, productId);
      const credential = await issueTenantCredential(mgmt, tenantId, productId);
      if (credential.roleName !== resolved.roleName) {
        throw new Error(`issuer/broker role mismatch: ${credential.roleName} vs ${resolved.roleName}`);
      }
      const pool = new TenantCredentialPool({
        tenantId, productId,
        roleName: credential.roleName,
        password: credential.password,
        host: this.opts.host, port: this.opts.port, database: this.opts.database,
        ...(this.opts.max !== undefined ? { max: this.opts.max } : {}),
      });
      return { pool, credential };
    } finally {
      const r = mgmt as unknown as { release?: () => void; end?: () => Promise<void> };
      if (typeof r.release === "function") r.release();
      else if (typeof r.end === "function") await r.end();
    }
  }
}
