/**
 * Webhook publisher contract tests (G20) — Standard Webhooks v1.0.0.
 * A real loopback HTTP server receives every attempt; assertions cover
 * headers, raw signed bytes, rotation, failure semantics and SSRF.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHmac, randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import {
  WebhookPublisher, generateWebhookSecret, verifyWebhookSignature,
  type OutboxClaim,
} from "../src/outbox/webhook-publisher.js";

const SECRET = generateWebhookSecret();

function claim(over: Partial<OutboxClaim> = {}): OutboxClaim {
  return {
    event_id: "evt_" + randomBytes(8).toString("hex"),
    aggregate_id: "agg_1",
    event_type: "payout.requested",
    payload: { amount: 1500 },
    attempt: 1,
    lease_token: "lease_1",
    lease_until: new Date(Date.now() + 30000).toISOString(),
    ...over,
  };
}

/** Start a loopback server capturing requests; returns url + recorder. */
async function withServer(
  handler: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, body: Buffer) => void,
): Promise<{ url: string; seen: { headers: import("node:http").IncomingHttpHeaders; body: Buffer }[]; close(): void }> {
  const seen: { headers: import("node:http").IncomingHttpHeaders; body: Buffer }[] = [];
  const srv = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      seen.push({ headers: req.headers, body });
      handler(req, res, body);
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const port = (srv.address() as AddressInfo).port;
  return { url: `http://127.0.0.1:${port}/hook`, seen, close: () => srv.close() };
}

function publisher(url: string): WebhookPublisher {
  return new WebhookPublisher({
    endpoint: url,
    secrets: [SECRET],
    allowPrivateNetworks: true, // loopback contract tests ONLY
  });
}

test("G20-01: 2xx delivery — spec headers, signed content = id.timestamp.rawBody, secret whsec_", async () => {
  const s = await withServer((_, res) => { res.statusCode = 200; res.end("ok"); });
  try {
    const ev = claim();
    await publisher(s.url).publish(ev);
    assert.equal(s.seen.length, 1);
    const { headers, body } = s.seen[0]!;
    // Headers per Standard Webhooks §Webhook headers
    assert.equal(headers["webhook-id"], ev.event_id, "webhook-id is the event id (consumer idempotency)");
    const ts = Number(headers["webhook-timestamp"]);
    assert.ok(Math.abs(Date.now() / 1000 - ts) < 60, "timestamp is fresh unix seconds");
    const sig = String(headers["webhook-signature"]);
    assert.match(sig, /^v1,[A-Za-z0-9+/]+={0,2}$/, "signature is v1,<base64>");
    // Signed content is msg_id.timestamp.payload over the EXACT sent bytes
    const ok = verifyWebhookSignature(SECRET, `${ev.event_id}.${ts}.${body.toString("utf8")}`, sig);
    assert.ok(ok, "HMAC verifies over raw body bytes (no re-serialization)");
    // Payload shape per spec
    const parsed = JSON.parse(body.toString("utf8"));
    assert.equal(parsed.type, ev.event_type);
    assert.deepEqual(parsed.data, ev.payload);
    assert.equal(typeof parsed.timestamp, "string");
  } finally { s.close(); }
});

test("G20-02: secret rotation — one signature per active secret, any verifies", async () => {
  const old = generateWebhookSecret();
  const s = await withServer((_, res) => { res.statusCode = 200; res.end(); });
  try {
    const ev = claim();
    const pub = new WebhookPublisher({
      endpoint: s.url, secrets: [old, SECRET], allowPrivateNetworks: true,
    });
    await pub.publish(ev);
    const { headers, body } = s.seen[0]!;
    const sigs = String(headers["webhook-signature"]).split(" ");
    assert.equal(sigs.length, 2, "one signature per active secret (rotation)");
    const ts = Number(headers["webhook-timestamp"]);
    assert.ok(verifyWebhookSignature(old, `${ev.event_id}.${ts}.${body.toString("utf8")}`, String(headers["webhook-signature"])));
    assert.ok(verifyWebhookSignature(SECRET, `${ev.event_id}.${ts}.${body.toString("utf8")}`, String(headers["webhook-signature"])));
  } finally { s.close(); }
});

test("G20-03: non-2xx throws → relay nack path; error carries status, not body", async () => {
  const s = await withServer((_, res) => { res.statusCode = 500; res.end("internal detail leaked?"); });
  try {
    await assert.rejects(
      () => publisher(s.url).publish(claim()),
      (e: Error) => /HTTP 500/.test(e.message) && !/leaked/.test(e.message),
    );
  } finally { s.close(); }
});

test("G20-04: hard timeout → throws within budget (default 15 s, injectable)", async () => {
  const s = await withServer(() => { /* never respond */ });
  try {
    const pub = new WebhookPublisher({
      endpoint: s.url, secrets: [SECRET], allowPrivateNetworks: true, timeoutMs: 1000,
    });
    const t0 = Date.now();
    await assert.rejects(() => pub.publish(claim()));
    assert.ok(Date.now() - t0 < 5000, "timeout honored, not hanging");
  } finally { s.close(); }
});

test("G20-05: SSRF guard — https-only enforced at registration", () => {
  assert.throws(
    () => new WebhookPublisher({ endpoint: "http://example.com/h", secrets: [SECRET] }),
    /https:/,
    "plain http endpoint rejected at construction (registration-time rejection)",
  );
  assert.throws(
    () => new WebhookPublisher({ endpoint: "https://10.0.0.5/h", secrets: [SECRET] }),
    /private\/reserved/,
    "private IP literal rejected at construction",
  );
  assert.throws(
    () => new WebhookPublisher({ endpoint: "https://169.254.169.254/latest/meta-data", secrets: [SECRET] }),
    /private\/reserved/,
    "cloud metadata endpoint rejected",
  );
  assert.throws(
    () => new WebhookPublisher({ endpoint: "https://[::1]/h", secrets: [SECRET] }),
    /private\/reserved/,
    "IPv6 loopback rejected",
  );
});

test("G20-06: secret validation + signature helper edge cases", async () => {
  assert.throws(
    () => new WebhookPublisher({ endpoint: "https://example.com/h", secrets: ["whsec_" + Buffer.from("tooshort").toString("base64")] }),
    /24\.\.64/, "short secret rejected",
  );
  assert.throws(
    () => new WebhookPublisher({ endpoint: "https://example.com/h", secrets: [] }),
    /at least one/, "empty secret list rejected",
  );
  // verifyWebhookSignature: wrong signature, wrong version prefix, tampered body
  const content = "id.1700000000.body";
  const good = "v1," + createHmac("sha256", Buffer.from(SECRET.slice(6), "base64")).update(content).digest("base64");
  assert.ok(verifyWebhookSignature(SECRET, content, good));
  assert.equal(verifyWebhookSignature(SECRET, content + "x", good), false, "tampered body fails");
  assert.equal(verifyWebhookSignature(SECRET, content, "v2," + good.slice(3)), false, "wrong version ignored");
  assert.equal(verifyWebhookSignature(generateWebhookSecret(), content, good), false, "wrong secret fails");
  // payload cap
  const s = await withServer((_, res) => { res.end(); });
  try {
    const big = "x".repeat(70 * 1024);
    await assert.rejects(
      () => publisher(s.url).publish(claim({ payload: { blob: big } })),
      /64 KiB/, "oversize event refused before any network I/O",
    );
    assert.equal(s.seen.length, 0);
  } finally { s.close(); }
});
