/**
 * Registry-backed publisher e2e (G23) — real PostgreSQL + real loopback
 * HTTP receivers: the full bridge registry → multi-signature signing →
 * HTTP delivery, across two tenants (RLS) and a rotation in-flight.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "pg";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { verifyWebhookSignature, WebhookPublisher } from "../src/outbox/webhook-publisher.js";
import { WebhookEndpointStore, type SqlClient } from "../src/outbox/webhook-endpoint-store.js";
import { RegistryWebhookPublisher } from "../src/outbox/registry-publisher.js";

const DATABASE_URL = process.env.TENANT_CRED_TEST_DATABASE_URL as string;

const { readdirSync, readFileSync } = await import("node:fs");
const { join } = await import("node:path");
const dir = join(process.cwd(), "db", "migrations");
const MIGS = readdirSync(dir).filter((f) => f.endsWith(".sql"))
  .sort((a, b) => Number(a.slice(1, a.indexOf("__"))) - Number(b.slice(1, b.indexOf("__"))));

async function adminClient(): Promise<Client> {
  const c = new Client({ connectionString: DATABASE_URL });
  await c.connect();
  return c;
}

/** Real loopback receiver capturing Standard Webhooks headers. */
async function receiver() {
  const seen: { id: string; sigs: string; body: Buffer; ts: string }[] = [];
  const srv = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      seen.push({
        id: String(req.headers["webhook-id"]),
        sigs: String(req.headers["webhook-signature"]),
        body: Buffer.concat(chunks),
        ts: String(req.headers["webhook-timestamp"]),
      });
      res.statusCode = 200;
      res.end();
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const port = (srv.address() as AddressInfo).port;
  return { url: `http://127.0.0.1:${port}/h`, seen, close: () => srv.close() };
}

function claim(eventId: string) {
  return {
    event_id: eventId, aggregate_id: "agg", event_type: "payout.requested",
    payload: { amount: 10 }, attempt: 1,
    lease_token: "l", lease_until: new Date(Date.now() + 30000).toISOString(),
  };
}

test("G23-01: registry → multi-signature delivery to a REAL receiver; RLS scoping", async () => {
  const admin = await adminClient();
  const tA = "aaaa1111-1111-4111-8111-111111111111";
  const tB = "bbbb2222-2222-4222-8222-222222222222";
  const rx = await receiver();
  const rxB = await receiver();
  try {
    await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
    await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_g23 (id int PRIMARY KEY)");
    const applied = await admin.query("SELECT 1 FROM public.mig_marker_g23 WHERE id = 1");
    if (!applied.rowCount) {
      for (const m of MIGS) await admin.query(readFileSync(join(dir, m), "utf8"));
      await admin.query("INSERT INTO public.mig_marker_g23 (id) VALUES (1)");
    }
    await admin.query("INSERT INTO platform.tenants (id, legal_name) VALUES ($1,'A'),($2,'B') ON CONFLICT DO NOTHING", [tA, tB]);
    await admin.query("SELECT private_creds.provision_tenant_role($1,'lottery')", [tA]);
    await admin.query("SELECT private_creds.provision_tenant_role($1,'lottery')", [tB]);

    const store = new WebhookEndpointStore({
      connect: async () => admin as unknown as SqlClient, release: () => {},
      sealKey: () => Buffer.alloc(32, 7), allowPrivateNetworks: true,
    });
    const regA = await store.create(tA, "lottery", rx.url);
    const regB = await store.create(tB, "lottery", rxB.url);
    void regB;

    const urls: string[] = [];
    const pub = new RegistryWebhookPublisher(store, (secrets, url) => {
      urls.push(url);
      return new WebhookPublisher({
        endpoint: url, secrets, allowPrivateNetworks: true, timeoutMs: 5000,
      });
    });
    const ev = claim("evt_g23_1");
    await pub.bindScope(tA, "lottery").publish(ev);

    assert.equal(urls.length, 1, "exactly ONE endpoint delivered (A's endpoint only)");
    assert.ok(urls[0]!.startsWith("http://127.0.0.1:"), "delivery went to the registry URL");
    const sig = rx.seen[0]!.sigs;
    const ts = rx.seen[0]!.ts;
    const body = rx.seen[0]!.body.toString("utf8");
    assert.ok(
      verifyWebhookSignature(regA.secret, `${ev.event_id}.${ts}.${body}`, sig),
      "delivery verifies with the registry secret",
    );
    assert.equal(rx.seen.length, 1, "A's receiver got exactly one delivery");

    // B's bound scope delivers only to B's endpoint
    urls.length = 0;
    await pub.bindScope(tB, "lottery").publish(ev);
    assert.equal(urls.length, 1, "B's scope delivered exactly one");
    assert.ok(rx.seen.length === 1, "A's receiver untouched by B's delivery");
  } finally {
    rx.close();
    rxB.close();
    await admin.end();
  }
});

