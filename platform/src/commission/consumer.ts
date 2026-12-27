/**
 * Outbox consumer — g10 commission ingest (LOT-ENG-COMM-001 D3/D6).
 *
 * AT-LEAST-ONCE delivery (V3/V16): the same outbox event may arrive twice;
 * commission ingest is a read-and-keep on the DB idempotency key, so the
 * second delivery returns the SAME commission event id and changes nothing.
 * The tenant identity comes from the ALS tenant context (requireTenant),
 * never from the payload.
 */
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { requireTenant } from "../tenants/context.js";

export interface ConversionPayload {
  attributionId: string;
  ruleVersion: number;
  periodId: string;
  payeeRole: string;
  payeeRef: string;
  amountMinor: string;    // NUMERIC(38,0) string, > 0
  currencyCode: string;   // ISO-4217 alpha-3
  originRef?: string | null;
}

export interface ConsumeResult {
  commissionEventId: string;
  duplicate: boolean;
}

/** Same canonical key shape as CommissionService.idempotencyKey (D3). */
export function conversionIdempotencyKey(
  tenant: string, product: string, p: ConversionPayload): string {
  const canonical = [tenant, product, p.attributionId, String(p.ruleVersion),
                     p.periodId, p.payeeRole, p.payeeRef].join("|");
  return "c" + createHash("sha256").update(canonical).digest("hex").slice(0, 63);
}

/**
 * Consume one conversion inside a tenant transaction (runTx = the tenant
 * pool's withTenantTransaction). A unique violation is a read-and-keep.
 */
export async function consumeConversionEvent(
  runTx: <T>(fn: (client: PoolClient) => Promise<T>) => Promise<T>,
  payload: ConversionPayload,
): Promise<ConsumeResult> {
  const ctx = requireTenant(); // callers must already be inside the tenant scope
  const key = conversionIdempotencyKey(ctx.tenantId, ctx.productScope, payload);
  try {
    return await runTx(async (c) => {
      // tenant/product come from the ALS tenant context (requireTenant) —
      // server-side trusted values; RLS still verifies them against the
      // session identity (resolve_tenant_id) at write time
      const ins = await c.query<{ event_id: string }>(
        `INSERT INTO public.commission_events
           (tenant_id, product_id, attribution_id, rule_version, period_id,
            payee_role, payee_ref, amount_minor, currency_code, idempotency_key, origin_ref)
         VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING event_id`,
        [ctx.tenantId, ctx.productScope, payload.attributionId, payload.ruleVersion,
         payload.periodId, payload.payeeRole, payload.payeeRef, payload.amountMinor,
         payload.currencyCode, key, payload.originRef ?? null],
      );
      const row = ins.rows[0];
      if (row) return { commissionEventId: String(row.event_id), duplicate: false };
      throw new Error("commission insert returned no row");
    });
  } catch (err) {
    const e = err as { code?: string };
    if (e.code === "23505") {
      // read-and-keep: the DB is the arbiter (at-least-once delivery)
      return runTx(async (c) => {
        const dup = await c.query<{ event_id: string }>(
          "SELECT event_id FROM public.commission_events WHERE idempotency_key = $1", [key]);
        const found = dup.rows[0];
        if (found) return { commissionEventId: String(found.event_id), duplicate: true };
        throw new Error("commission idempotency race: insert failed but no row found");
      });
    }
    throw err;
  }
}
