/**
 * Lottorito platform skeleton server — per LOT-TECH-ADR-002 (ADR-001/009).
 *
 * Fastify v5, plugin-encapsulated bounded contexts (modular monolith),
 * tenant hook resolving ONLY from the verified session, schema validation
 * on every route (fastify JSON-schema), health/readiness endpoints
 * (P-08 pattern).
 */
import Fastify, { type FastifyInstance, type FastifyPluginAsync } from 'fastify';
import type { Pool } from 'pg';
import { tenantFromSession, bindTenantToScope, type TenantContext } from './tenants/context.js';

export interface BuildOptions {
  logger?: boolean;
  /** Called to verify an incoming bearer token and return the session claims. */
  verifySession: (token: string) => Promise<{ orgId: string; sub: string; scope?: string } | null>;
  /** Optional direct pool used only by /readyz (no tenant context there). */
  probePool?: Pool;
  /**
   * Plugins registered INSIDE the authenticated scope (tenant hook applied,
   * request.tenant available). Bounded contexts mount their routes here —
   * never at the top level, which would bypass session-only resolution.
   */
  authenticatedPlugins?: FastifyPluginAsync[];
}

declare module 'fastify' {
  interface FastifyRequest {
    tenant?: TenantContext;
  }
}

export async function buildServer(opts: BuildOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? false });

  // ---------- health/readiness (unauthenticated, P-08 pattern) ----------
  app.get('/healthz', async () => ({ status: 'ok', version: '0.1.0' }));
  app.get('/readyz', async () => {
    if (opts.probePool) {
      try {
        await opts.probePool.query('SELECT 1');
        return { status: 'ready' };
      } catch {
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
    /*
     * This must remain a callback-style Fastify hook. After asynchronous
     * session verification, run the lifecycle continuation (done) inside
     * AsyncLocalStorage.run(). Fastify's hook runner invokes the next hook
     * synchronously from done; downstream hooks/handlers then create their
     * async resources inside the tenant scope.
     *
     * Do not convert this to an async hook that only awaits runWithTenant()
     * around a short callback: that scope ends before Fastify continues.
     */
    scope.addHook('onRequest', (request, reply, done) => {
      const authenticate = async (): Promise<void> => {
        const auth = request.headers.authorization;
        if (!auth?.startsWith('Bearer ')) {
          reply.code(401).send({ error: 'missing bearer token' });
          return;
        }

        const session = await opts.verifySession(auth.slice(7).trim());
        if (!session) {
          reply.code(401).send({ error: 'invalid session' });
          return;
        }

        let ctx: TenantContext;
        try {
          ctx = tenantFromSession(session);
        } catch (err) {
          reply.code(401).send({ error: (err as Error).message });
          return;
        }

        request.tenant = ctx;
        runWithTenant(ctx, () => done());
      };

      void authenticate().catch((err: unknown) => {
        done(err instanceof Error ? err : new Error('session verification failed'));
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

    for (const plugin of opts.authenticatedPlugins ?? []) {
      await scope.register(plugin);
    }
  });

  return app;
}
