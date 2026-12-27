/**
 * Tenant context — per ADR-002/ADR-009 (LOT-TECH-ADR-002).
 *
 * The tenant identity comes ONLY from the verified session payload, never
 * from client-supplied headers or body fields. It is carried in
 * AsyncLocalStorage so deep code (repositories, RLS pool) can read it
 * without parameter drilling, and every DB transaction sets it via
 * `SET LOCAL app.tenant_id` for PostgreSQL Row-Level Security.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

export interface TenantContext {
  /** UUID of the authenticated tenant (organisation claim of the session). */
  readonly tenantId: string;
  /** Subject (user principal) from the verified session. */
  readonly subject: string;
  /** Product scope claim, e.g. 'affiliate_agent' | 'lottery' (LDR-046... now canonical scope). */
  readonly productScope: 'affiliate_agent' | 'lottery' | 'lottorito';
}

const storage = new AsyncLocalStorage<TenantContext>();

/**
 * Run a synchronous or asynchronous continuation with the given tenant
 * context. Async resources created by fn inherit this context.
 *
 * For Fastify request propagation, invoke the lifecycle continuation (the
 * callback-style hook's done function) from inside this scope. Wrapping only
 * a short setup callback does not scope later Fastify lifecycle execution.
 */
export function runWithTenant<T>(ctx: TenantContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

/** Current tenant context, or undefined outside a request. */
export function currentTenant(): TenantContext | undefined {
  return storage.getStore();
}

/** Current tenant or throw — for repository code that must be tenant-scoped. */
export function requireTenant(): TenantContext {
  const ctx = storage.getStore();
  if (!ctx) {
    throw new Error('tenant context missing: repository called outside a tenant-scoped request');
  }
  return ctx;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Build a context from a verified session payload.
 * Throws if the session lacks a valid tenant claim — fail closed.
 */
export function tenantFromSession(session: {
  orgId?: unknown;
  sub?: unknown;
  scope?: unknown;
}): TenantContext {
  if (typeof session.orgId !== 'string' || !UUID_RE.test(session.orgId)) {
    throw new Error('invalid session: missing or malformed org claim');
  }
  if (typeof session.sub !== 'string' || session.sub.length === 0 || session.sub.length > 256) {
    throw new Error('invalid session: missing subject');
  }
  const scope = session.scope === 'affiliate_agent' || session.scope === 'lottery'
    ? session.scope
    : 'lottorito';
  return { tenantId: session.orgId, subject: session.sub, productScope: scope };
}

/**
 * Re-bind the tenant context into the CURRENT async execution context without
 * introducing an await point (ADR-002/ADR-009; LDR-094).
 *
 * `runWithTenant(ctx, fn)` only spans `fn` — a fastify `onRequest` hook that
 * used it left every route handler OUTSIDE the AsyncLocalStorage scope, so
 * `requireTenant()` failed closed at runtime (LOT-P0-TENANT-CONTEXT-AUDIT).
 * `enterWith` mutates the running context instead: the hook, the request
 * lifecycle and every awaited continuation stay inside the scope, while
 * concurrent requests remain isolated (verified by the P0 probe suite).
 */
export function bindTenantToScope(ctx: TenantContext): void {
  storage.enterWith(ctx);
}
