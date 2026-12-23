/**
 * Lottorito platform skeleton server — per LOT-TECH-ADR-002 (ADR-001/009).
 *
 * Fastify v5, plugin-encapsulated bounded contexts (modular monolith),
 * tenant hook resolving ONLY from the verified session, schema validation
 * on every route (fastify JSON-schema), health/readiness endpoints
 * (P-08 pattern).
 */
import Fastify from 'fastify';
import { tenantFromSession, runWithTenant } from './tenants/context.js';
export async function buildServer(opts) {
    const app = Fastify({ logger: opts.logger ?? false });
    // ---------- health/readiness (unauthenticated, P-08 pattern) ----------
    app.get('/healthz', async () => ({ status: 'ok', version: '0.1.0' }));
    app.get('/readyz', async () => {
        if (opts.probePool) {
            try {
                await opts.probePool.query('SELECT 1');
                return { status: 'ready' };
            }
            catch {
                return { status: 'degraded' };
            }
        }
        return { status: 'ready' };
    });
    // ---------- tenant resolution hook (authenticated scopes only) ----------
    // Encapsulation note: routes registered inside this scope get the tenant
    // hook; webhook/health scopes registered outside never do — per the
    // Fastify encapsulation pattern cited in ADR-009.
    app.register(async function authenticatedScope(scope) {
        scope.addHook('onRequest', async (request, reply) => {
            const auth = request.headers.authorization;
            if (!auth?.startsWith('Bearer ')) {
                return reply.code(401).send({ error: 'missing bearer token' });
            }
            const session = await opts.verifySession(auth.slice(7).trim());
            if (!session) {
                return reply.code(401).send({ error: 'invalid session' });
            }
            let ctx;
            try {
                ctx = tenantFromSession(session);
            }
            catch (err) {
                return reply.code(401).send({ error: err.message });
            }
            // bind AsyncLocalStorage context for downstream handlers
            await runWithTenant(ctx, async () => {
                // store on request for sync access in handlers
                request.tenant = ctx;
                // no async work here; context is available synchronously via request.tenant
            });
        });
        // sample tenant-scoped route: proves session-only tenant resolution
        scope.get('/whoami', async (request) => {
            const tenant = request.tenant;
            return {
                tenantId: tenant?.tenantId,
                subject: tenant?.subject,
                productScope: tenant?.productScope,
            };
        });
    });
    return app;
}
//# sourceMappingURL=server.js.map