/**
 * Per-tenant webhook endpoint registry — repository layer (LDR-139).
 *
 * Deep-research basis: Svix multi-tenant guide (tenant = unit of
 * isolation; SSRF at registration AND connect time), GetHook multi-
 * tenant architecture (per-endpoint secret, show-once, rotation
 * overlap), webhook-architecture.com (subscription as a first-class
 * resource; enforce tenancy at the STORAGE layer — RLS makes a
 * forgotten WHERE a failed query instead of a cross-tenant leak).
 *
 * Responsibilities:
 *  - CRUD over public.webhook_endpoints under tenant RLS (session
 *    identity keyed; FORCEd).
 *  - Secret lifecycle: generate (whsec_, 32 bytes) -> SEAL with
 *    AES-256-GCM under a platform key -> store sealed bytes; plaintext
 *    is returned ONCE (show-once), never stored unsealed.
 *  - Rotation with overlap: rotate() creates the successor row (new
 *    secret) and flips the old row to 'rotating' with overlap_until and
 *    replaced_by — one transaction locked on the old row, so two
 *    concurrent rotations land in a defined order.
 *  - Delivery-time resolution: resolveSigningSecrets(endpointId) returns
 *    ALL secrets that must sign an attempt (new + old within the
 *    overlap; only the new one after it).
 *  - SSRF at REGISTRATION (https-only, private/reserved literal,
 *    DNS-resolve); the publisher re-checks DNS per attempt.
 */
import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
/** Minimal generic SQL client shape (any pg Pool/Client). */
export interface SqlClient {
  query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: T[]; rowCount: number | null }>;
}

export type WebhookEndpointState = "active" | "rotating" | "suspended" | "revoked";

export interface WebhookEndpointMeta {
  tenant_id: string;
  product_id: string;
  endpoint_id: string;
  url: string;
  url_raw: string;
  event_types: string[];
  state: WebhookEndpointState;
  overlap_until: string | null;
  replaced_by: string | null;
}

interface DbRow {
  tenant_id: string; product_id: string; endpoint_id: string;
  url: string; url_raw: string; event_types: string[];
  secret_sealed: Buffer; state: WebhookEndpointState;
  overlap_until: string | null; replaced_by: string | null;
}

function isPrivateIpLiteral(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (m && m[1] && m[2] && m[3] && m[4]) {
    const o = [m[1], m[2], m[3], m[4]].map(Number);
    if (o.some((x) => x > 255)) return true;
    const a = o[0] ?? 0, b = o[1] ?? 0;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "::" || h === "::1") return true;
  if (/^fe[89ab]/.test(h) || /^f[cd]/.test(h)) return true;
  return false;
}

export function generateEndpointSecret(): string {
  return `whsec_${randomBytes(32).toString("base64")}`;
}

export interface WebhookEndpointStoreOptions {
  connect: () => Promise<SqlClient>;
  release: (c: SqlClient) => void;
  /** 32-byte AES-256-GCM platform key (secret-manager-provided). */
  sealKey: () => Buffer;
  /** SSRF bypass incl. DNS check — loopback contract tests ONLY. */
  allowPrivateNetworks?: boolean;
  /** Max endpoints per (tenant, product). Default 20, clamp 1..100. */
  maxEndpointsPerScope?: number;
  /** Rotation overlap seconds. Default 86400, clamp 60..604800. */
  rotationOverlapSeconds?: number;
}

export interface RegistrationResult {
  endpoint: WebhookEndpointMeta;
  /** show-once: the ONLY time the plaintext leaves the store. */
  secret: string;
}

export class WebhookEndpointStore {
  private readonly allowPrivate: boolean;
  private readonly maxPerScope: number;
  private readonly overlapSeconds: number;

  constructor(private readonly opts: WebhookEndpointStoreOptions) {
    this.allowPrivate = opts.allowPrivateNetworks === true;
    this.maxPerScope = opts.maxEndpointsPerScope ?? 20;
    this.overlapSeconds = opts.rotationOverlapSeconds ?? 86400;
    if (!Number.isInteger(this.maxPerScope) || this.maxPerScope < 1 || this.maxPerScope > 100) {
      throw new Error("maxEndpointsPerScope must be 1..100");
    }
    if (!Number.isInteger(this.overlapSeconds) || this.overlapSeconds < 60 || this.overlapSeconds > 604800) {
      throw new Error("rotationOverlapSeconds must be 60..604800");
    }
    const k = opts.sealKey();
    if (!Buffer.isBuffer(k) || k.length !== 32) {
      throw new Error("sealKey() must return a 32-byte key");
    }
  }

  // ---------------- secret sealing (AES-256-GCM) ----------------

