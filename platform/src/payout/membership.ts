/**
 * RBAC membership gate — LOT-P3-STAGE-11 (LDR-101).
 *
 * Stage-10 independent review classified role-based authorization as a
 * MEDIUM residual (PV-4): identity was fail-closed (MC-3, LDR-099) but any
 * authenticated tenant principal could act as maker/checker/operator.
 *
 * Deep-research basis (2026-12):
 *   - OWASP Multi-Tenant Security Cheat Sheet: tenant scoping is necessary
 *     but not sufficient — verify the caller's membership/role on the
 *     tenant; test the authorization matrix.
 *   - Membership-table pattern (wowsql 2026-12, permit.io 2025): roles live
 *     as DATA in the tenant's database, NOT as session/JWT claims — a
 *     JWT-baked role stays valid until token expiry and cannot be revoked
 *     instantly; enforcement must look up membership at call time.
 *   - Defense in depth (fintech engineering handbook 2026-11): the API gate
 *     is the primary check; the DB backstop (V17: the decision functions
 *     re-verify membership inside the SECURITY DEFINER bodies) keeps a
 *     bypassed API layer from reaching money paths.
 *
 * Contract:
 *   - The session supplies ONLY the verified subject (never a role).
 *   - `requireMembership(request, roles)` resolves the active membership
 *     row for (tenant, product, subject) — missing subject/tenant or no
 *     active membership -> 403 BEFORE any DB call (fail closed).
 *   - 'admin' implies every operational role; unknown roles are rejected
 *     at the DB layer (CHECK constraint) and by the callers here.
 */
import type { Pool } from "pg";
import { requireTenant } from "../tenants/context.js";

/** Roles an admin may act as, per V17. */
export const ADMIN_ROLES = ["maker", "checker", "operator", "admin"] as const;

/** Probe pool for membership lookups (read-only, RLS-confined). */
export interface MembershipProbe {
  /** Executes one parameterized lookup; returns true if an ACTIVE membership exists. */
  hasActiveMembership(tenantId: string, productId: string, subject: string, roles: readonly string[]): Promise<boolean>;
}

/**
 * Build a probe backed by a dedicated READ-ONLY pool. Uses SET LOCAL inside
 * an explicit transaction so RLS GUCs are scoped exactly to the lookup —
 * the probe NEVER runs business queries and holds no write grants.
 */
export function membershipProbe(pool: Pool): MembershipProbe {
  return {
    async hasActiveMembership(tenantId, productId, subject, roles) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT set_config($1,$2,true), set_config($3,$4,true)", [
          "app.tenant_id", tenantId, "app.product_id", productId]);
        const r = await client.query(
          `SELECT 1 FROM public.tenant_member_roles
            WHERE tenant_id = $1::uuid AND product_id = $2
              AND subject = $3 AND role = ANY ($4::text[]) AND status = 'active'
            LIMIT 1`,
          [tenantId, productId, subject, roles as unknown as string[]]);
        await client.query("COMMIT");
        return (r.rowCount ?? 0) > 0;
      } catch (e) {
        try { await client.query("ROLLBACK"); } catch { /* closing anyway */ }
        throw e;
      } finally {
        client.release();
        // safety: if the transaction was left open by an unexpected path,
        // releasing a client with an open tx would poison the pool —
        // explicit ROLLBACK above covers the error path; COMMIT covers success.
      }
    },
  };
}

/**
 * Route-level gate (RBAC layer 1): resolve the verified tenant context from
 * the request, look up the ACTIVE membership row, and 403 on any miss.
 */
export async function requireMembership(
  request: { tenant?: { subject?: string; tenantId?: string; productScope?: string } },
  probe: MembershipProbe,
  roles: readonly string[],
  action: string,
): Promise<void> {
  const ctx = request.tenant;
  // unreachable in practice (requireActor ran first), but fail closed
  // rather than assume: no verified context -> no membership -> 403
  if (!ctx?.subject || !ctx.tenantId || !ctx.productScope) {
    throw Object.assign(new Error("rbac: tenant context missing"), { statusCode: 403 });
  }
  const ok = await probe.hasActiveMembership(ctx.tenantId, ctx.productScope, ctx.subject, roles);
  if (!ok) throw membershipDenied(action);
}

/** 403 error with the uniform message prefix (routes map it verbatim). */
export function membershipDenied(action: string): Error & { statusCode?: number } {
  const err = new Error(
    `rbac: subject holds no active ${action} membership in this tenant/product`) as Error & { statusCode?: number };
  err.statusCode = 403;
  return err;
}
