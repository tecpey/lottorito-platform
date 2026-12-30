/**
 * production.ts — single reference wiring for a production-shaped server
 * (g19 slice, LOT-OPS-009, LDR-136).
 *
 * ONE file that wires ALL lifecycle components in the PROVEN order
 * (LDR-133: between buildServer() and the FIRST request — Fastify freezes
 * hooks at first request; wiring after inject()/listen() throws
 * FST_ERR_INSTANCE_ALREADY_LISTENING):
 *
 *   1. resolveIdentity        — fail-closed global-identity enforcement
 *                               (LOT-PROD-USERS-002, LDR-134); resolver =
 *                               V39 private.resolve_user_subject over the
 *                               MANAGEMENT connection (granted to
 *                               lottorito_app only).
 *   2. wireRailRelayScheduler — rail inbox fan-out (LDR-130/133).
 *   3. wireOutboxRelayScheduler — outbox fan-out (LOT-ENG-OB-001, LDR-135).
 *
 * Both schedulers run over TenantPoolRegistry-backed factories — the SAME
 * credential path HTTP uses (shared pools, no re-minted credentials, revoke
 * stays fail-closed). The outbox relay acquires a pooled client via
 * registry.acquireTenantClient(): the V40 session_user-verified
 * claim/ack/nack and the resolve-based _tenant_login policies verify the
 * SESSION identity, so no GUC stamping is needed; one claim holds one
 * pooled connection for its whole batch (btravstack contract).
 *
 * Ops contract:
 *   - kill switches: RAIL_RELAY_DISABLED=1, OUTBOX_RELAY_DISABLED=1
 *   - intervals: RAIL_RELAY_INTERVAL_SECONDS, OUTBOX_RELAY_INTERVAL_SECONDS
 *   - graceful shutdown: shutdown() -> onClose hooks abort both loops;
 *     registry pools drained via closeAll()
 *   - multi-replica: run ONE scheduler-active process per cell (LDR-133);
 *     API replicas set both *_DISABLED=1 and scale horizontally.
 *   - the outbox PUBLISHER is deployment-specific (webhook bus, queue, ...)
 *     and MUST be supplied via opts.outboxPublisher when the outbox
 *     scheduler is enabled — fail-closed absent.
 */
import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import type { PoolClient } from "pg";
import { Client } from "pg";
import { buildServer, type BuildOptions } from "./server.js";
import { makeTenantDbPlugin } from "./tenants/tenant-db-plugin.js";
import { TenantPoolRegistry } from "./tenants/pool-registry.js";
import { createIdentityResolver, type IdentityResolverHandle } from "./outbox/identity-resolver-cache.js";
import { OutboxRelay, type OutboxClaim } from "./outbox/relay.js";
import { asOutboxPublisher, type OutboxPublisher } from "./outbox/webhook-publisher.js";
import { payoutRoutes, PayoutService } from "./payout/index.js";
import { wireRailRelayScheduler, type RailRelayWiringHandle } from "./payout/rail-wiring.js";
import { wireOutboxRelayScheduler, type WireOutboxRelaySchedulerResult } from "./outbox/outbox-wiring.js";
import { parse } from "pg-connection-string";
import { WebhookEndpointStore, type SqlClient } from "./outbox/webhook-endpoint-store.js";
import { makeWebhookEndpointRoutes } from "./outbox/webhook-endpoint-routes.js";
import { MetricsRegistry, HttpMetrics, startDbMetricsLoop } from "./observability/metrics.js";
import { makeMetricsRoutes } from "./observability/metrics-routes.js";

export interface ProductionWiringOptions {
  /** Management DB URL (lottorito_app scope). */
  databaseUrl: string;
  /** Session verifier — production: JWT/session verification. */
  verifySession: BuildOptions["verifySession"];
  /**
   * Outbox publisher — the side-effectful delivery. REQUIRED when the
   * outbox scheduler is enabled (fail-closed: buildProductionServer
   * throws if enabled and missing). Production: webhook bus / queue
   * producer with its own retry and observability.
   */
  outboxPublisher?: OutboxPublisher | ((event: OutboxClaim) => Promise<void>);
  /** Disable the rail scheduler (default: RAIL_RELAY_DISABLED env). */
  railDisabled?: boolean;
  /** Disable the outbox scheduler (default: OUTBOX_RELAY_DISABLED env). */
  outboxDisabled?: boolean;
  /** Identity resolver cache TTL ms = the OWNER'S revocation budget.
   *  Default 5000 (clamp 1..300000). Positive rows only; denials are
   *  never cached (LDR-134 fail-closed untouched). */
  identityCacheTtlMs?: number;
  /** Pooled management connections for identity resolution. Default 4. */
  identityMaxConnections?: number;
  /** Enable the per-tenant webhook endpoint management API (V41/LDR-142). */
  webhookEndpoints?: boolean;
  /** 32-byte AES-256-GCM platform key sealing endpoint secrets. REQUIRED
   *  when webhookEndpoints is enabled (fail-closed: throw otherwise). */
  webhookSealKey?: () => Buffer;
  /** SSRF bypass for loopback contract tests ONLY (mirrors the store). */
  webhookAllowPrivateNetworks?: boolean;
  /** Enable the unauthenticated Prometheus /metrics endpoint (LDR-144). */
  metrics?: boolean;
  /** Log sink (default console). */
  log?: (msg: string) => void;
}

