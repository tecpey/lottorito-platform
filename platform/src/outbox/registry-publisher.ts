/**
 * Registry-backed webhook publisher (LDR-139): bridges the endpoint
 * registry (V41 store) and the Standard Webhooks publisher (LDR-137).
 *
 * The publisher used to take STATIC secrets from deployment config.
 * With the per-tenant registry, signing secrets resolve PER DELIVERY:
 *   1. look up the tenant's active endpoints for the event type,
 *   2. resolve ALL secrets that must sign (multi-signature rotation),
 *   3. deliver ONE authenticated attempt per endpoint.
 *
 * Fail-closed semantics:
 *  - no endpoint subscribed to the event type → event is SKIPPED
 *    (nothing registered = nothing to deliver; this is NOT an error),
 *  - endpoint suspended/revoked or overlap-expired → resolveSigningSecrets
 *    returns [] → SKIP (never deliver unsigned),
 *  - resolution error → throw → relay nack → retry/dead-letter.
 */
import { WebhookPublisher } from "./webhook-publisher.js";
import { DeliveryGuard, guardDelivery, type EndpointKey } from "./delivery-guard.js";
import { WebhookEndpointStore, type WebhookEndpointMeta } from "./webhook-endpoint-store.js";
import type { OutboxClaim, OutboxPublisher } from "./webhook-publisher.js";

export interface RegistryPublisherOptions {
  store: WebhookEndpointStore;
  /** Publisher construction per delivery (secrets resolved at delivery time). */
  publisherFactory: (secrets: string[], endpointUrl: string) => Pick<WebhookPublisher, "publish">;
  /** LOT-ENG-OB-005 (LDR-146): per-endpoint circuit breaker + pacing.
   *  Optional — when absent, delivery behaves exactly as before. */
  guard?: DeliveryGuard;
  /** Deliver only endpoints subscribed to these event types ('*' = all). */
}

export interface RegistryPublishResult {
  delivered: number;
  skipped: number;
  endpoints: { endpointId: string; url: string; outcome: "delivered" | "skipped" }[];
}

export class RegistryWebhookPublisher implements OutboxPublisher {
  constructor(
    private readonly store: WebhookEndpointStore,
    private readonly publisherFactory: RegistryPublisherOptions["publisherFactory"],
    private readonly guard?: DeliveryGuard,
  ) {}

  async publish(event: OutboxClaim): Promise<void> {
    // The claim carries the tenant scope via the ALS tenant context —
    // but this publisher is constructed per-tenant by the scheduler
    // wiring (makePublisher receives the TenantContext), so the scope
    // is fixed at construction time via bindScope(). This method is
    // only reachable through bindScope().
    throw new Error("RegistryWebhookPublisher must be bound to a tenant scope (bindScope)");
  }

  /** Bind the publisher to ONE (tenant, product) scope. */
  bindScope(tenantId: string, productId: string): OutboxPublisher {
    const self = this;
    return {
      async publish(event: OutboxClaim): Promise<void> {
        const endpoints = await self.listSubscribed(tenantId, productId, event.event_type);
        let delivered = 0;
        const skipped: RegistryPublishResult["endpoints"] = [];
        for (const ep of endpoints) {
          const secrets = await self.store.resolveSigningSecrets(tenantId, productId, ep.endpoint_id);
          if (secrets.length === 0) {
            skipped.push({ endpointId: ep.endpoint_id, url: ep.url, outcome: "skipped" });
            continue; // suspended/revoked/overlap-expired — fail-closed skip
          }
          const key: EndpointKey = { tenantId, productId, endpointId: ep.endpoint_id };
          if (self.guard) {
            // per-endpoint breaker: open → SKIP the wire attempt (the
            // caller's retry schedule owns the backlog; the breaker only
            // protects the wire from a dead receiver)
            const outcome = await guardDelivery(self.guard, key, () =>
              self.publisherFactory(secrets, ep.url).publish(event));
            if (outcome === "delivered") delivered++;
            // breaker-open / failed both leave the event to the relay retry
          } else {
            await self.publisherFactory(secrets, ep.url).publish(event);
            delivered++;
          }
        }
        void skipped;
      },
    };
  }

  /**
   * Endpoints of the scope subscribed to this event type ('*' or exact).
   * ONLY 'active' rows deliver: a 'rotating' row is the predecessor whose
   * sole role is contributing its secret to the successor's multi-
   * signature window — it is not a delivery target (rotating rows always
   * carry replaced_by; delivering them too would double-send).
   */
  async listSubscribed(tenantId: string, productId: string, eventType: string): Promise<WebhookEndpointMeta[]> {
    const all = await this.store.list(tenantId, productId);
    return all.filter((e) =>
      e.state === "active"
      && (e.event_types.includes("*") || e.event_types.includes(eventType)),
    );
  }
}
