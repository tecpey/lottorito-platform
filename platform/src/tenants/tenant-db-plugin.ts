/**
 * tenantDbPlugin — server integration of the authenticated tenant path
 * (LOT-OPS-006 / V25 / V26 / V27).
 *
 * Mounted INSIDE the authenticated scope via authenticatedPlugins. Decorates
 * the request with `request.tenantDb` — a bound `withTenantTransaction` for
 * the CONTEXT tenant's authenticated pool (registry-backed), so route
 * handlers never construct pools themselves and can never target another
 * tenant's connection.
 *
 * Reuse rule: the registry caches one pool per (tenant, product) — the
 * first HTTP request for a tenant lazily opens its authenticated pool and
 * later requests reuse it. Handlers use `request.tenantDb(fn)` exactly like
 * they would use TenantPool.withTenantTransaction.
 *
 * Shutdown: `closeTenantDbs(app)` drains the registry (graceful shutdown).
 */
import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import type { FastifyPluginAsync } from 'fastify';
import type { PoolClient } from 'pg';
import {
  TenantPoolRegistry,
  type TenantPoolRegistryOptions,
} from './pool-registry.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Authenticated tenant transaction runner (registry-backed). */
    tenantDb?: <T>(fn: (client: PoolClient) => Promise<T>) => Promise<T>;
  }
}

export interface TenantDbPluginOptions extends TenantPoolRegistryOptions {
  /** Optional process-level registry shared with schedulers and other adapters. */
  registry?: TenantPoolRegistry;
}

const tenantDbPluginImpl: FastifyPluginAsync<TenantDbPluginOptions> = async (scope, opts) => {
  const { registry: sharedRegistry, ...registryOptions } = opts;
  const registry = sharedRegistry ?? new TenantPoolRegistry(registryOptions);
  // bind the registry to the authenticated scope — handlers call
  // request.tenantDb(fn) and the registry reads the ALS context itself
  scope.addHook('onRequest', async (request) => {
    request.tenantDb = (fn) => registry.withTenantTransaction(fn);
  });
  // expose the registry for shutdown/invalidate administration
  (scope as unknown as { tenantRegistry?: TenantPoolRegistry }).tenantRegistry = registry;
};

// fastify-plugin: break encapsulation so the onRequest hook applies to ALL
// sibling route plugins inside the authenticated scope. NOTE: must be
// registered DIRECTLY in the authenticatedPlugins array (never wrapped in
// another async plugin) or the skip-encapsulation is lost.
export const tenantDbPlugin = fp(tenantDbPluginImpl, {
  fastify: '5.x',
  name: 'lottorito-tenant-db',
});

/** Options-carrying variant for direct use in authenticatedPlugins. */
export function makeTenantDbPlugin(opts: TenantDbPluginOptions) {
  return fp(async (scope) => tenantDbPluginImpl(scope, opts), {
    fastify: '5.x',
    name: 'lottorito-tenant-db',
  });
}

/** Drain every authenticated tenant pool held by the server's registry. */
export async function closeTenantDbs(app: FastifyInstance): Promise<void> {
  const reg = (app as unknown as { tenantRegistry?: TenantPoolRegistry }).tenantRegistry;
  if (reg) await reg.closeAll();
}

export type { TenantPoolRegistry };
