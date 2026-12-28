/**
 * webhook-endpoint-routes — HTTP management surface for the per-tenant
 * webhook endpoint registry (V41 / LOT-ENG-OB-004 / LDR-142).
 *
 * Design (per OWASP Webhook Security Cheat Sheet 2026-12 + REST contract
 * research of 2025): resource-oriented paths under the AUTHENTICATED scope,
 * tenant+product ALWAYS from the ALS tenant context (requireTenant, never
 * from path/body — ADR-002/ADR-009), secrets shown EXACTLY once (create and
 * rotate), state transitions explicit, revocation terminal, uniform 404 for
 * unknown ids (no oracle), fail-closed store errors mapped to 400.
 *
 * Route table (all tenant-scoped):
 *   POST   /webhook-endpoints            → 201 {endpoint, secret}   show-once
 *   GET    /webhook-endpoints            → 200 {data:[...]}         no secrets
 *   GET    /webhook-endpoints/:id        → 200 | 404                no secrets
 *   POST   /webhook-endpoints/:id/rotate → 201 {endpoint, secret}  show-once
 *   POST   /webhook-endpoints/:id/suspend  → 200 {endpoint}
 *   POST   /webhook-endpoints/:id/activate → 200 {endpoint}        rotating→activate forbidden (overlap integrity)
 *   DELETE /webhook-endpoints/:id        → 200 {endpoint}           REVOKED, terminal
 *
 * Security properties (tested, G24):
 *   - no auth        → 401 (authenticated-scope hook, server.ts)
 *   - cross-tenant   → RLS + explicit tenant args from context; a foreign id is 404, never leaked
 *   - revoked        → every transition rejected (terminal state)
 *   - rotated secret → shown once; subsequent reads NEVER contain it
 */
import type { FastifyPluginAsync } from "fastify";
import { requireTenant } from "../tenants/context.js";
import { WebhookEndpointStore, type WebhookEndpointMeta } from "./webhook-endpoint-store.js";

export interface WebhookEndpointRoutesOptions {
  store: WebhookEndpointStore;
}

function publicView(m: WebhookEndpointMeta) {
  // NEVER expose url_raw, sealed secrets or audit-only columns.
  return {
    endpoint_id: m.endpoint_id,
    tenant_id: m.tenant_id,
    product_id: m.product_id,
    url: m.url,
    event_types: m.event_types,
    state: m.state,
    overlap_until: m.overlap_until,
    replaced_by: m.replaced_by,
  };
}

const TERMINAL = "revoked";

export function makeWebhookEndpointRoutes(): FastifyPluginAsync<WebhookEndpointRoutesOptions> {
  const routes: FastifyPluginAsync<WebhookEndpointRoutesOptions> = async (scope, opts) => {
    const store = opts.store;

    scope.post("/webhook-endpoints", async (request, reply) => {
      const ctx = requireTenant();
      const body = (request.body ?? {}) as { url?: unknown };
      if (typeof body.url !== "string" || body.url.length === 0 || body.url.length > 2048) {
        return reply.code(400).send({ error: "body.url must be a string (<=2048 chars)" });
      }
      try {
        const r = await store.create(ctx.tenantId, ctx.productScope, body.url);
        return reply.code(201).send({ endpoint: publicView(r.endpoint), secret: r.secret });
      } catch (err) {
        return reply.code(400).send({ error: (err as Error).message });
      }
    });

    scope.get("/webhook-endpoints", async () => {
      const ctx = requireTenant();
      const rows = await store.list(ctx.tenantId, ctx.productScope);
      return { data: rows.map(publicView) };
    });

    scope.get("/webhook-endpoints/:id", async (request, reply) => {
      const ctx = requireTenant();
      const { id } = request.params as { id: string };
      const row = await store.get(ctx.tenantId, ctx.productScope, id);
      if (!row) return reply.code(404).send({ error: "not found" });
      return publicView(row);
    });

    scope.post("/webhook-endpoints/:id/rotate", async (request, reply) => {
      const ctx = requireTenant();
      const { id } = request.params as { id: string };
      try {
        const r = await store.rotate(ctx.tenantId, ctx.productScope, id);
        return reply.code(201).send({ endpoint: publicView(r.endpoint), secret: r.secret });
      } catch (err) {
        // uniform no-oracle mapping: unknown/rotating/revoked ids all 404
        return reply.code(404).send({ error: "not found" });
      }
    });

        for (const action of ["suspend", "activate"] as const) {
      scope.post(`/webhook-endpoints/:id/${action}`, async (request, reply) => {
        const ctx = requireTenant();
        const { id } = request.params as { id: string };
        const cur = await store.get(ctx.tenantId, ctx.productScope, id);
        if (!cur) return reply.code(404).send({ error: "not found" });
        if (cur.state === TERMINAL) {
          return reply.code(409).send({ error: `endpoint is ${TERMINAL}: state transitions are terminal` });
        }
        if (action === "activate" && cur.state === "rotating") {
          // overlap window integrity: only rotate() resolves a rotating pair
          return reply.code(409).send({ error: "rotating endpoint must be resolved via rotate()" });
        }
        const target = action === "suspend" ? "suspended" : "active";
        const ok = await store.setState(ctx.tenantId, ctx.productScope, id, target);
        if (!ok) return reply.code(409).send({ error: `transition ${cur.state} -> ${target} not permitted` });
        const m = await store.get(ctx.tenantId, ctx.productScope, id);
        if (!m) return reply.code(404).send({ error: "not found" });
        return publicView(m);
      });
    }

    scope.delete("/webhook-endpoints/:id", async (request, reply) => {
      const ctx = requireTenant();
      const { id } = request.params as { id: string };
      const cur = await store.get(ctx.tenantId, ctx.productScope, id);
      if (!cur) return reply.code(404).send({ error: "not found" });
      const ok = await store.setState(ctx.tenantId, ctx.productScope, id, TERMINAL);
      if (!ok) return reply.code(409).send({ error: "revocation not permitted from the current state" });
      const m = await store.get(ctx.tenantId, ctx.productScope, id);
      if (!m) return reply.code(404).send({ error: "not found" });
      return publicView(m);
    });
  };
  return routes;
}
