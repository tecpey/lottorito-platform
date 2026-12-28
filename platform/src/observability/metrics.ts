/**
 * metrics-endpoint — Prometheus text-exposition /metrics surface
 * (LOT-OPS-012 / LDR-144).
 *
 * Research basis (2026-12): Prometheus "Zen of Prometheus" + alerting
 * practices (prometheus.io/docs/practices), RED method (Tom Wilkie) and
 * the SRE three-output rule (pages/tickets/logging). Doctrine applied:
 *   - counters rule: expose RAW COUNTERS, let Prometheus derive rates;
 *   - measure what users care about: delivery-lag and identity-denial
 *     signals are user-visible symptoms, not internal trivia;
 *   - cardinality discipline: every label is BOUNDED (no ids, no tenants,
 *     no URLs) — total series stays in the dozens;
 *   - alert on symptoms: the outbox/rail age metrics pair with the
 *     existing pure alert evaluator (LDR-103) — depth is context, age
 *     is the page signal.
 *
 * Design: ZERO new dependencies — a typed registry of counters/gauges
 * rendered in the Prometheus text format (escape rules applied to
 * label values and help strings). Collected metrics:
 *
 *   lottorito_build_info                    gauge  {version}          1
 *   lottorito_http_requests_total           counter {method,route,code}   RED-R/E
 *   lottorito_http_request_duration_seconds histogram {method,route}     RED-D
 *   lottorito_outbox_pending / leased / published / dead      gauges (V16 fn)
 *   lottorito_outbox_oldest_pending_seconds / oldest_dead_seconds
 *   lottorito_rail_submitted_stale / in_transit_stale         gauges
 *   lottorito_identity_cache_size / hits / misses / stale_drops gauges
 *   lottorito_tenant_pools_open                               gauge
 *   lottorito_relay_scheduler_up {loop}                       gauge (0/1)
 *
 * The /metrics endpoint is UNAUTHENTICATED but read-only, exposes NO
 * tenant identifiers and NO secrets (cardinality + security rule), and
 * is registered OUTSIDE the authenticated scope (health/metrics scope,
 * server.ts encapsulation — ADR-009).
 *
 * http instrumentation is a small onRequest/onResponse hook pair — the
 * route label uses the route PATTERN (request.routeOptions.url), never
 * the raw path (cardinality rule).
 */

export type MetricsSampleValue = number;

export interface MetricsCounter {
  kind: "counter";
  name: string;
  help: string;
  labels: string[];
  values: Map<string, MetricsSampleValue>;
}
export interface MetricsGauge {
  kind: "gauge";
  name: string;
  help: string;
  labels: string[];
  values: Map<string, MetricsSampleValue>;
}
export interface MetricsHistogram {
  kind: "histogram";
  name: string;
  help: string;
  labels: string[];
  buckets: number[];
  /** labelKey -> { counts per bucket boundary + _sum/_count } */
  series: Map<string, { labelValues: string[]; counts: number[]; sum: number; count: number }>;
}
export type Metric = MetricsCounter | MetricsGauge | MetricsHistogram;

/** Prometheus text-format escaping (label values + help). */
export function escapeLabelValue(v: string): string {
  return v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
}
function escapeHelp(h: string): string {
  return h.replace(/\\/g, "\\\\").replace(/\n/g, "\\n");
}
function labelKey(_labels: string[], vals: (string | number)[]): string {
  return vals.join("\u0000");
}
function renderLabels(labels: string[], vals: (string | number)[]): string {
  if (labels.length === 0) return "";
  const parts = labels.map((l, i) => `${l}="${escapeLabelValue(String(vals[i]))}"`);
  return `{${parts.join(",")}}`;
}

export class MetricsRegistry {
  readonly metrics = new Map<string, Metric>();

  counter(name: string, help: string, labels: string[] = []): MetricsCounter {
    const m: MetricsCounter = { kind: "counter", name, help, labels, values: new Map() };
    this.metrics.set(name, m);
    return m;
  }
  gauge(name: string, help: string, labels: string[] = []): MetricsGauge {
    const m: MetricsGauge = { kind: "gauge", name, help, labels, values: new Map() };
    this.metrics.set(name, m);
    return m;
  }
  histogram(name: string, help: string, labels: string[], buckets: number[]): MetricsHistogram {
    const m: MetricsHistogram = { kind: "histogram", name, help, labels, buckets, series: new Map() };
    this.metrics.set(name, m);
    return m;
  }

