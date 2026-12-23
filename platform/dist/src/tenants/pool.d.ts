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
 * without row-level security privileges on restricted relations; the pool
 * resets the context on release so a pooled connection can never leak a
 * previous tenant's setting (context-reset test is mandatory in CI).
 */
import { type PoolClient } from 'pg';
export interface TenantPoolOptions {
    connectionString: string;
    max?: number;
    idleTimeoutMillis?: number;
    connectionTimeoutMillis?: number;
}
export declare class TenantPool {
    private readonly pool;
    constructor(opts: TenantPoolOptions);
    /**
     * Run `fn` inside a tenant-scoped transaction.
     * The tenant comes from the AsyncLocalStorage context (verified session),
     * never from caller arguments that could be client-influenced.
     */
    withTenantTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T>;
    close(): Promise<void>;
}
