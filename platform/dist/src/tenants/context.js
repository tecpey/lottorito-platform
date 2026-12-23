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
const storage = new AsyncLocalStorage();
/** Run `fn` with the given tenant context bound for the whole async chain. */
export function runWithTenant(ctx, fn) {
    return storage.run(ctx, fn);
}
/** Current tenant context, or undefined outside a request. */
export function currentTenant() {
    return storage.getStore();
}
/** Current tenant or throw — for repository code that must be tenant-scoped. */
export function requireTenant() {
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
export function tenantFromSession(session) {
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
//# sourceMappingURL=context.js.map