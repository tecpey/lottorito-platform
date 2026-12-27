/**
 * Payout HTTP surface — LOT-PAYOUT-001-API.
 *
 * Contract-identical with the platform skeleton (server.ts): the tenant
 * comes ONLY from the verified session (never client fields), schema
 * validation on every route, fail-closed product scope, and all state
 * changes guarded by the V6 domain functions (no direct state writes).
 *
 * Actor identity: the session subject is bound server-side for every
 * event route — a client-supplied `actor` is ignored (a session can never
 * act under a different principal's name). The V6 maker-checker guard
 * remains the DB-level backstop regardless of the HTTP layer.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PayoutService,
              DestinationEvent, PayoutEvent } from "./service.js";
import { ProductScopeError } from "./service.js";

const UUID = { type: "string", format: "uuid" } as const;
const CCY = { type: "string", pattern: "^[A-Z]{3}$" } as const;
const MINOR = { type: "string", pattern: "^[0-9]{1,38}$" } as const;
const IDEM = { type: "string", minLength: 1, maxLength: 128,
               pattern: "^[A-Za-z0-9._:-]{1,128}$" } as const;

export interface PayoutRoutesOptions {
  /** Static service (shared-pool path — pre-V30 wiring, unit tests). */
  service?: PayoutService;
  /** Per-request service factory: builds the service on THIS request's
   * authenticated tenant pool (request.tenantDb, V28/V30 path). Exactly one
   * of `service` / `makeService` must be provided. */
  makeService?: (request: FastifyRequest) => PayoutService;
}

