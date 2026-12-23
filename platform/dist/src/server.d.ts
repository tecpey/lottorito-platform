/**
 * Lottorito platform skeleton server — per LOT-TECH-ADR-002 (ADR-001/009).
 *
 * Fastify v5, plugin-encapsulated bounded contexts (modular monolith),
 * tenant hook resolving ONLY from the verified session, schema validation
 * on every route (fastify JSON-schema), health/readiness endpoints
 * (P-08 pattern).
 */
import { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { type TenantContext } from './tenants/context.js';
export interface BuildOptions {
    logger?: boolean;
    /** Called to verify an incoming bearer token and return the session claims. */
    verifySession: (token: string) => Promise<{
        orgId: string;
        sub: string;
        scope?: string;
    } | null>;
    /** Optional direct pool used only by /readyz (no tenant context there). */
    probePool?: Pool;
}
declare module 'fastify' {
    interface FastifyRequest {
        tenant?: TenantContext;
    }
}
export declare function buildServer(opts: BuildOptions): Promise<FastifyInstance>;