  /** output layout: iv(12) || tag(16) || ciphertext */
  private seal(secret: string): Buffer {
    const raw = Buffer.from(secret.slice("whsec_".length), "base64");
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", this.opts.sealKey(), iv);
    const ct = Buffer.concat([c.update(raw), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), ct]);
  }

  private unseal(sealed: Buffer): string {
    const iv = sealed.subarray(0, 12);
    const tag = sealed.subarray(12, 28);
    const ct = sealed.subarray(28);
    const d = createDecipheriv("aes-256-gcm", this.opts.sealKey(), iv);
    d.setAuthTag(tag);
    return `whsec_${Buffer.concat([d.update(ct), d.final()]).toString("base64")}`;
  }

  /** Non-reversible fingerprint for logs/audit (never the secret). */
  secretFingerprint(sealed: Buffer): string {
    const s = this.unseal(sealed);
    return createHash("sha256").update(s.slice("whsec_".length)).digest("hex").slice(0, 12);
  }

  // ---------------- SSRF (registration time) ----------------

  private async assertRegistrableUrl(raw: string): Promise<string> {
    let u: URL;
    try { u = new URL(raw); } catch { throw new Error("webhook url is not a valid URL"); }
    const isPrivate = isPrivateIpLiteral(u.hostname);
    if (u.protocol !== "https:" && !(this.allowPrivate && isPrivate)) {
      // https-only at registration; the ONLY exception is a private
      // loopback endpoint under the test bypass (no TLS on 127.0.0.1).
      throw new Error("webhook url must be https://");
    }
    if (!this.allowPrivate && isPrivate) {
      throw new Error("webhook url must not target a private/reserved address");
    }
    if (!this.allowPrivate) {
      const addrs = await lookup(u.hostname, { all: true }).catch(() => null);
      if (!addrs || addrs.length === 0) {
        throw new Error(`webhook url DNS resolution failed: ${u.hostname}`);
      }
      for (const a of addrs) {
        if (isPrivateIpLiteral(a.address)) {
          throw new Error(`webhook url resolves to a private/reserved address: ${a.address}`);
        }
      }
    }
    return u.toString();
  }

  // ---------------- CRUD ----------------

  async create(tenantId: string, productId: string, rawUrl: string): Promise<RegistrationResult> {
    const url = await this.assertRegistrableUrl(rawUrl);
    const secret = generateEndpointSecret();
    const c = await this.opts.connect();
    try {
      await c.query("BEGIN");
      const cnt = await c.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM public.webhook_endpoints WHERE tenant_id=$1 AND product_id=$2 AND state IN ('active','rotating')",
        [tenantId, productId],
      );
      if ((cnt.rows[0]?.n ?? 0) >= this.maxPerScope) {
        throw new Error(`endpoint quota exceeded (max ${this.maxPerScope} per tenant+product)`);
      }
      const r = await c.query<DbRow>(
        `INSERT INTO public.webhook_endpoints
           (tenant_id, product_id, url, url_raw, event_types, secret_sealed, state)
         VALUES ($1, $2, $3, $4, '{*}', $5, 'active')
         RETURNING *`,
        [tenantId, productId, url, rawUrl, this.seal(secret)],
      );
      await c.query("COMMIT");
      const row = r.rows[0];
      if (!row) throw new Error("endpoint insert returned no row");
      return { endpoint: rowToMeta(row), secret };
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally { this.opts.release(c); }
  }

  async list(tenantId: string, productId: string): Promise<WebhookEndpointMeta[]> {
    const c = await this.opts.connect();
    try {
      const r = await c.query<DbRow>(
        `SELECT * FROM public.webhook_endpoints WHERE tenant_id=$1 AND product_id=$2 ORDER BY created_at DESC`,
        [tenantId, productId],
      );
      return r.rows.map(rowToMeta);
    } finally { this.opts.release(c); }
  }

  async get(tenantId: string, productId: string, endpointId: string): Promise<WebhookEndpointMeta | null> {
    const c = await this.opts.connect();
    try {
      const r = await c.query<DbRow>(
        "SELECT * FROM public.webhook_endpoints WHERE tenant_id=$1 AND product_id=$2 AND endpoint_id=$3",
        [tenantId, productId, endpointId],
      );
      const row = r.rows[0];
      return row ? rowToMeta(row) : null;
    } finally { this.opts.release(c); }
  }

  async setState(tenantId: string, productId: string, endpointId: string,
                 state: "active" | "suspended" | "revoked"): Promise<boolean> {
    const c = await this.opts.connect();
    try {
      const r = await c.query(
        `UPDATE public.webhook_endpoints SET state=$4, updated_at=now()
         WHERE tenant_id=$1 AND product_id=$2 AND endpoint_id=$3 AND state IN ('active','suspended')`,
        [tenantId, productId, endpointId, state],
      );
      return r.rowCount === 1;
    } finally { this.opts.release(c); }
  }

  /**
   * Rotation: NEW row with a fresh secret becomes 'active'; the old row
   * flips to 'rotating' with overlap_until and replaced_by — ONE
   * transaction, the old row is locked (FOR UPDATE) so concurrent
   * rotations serialize and every delivered attempt during the overlap
   * can sign with BOTH secrets (Standard Webhooks multi-signature).
   */
  async rotate(tenantId: string, productId: string, endpointId: string): Promise<RegistrationResult> {
    const secret = generateEndpointSecret();
    const c = await this.opts.connect();
    try {
      await c.query("BEGIN");
      const old = await c.query<DbRow>(
        "SELECT * FROM public.webhook_endpoints WHERE tenant_id=$1 AND product_id=$2 AND endpoint_id=$3 AND state='active' FOR UPDATE",
        [tenantId, productId, endpointId],
      );
      const prev = old.rows[0];
      if (!prev) throw new Error("endpoint not found or not active (already rotating/revoked)");
      const ins = await c.query<DbRow>(
        `INSERT INTO public.webhook_endpoints
           (tenant_id, product_id, url, url_raw, event_types, secret_sealed, state)
         VALUES ($1, $2, $3, $4, $5, $6, 'active')
         RETURNING *`,
        [tenantId, productId, prev.url, prev.url_raw, prev.event_types, this.seal(secret)],
      );
      const next = ins.rows[0];
      if (!next) throw new Error("rotation insert returned no row");
      await c.query(
        `UPDATE public.webhook_endpoints SET state='rotating', overlap_until=now() + make_interval(secs=>$4), replaced_by=$5, updated_at=now()
         WHERE tenant_id=$1 AND product_id=$2 AND endpoint_id=$3`,
        [tenantId, productId, endpointId, this.overlapSeconds, next.endpoint_id],
      );
      await c.query("COMMIT");
      return { endpoint: rowToMeta(next), secret };
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally { this.opts.release(c); }
  }

  /**
   * Delivery-time resolution: every secret that must sign ONE attempt —
   * the endpoint's own secret plus, while the PREDECESSOR's overlap
   * window is open, the predecessor's secret too (multi-signature
   * rotation). Only 'active'/'rotating' endpoints resolve; suspended/
   * revoked resolve to EMPTY (fail-closed); an old 'rotating' row whose
   * overlap has expired also resolves EMPTY (the successor signs).
   */
  async resolveSigningSecrets(tenantId: string, productId: string, endpointId: string): Promise<string[]> {
    const c = await this.opts.connect();
    try {
      // predecessor = the row whose replaced_by points AT this endpoint
      const r = await c.query<DbRow & { pred_sealed: Buffer | null; pred_in_overlap: boolean | null }>(
        `SELECT e.*, p.secret_sealed AS pred_sealed,
                (p.overlap_until > now()) AS pred_in_overlap
         FROM public.webhook_endpoints e
         LEFT JOIN public.webhook_endpoints p
           ON p.tenant_id = e.tenant_id AND p.product_id = e.product_id
          AND p.replaced_by = e.endpoint_id
         WHERE e.tenant_id=$1 AND e.product_id=$2 AND e.endpoint_id=$3
           AND e.state IN ('active','rotating')`,
        [tenantId, productId, endpointId],
      );
      const row = r.rows[0] as (DbRow & { pred_sealed: Buffer | null; pred_in_overlap: boolean | null }) | undefined;
      if (!row) return []; // not found / suspended / revoked → no delivery
      const secrets = [this.unseal(row.secret_sealed)];
      // the endpoint itself is 'rotating' (never picked as successor) and
      // its overlap has expired → it no longer signs at all
      if (row.state === "rotating") {
        const selfOpen = !!row.overlap_until && new Date(row.overlap_until).getTime() > Date.now();
        if (!selfOpen) return [];
      }
      if (row.pred_sealed && row.pred_in_overlap) {
        secrets.push(this.unseal(row.pred_sealed));
      }
      return secrets;
    } finally { this.opts.release(c); }
  }
}

function rowToMeta(row: DbRow): WebhookEndpointMeta {
  return {
    tenant_id: row.tenant_id, product_id: row.product_id, endpoint_id: row.endpoint_id,
    url: row.url, url_raw: row.url_raw, event_types: row.event_types,
    state: row.state, overlap_until: row.overlap_until, replaced_by: row.replaced_by,
  };
}