export async function payoutRoutes(app: FastifyInstance, opts: PayoutRoutesOptions): Promise<void> {
  const { service, makeService } = opts;
  if (!service && !makeService) {
    throw new Error("payoutRoutes: provide either service or makeService");
  }
  // resolved per request: under makeService every op runs on the caller's
  // authenticated tenant pool (SCRAM identity + dual GUCs), never shared
  const svcFor = (request: FastifyRequest): PayoutService =>
    makeService ? makeService(request) : service!;

  // domain + scope errors map to precise 4xx codes — never a bare 500
  app.setErrorHandler((err: Error & { statusCode?: number }, _request, reply) => {
    if (err instanceof ProductScopeError) {
      return reply.code(403).send({ error: err.message });
    }
    const msg = err.message ?? "";
    if (/not allowed|maker-checker|no valid|changed after approval|not found|must be verified/.test(msg)) {
      return reply.code(409).send({ error: msg });
    }
    if (/balance|sufficiency|trace_ref|return_ref|fingerprint does not match|must start/.test(msg)) {
      return reply.code(422).send({ error: msg });
    }
    return reply.send(err);
  });

  // ---------- destinations ----------
  app.post("/payout/destinations", {
    schema: {
      body: {
        type: "object", required: ["holderRef", "kind", "network", "currencyCode", "details"],
        additionalProperties: false,
        properties: {
          holderRef: { type: "string", minLength: 1, maxLength: 256 },
          kind: { enum: ["bank", "wallet"] },
          network: { type: "string", minLength: 1, maxLength: 127 },
          currencyCode: CCY,
          details: { type: "object", minProperties: 1, maxProperties: 32 },
        },
      },
      response: { 200: { type: "object", additionalProperties: true },
                  201: { type: "object", additionalProperties: true } },
    },
  }, async (request, reply) => {
    const b = request.body as {
      holderRef: string; kind: "bank" | "wallet"; network: string;
      currencyCode: string; details: Record<string, unknown>;
    };
    const out = await svcFor(request).createDestination({
      holderRef: b.holderRef, kind: b.kind, network: b.network,
      currencyCode: b.currencyCode, details: b.details,
    });
    reply.header("location", `/payout/destinations/${out.destinationId}`);
    return reply.code(out.duplicate ? 200 : 201).send(out);
  });

  app.post("/payout/destinations/:id/events", {
    schema: {
      body: {
        type: "object", required: ["event", "detail"], additionalProperties: false,
        properties: {
          event: { enum: ["verify", "approve", "reject", "revoke", "update_details"] },
          detail: { type: "object", maxProperties: 16 },
        },
      },
      params: { type: "object", required: ["id"], additionalProperties: false,
                properties: { id: UUID } },
      response: { 200: { type: "object", additionalProperties: true } },
    },
  }, async (request) => {
    const b = request.body as { event: DestinationEvent; detail: Record<string, unknown> };
    const p = request.params as { id: string };
    // plain subject: the V6 maker-checker compares the actor with the
    // requester — the session principal is the only actor identity
    const actor = request.tenant?.subject ?? "unknown";
    return svcFor(request).destinationEvent(p.id, b.event, actor, b.detail);
  });

  app.get("/payout/destinations/:id", {
    schema: {
      params: { type: "object", required: ["id"], additionalProperties: false,
                properties: { id: UUID } },
    },
  }, async (request, reply) => {
    const p = request.params as { id: string };
    const out = await svcFor(request).getDestination(p.id);
    if (!out) return reply.code(404).send({ error: "destination not found" });
    return out;
  });

  // ---------- instructions ----------
  app.post("/payout/instructions", {
    schema: {
      body: {
        type: "object",
        required: ["amountMinor", "currencyCode", "destinationId", "idempotencyKey"],
        additionalProperties: false,
        properties: { amountMinor: MINOR, currencyCode: CCY,
                      destinationId: UUID, idempotencyKey: IDEM },
      },
      response: { 200: { type: "object", additionalProperties: true },
                  201: { type: "object", additionalProperties: true } },
    },
  }, async (request, reply) => {
    const b = request.body as {
      amountMinor: string; currencyCode: string; destinationId: string; idempotencyKey: string;
    };
    const out = await svcFor(request).createPayout({
      destinationId: b.destinationId, amountMinor: b.amountMinor,
      currencyCode: b.currencyCode, idempotencyKey: b.idempotencyKey,
    });
    reply.header("location", `/payout/instructions/${out.payoutId}`);
    return reply.code(out.duplicate ? 200 : 201).send(out);
  });

  app.post("/payout/instructions/:id/events", {
    schema: {
      body: {
        type: "object", required: ["event", "detail"], additionalProperties: false,
        properties: {
          event: { enum: ["approve", "cancel", "submit", "ack", "settle", "fail", "return"] },
          detail: { type: "object", maxProperties: 16 },
        },
      },
      params: { type: "object", required: ["id"], additionalProperties: false,
                properties: { id: UUID } },
      response: { 200: { type: "object", additionalProperties: true } },
    },
  }, async (request, reply) => {
    const b = request.body as { event: PayoutEvent; detail: Record<string, unknown> };
    const p = request.params as { id: string };
    // plain subject: the V6 maker-checker compares the actor with the
    // requester — the session principal is the only actor identity
    const actor = request.tenant?.subject ?? "unknown";
    return svcFor(request).payoutEvent(p.id, b.event, actor, b.detail);
  });

  /** POST /payout/rail-events — provider rail event intake (persist-before-
   *  ACK, guarded forward-only application; duplicates ACK 200, no effect). */
  app.post("/payout/rail-events", { schema: { body: {
    type: "object",
    required: ["provider", "providerEventId", "payoutId", "eventKind"],
    additionalProperties: false,
    properties: {
      provider: { type: "string", minLength: 1, maxLength: 64 },
      providerEventId: { type: "string", minLength: 1, maxLength: 128 },
      payoutId: UUID,
      eventKind: { enum: ["approve", "submit", "ack", "settle", "fail", "return", "cancel"] },
      providerStatusAt: { type: "string", format: "date-time" },
      payload: { type: "object", maxProperties: 16 },
      receivedBy: { type: "string", minLength: 1, maxLength: 128 },
    },
  } } }, async (request, reply) => {
    const b = request.body as { provider: string; providerEventId: string;
      payoutId: string; eventKind: "ack" | "settle" | "fail" | "return" | "cancel";
      providerStatusAt?: string; payload?: Record<string, unknown>; receivedBy: string };
    try {
      const out = await svcFor(request).intakeRailEvent(b);
      // duplicates/stale are successful no-ops with 200 (provider retry loop
      // semantics); only contradictions surface as 409 for ops routing
      return reply.code(out.outcome === "contradictory" ? 409 : 200).send(out);
    } catch (err) {
      const msg = (err as Error).message ?? "";
      if (/not found/.test(msg)) return reply.code(404).send({ error: msg });
      if (/transition|gate|fencing|state/.test(msg)) return reply.code(409).send({ error: msg });
      request.log.error({ err }, "rail event intake error");
      return reply.code(500).send({ error: "internal" });
    }
  });

  /** POST /payout/rail-relay — claim + apply one batch of pending rail
   *  inbox events (lease + fencing; idempotent downstream). Ops-triggered;
   *  also safe to run on a schedule. */
  app.post("/payout/rail-relay", { schema: { body: {
    type: "object",
    required: ["workerId"],
    properties: {
      workerId: { type: "string", minLength: 1, maxLength: 128 },
      batchSize: { type: "integer", minimum: 1, maximum: 50 },
      leaseSeconds: { type: "integer", minimum: 30, maximum: 600 },
    },
    additionalProperties: false,
  } } }, async (request, reply) => {
    const svc = svcFor(request);
    const body = request.body as { workerId: string; batchSize?: number; leaseSeconds?: number };
    try {
      const out = await svc.relayInboxBatch(body);
      return reply.code(200).send(out);
    } catch (err) {
      request.log.error({ err }, "rail relay error");
      return reply.code(500).send({ error: "internal" });
    }
  });

  /** GET /payout/sweep/stale-in-transit — read-only ops report of in-transit
   *  silence past the window (rzifi sweep semantics). */
  app.get("/payout/sweep/stale-in-transit", { schema: { querystring: {
    type: "object", properties: { windowMinutes: { type: "integer", minimum: 5, maximum: 10080 } },
    additionalProperties: false,
  } } }, async (request, reply) => {
    const q = request.query as { windowMinutes?: number };
    return svcFor(request).sweepStaleInTransit(q.windowMinutes ?? 60);
  });

  app.get("/payout/instructions/:id", {
    schema: {
      params: { type: "object", required: ["id"], additionalProperties: false,
                properties: { id: UUID } },
    },
  }, async (request, reply) => {
    const p = request.params as { id: string };
    const out = await svcFor(request).getPayout(p.id);
    if (!out) return reply.code(404).send({ error: "payout not found" });
    return out;
  });
}
