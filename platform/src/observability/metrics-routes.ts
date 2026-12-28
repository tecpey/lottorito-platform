/**
 * metrics-routes — unauthenticated /metrics + build options (LOT-OPS-012,
 * LDR-144). Registered OUTSIDE the authenticated scope (health scope
 * encapsulation — ADR-009). NO tenant identifiers, NO secrets.
 */
import type { FastifyPluginAsync, FastifyInstance } from "fastify";
import { MetricsRegistry, HttpMetrics, collectRuntimeMetrics, type RuntimeMetricSources } from "./metrics.js";

export interface MetricsRoutesOptions {
  registry: MetricsRegistry;
  sources: RuntimeMetricSources;
}

export function makeMetricsRoutes(opts: MetricsRoutesOptions): FastifyPluginAsync {
  const routes: FastifyPluginAsync = async (scope: FastifyInstance) => {
    scope.get("/metrics", async (_request, reply) => {
      await collectRuntimeMetrics(opts.registry, opts.sources);
      reply.header("content-type", "text/plain; version=0.0.4; charset=utf-8");
      return reply.send(opts.registry.render());
    });
  };
  return routes;
}

/** Hook up HTTP RED instrumentation on the whole app. */
export function attachHttpMetrics(app: FastifyInstance, reg: MetricsRegistry): HttpMetrics {
  const hm = new HttpMetrics(reg);
  const hooks = hm.hooks();
  app.addHook("onRequest", hooks.onRequest as never);
  app.addHook("onResponse", hooks.onResponse as never);
  return hm;
}

export { MetricsRegistry } from "./metrics.js";
export type { RuntimeMetricSources } from "./metrics.js";
