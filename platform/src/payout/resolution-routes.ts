/**
 * Break resolution HTTP surface — LOT-PAYOUT-001-RESOLVE-API.
 *
 * Research basis (2026 deep search):
 *   - Endpoints map to real decisions (letmepost 2026-06): POST /resolutions,
 *     /approve, /apply — an approval is a domain command with state
 *     transitions and audit, not a field update.
 *   - Maker-checker as an API contract (ericgitangu 2026-11-16): a state
 *     conflict is a 409 that turns a synchronous write into a workflow;
 *     single-use consumption; one refusal answer — nothing leaks.
 *   - Put rules in DB constraints (encore 2026-11): the partial
 *     open-per-break uniqueness absorbs duplicate clicks — surface as 409.
 *   - Session-bound actor identity (platform contract): maker/checker/
 *     operator come ONLY from the verified session — client fields ignored.
 *   - Consistent error mapping (kanggle platform registry 2026-12):
 *     state-transition violations -> 409; semantic business rules -> 422;
 *     schema failures -> 400 by the framework.
 */
import type { FastifyInstance } from "fastify";
import type { BreakResolutionService } from "./resolver.js";
import { requireMembership, membershipDenied, type MembershipProbe } from "./membership.js";

const UUID = { type: "string", format: "uuid" } as const;

export interface ResolutionRoutesOptions {
  resolver: BreakResolutionService;
  /**
   * RBAC membership probe (LOT-P3-STAGE-11, LDR-101). Required: routes are
   * fail-closed — building the plugin without a probe leaves every
   * membership check failing with 403, never open.
   */
  membership: MembershipProbe;
}

