/**
 * Fastify HTTP integration tests for request-scoped tenant context.
 *
 * These tests intentionally do not call runWithTenant() in the route or
 * service runner. The only context boundary is the authenticated Fastify
 * lifecycle hook in buildServer().
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildServer } from "../src/server.js";
import { requireTenant } from "../src/tenants/context.js";

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";

const sessions = new Map([
  ["tenant-a", { orgId: UUID_A, sub: "tenant-a-user", scope: "affiliate_agent" }],
  ["tenant-b", { orgId: UUID_B, sub: "tenant-b-user", scope: "affiliate_agent" }],
]);

test("real Fastify lifecycle propagates tenant context through awaits and response hooks", async () => {
  const lifecycle = new Map<string, Record<string, string>>();
  let failedRequestId: string | undefined;

  const app = await buildServer({
    verifySession: async (token) => sessions.get(token) ?? null,
    authenticatedPlugins: [async (scope) => {
      const record = (stage: string, request: { id: string }) => {
        const stages = lifecycle.get(request.id) ?? {};
        stages[stage] = requireTenant().tenantId;
        lifecycle.set(request.id, stages);
      };

      scope.addHook("preHandler", async (request) => record("preHandler", request));
      scope.addHook("onSend", async (request, _reply, payload) => {
        record("onSend", request);
        return payload;
      });
      scope.addHook("onResponse", async (request) => record("onResponse", request));
      scope.addHook("onError", async (request) => record("onError", request));

      scope.get("/tenant-context-probe", async (request) => {
        const before = requireTenant();
        await Promise.resolve();
        await new Promise<void>((resolve) => setImmediate(resolve));
        const after = requireTenant();

        return {
          requestId: request.id,
          before: before.tenantId,
          after: after.tenantId,
          requestTenant: request.tenant?.tenantId,
        };
      });

      scope.get("/tenant-context-error", async (request) => {
        failedRequestId = request.id;
        throw new Error("intentional integration-test failure");
      });
    }],
  });

  try {
    const response = await app.inject({
      method: "GET",
      url: "/tenant-context-probe",
      headers: {
        authorization: "Bearer tenant-a",
        "x-tenant-id": UUID_B,
      },
    });

    assert.equal(response.statusCode, 200, response.body);
    const body = response.json() as {
      requestId: string; before: string; after: string; requestTenant: string;
    };
    assert.equal(body.before, UUID_A);
    assert.equal(body.after, UUID_A);
    assert.equal(body.requestTenant, UUID_A);

    const stages = lifecycle.get(body.requestId);
    assert.ok(stages, "lifecycle observations must exist");
    assert.equal(stages.preHandler, UUID_A);
    assert.equal(stages.onSend, UUID_A);
    assert.equal(stages.onResponse, UUID_A);

    const errorResponse = await app.inject({
      method: "GET",
      url: "/tenant-context-error",
      headers: { authorization: "Bearer tenant-a" },
    });
    assert.equal(errorResponse.statusCode, 500);
    assert.ok(failedRequestId);
    assert.equal(lifecycle.get(failedRequestId)?.onError, UUID_A);
    assert.equal(lifecycle.get(failedRequestId)?.onResponse, UUID_A);
  } finally {
    await app.close();
  }
});

test("concurrent tenant A/B HTTP requests remain isolated across async interleaving", async () => {
  const app = await buildServer({
    verifySession: async (token) => sessions.get(token) ?? null,
    authenticatedPlugins: [async (scope) => {
      scope.get("/tenant-context-concurrent", async (request) => {
        const before = requireTenant().tenantId;
        const query = request.query as { delay?: string };
        const delay = Math.max(0, Math.min(25, Number(query.delay ?? "0")));

        await new Promise<void>((resolve) => setTimeout(resolve, delay));
        await Promise.resolve();
        await new Promise<void>((resolve) => setImmediate(resolve));

        return {
          before,
          after: requireTenant().tenantId,
          requestTenant: request.tenant?.tenantId,
        };
      });
    }],
  });

  try {
    const expected = Array.from({ length: 24 }, (_, index) =>
      index % 2 === 0 ? UUID_A : UUID_B
    );
    const responses = await Promise.all(expected.map((tenantId, index) => {
      const token = tenantId === UUID_A ? "tenant-a" : "tenant-b";
      const delay = (index * 7) % 19;
      return app.inject({
        method: "GET",
        url: `/tenant-context-concurrent?delay=${delay}`,
        headers: { authorization: `Bearer ${token}` },
      });
    }));

    assert.equal(responses.length, expected.length);
    responses.forEach((response, index) => {
      assert.equal(response.statusCode, 200, response.body);
      const body = response.json() as {
        before: string; after: string; requestTenant: string;
      };
      assert.equal(body.before, expected[index]);
      assert.equal(body.after, expected[index]);
      assert.equal(body.requestTenant, expected[index]);
    });
  } finally {
    await app.close();
  }
});

test("unknown bearer token is rejected before a tenant context is established", async () => {
  const app = await buildServer({
    verifySession: async (token) => sessions.get(token) ?? null,
  });

  try {
    const response = await app.inject({
      method: "GET",
      url: "/whoami",
      headers: { authorization: "Bearer unknown-token" },
    });
    assert.equal(response.statusCode, 401);
  } finally {
    await app.close();
  }
});
