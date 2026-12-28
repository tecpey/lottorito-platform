/**
 * Outbox publisher contract — Standard Webhooks v1.0.0 publisher (LDR-137).
 *
 * Deep-research basis: Standard Webhooks specification v1.0.0
 * (standard-webhooks/standard-webhooks, Apache-2.0) + OWASP Webhook
 * Security Cheat Sheet. The publisher is the deployment-specific edge
 * of the outbox relay (LDR-136): the relay owns at-least-once semantics
 * (lease + nack + dead-letter, LDR-100); the publisher owns ONE
 * authenticated HTTP attempt with a hard timeout.
 *
 * Contract:
 *  - POST JSON body {"type","timestamp","data"} to the endpoint.
 *  - Headers (Standard Webhooks §Webhook headers):
 *      webhook-id:         <event_id>            (consumer idempotency key)
 *      webhook-timestamp:  <unix seconds>        (fresh per attempt)
 *      webhook-signature:  v1,<base64(hmac)>[ v1,<sig2> ...]
 *    Signed content: "msg_id.timestamp.payload" — the EXACT bytes sent.
 *    One signature per active secret → zero-downtime rotation.
 *  - Secret: 32 random bytes, base64, whsec_-prefixed (spec: 24..64).
 *  - Outcome: 2xx → resolve; anything else (non-2xx, timeout, network,
 *    SSRF refusal) → throw → relay nack → bounded retry → dead-letter.
 *  - SSRF guard: https-only, IP-literal private ranges rejected at
 *    construction, DNS-resolved addresses re-checked at connect time
 *    (OWASP: enforce on the resolved IP). Tests may pass
 *    allowPrivateNetworks ONLY for loopback contract-test servers.
 *  - Payload size: events > 64 KiB are refused (spec recommends small
 *    payloads; oversize events should carry references, not blobs).
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { lookup } from "node:dns/promises";
import type { OutboxClaim } from "./relay.js";

export type { OutboxClaim };

export interface OutboxPublisher {
  publish(event: OutboxClaim): Promise<void>;
}

/** Generate a spec-compliant signing secret (whsec_...). */
export function generateWebhookSecret(): string {
  return `whsec_${randomBytes(32).toString("base64")}`;
}

export interface WebhookPublisherOptions {
  /** HTTPS endpoint URL (validated at construction). */
  endpoint: string;
  /** One or more whsec_ secrets; ALL sign every attempt (rotation). */
  secrets: string[];
  /** Hard request timeout in ms. Default 15000 (spec: 15–30 s). */
  timeoutMs?: number;
  /** SSRF guard bypass — loopback contract tests ONLY. Also permits
   *  plain-http loopback endpoints (no TLS on 127.0.0.1 test servers). */
  allowPrivateNetworks?: boolean;
  /** Fetch implementation injection (contract tests). Default: global fetch. */
  fetchImpl?: typeof fetch;
}

const PRIVATE_V4 = [
  [10, 10], [172, 172], [192, 192], // masked below
];

function isPrivateIpLiteral(host: string): boolean {
  // IPv4 literals
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (m) {
    const o = m.slice(1).map(Number);
    if (o.some((x) => x > 255)) return true;
    const a = o[0] ?? 0, b = o[1] ?? 0;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true; // link-local incl. cloud metadata
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    return false;
  }
  // IPv6 literals — loopback, link-local (fe80), unique-local (fc00::/7), unspecified
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "::" || h === "::1") return true;
  if (/^fe[89ab]/.test(h) || /^f[cd]/.test(h)) return true;
  // IPv4-mapped ::ffff:x.y.z.w
  const v4m = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(h);
  if (v4m && v4m[1]) return isPrivateIpLiteral(v4m[1]);
  return false;
}

function decodeSecret(secret: string): Buffer {
  const s = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  const buf = Buffer.from(s, "base64");
  if (buf.length < 24 || buf.length > 64) {
    throw new Error("webhook secret must decode to 24..64 bytes");
  }
  return buf;
}

