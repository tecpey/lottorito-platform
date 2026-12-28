/**
 * Tenant credential pool — closes the identity loop (LOT-OPS-006 / V25).
 *
 * Each tenant gets a dedicated pg Pool that LOGS IN AS THE TENANT'S OWN DB
 * ROLE (V25-issued credential): session_user is a database-authenticated
 * identity, so RLS policies key on it directly and SET ROLE / forged GUCs
 * cannot cross tenants. Defense-in-depth retained:
 *
 *  - every transaction BEGINs READ COMMITTED, asserts the connection's
 *    session_user matches the role the pool was built for (a compromised
 *    or misrouted connection fails closed);
 *  - asserts private_creds.resolve_tenant_id() equals the AsyncLocalStorage
 *    tenant — a pool must never serve a context tenant other than the one
 *    its credential was issued for;
 *  - sets `app.tenant_id` via SET LOCAL for GUC-keyed policy paths (dies
 *    with the transaction by PostgreSQL semantics);
 *  - the password is held in the pool config only, never logged.
 *
 * Revoke semantics (V25): NOLOGIN stops NEW authentications immediately;
 * already-open pooled connections stay authenticated until dropped — the
 * caller MUST call close() after revokeTenantCredential (documented).
 */
import { Pool, type PoolClient } from 'pg';
import { requireTenant } from './context.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface TenantCredentialPoolOptions {
  /** Tenant the credential was issued for — immutable for this pool. */
  tenantId: string;
  productId: string;
  /** DB role name (V25 issuance / V4 provisioning). */
  roleName: string;
  /** base64url secret returned once by issueTenantCredential. */
  password: string;
  host: string;
  port: number;
  database: string;
  max?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
}

export class TenantCredentialPool {
  private readonly pool: Pool;
  readonly tenantId: string;
  readonly productId: string;
  readonly roleName: string;

  constructor(opts: TenantCredentialPoolOptions) {
    if (!UUID_RE.test(opts.tenantId)) throw new Error('tenant id is not a valid UUID');
    if (!opts.roleName || !opts.password) throw new Error('roleName and password are required');
    this.tenantId = opts.tenantId;
    this.productId = opts.productId;
    this.roleName = opts.roleName;
    this.pool = new Pool({
      host: opts.host,
      port: opts.port,
      database: opts.database,
      user: opts.roleName,
      password: opts.password,
      max: opts.max ?? 5,
      idleTimeoutMillis: opts.idleTimeoutMillis ?? 30_000,
      connectionTimeoutMillis: opts.connectionTimeoutMillis ?? 5_000,
      application_name: `lottorito-tenant-${opts.tenantId.slice(0, 8)}`,
    });
  }

  /**
   * Run `fn` inside a transaction authenticated AS the tenant role.
   * Fails closed if the connection identity or the credential binding
   * does not match this pool's tenant.
   */
  async withTenantTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const ctx = requireTenant();
    if (ctx.tenantId !== this.tenantId || !UUID_RE.test(ctx.tenantId)) {
      throw new Error('tenant context does not match this credential pool');
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      // identity gate 1: the connection must be authenticated as the role
      const who = await client.query<{ su: string; cu: string }>(
        'SELECT session_user AS su, current_user AS cu');
      const w = who.rows[0];
      if (!w || w.su !== this.roleName || w.cu !== this.roleName) {
        throw new Error(`connection identity mismatch: session_user=${w?.su ?? "none"}`);
      }
      // identity gate 2: the credential binding must map to THIS tenant
      const bound = await client.query<{ t: string | null }>(
        'SELECT private_creds.resolve_tenant_id() AS t');
      const b = bound.rows[0];
      if (!b || b.t !== this.tenantId) {
        throw new Error('credential binding does not resolve to the context tenant');
      }
      // defense-in-depth for GUC-keyed policy paths; dies with the tx.
      // post_journal (V2) and several policies read BOTH tenant and product
      // GUCs — product comes from the verified session's productScope.
      await client.query('SELECT set_config($1, $2, true), set_config($3, $4, true)',
        ['app.tenant_id', ctx.tenantId, 'app.product_id', ctx.productScope]);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch { /* connection already broken */ }
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Acquire a pooled client authenticated AS the tenant role, WITHOUT a
   * transaction. Used by the outbox relay scheduler: the V40
   * session_user-verified claim/ack/nack functions and the resolve-based
   * _tenant_login policies verify the SESSION identity, so no GUC stamping
   * is needed (and a spoofed GUC cannot cross tenants anyway). One claim
   * holds one pooled connection for its whole batch (btravstack contract).
   */
  async acquire(): Promise<PoolClient> {
    const client = await this.pool.connect();
    try {
      const who = await client.query<{ su: string; cu: string }>(
        'SELECT session_user AS su, current_user AS cu');
      const w = who.rows[0];
      if (!w || w.su !== this.roleName || w.cu !== this.roleName) {
        throw new Error(`connection identity mismatch: session_user=${w?.su ?? "none"}`);
      }
      return client;
    } catch (err) {
      client.release();
      throw err;
    }
  }

  /** Drop every pooled connection — REQUIRED after credential revocation. */
  async close(): Promise<void> {
    await this.pool.end();
  }

  /** Liveness probe: verifies the credential still authenticates. */
  async healthy(): Promise<boolean> {
    try {
      const c = await this.pool.connect();
      c.release();
      return true;
    } catch {
      return false;
    }
  }
}
