export interface TenantContext {
    /** UUID of the authenticated tenant (organisation claim of the session). */
    readonly tenantId: string;
    /** Subject (user principal) from the verified session. */
    readonly subject: string;
    /** Product scope claim, e.g. 'affiliate_agent' | 'lottery' (LDR-046... now canonical scope). */
    readonly productScope: 'affiliate_agent' | 'lottery' | 'lottorito';
}
/** Run `fn` with the given tenant context bound for the whole async chain. */
export declare function runWithTenant<T>(ctx: TenantContext, fn: () => Promise<T>): Promise<T>;
/** Current tenant context, or undefined outside a request. */
export declare function currentTenant(): TenantContext | undefined;
/** Current tenant or throw — for repository code that must be tenant-scoped. */
export declare function requireTenant(): TenantContext;
/**
 * Build a context from a verified session payload.
 * Throws if the session lacks a valid tenant claim — fail closed.
 */
export declare function tenantFromSession(session: {
    orgId?: unknown;
    sub?: unknown;
    scope?: unknown;
}): TenantContext;