test("G23-02: rotation in-flight — BOTH signatures in the headers, receiver verifies either; post-overlap only new", async () => {
  const admin = await adminClient();
  const rx = await receiver();
  try {
    await admin.query("CREATE SCHEMA IF NOT EXISTS platform; CREATE SCHEMA IF NOT EXISTS app_data;");
    await admin.query("CREATE TABLE IF NOT EXISTS public.mig_marker_g23 (id int PRIMARY KEY)");
    const applied = await admin.query("SELECT 1 FROM public.mig_marker_g23 WHERE id = 1");
    if (!applied.rowCount) {
      for (const m of MIGS) await admin.query(readFileSync(join(dir, m), "utf8"));
      await admin.query("INSERT INTO public.mig_marker_g23 (id) VALUES (1)");
    }
    const t = "cccc3333-3333-4333-8333-333333333333";
    await admin.query("INSERT INTO platform.tenants (id, legal_name) VALUES ($1,'C') ON CONFLICT DO NOTHING", [t]);
    await admin.query("SELECT private_creds.provision_tenant_role($1,'lottery')", [t]);
    const store = new WebhookEndpointStore({
      connect: async () => admin as unknown as SqlClient, release: () => {},
      sealKey: () => Buffer.alloc(32, 7), allowPrivateNetworks: true,
      rotationOverlapSeconds: 120,
    });
    const first = await store.create(t, "lottery", rx.url);
    const rot = await store.rotate(t, "lottery", first.endpoint.endpoint_id);

    const urls: string[] = [];
    const pub = new RegistryWebhookPublisher(store, (secrets, url) => {
      urls.push(url);
      return new WebhookPublisher({
        endpoint: url, secrets, allowPrivateNetworks: true, timeoutMs: 5000,
      });
    });
    const ev = claim("evt_g23_2");
    await pub.bindScope(t, "lottery").publish(ev);

    // in-window: TWO signatures in the header (multi-signature rotation)
    assert.equal(rx.seen.length, 1);
    const sigs = rx.seen[0]!.sigs.split(" ");
    assert.equal(sigs.length, 2, "in-overlap: BOTH secrets sign (multi-signature)");
    const ts = rx.seen[0]!.ts;
    const body = rx.seen[0]!.body.toString("utf8");
    const content = `${ev.event_id}.${ts}.${body}`;
    assert.ok(verifyWebhookSignature(rot.secret, content, rx.seen[0]!.sigs), "new secret verifies");
    assert.ok(verifyWebhookSignature(first.secret, content, rx.seen[0]!.sigs), "old secret ALSO verifies in-window");

    // post-overlap: only the new secret signs
    await admin.query(
      "UPDATE public.webhook_endpoints SET overlap_until=now()-interval '1 s' WHERE endpoint_id=$1",
      [first.endpoint.endpoint_id]);
    rx.seen.length = 0;
    urls.length = 0;
    await pub.bindScope(t, "lottery").publish(ev);
    assert.equal(rx.seen.length, 1);
    const sigs2 = rx.seen[0]!.sigs.split(" ");
    assert.equal(sigs2.length, 1, "post-overlap: only the new secret signs");
    const content2 = `${ev.event_id}.${rx.seen[0]!.ts}.${rx.seen[0]!.body.toString("utf8")}`;
    assert.ok(verifyWebhookSignature(rot.secret, content2, rx.seen[0]!.sigs), "new secret verifies post-overlap");
    assert.equal(verifyWebhookSignature(first.secret, content2, rx.seen[0]!.sigs), false, "old secret no longer verifies");
  } finally {
    rx.close();
    await admin.end();
  }
});