export async function resolutionRoutes(app: FastifyInstance, opts: ResolutionRoutesOptions): Promise<void> {
  const { resolver, membership } = opts;

  /**
   * MC-3 (LDR-099): actor identity is fail-closed — a session without a
   * verified subject NEVER reaches the resolver as the literal 'unknown';
   * it is a 403 before any DB call.
   */
  const requireActor = (request: { tenant?: { subject?: string } }): string => {
    const subject = request.tenant?.subject;
    if (!subject) {
      const err = new Error("actor identity required: no verified session subject") as Error & { statusCode?: number };
      err.statusCode = 403;
      throw err;
    }
    return subject;
  };

  /**
   * RBAC layer 1 (LDR-101): the membership row IS the source of truth
   * (membership-table pattern — never the session/JWT). No active
   * membership in THIS (tenant, product) -> 403 before any resolver call.
   * The DB backstop (V17) re-checks inside the SECURITY DEFINER functions.
   */
  const requireMembership = async (
    request: { tenant?: { subject?: string; tenantId?: string; productScope?: string } },
    probe: MembershipProbe,
    roles: readonly string[],
    action: string,
  ): Promise<void> => {
    const ctx = request.tenant;
    // unreachable in practice: requireActor already validated the subject,
    // but fail closed rather than assume
    if (!ctx?.subject || !ctx.tenantId || !ctx.productScope) {
      throw Object.assign(new Error("rbac: tenant context missing"), { statusCode: 403 });
    }
    const subject = ctx.subject;
    const tenantId = ctx.tenantId;
    const productId = ctx.productScope;
    const ok = await probe.hasActiveMembership(tenantId, productId, subject, roles);
    if (!ok) throw membershipDenied(action);
  };

  // domain errors -> precise 4xx codes — never a bare 500 (kanggle 2026-12
  // mapping: state conflicts 409, business rules 422). The scope guard in
  // resolver.ts throws a plain Error, so it is mapped here too (fail-closed
  // 403 — the session scope can never reach payout operations).
  app.setErrorHandler((err: Error & { statusCode?: number }, _request, reply) => {
    const msg = err.message ?? "";
    if (msg === "product scope does not permit payout operations") {
      return reply.code(403).send({ error: msg });
    }
    // RBAC (LDR-101): the API gate and the DB backstop share the 'rbac:' prefix
    if (msg.startsWith("rbac:")) {
      return reply.code(403).send({ error: msg });
    }
    if (/not allowed|maker-checker|not found|already resolved|not proposed|not approved|already open|duplicate key|immutable|not rejectable/i.test(msg)) {
      return reply.code(409).send({ error: msg });
    }
    if (/expired|trace_ref|evidence must be|payout not found for journal|account not configured|require/.test(msg)) {
      return reply.code(422).send({ error: msg });
    }
    return reply.send(err);
  });

  // ---------- propose (maker) ----------
  app.post("/payout/breaks/:id/resolutions", {
    schema: {
      body: {
        type: "object", required: ["decision", "evidence"], additionalProperties: false,
        properties: {
          decision: { enum: ["settle", "fail", "return", "dismiss"] },
          traceRef: { type: "string", minLength: 1, maxLength: 128 },
          evidence: { type: "object", minProperties: 1, maxProperties: 32 },
          intentVersion: { type: "integer", minimum: 1, maximum: 2147483647 },
        },
      },
      params: { type: "object", required: ["id"], additionalProperties: false,
                properties: { id: UUID } },
      response: { 201: { type: "object", additionalProperties: true } },
    },
  }, async (request, reply) => {
    const b = request.body as {
      decision: "settle" | "fail" | "return" | "dismiss";
      traceRef?: string; evidence: Record<string, unknown>; intentVersion?: number;
    };
    const p = request.params as { id: string };
    // session-bound maker: a client-supplied maker is ignored (MC-3)
    const maker = requireActor(request);
    // RBAC layer 1 (LDR-101): active maker/admin membership, from DATA
    await requireMembership(request, membership, ["maker", "admin"], "maker");
    const out = await resolver.propose({
      breakId: p.id, decision: b.decision,
      ...(b.traceRef !== undefined ? { traceRef: b.traceRef } : {}),
      evidence: b.evidence, maker,
    });
    reply.header("location", `/payout/resolutions/${out.resolutionId}`);
    return reply.code(201).send(out);
  });

  // ---------- approve (checker) ----------
  app.post("/payout/resolutions/:id/approve", {
    schema: {
      body: {
        type: "object", additionalProperties: false,
        properties: { ttlMinutes: { type: "integer", minimum: 1, maximum: 1440 } },
      },
      params: { type: "object", required: ["id"], additionalProperties: false,
                properties: { id: UUID } },
      response: { 200: { type: "object", additionalProperties: true } },
    },
  }, async (request) => {
    const b = (request.body ?? {}) as { ttlMinutes?: number; note?: string };
    const p = request.params as { id: string };
    // session-bound checker: the V6/V9/V15/V17 DB guard is the backstop (MC-3)
    const checker = requireActor(request);
    // RBAC layer 1 (LDR-101)
    await requireMembership(request, membership, ["checker", "admin"], "checker");
    return resolver.approve(p.id, checker, b.ttlMinutes ?? 60, b.note);
  });

  // ---------- reject (maker or checker; reason mandatory) ----------
  app.post("/payout/resolutions/:id/reject", {
    schema: {
      body: {
        type: "object", required: ["reason"], additionalProperties: false,
        properties: { reason: { type: "string", minLength: 3, maxLength: 512 } },
      },
      params: { type: "object", required: ["id"], additionalProperties: false,
                properties: { id: UUID } },
      response: { 200: { type: "object", additionalProperties: true } },
    },
  }, async (request) => {
    const b = request.body as { reason: string };
    const p = request.params as { id: string };
    const actor = requireActor(request);
    // RBAC layer 1 (LDR-101): all four operational roles may reject
    await requireMembership(request, membership,
      ["maker", "checker", "operator", "admin"], "operational");
    return resolver.reject(p.id, actor, b.reason);
  });

  // ---------- apply (operator) ----------
  app.post("/payout/resolutions/:id/apply", {
    schema: {
      params: { type: "object", required: ["id"], additionalProperties: false,
                properties: { id: UUID } },
      response: { 200: { type: "object", additionalProperties: true } },
    },
  }, async (request) => {
    const p = request.params as { id: string };
    const operator = requireActor(request);
    // RBAC layer 1 (LDR-101)
    await requireMembership(request, membership, ["operator", "admin"], "operator");
    return resolver.apply(p.id, operator);
  });

  // ---------- reads ----------
  app.get("/payout/resolutions/:id", {
    schema: {
      params: { type: "object", required: ["id"], additionalProperties: false,
                properties: { id: UUID } },
    },
  }, async (request, reply) => {
    const p = request.params as { id: string };
    const out = await resolver.get(p.id);
    if (!out) return reply.code(404).send({ error: "resolution not found" });
    return out;
  });

  app.get("/payout/breaks/:id/resolutions", {
    schema: {
      params: { type: "object", required: ["id"], additionalProperties: false,
                properties: { id: UUID } },
    },
  }, async (request) => {
    const p = request.params as { id: string };
    return resolver.listForBreak(p.id);
  });
}
