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
  /** LOT-OPS-012 (LDR-144): unauthenticated /metrics plugin — registered
   *  in the UNAUTHENTICATED health scope (no tenant data, no secrets). */
  metricsRoutes?: FastifyPluginAsync;
  /** HTTP RED instrumentation on the whole app (route-PATTERN labels). */
  httpMetricsHooks?: { onRequest: (request: { method?: string; routeOptions?: { url?: string } }) => Promise<void>; onResponse: (request: unknown, reply: { statusCode?: number }) => Promise<void> };
  /**
   * Optional global-identity resolver (LOT-PROD-USERS-001 enforcement).
   * When supplied, EVERY authenticated request is resolved against the
   * platform identity plane BEFORE the tenant context is built:
   *   - resolver returns a row  -> request proceeds (subject anchored to
   *     an active platform user);
   *   - resolver returns NOTHING -> 401 fail-closed (unknown, disabled or
   *     unlinked subject — "an unclear lookup result must never become
   *     permission");
   *   - resolver THROWS (store outage) -> 401 fail-closed as well — a
   *     security control that silently turns itself off under load is not
   *     a control (OWASP/psenger guidance, Dec 2026 sweep).
   * Enforcement is at the single authenticated-scope entry point, so no
   * route can skip it.
   */
  resolveIdentity?: (subject: string) => Promise<{ userId: string; email: string;
    status: string } | null>;
}

declare module 'fastify' {
  interface FastifyRequest {
    tenant?: TenantContext;
    /** Resolved platform identity (present when resolveIdentity is wired). */
    identity?: { userId: string; email: string; status: string };
  }
}

export async function buildServer(opts: BuildOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? false });

  // ---------- health/readiness (unauthenticated, P-08 pattern) ----------
  app.get('/healthz', async () => ({ status: 'ok', version: '0.1.0' }));
  // ---------- metrics (unauthenticated, health scope — LDR-144) ----------
  if (opts.metricsRoutes) {
    await app.register(opts.metricsRoutes);
  }
  if (opts.httpMetricsHooks) {
    app.addHook('onRequest', opts.httpMetricsHooks.onRequest as never);
    app.addHook('onResponse', opts.httpMetricsHooks.onResponse as never);
  }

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
    // LOT-P0 fix (LDR-094): two-phase context binding.
    // Phase 1 (onRequest): async auth — verify the session, resolve the
    // tenant, store it on the request. No ALS binding here: any await in
    // this hook runs on the caller's context and enterWith would not
    // survive into the handler.
    scope.addHook('onRequest', async (request, reply) => {
      const auth = request.headers.authorization;
      if (!auth?.startsWith('Bearer ')) {
        return reply.code(401).send({ error: 'missing bearer token' });
      }
      const session = await opts.verifySession(auth.slice(7).trim());
      if (!session) {
        return reply.code(401).send({ error: 'invalid session' });
      }
      // Global-identity enforcement (LDR-134): fail-closed against the
      // platform identity plane — unknown/disabled/unlinked subject or a
      // resolver outage both deny. Same opaque 401 for every denial path
      // (no oracle for probing).
      if (opts.resolveIdentity) {
        let identity: { userId: string; email: string; status: string } | null = null;
        try {
          identity = await opts.resolveIdentity(session.sub);
        } catch {
          return reply.code(401).send({ error: 'invalid session' });
        }
        if (!identity || identity.status !== 'active') {
          return reply.code(401).send({ error: 'invalid session' });
        }
        request.identity = identity;
      }
      try {
        request.tenant = tenantFromSession(session);
      } catch (err) {
        return reply.code(401).send({ error: (err as Error).message });
      }
    });
    // Phase 2 (preHandler): SYNCHRONOUS re-bind — first statement, no await
    // before it. enterWith mutates the running async context so route
    // handlers, awaited continuations and services calling requireTenant()
    // all stay inside the tenant scope while concurrent requests remain
    // isolated (see the p0 regression suite).
    scope.addHook('preHandler', async (request) => {
      bindTenantToScope(request.tenant!);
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
