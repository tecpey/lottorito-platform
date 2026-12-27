/**
 * Commission HTTP surface — g10 slice 1 (LOT-ENG-COMM-001 v1).
 * Contract-identical with payout/ledger/membership routes: tenant ONLY from
 * the verified session, schema validation on every route, server-bound actor.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { CommissionService } from "./service.js";
import { consumeConversionEvent, type ConversionPayload } from "./consumer.js";

const CCY = { type: "string", pattern: "^[A-Z]{3}$" } as const;
const MINOR = { type: "string", pattern: "^[0-9]{1,38}$" } as const;
const ID = { type: "string", minLength: 1, maxLength: 128,
             pattern: "^[A-Za-z0-9._:-]{1,128}$" } as const;
const UUID = { type: "string", format: "uuid" } as const;

export interface CommissionRoutesOptions {
  makeService?: (request: FastifyRequest) => CommissionService;
  service?: CommissionService; // static shared-pool path (tests)
  /** Outbox consumer path: ingest a conversion (server-tenant-bound, D3/D6). */
  makeRunner?: (request: FastifyRequest) =>
    <T>(fn: (client: import("pg").PoolClient) => Promise<T>) => Promise<T>;
}

export async function commissionRoutes(app: FastifyInstance, opts: CommissionRoutesOptions): Promise<void> {
  const { service, makeService } = opts;
  if (!service && !makeService) {
    throw new Error("commissionRoutes: provide either service or makeService");
  }
  const svcFor = (request: FastifyRequest): CommissionService =>
    makeService ? makeService(request) : service!;

  app.setErrorHandler((err: Error & { statusCode?: number }, request, reply) => {
    const msg = err.message ?? "";
    if (/append-only/.test(msg)) return reply.code(409).send({ error: msg });
    if (/not found/.test(msg)) return reply.code(404).send({ error: msg });
    if (/apply requires status|transition .* is not valid/.test(msg)) {
      return reply.code(409).send({ error: msg });
    }
    if (/balance|account|currency/.test(msg)) return reply.code(422).send({ error: msg });
    if (/hold reason is required/.test(msg)) return reply.code(422).send({ error: msg });
    if (/linked to a payout run/.test(msg)) return reply.code(409).send({ error: msg });
    request.log.error({ err: err }, "commission route internal error");
    if (/maker-checker violation|not open|still has other open holds/.test(msg)) {
      return reply.code(409).send({ error: msg });
    }
    request.log.error({ err: err }, "commission route internal error");
    return reply.code(500).send({ error: "internal" });
  });

  /** POST /commission/events — ingest a conversion (draft; read-and-keep on dup). */
  app.post("/commission/events", { schema: { body: {
    type: "object",
    required: ["attributionId", "ruleVersion", "periodId", "payeeRole",
               "payeeRef", "amountMinor", "currencyCode"],
    properties: {
      attributionId: ID, ruleVersion: { type: "integer", minimum: 1 },
      periodId: ID, payeeRole: ID, payeeRef: ID,
      amountMinor: MINOR, currencyCode: CCY, originRef: { type: "string", maxLength: 256 },
    },
    additionalProperties: false,
  } } }, async (request, reply) => {
    const svc = svcFor(request);
    const b = request.body as { attributionId: string; ruleVersion: number; periodId: string;
      payeeRole: string; payeeRef: string; amountMinor: string; currencyCode: string; originRef?: string };
    const res = await svc.ingest(b);
    return reply.code(res.duplicate ? 200 : 201).send(res);
  });

  /** POST /commission/events/:eventId/earned — FULL maker-checker (maker proposes, checker approves). */
  app.post("/commission/events/:eventId/earned", { schema: { body: {
    type: "object", required: ["makerActor", "checkerActor"],
    properties: { makerActor: ID, checkerActor: ID, reason: { type: "string", maxLength: 256 } },
    additionalProperties: false,
  } } }, async (request, reply) => {
    const svc = svcFor(request);
    const p = request.params as { eventId: string };
    const b = request.body as { makerActor: string; checkerActor: string; reason?: string };
    try {
      await svc.markEarned(p.eventId, b.makerActor, b.checkerActor, b.reason ?? "approved");
    } catch (err) {
      const msg = (err as Error).message ?? "";
      if (/maker-checker violation/.test(msg)) return reply.code(409).send({ error: msg });
      if (/not found/.test(msg)) return reply.code(404).send({ error: msg });
      if (/requires status|already exists|no longer a draft/.test(msg)) return reply.code(409).send({ error: msg });
      throw err;
    }
    const s = await svc.get(p.eventId);
    return reply.code(200).send(s);
  });

  /** POST /commission/rules — create a new rule version as a DRAFT. */
  app.post("/commission/rules", { schema: { body: {
    type: "object", required: ["actor", "definition"],
    properties: { actor: ID, definition: { type: "object" } },
    additionalProperties: false,
  } } }, async (request, reply) => {
    const svc = svcFor(request);
    const b = request.body as { actor: string; definition: unknown };
    const res = await svc.createRule(b.definition, b.actor);
    return reply.code(201).send(res);
  });

  /** POST /commission/rules/:version/promote — four-eyes activation. */
  app.post("/commission/rules/:version/promote", { schema: {
    params: { type: "object", required: ["version"],
      properties: { version: { type: "integer", minimum: 1 } }, additionalProperties: false },
    body: { type: "object", required: ["actor"],
      properties: { actor: ID }, additionalProperties: false },
  } }, async (request, reply) => {
    const svc = svcFor(request);
    const p = request.params as { version: number };
    const b = request.body as { actor: string };
    try {
      await svc.promoteRule(p.version, b.actor);
    } catch (err) {
      const msg = (err as Error).message ?? "";
      if (/four-eyes violation/.test(msg)) return reply.code(409).send({ error: msg });
      if (/not found/.test(msg)) return reply.code(404).send({ error: msg });
      if (/already active/.test(msg)) return reply.code(409).send({ error: msg });
      throw err;
    }
    return reply.code(200).send({ version: p.version, active: true });
  });

  /** POST /commission/payout-runs — build payout instructions from payout-ready commissions (bridge). */
  app.post("/commission/payout-runs", { schema: { body: {
    type: "object", required: ["runId", "actor"],
    properties: { runId: { ...ID, maxLength: 64 }, actor: ID },
    additionalProperties: false,
  } } }, async (request, reply) => {
    const svc = svcFor(request);
    const b = request.body as { runId: string; actor: string };
    // the payout module owns instruction semantics; same tenant runner, same tx
    const { PayoutService } = await import("../payout/service.js");
    type PayoutRunner = Parameters<typeof PayoutService.prototype.payoutEvent>[0] extends never ? never :
      ConstructorParameters<typeof PayoutService>[0];
    const payoutSvc = new PayoutService(request.tenantDb as ConstructorParameters<typeof PayoutService>[0]);
    try {
      const res = await svc.buildPayoutRun(b.runId, b.actor,
        (args) => payoutSvc.createPayout({ destinationId: args.destinationId,
          amountMinor: args.amountMinor, currencyCode: args.currencyCode,
          idempotencyKey: args.idempotencyKey }),
        // payee -> destination resolution: the payee's role:ref maps to a
        // payout destination whose holderRef carries the same payee ref
        async (payeeKey) => {
          const payeeRef = payeeKey.split(":")[1] ?? "";
          const row = await svc.findDestinationIdByHolderRef(payeeRef);
          return row;
        });
      return reply.code(200).send({ runId: b.runId, payouts: res });
    } catch (err) {
      const msg = (err as Error).message ?? "";
      if (/not configured|destination/.test(msg)) return reply.code(422).send({ error: msg });
      request.log.error({ err }, "payout run error");
      return reply.code(500).send({ error: "internal" });
    }
  });

  /** POST /commission/payout-runs/:runId/execute — auto-approve/submit within
   *  the ACTIVE rule's payout_auto_policy; above-cap payouts stay 'requested'
   *  for a human approver (volanea hybrid model). */
  app.post("/commission/payout-runs/:runId/execute", { schema: { params: {
    type: "object", required: ["runId"], properties: { runId: { ...ID, maxLength: 64 } },
    additionalProperties: false,
  } } }, async (request, reply) => {
    const svc = svcFor(request);
    const { runId } = request.params as { runId: string };
    const { PayoutService } = await import("../payout/service.js");
    const payoutSvc = new PayoutService(request.tenantDb as ConstructorParameters<typeof PayoutService>[0]);
    try {
      const res = await svc.autoExecuteRunPayouts(runId,
        (payoutId, event, actor, detail) =>
          payoutSvc.payoutEvent(payoutId, event, actor, detail ?? {}));
      return reply.code(200).send({ runId, results: res });
    } catch (err) {
      const msg = (err as Error).message ?? "";
      if (/not found|transition|gate|funding/.test(msg)) return reply.code(409).send({ error: msg });
      request.log.error({ err }, "payout run execute error");
      return reply.code(500).send({ error: "internal" });
    }
  });

  /** GET /commission/ops-summary — one read-only ops heartbeat (DAR command
   *  center: glanceable headline metrics; horizon-labs control surface):
   *  variance buckets, open holds, payout-ready backlog, this tenant's runs
   *  with their payout states. */
  app.get("/commission/ops-summary", async (request, reply) => {
    const svc = svcFor(request);
    try {
      // sequential reads on the tenant runner — concurrent calls can hit
      // "tuple concurrently updated" while a DDL-dependent catalog op runs
      const variance = await svc.variance();
      const holds = await svc.listHolds("open");
      const ready = await svc.payoutReady(500);
      const runs = await svc.runSummary(20);
      const inboxHealth = await svc.railInboxHealth();
      return reply.code(200).send({ variance, openHolds: holds, inboxHealth,
        payoutReadyCount: ready.length,
        payoutReadyTotalByCurrency: ready.reduce<Record<string, string>>((acc, r) => {
          acc[r.currencyCode] = (BigInt(acc[r.currencyCode] ?? "0")
            + BigInt(r.amountMinor)).toString();
          return acc;
        }, {}), runs });
    } catch (err) {
      request.log.error({ err }, "ops summary error");
      return reply.code(500).send({ error: "internal" });
    }
  });

  /** GET /commission/payout-runs/:runId/recon — run-level control totals:
   *  independent membership + totals comparison between the links (sender
   *  side) and the instructions (receiver side). Read-only. */
  app.get("/commission/payout-runs/:runId/recon", { schema: { params: {
    type: "object", required: ["runId"], properties: { runId: { ...ID, maxLength: 64 } },
    additionalProperties: false,
  } } }, async (request, reply) => {
    const svc = svcFor(request);
    const { runId } = request.params as { runId: string };
    try {
      return reply.code(200).send(await svc.runReconControlTotals(runId));
    } catch (err) {
      request.log.error({ err }, "run recon error");
      return reply.code(500).send({ error: "internal" });
    }
  });

  /** GET /commission/rules — all immutable rule versions, newest first. */
  app.get("/commission/rules", async (request, reply) => {
    const svc = svcFor(request);
    const rules = await svc.listRules();
    return reply.code(200).send({ rules });
  });

  /** POST /commission/events/:eventId/apply — earned -> applied + balanced journal (one tx). */
  app.post("/commission/events/:eventId/apply", { schema: { body: {
    type: "object",
    required: ["actor", "debitAccountId", "creditAccountId", "journalIdempotencyKey"],
    properties: {
      actor: ID, debitAccountId: UUID, creditAccountId: UUID, journalIdempotencyKey: ID,
    },
    additionalProperties: false,
  } } }, async (request, reply) => {
    const svc = svcFor(request);
    const p = request.params as { eventId: string };
    const b = request.body as { actor: string; debitAccountId: string;
      creditAccountId: string; journalIdempotencyKey: string };
    const res = await svc.apply(p.eventId, b.actor, b.debitAccountId, b.creditAccountId,
      b.journalIdempotencyKey);
    return reply.code(200).send(res);
  });

  /** POST /commission/events/:eventId/clawback — applied -> clawed_back (append-only reversal). */
  app.post("/commission/events/:eventId/clawback", { schema: { body: {
    type: "object", required: ["actor", "reason"],
    properties: { actor: ID, reason: { type: "string", maxLength: 256 } },
    additionalProperties: false,
  } } }, async (request, reply) => {
    const svc = svcFor(request);
    const p = request.params as { eventId: string };
    const b = request.body as { actor: string; reason: string };
    await svc.clawback(p.eventId, b.actor, b.reason);
    const s = await svc.get(p.eventId);
    return reply.code(200).send(s);
  });

  /** POST /commission/convert — outbox-consumer ingest path (D3/D6). */
  app.post("/commission/convert", { schema: { body: {
    type: "object",
    required: ["attributionId", "ruleVersion", "periodId", "payeeRole",
               "payeeRef", "amountMinor", "currencyCode"],
    properties: {
      attributionId: ID, ruleVersion: { type: "integer", minimum: 1 },
      periodId: ID, payeeRole: ID, payeeRef: ID,
      amountMinor: MINOR, currencyCode: CCY, originRef: { type: "string", maxLength: 256 },
    },
    additionalProperties: false,
  } } }, async (request, reply) => {
    if (!opts.makeRunner) return reply.code(500).send({ error: "commission runner not wired" });
    const run = opts.makeRunner(request);
    const b = request.body as ConversionPayload;
    const res = await consumeConversionEvent(run, b);
    return reply.code(res.duplicate ? 200 : 201).send(res);
  });

  /** POST /commission/events/:eventId/hold — place a fraud hold (D8, control-plane). */
  app.post("/commission/events/:eventId/hold", { schema: { body: {
    type: "object", required: ["actor", "reason"],
    properties: { actor: ID, reason: { type: "string", minLength: 1, maxLength: 512 } },
    additionalProperties: false,
  } } }, async (request, reply) => {
    const svc = svcFor(request);
    const p = request.params as { eventId: string };
    const b = request.body as { actor: string; reason: string };
    const res = await svc.placeHold(p.eventId, b.actor, b.reason);
    return reply.code(201).send(res);
  });

  /** POST /commission/holds/:holdId/release — maker-checker release (DB-enforced). */
  app.post("/commission/holds/:holdId/release", { schema: { body: {
    type: "object", required: ["actor"],
    properties: { actor: ID },
    additionalProperties: false,
  } } }, async (request, reply) => {
    const svc = svcFor(request);
    const p = request.params as { holdId: string };
    const b = request.body as { actor: string };
    await svc.releaseHold(p.holdId, b.actor);
    return reply.code(200).send({ released: true });
  });

  /** GET /commission/holds?status=open — the ops investigation queue. */
  app.get("/commission/holds", { schema: { querystring: {
    type: "object",
    properties: { status: { type: "string", enum: ["open", "released"] } },
    additionalProperties: false,
  } } }, async (request, reply) => {
    const svc = svcFor(request);
    const q = (request.query ?? {}) as { status?: string };
    const holds = await svc.listHolds(q.status ?? "open");
    return reply.code(200).send({ holds });
  });

  /** GET /commission/payout-ready — applied commissions with NO open hold (D8). */
  app.get("/commission/payout-ready", { schema: { querystring: {
    type: "object",
    properties: { limit: { type: "integer", minimum: 1, maximum: 500 } },
    additionalProperties: false,
  } } }, async (request, reply) => {
    const svc = svcFor(request);
    const q = (request.query ?? {}) as { limit?: number };
    const items = await svc.payoutReady(q.limit ?? 100);
    return reply.code(200).send({ items });
  });

  /** GET /commission/variance — unmatched/flagged exposure by bucket+currency. */
  app.get("/commission/variance", async (request, reply) => {
    const svc = svcFor(request);
    const rows = await svc.variance();
    return reply.code(200).send({ variance: rows });
  });

  /** GET /commission/events/:eventId — read one (RLS-scoped). */
  app.get("/commission/events/:eventId", async (request, reply) => {
    const svc = svcFor(request);
    const p = request.params as { eventId: string };
    const s = await svc.get(p.eventId);
    if (!s) return reply.code(404).send({ error: "commission event not found" });
    return reply.code(200).send(s);
  });
}
