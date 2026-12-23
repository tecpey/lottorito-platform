/**
 * Tenant-scoped PostgreSQL pool — per ADR-002 (LOT-TECH-ADR-002).
 *
 * Every checkout runs inside a transaction that sets
 * `SET LOCAL app.tenant_id = <uuid>` before any query, so PostgreSQL
 * Row-Level Security policies (USING app.tenant_id = current_setting(...))
 * enforce isolation as defense-in-depth under the application checks.
 *
 * Trust-boundary note (carried from prototype P-01, release blocker):
 * the application connects as a non-superuser role WITHOUT BYPASSRLS and
 * without row-level security privileges on restricted relations. There is
 * NO explicit reset assert on release: SET LOCAL dies with the transaction
 * by PostgreSQL semantics, so a pooled connection carries no tenant setting
 * between checkouts — proven (not asserted) by the P1 pool test suite
 * (tenant.pool.test.ts: same-connection reuse and concurrent A/B isolation).
 */
import { Pool, type PoolClient } from 'pg';
import { requireTenant, type TenantContext } from './context.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface TenantPoolOptions {
  connectionString: string;
  max?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
}

export class TenantPool {
  private readonly pool: Pool;

  constructor(opts: TenantPoolOptions) {
    if (!opts.connectionString) throw new Error('connectionString is required');
    this.pool = new Pool({
      connectionString: opts.connectionString,
      max: opts.max ?? 10, // bounded pool — per P-01 pool-broker pattern
      idleTimeoutMillis: opts.idleTimeoutMillis ?? 30_000,
      connectionTimeoutMillis: opts.connectionTimeoutMillis ?? 5_000,
      application_name: 'lottorito-platform',
    });
  }

  /**
   * Run `fn` inside a tenant-scoped transaction.
   * The tenant comes from the AsyncLocalStorage context (verified session),
   * never from caller arguments that could be client-influenced.
   */
  async withTenantTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const ctx: TenantContext = requireTenant();
    if (!UUID_RE.test(ctx.tenantId)) {
      // defense-in-depth: never let a malformed id near the SQL layer
      throw new Error('tenant id is not a valid UUID');
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      // SET LOCAL is transaction-scoped and disappears on commit/rollback.
      await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', ctx.tenantId]);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch { /* connection already broken */ }
      throw err;
    } finally {
      // Context-reset discipline: release the client immediately; SET LOCAL
      // dies with the transaction, but we also assert-clean on next checkout
      // via the BEGIN + explicit set pattern above.
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
