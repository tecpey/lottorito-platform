/**
 * Membership admin service + routes — LOT-P3-STAGE-12 (LDR-102).
 *
 * Stage-11 (LDR-101) enforced RBAC at two fail-closed layers, but the ONLY
 * way to change a membership was direct DB seeding — an un-audited,
 * owner-only side door. This stage closes the loop: grant/revoke/list go
 * through governed, four-eyes functions (V18) on the same HTTP surface,
 * so the control guarding money paths is itself under change control.
 *
 * Research basis (2026-12):
 *   - NIST SP 800-53 AC-6(9): privileged role assignments must be
 *     authorized and audited — "who granted what to whom, who checked it".
 *   - SOC 2 CC6.2: provisioning requires second-party authorization and
 *     evidence retention (the append-only membership_change_audit table).
 *   - Four-eyes a fortiori: the platform already applies maker-checker to
 *     money decisions (V9/V15); access decisions get the SAME treatment:
 *     admin proposes (never for their OWN subject), a DIFFERENT admin
 *     approves (single-use, TTL), any other admin may reject with a
 *     mandatory reason. A grant does NOT take effect before approval.
 *   - Lockout guard: the last active admin of a (tenant, product) can
 *     never be revoked — re-checked at EFFECT time (V18), not only at
 *     propose time.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { requireTenant } from "../tenants/context.js";
import { requireMembership, membershipDenied, type MembershipProbe } from "./membership.js";
import type { QueryClient } from "./service.js";

export type MembershipRunner = <T>(fn: (c: QueryClient) => Promise<T>) => Promise<T>;

const ROLES = ["maker", "checker", "operator", "admin"] as const;
type Role = (typeof ROLES)[number];

export interface MembershipView {
  changeId: string;
  targetSubject: string;
  action: "grant" | "revoke";
  role: Role;
  status: string;
  proposedBy: string;
  approver: string | null;
  rejectReason: string | null;
}

export class MembershipAdminService {
  constructor(private readonly runner: MembershipRunner) {}

  /** Admin proposes a grant/revoke for ANOTHER subject. */
  async propose(targetSubject: string, action: "grant" | "revoke", role: Role, proposer: string):
    Promise<{ changeId: string }> {
    return this.runner(async (client) => {
      await this.setScope(client);
      const r = await client.query<{ propose_member_change: string }>(
        `SELECT private.propose_member_change($1,$2,$3,$4) AS propose_member_change`,
        [targetSubject, action, role, proposer]);
      return { changeId: r.rows[0]!.propose_member_change };
    });
  }

  /** A DIFFERENT admin approves (single-use, TTL). */
  async approve(changeId: string, approver: string, ttlMinutes = 60):
    Promise<{ changeId: string; approvedUntil: string }> {
    return this.runner(async (client) => {
      await this.setScope(client);
      const r = await client.query<{ approve_member_change: { change_id: string; approved_until: string } }>(
        `SELECT private.approve_member_change($1,$2,$3) AS approve_member_change`,
        [changeId, approver, ttlMinutes]);
      const j = r.rows[0]!.approve_member_change;
      return { changeId: j.change_id, approvedUntil: j.approved_until };
    });
  }

  /** Consumes the approval and flips the membership status (TTL-checked). */
  async apply(changeId: string, operator: string):
    Promise<{ changeId: string; action: string; role: string; target: string }> {
    return this.runner(async (client) => {
      await this.setScope(client);
      const r = await client.query<{ apply_member_change: { change_id: string; action: string; role: string; target: string } }>(
        `SELECT private.apply_member_change($1,$2) AS apply_member_change`,
        [changeId, operator]);
      const j = r.rows[0]!.apply_member_change;
      return { changeId: j.change_id, action: j.action, role: j.role, target: j.target };
    });
  }

  /** Any admin except the proposer; reason mandatory. */
  async reject(changeId: string, actor: string, reason: string):
    Promise<{ changeId: string; status: string; rejectedBy: string }> {
    return this.runner(async (client) => {
      await this.setScope(client);
      const r = await client.query<{ reject_member_change: { change_id: string; status: string; rejected_by: string } }>(
        `SELECT private.reject_member_change($1,$2,$3) AS reject_member_change`,
        [changeId, actor, reason]);
      const j = r.rows[0]!.reject_member_change;
      return { changeId: j.change_id, status: j.status, rejectedBy: j.rejected_by };
    });
  }

  /** Only the proposer; only while still pending (Issue #171 contract). */
  async cancel(changeId: string, actor: string, reason?: string):
    Promise<{ changeId: string; status: string; cancelledBy: string }> {
    return this.runner(async (client) => {
      await this.setScope(client);
      const r = await client.query<{ cancel_member_change: { change_id: string; status: string; cancelled_by: string } }>(
        `SELECT private.cancel_member_change($1,$2,$3) AS cancel_member_change`,
        [changeId, actor, reason ?? null]);
      const j = r.rows[0]!.cancel_member_change;
      return { changeId: j.change_id, status: j.status, cancelledBy: j.cancelled_by };
    });
  }

  /** Admin lists all membership changes of the tenant/product. */
  async list(actor: string): Promise<MembershipView[]> {
    return this.runner(async (client) => {
      await this.setScope(client);
      const r = await client.query<{ list_member_changes: unknown[] }>(
        `SELECT private.list_member_changes($1) AS list_member_changes`, [actor]);
      const arr = r.rows[0]!.list_member_changes as Array<Record<string, unknown>>;
      return (arr ?? []).map((row) => ({
        changeId: String(row["change_id"]),
        targetSubject: String(row["target_subject"]),
        action: row["action"] as "grant" | "revoke",
        role: row["role"] as Role,
        status: String(row["status"]),
        proposedBy: String(row["proposed_by"]),
        approver: row["approver"] ? String(row["approver"]) : null,
        rejectReason: row["reject_reason"] ? String(row["reject_reason"]) : null,
      }));
    });
  }

  /** Tenant GUC + product GUC are the runner's job; product comes from ALS. */
  private async setScope(client: QueryClient): Promise<void> {
    const ctx = requireTenant();
    await client.query("SELECT set_config($1, $2, true)", ["app.product_id", ctx.productScope]);
  }
}