  inc(c: MetricsCounter, vals: (string | number)[] = [], by = 1): void {
    const k = labelKey(c.labels, vals);
    c.values.set(k, (c.values.get(k) ?? 0) + by);
    // remember label values for rendering
    (c as unknown as { _last?: (string | number)[] })._last = vals;
  }

  set(g: MetricsGauge, value: number, vals: (string | number)[] = []): void {
    const k = labelKey(g.labels, vals);
    g.values.set(k, value);
    (g as unknown as { _last?: (string | number)[] })._last = vals;
  }

  observe(h: MetricsHistogram, v: number, vals: string[] = []): void {
    const k = labelKey(h.labels, vals);
    const cur = h.series.get(k);
    const s = cur ?? { labelValues: vals as string[], counts: new Array<number>(h.buckets.length).fill(0), sum: 0, count: 0 };
    if (!cur) h.series.set(k, s);
    for (let i = 0; i < h.buckets.length; i++) if (v <= h.buckets[i]!) s.counts[i]!++;
    s.sum += v;
    s.count++;
  }

  /** Render the Prometheus text exposition format (version 0.0.4). */
  render(): string {
    const out: string[] = [];
    for (const m of this.metrics.values()) {
      out.push(`# HELP ${m.name} ${escapeHelp(m.help)}`);
      out.push(`# TYPE ${m.name} ${m.kind}`);
      if (m.kind === "histogram") {
        for (const s of m.series.values()) {
          m.buckets.forEach((b, i) => {
            out.push(`${m.name}_bucket${renderLabels(m.labels, [...s.labelValues, String(b)])} ${s.counts[i]}`);
          });
          out.push(`${m.name}_bucket${renderLabels(m.labels, [...s.labelValues, "+Inf"])} ${s.count}`);
          out.push(`${m.name}_sum${renderLabels(m.labels, s.labelValues)} ${s.sum}`);
          out.push(`${m.name}_count${renderLabels(m.labels, s.labelValues)} ${s.count}`);
        }
      } else {
        for (const [k, v] of m.values) {
          const vals = k === "" ? [] : k.split("\u0000");
          out.push(`${m.name}${renderLabels(m.labels, vals)} ${v}`);
        }
      }
    }
    return out.join("\n") + "\n";
  }
}

export const DEFAULT_HTTP_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];

/** Low-cardinality HTTP instrumentation (route PATTERN label). */
export class HttpMetrics {
  readonly requests: MetricsCounter;
  readonly duration: MetricsHistogram;
  private reg: MetricsRegistry;

  constructor(reg: MetricsRegistry) {
    this.reg = reg;
    this.requests = reg.counter(
      "lottorito_http_requests_total",
      "HTTP requests (RED: rate/errors) — route is the route PATTERN, never the raw path",
      ["method", "route", "code"],
    );
    this.duration = reg.histogram(
      "lottorito_http_request_duration_seconds",
      "HTTP request duration (RED: duration)",
      ["method", "route"],
      DEFAULT_HTTP_BUCKETS,
    );
  }

  /** Fastify hooks: onRequest starts the timer, onResponse records. */
  hooks() {
    const start = new Map<unknown, { t: number; method: string; route: string }>();
    return {
      onRequest: async (request: { method?: string; routeOptions?: { url?: string } }) => {
        start.set(request, {
          t: Number(process.hrtime.bigint()),
          method: request.method ?? "-",
          // route PATTERN only (cardinality rule); falls back to untyped
          route: request.routeOptions?.url ?? "unmatched",
        });
      },
      onResponse: async (request: unknown, reply: { statusCode?: number }) => {
        const s = start.get(request);
        if (!s) return;
        start.delete(request);
        const dur = Number(process.hrtime.bigint() - BigInt(s.t)) / 1e9;
        const code = `${reply.statusCode ?? 0}`;
        this.reg.inc(this.requests, [s.method, s.route, code]);
        this.reg.observe(this.duration, dur, [s.method, s.route]);
      },
    };
  }
}

/** Snapshot state collected by the /metrics collector (see routes). */
export interface RuntimeMetricSources {
  outboxMetrics?: () => Promise<Record<string, number>>;
  railMetrics?: () => Promise<Record<string, number>>;
  identityStats?: () => { size: number; hits: number; misses: number; staleDrops: number };
  tenantPoolsOpen?: () => number;
  schedulerUp?: () => { outbox: boolean; rail: boolean };
}