/** Verify a v1 signature header against signed content (constant-time). */
export function verifyWebhookSignature(
  secret: string, content: string, signatureHeader: string,
): boolean {
  const key = decodeSecret(secret);
  const expected = createHmac("sha256", key).update(content).digest();
  return signatureHeader.split(" ").some((entry) => {
    const [v, b64] = entry.split(",", 2) as [string, string | undefined];
    if (v !== "v1" || !b64) return false;
    const got = Buffer.from(b64, "base64");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

export class WebhookPublisher implements OutboxPublisher {
  private readonly url: URL;
  private readonly keys: Buffer[];
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly allowPrivate: boolean;

  constructor(opts: WebhookPublisherOptions) {
    if (!opts.secrets.length) throw new Error("at least one webhook secret is required");
    this.allowPrivate = opts.allowPrivateNetworks === true;
    this.url = new URL(opts.endpoint);
    const isPrivate = isPrivateIpLiteral(this.url.hostname);
    if (this.url.protocol !== "https:" && !(this.allowPrivate && isPrivate)) {
      throw new Error("webhook endpoint must be https:// (registration-time rejection)");
    }
    if (isPrivateIpLiteral(this.url.hostname) && !opts.allowPrivateNetworks) {
      throw new Error("webhook endpoint must not target a private/reserved address");
    }
    this.keys = opts.secrets.map(decodeSecret);
    this.timeoutMs = opts.timeoutMs ?? 15000;
    if (!Number.isInteger(this.timeoutMs) || this.timeoutMs < 1000 || this.timeoutMs > 60000) {
      throw new Error("timeoutMs must be 1000..60000");
    }
    this.fetchFn = opts.fetchImpl ?? fetch;
  }

  /** ONE authenticated attempt: 2xx resolves, everything else throws. */
  async publish(event: OutboxClaim): Promise<void> {
    const body = JSON.stringify({
      type: event.event_type,
      timestamp: new Date().toISOString(),
      data: event.payload,
    });
    if (Buffer.byteLength(body) > 65536) {
      throw new Error(`outbox event ${event.event_id} exceeds the 64 KiB payload cap`);
    }
    if (!this.allowPrivate) {
      await this.assertPublicEndpoint();
    }
    const id = event.event_id;
    const ts = Math.floor(Date.now() / 1000);
    const content = `${id}.${ts}.${body}`;
    const signatures = this.keys
      .map((k) => `v1,${createHmac("sha256", k).update(content).digest("base64")}`)
      .join(" ");

    const res = await this.fetchFn(this.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "webhook-id": id,
        "webhook-timestamp": String(ts),
        "webhook-signature": signatures,
      },
      body,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      // Never echo the body into the error — it may carry secrets.
      throw new Error(`webhook delivery failed: HTTP ${res.status}`);
    }
    // Drain the body so the socket releases promptly.
    await res.arrayBuffer().catch(() => {});
  }

  /** Resolve the endpoint and refuse ANY private/reserved address. */
  private async assertPublicEndpoint(): Promise<void> {
    let addrs: { address: string }[];
    try {
      addrs = await lookup(this.url.hostname, { all: true });
    } catch {
      throw new Error(`webhook endpoint DNS resolution failed: ${this.url.hostname}`);
    }
    if (addrs.length === 0) {
      throw new Error(`webhook endpoint resolved to no addresses: ${this.url.hostname}`);
    }
    for (const a of addrs) {
      if (isPrivateIpLiteral(a.address)) {
        throw new Error(
          `webhook endpoint resolves to a private/reserved address: ${a.address} (SSRF guard)`,
        );
      }
    }
  }
}

/** Adapt either a publisher object or a bare function to the contract. */
export function asOutboxPublisher(
  p: OutboxPublisher | ((event: OutboxClaim) => Promise<void>),
): OutboxPublisher {
  return typeof p === "function" ? { publish: p } : p;
}
