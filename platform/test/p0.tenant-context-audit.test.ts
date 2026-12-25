/**
 * LOT-P0-TENANT-CONTEXT-AUDIT — reproducer probe (READ-ONLY audit artifact).
 *
 * Probes the real Fastify server + the real AsyncLocalStorage seam:
 *   P1. does requireTenant() work inside a plain route handler?
 *   P2. does requireTenant() work inside a handler after an await gap?
 *   P3. do two concurrent requests (A and B) stay isolated?
 *   P4. deep async chain: does the context survive setTimeout/IO?
 *   P5. where does the ALS store actually terminate?
 *   P6. does a handler-spawned background task inherit the store?
 *
 * This file PROBES; it does not modify any production file.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildServer } from "../src/server.js";
import { runWithTenant, requireTenant, currentTenant,
         type TenantContext } from "../src/tenants/context.js";
import type { FastifyInstance } from "fastify";

const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TENANT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const CTX_A: TenantContext = { tenantId: TENANT_A, subject: "user-a", productScope: "affiliate_agent" };
const CTX_B: TenantContext = { tenantId: TENANT_B, subject: "user-b", productScope: "lottery" };

let routeCtx: Record<string, unknown> = {};

async function makeProbeServer(): Promise<FastifyInstance> {
  const app = await buildServer({
    verifySession: async (token) => {
      if (token === "tok-a") return { orgId: CTX_A.tenantId, sub: CTX_A.subject, scope: CTX_A.productScope };
      if (token === "tok-b") return { orgId: CTX_B.tenantId, sub: CTX_B.subject, scope: CTX_B.productScope };
      return null;
    },
    // NOTE: mounted INSIDE the authenticated scope — the real payout routes
    // call requireTenant() inside their service layer exactly like this
    authenticatedPlugins: [async (scope) => {
      // P1: sync handler reading ALS directly
      scope.get("/probe/sync-als", async () => {
        try { return { ok: true, ctx: requireTenant() }; }
        catch (e) { return { ok: false, err: (e as Error).message }; }
      });
      // P2: handler with an await gap before the ALS read
      scope.get("/probe/await-gap", async () => {
        await new Promise(r => setImmediate(r));
        try { return { ok: true, ctx: requireTenant() }; }
        catch (e) { return { ok: false, err: (e as Error).message }; }
      });
      // P4: deep async chain (two timers) — does the store survive?
      scope.get("/probe/deep-async", async () => {
        await new Promise(r => setTimeout(r, 5));
        await new Promise(r => setTimeout(r, 5));
        try { return { ok: true, ctx: requireTenant() }; }
        catch (e) { return { ok: false, err: (e as Error).message }; }
      });
      // P6: background task spawned from the handler (fire-and-forget)
      scope.get("/probe/background", async () => {
        setTimeout(() => {
          routeCtx.background = (() => { try { return { ok: true, ctx: requireTenant() }; }
            catch (e) { return { ok: false, err: (e as Error).message }; } })();
        }, 10);
        return { ok: true, spawned: true };
      });
      // capture what request.tenant vs ALS disagree on
      scope.get("/probe/both", async (request) => {
        return { requestTenant: request.tenant ?? null, als: currentTenant() ?? null };
      });
    }],
  });
  await app.ready();
  return app;
}

const H = (tok: string) => ({ authorization: `Bearer ${tok}` });

test("P1. requireTenant() inside a plain handler (sync)", async () => {
  const app = await makeProbeServer();
  const r = await app.inject({ method: "GET", url: "/probe/sync-als", headers: H("tok-a") });
  const body = r.json() as Record<string, unknown>;
  console.log("P1 RESULT:", JSON.stringify(body));
  await app.close();
});

test("P2. requireTenant() after an await gap inside the handler", async () => {
  const app = await makeProbeServer();
  const r = await app.inject({ method: "GET", url: "/probe/await-gap", headers: H("tok-a") });
  const body = r.json() as Record<string, unknown>;
  console.log("P2 RESULT:", JSON.stringify(body));
  await app.close();
});

test("P4. requireTenant() after a deep async chain", async () => {
  const app = await makeProbeServer();
  const r = await app.inject({ method: "GET", url: "/probe/deep-async", headers: H("tok-a") });
  const body = r.json() as Record<string, unknown>;
  console.log("P4 RESULT:", JSON.stringify(body));
  await app.close();
});

test("P6. background task spawned from a handler", async () => {
  routeCtx = {};
  const app = await makeProbeServer();
  await app.inject({ method: "GET", url: "/probe/background", headers: H("tok-a") });
  await new Promise(r => setTimeout(r, 60)); // let the background task run
  console.log("P6 RESULT:", JSON.stringify(routeCtx.background ?? null));
  await app.close();
});

test("P3+P5. concurrent A/B requests stay isolated; ALS vs request.tenant", async () => {
  const app = await makeProbeServer();
  const [ra, rb] = await Promise.all([
    app.inject({ method: "GET", url: "/probe/both", headers: H("tok-a") }),
    app.inject({ method: "GET", url: "/probe/both", headers: H("tok-b") }),
  ]);
  const a = ra.json() as Record<string, unknown>;
  const b = rb.json() as Record<string, unknown>;
  console.log("P3/P5 A:", JSON.stringify(a));
  console.log("P3/P5 B:", JSON.stringify(b));
  const crossLeak = (a.requestTenant as TenantContext)?.tenantId !== TENANT_A
                 || (b.requestTenant as TenantContext)?.tenantId !== TENANT_B;
  console.log("P3 CROSS-LEAK (request.tenant):", crossLeak);
  await app.close();
});

test("P0. requireTenant() fully outside any context fails closed", async () => {
  assert.throws(() => requireTenant(), /tenant context missing/);
});

// ---- Section 4.3 supplementary scenarios (audit acceptance criteria) ----

test('S6. malformed org claim (inactive/unprovisioned tenant analogue) fails closed -> 401', async () => {
  const app = await buildServer({
    verifySession: async () => ({ orgId: 'not-a-uuid', sub: 'user-x', scope: 'affiliate_agent' }),
    authenticatedPlugins: [async (scope) => { scope.get('/s', async () => ({ ok: true })); }],
  });
  await app.ready();
  const r = await app.inject({ method: 'GET', url: '/s', headers: { authorization: 'Bearer t' } });
  console.log('# S6 RESULT:', JSON.stringify({ status: r.statusCode }));
  assert.equal(r.statusCode, 401); // tenantFromSession rejects before any binding
  await app.close();
});

test('S9. two services run concurrently inside ONE request context, no cross-talk', async () => {
  const app = await buildServer({
    verifySession: async (t) => ({ orgId: t === 'A' ? TENANT_A : TENANT_B, sub: 'svc-user', scope: 'affiliate_agent' }),
    authenticatedPlugins: [async (scope) => {
      scope.get('/s', async () => {
        // two "services" resolving requireTenant concurrently inside one request
        const [r1, r2] = await Promise.all([
          Promise.resolve().then(() => requireTenant()),
          new Promise<string>((res) => setImmediate(() => res(requireTenant().tenantId))),
        ]);
        return { a: r1.tenantId, b: r2 };
      });
    }],
  });
  await app.ready();
  const rA = await app.inject({ method: 'GET', url: '/s', headers: { authorization: 'Bearer A' } });
  const rB = await app.inject({ method: 'GET', url: '/s', headers: { authorization: 'Bearer B' } });
  console.log('# S9 RESULT:', JSON.stringify([rA.json(), rB.json()]));
  assert.equal(rA.statusCode, 200);
  assert.equal(rB.statusCode, 200);
  assert.equal(rA.json().a, TENANT_A); assert.equal(rA.json().b, TENANT_A);
  assert.equal(rB.json().a, TENANT_B); assert.equal(rB.json().b, TENANT_B);
  // A's response (both concurrent service results) must contain only TENANT_A
  assert.ok(!JSON.stringify(rA.json()).includes(TENANT_B), 'A never saw B');
  await app.close();
});