const UUID = { type: "string", format: "uuid" } as const;

export interface MembershipRoutesOptions {
  /** Static service (shared-pool path — pre-V31 wiring, unit tests). */
  service?: MembershipAdminService;
  /** Per-request service factory: builds the service on THIS request's
   * authenticated tenant pool (request.tenantDb, V28/V31 path). Exactly one
   * of `service` / `makeService` must be provided. */
  makeService?: (request: FastifyRequest) => MembershipAdminService;
  membership: MembershipProbe;
}

export async function membershipRoutes(app: FastifyInstance, opts: MembershipRoutesOptions): Promise<void> {
  const { service, makeService, membership } = opts;
  if (!service && !makeService) {
    throw new Error("membershipRoutes: provide either service or makeService");
  }
  // resolved per request: under makeService every op runs on the caller's
  // authenticated tenant pool (SCRAM identity + dual GUCs), never shared
  const svcFor = (request: FastifyRequest): MembershipAdminService =>
    makeService ? makeService(request) : service!;

  const requireActor = (request: { tenant?: { subject?: string } }): string => {
    const subject = request.tenant?.subject;
    if (!subject) {
      const err = new Error("actor identity required: no verified session subject") as Error & { statusCode?: number };
      err.statusCode = 403;
      throw err;
    }
    return subject;
  };

  app.setErrorHandler((err: Error & { statusCode?: number }, _request, reply) => {
    const msg = err.message ?? "";
    if (msg.startsWith("rbac:") || msg.includes("self-change") || msg.includes("lockout guard") || msg.includes("maker violation") || msg.includes("not cancellable")) {
      return reply.code(403).send({ error: msg });
    }
    if (/not allowed|maker-checker|not found|already exists|not proposed|not approved|not rejectable|pending|expired|identity is required|reason is required|must be grant|must be positive|immutable|duplicate key/i.test(msg)) {
      return reply.code(409).send({ error: msg });
    }
    if (/required|must be/i.test(msg)) {
      return reply.code(422).send({ error: msg });
    }
    return reply.send(err);
  });

  const requireAdmin = async (request: { tenant?: { subject?: string; tenantId?: string; productScope?: string } }): Promise<string> => {
    const subject = requireActor(request);
    await requireMembership(request, membership, ["admin"], "admin");
    return subject;
  };

  // ---------- propose ----------
  app.post("/membership/changes", {
    schema: {
      body: {
        type: "object", required: ["targetSubject", "action", "role"], additionalProperties: false,
        properties: {
          targetSubject: { type: "string", minLength: 1, maxLength: 256 },
          action: { enum: ["grant", "revoke"] },
          role: { enum: ROLES },
        },
      },
    },
  }, async (request, reply) => {
    const b = request.body as { targetSubject: string; action: "grant" | "revoke"; role: Role };
    const admin = await requireAdmin(request);
    const out = await svcFor(request).propose(b.targetSubject, b.action, b.role, admin);
    reply.header("location", `/membership/changes/${out.changeId}`);
    return reply.code(201).send(out);
  });

  // ---------- approve ----------
  app.post("/membership/changes/:id/approve", {
    schema: {
      body: { type: "object", additionalProperties: false,
              properties: { ttlMinutes: { type: "integer", minimum: 1, maximum: 1440 } } },
      params: { type: "object", required: ["id"], additionalProperties: false, properties: { id: UUID } },
    },
  }, async (request) => {
    const b = (request.body ?? {}) as { ttlMinutes?: number };
    const p = request.params as { id: string };
    const admin = await requireAdmin(request);
    return svcFor(request).approve(p.id, admin, b.ttlMinutes ?? 60);
  });

  // ---------- apply ----------
  app.post("/membership/changes/:id/apply", {
    schema: {
      params: { type: "object", required: ["id"], additionalProperties: false, properties: { id: UUID } },
    },
  }, async (request) => {
    const p = request.params as { id: string };
    const admin = await requireAdmin(request);
    return svcFor(request).apply(p.id, admin);
  });

  // ---------- reject ----------
  app.post("/membership/changes/:id/reject", {
    schema: {
      body: { type: "object", required: ["reason"], additionalProperties: false,
              properties: { reason: { type: "string", minLength: 3, maxLength: 512 } } },
      params: { type: "object", required: ["id"], additionalProperties: false, properties: { id: UUID } },
    },
  }, async (request) => {
    const b = request.body as { reason: string };
    const p = request.params as { id: string };
    const admin = await requireAdmin(request);
    return svcFor(request).reject(p.id, admin, b.reason);
  });

  // ---------- list ----------
  // ---------- cancel (proposer withdraws a pending change; Issue #171) ----------
  app.post("/membership/changes/:id/cancel", {
    schema: {
      params: { type: "object", required: ["id"], additionalProperties: false, properties: { id: UUID } },
      body: {
        type: "object", additionalProperties: false,
        properties: { reason: { type: "string", maxLength: 512 } },
      },
    },
  }, async (request) => {
    const b = (request.body ?? {}) as { reason?: string };
    const p = request.params as { id: string };
    const actor = requireActor(request);
    return svcFor(request).cancel(p.id, actor, b.reason);
  });

  app.get("/membership/changes", async (request) => {
    const admin = await requireAdmin(request);
    return svcFor(request).list(admin);
  });
}