export async function collectRuntimeMetrics(
  reg: MetricsRegistry,
  src: RuntimeMetricSources,
): Promise<void> {
  // Fast in-memory sources ONLY on the scrape path (LDR-148 load-test
  // finding: DB-backed sources open a fresh management connection per
  // call — on the scrape path that multiplies connections and p99 under
  // load). DB-backed sources are collected by collectDbMetrics() from
  // the background interval loop (see startDbMetricsLoop()).
  const set = (name: string, help: string, value: number, labels: string[] = [], vals: (string | number)[] = []) => {
    let g = reg.metrics.get(name) as MetricsGauge | undefined;
    if (!g) g = reg.gauge(name, help, labels);
    g.values.set(labelKey(g.labels, vals), value);
    (g as unknown as { _last?: (string | number)[] })._last = vals;
  };

  try {
    const st = src.identityStats?.();
    if (st) {
      set("lottorito_identity_cache_size", "Identity resolver cache entries (LDR-138)", st.size);
      set("lottorito_identity_cache_hits_total", "Identity cache hits", st.hits);
      set("lottorito_identity_cache_misses_total", "Identity cache misses", st.misses);
      set("lottorito_identity_cache_stale_drops_total", "Cache entries dropped stale (TTL = the owner's revocation budget)", st.staleDrops);
    }
  } catch { /* collector must never fail the scrape */ }

  try {
    set("lottorito_tenant_pools_open", "Open tenant credential pools (pool registry)", src.tenantPoolsOpen?.() ?? 0);
  } catch { /* collector must never fail the scrape */ }

  try {
    const up = src.schedulerUp?.() ?? { outbox: false, rail: false };
    set("lottorito_relay_scheduler_up", "Relay scheduler loop running (1=up)", 1, ["loop", "state"]);
    const g = reg.metrics.get("lottorito_relay_scheduler_up") as MetricsGauge;
    g.values.set(labelKey(["loop", "state"], ["outbox", up.outbox ? "up" : "down"]), up.outbox ? 1 : 0);
    g.values.set(labelKey(["loop", "state"], ["rail", up.rail ? "up" : "down"]), up.rail ? 1 : 0);
  } catch { /* collector must never fail the scrape */ }
}

/**
 * DB-backed sources (outbox + rail age signals) collected OFF the scrape
 * path by a background interval loop (LDR-148 load-test finding: these
 * sources open a fresh management connection per call — on the scrape
 * path that multiplies connections and p99 under load). Same never-fail
 * semantics: a source error is swallowed and the previous values stay
 * visible until the next successful collection.
 */
export async function collectDbMetrics(
  reg: MetricsRegistry,
  src: RuntimeMetricSources,
): Promise<void> {
  const set = (name: string, help: string, value: number, labels: string[] = [], vals: (string | number)[] = []) => {
    let g = reg.metrics.get(name) as MetricsGauge | undefined;
    if (!g) g = reg.gauge(name, help, labels);
    g.values.set(labelKey(g.labels, vals), value);
    (g as unknown as { _last?: (string | number)[] })._last = vals;
  };

  try {
    const om = await src.outboxMetrics?.();
    if (om) {
      set("lottorito_outbox_pending", "Outbox events pending (V16) — context, never a page", om.pending ?? 0);
      set("lottorito_outbox_leased", "Outbox events currently leased", om.leased ?? 0);
      set("lottorito_outbox_published", "Outbox events published", om.published ?? 0);
      set("lottorito_outbox_dead", "Outbox dead-letter population", om.dead ?? 0);
      set("lottorito_outbox_oldest_pending_seconds", "Age of the OLDEST pending outbox event (the page signal — alert on age)", om.oldestPendingSeconds ?? 0);
      set("lottorito_outbox_oldest_dead_seconds", "Age of the OLDEST dead-letter event", om.oldestDeadSeconds ?? 0);
    }
  } catch { /* source error must never break collection */ }

  try {
    const rm = await src.railMetrics?.();
    if (rm) {
      set("lottorito_rail_submitted_stale", "Rail payouts stuck in submitted past the stale window", rm.submittedStale ?? 0);
      set("lottorito_rail_in_transit_stale", "Rail payouts in_transit past the unknown-outcome window (escalation signal)", rm.inTransitStale ?? 0);
    }
  } catch { /* source error must never break collection */ }
}

/**
 * Background interval loop for the DB-backed metrics (default 5s — far
 * below every page threshold). Returns a stop function.
 */
export function startDbMetricsLoop(
  reg: MetricsRegistry,
  src: RuntimeMetricSources,
  intervalMs = 5000,
): () => void {
  const tick = () => { void collectDbMetrics(reg, src).catch(() => {}); };
  tick();
  const t = setInterval(tick, intervalMs);
  t.unref();
  return () => clearInterval(t);
}