export interface ProductionWiringResult {
  app: FastifyInstance;
  rail: RailRelayWiringHandle;
  outbox: WireOutboxRelaySchedulerResult;
  /** Shared tenant pool registry (observability: registry.size). */
  registry: TenantPoolRegistry;
  /** Identity resolver handle: cache.invalidateAll() = emergency revocation
   *  kill switch; cache.stats = hits/misses/staleDrops observability. */
  identityResolver: IdentityResolverHandle;
  /** Graceful shutdown: drains pools + closes app (onClose aborts schedulers). */
  shutdown: () => Promise<void>;
}

/**
 * Build a production-shaped server with ALL wiring applied. The identity
 * resolver runs over its own short-lived MANAGEMENT connection per request
 * (resolve_user_subject is granted to lottorito_app only; fail-closed on
 * empty/disabled/outage — LDR-134).
 */
export async function buildProductionServer(opts: ProductionWiringOptions): Promise<ProductionWiringResult> {
  const log = opts.log ?? ((m: string) => console.log(`[production] ${m}`));
  const parsed = parse(opts.databaseUrl);
  const mgmtConnect = async (): Promise<PoolClient> => {
    const c = new Client({ connectionString: opts.databaseUrl });
    await c.connect();
    return c as unknown as PoolClient;
  };

  // Identity resolution over a DEDICATED bounded management pool with a
  // TTL cache (LDR-138): TTL = the owner's revocation budget; positive
  // rows only; denials never cached; invalidateAll() = kill switch.
  const identity = createIdentityResolver(opts.databaseUrl, {
    ...(opts.identityCacheTtlMs !== undefined ? { ttlMs: opts.identityCacheTtlMs } : {}),
    ...(opts.identityMaxConnections !== undefined ? { maxConnections: opts.identityMaxConnections } : {}),
  });

  // Shared tenant pool registry — created FIRST so authenticated plugins
  // (tenantDb + webhook endpoint routes, LDR-142) can bind the SAME
  // credential path the relay uses.
  const registry = new TenantPoolRegistry({
    managementConnect: mgmtConnect,
    host: parsed.host!,
    port: Number(parsed.port || 5432),
    database: parsed.database!,
  });

  const authenticatedPlugins: FastifyPluginAsync[] = [
    makeTenantDbPlugin({
      managementConnect: mgmtConnect,
      host: parsed.host!,
      port: Number(parsed.port || 5432),
      database: parsed.database!,
      // Inject the exact registry used by Rail/Outbox. Constructing a second
      // registry would independently rotate the same tenant role password.
      registry,
    }),
    async (scope) => {
      await scope.register(payoutRoutes, {
        makeService: (request) => new PayoutService((fn) => request.tenantDb!(fn)),
      });
    },
  ];
  if (opts.webhookEndpoints) {
    if (!opts.webhookSealKey) {
      throw new Error("webhookEndpoints enabled without webhookSealKey (fail-closed)");
    }
    const store = new WebhookEndpointStore({
      // The store runs on the TENANT's own credential path (pool registry):
      // every store statement executes AS the tenant role with RLS live.
      connect: async () => registry.acquireTenantClient() as unknown as SqlClient,
      release: (c) => (c as unknown as { release: () => void }).release(),
      sealKey: opts.webhookSealKey,
      ...(opts.webhookAllowPrivateNetworks ? { allowPrivateNetworks: true } : {}),
    });
    authenticatedPlugins.push(async (scope) => {
      await scope.register(makeWebhookEndpointRoutes(), { store });
    });
  }

  // Observability (LDR-144): registry + hooks built before the server so
  // both the metrics plugin and the RED hooks bind at construction time.
  const metricsRegistry = new MetricsRegistry();
  const httpMetrics = new HttpMetrics(metricsRegistry);
  const httpMetricsHooks = httpMetrics.hooks();
  // LDR-148: DB-backed metrics collected OFF the scrape path by a
  // background loop (the DB sources open a fresh connection per call —
  // on the scrape path that multiplies connections and p99 under load).
  let stopDbMetricsLoop: (() => void) | null = null;
  const buildInfo = metricsRegistry.gauge("lottorito_build_info", "Build/version of the running process", ["version"]);
  buildInfo.values.set("", 1);
  (buildInfo as unknown as { _last: (string | number)[] })._last = [process.env.npm_package_version ?? "0.1.0"];
  let outboxRelayRef: OutboxRelay | null = null;
  let railRelayRef: { started: boolean } | null = null;

  // 1) HTTP app: fail-closed identity enforcement + authenticated scope
  const app = await buildServer({
    ...(opts.metrics ? { httpMetricsHooks } : {}),
    verifySession: opts.verifySession,
    resolveIdentity: async (subject) => {
      const r = await identity.resolver(subject);
      return r ? { userId: r.userId, email: r.email, status: r.status } : null;
    },
    authenticatedPlugins,
    ...(opts.metrics ? {
      metricsRoutes: makeMetricsRoutes({
        registry: metricsRegistry,
        sources: {
          outboxMetrics: async () => (outboxRelayRef ? outboxRelayRef.metrics() : {}),
          railMetrics: async () => {
            // rail stale counts (age-based signals — the page doctrine of
            // LDR-103: depth is context, age is the page signal)
            const c = await mgmtConnect();
            try {
              const r = await c.query<{ submitted_stale: string; in_transit_stale: string }>(
                `SELECT
                   (SELECT count(*) FROM public.payout_instructions
                     WHERE state = 'submitted' AND updated_at < now() - interval '30 minutes') AS submitted_stale,
                   (SELECT count(*) FROM public.payout_instructions
                     WHERE state = 'in_transit' AND updated_at < now() - interval '60 minutes') AS in_transit_stale`);
              return {
                submittedStale: Number(r.rows[0]?.submitted_stale ?? 0),
                inTransitStale: Number(r.rows[0]?.in_transit_stale ?? 0),
              };
            } finally { await c.end(); }
          },
          identityStats: () => identity.cache.stats,
          tenantPoolsOpen: () => registry.size,
          schedulerUp: () => ({ outbox: outbox.scheduler !== null, rail: rail.started }),
        },
      }),
    } : {}),
  });

  // 2) registry-backed factories — the SAME credential path as HTTP
  const schedMakeService = (ctx: { tenantId: string; productScope: string }) =>
    new PayoutService((fn) => registry.withTenantTransaction(fn));

  // 3) schedulers — MUST be wired before the first request (LDR-133)
  const rail = wireRailRelayScheduler(app, {
    managementConnect: mgmtConnect,
    makeService: schedMakeService,
    ...(opts.railDisabled !== undefined ? { disabled: opts.railDisabled } : {}),
  });

  const outbox = wireOutboxRelayScheduler(app, {
    managementConnect: mgmtConnect,
    // Registry-backed relay: acquireTenantClient() hands a pooled client
    // authenticated AS the tenant role (per (tenant, productScope) — the
    // scheduler fans out over both payout scopes). The V40 hardened
    // claim/ack/nack verify the session identity themselves.
    // connect() runs INSIDE runWithTenant (deliverBatch internals), so
    // acquireTenantClient()'s requireTenant() resolves the right tenant.
    makeRelay: () => {
      const r = new OutboxRelay(
        () => registry.acquireTenantClient(),
        (c) => c.release(),
      );
      outboxRelayRef = r;
      return r;
    },
    makePublisher: opts.outboxPublisher
      ? () => {
          const p = asOutboxPublisher(opts.outboxPublisher!);
          return (ev: OutboxClaim) => p.publish(ev);
        }
      : () => {
          throw new Error("outbox publisher is required when the outbox scheduler is enabled (fail-closed)");
        },
    ...(opts.outboxDisabled !== undefined ? { disabled: opts.outboxDisabled } : {}),
  });

  // outboxRelayRef is assigned in the makeRelay factory (relay per tick)
  railRelayRef = rail;

  if (opts.metrics) {
    stopDbMetricsLoop = startDbMetricsLoop(metricsRegistry, {
      outboxMetrics: async () => (outboxRelayRef ? outboxRelayRef.metrics() : {}),
      railMetrics: async () => {
        const c = await mgmtConnect();
        try {
          const r = await c.query<{ submitted_stale: string; in_transit_stale: string }>(
            `SELECT
               (SELECT count(*) FROM public.payout_instructions
                 WHERE state = 'submitted' AND updated_at < now() - interval '30 minutes') AS submitted_stale,
               (SELECT count(*) FROM public.payout_instructions
                 WHERE state = 'in_transit' AND updated_at < now() - interval '60 minutes') AS in_transit_stale`);
          return {
            submittedStale: Number(r.rows[0]?.submitted_stale ?? 0),
            inTransitStale: Number(r.rows[0]?.in_transit_stale ?? 0),
          };
        } finally { await c.end(); }
      },
    });
  }

  return {
    app,
    rail,
    outbox,
    identityResolver: identity,
    registry,
    shutdown: async () => {
      if (stopDbMetricsLoop) stopDbMetricsLoop();
    await identity.close();
      // HTTP and both schedulers share this one registry; drain it once.
      await registry.closeAll();
      await app.close();
    },
  };
}
