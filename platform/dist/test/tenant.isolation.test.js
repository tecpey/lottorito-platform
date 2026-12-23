/**
 * Negative cross-tenant tests — MANDATORY per ADR-002 confirmation clause.
 * Also: session-only tenant resolution tests per ADR-009 confirmation.
 *
 * These tests run without a live PostgreSQL (pure unit scope) and assert
 * the fail-closed behaviour of the tenant context layer. Integration tests
 * with real RLS run in CI (p02-pattern).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tenantFromSession, requireTenant, runWithTenant } from '../src/tenants/context.js';
import { buildServer } from '../src/server.js';
const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';
// ---------- session-only tenant resolution (fail closed) ----------
test('tenantFromSession accepts a valid session', () => {
    const ctx = tenantFromSession({ orgId: UUID_A, sub: 'user-1', scope: 'affiliate_agent' });
    assert.equal(ctx.tenantId, UUID_A);
    assert.equal(ctx.productScope, 'affiliate_agent');
});
test('rejects client-supplied garbage org claim (header/body forging)', () => {
    assert.throws(() => tenantFromSession({ orgId: 'not-a-uuid', sub: 'u' }));
    assert.throws(() => tenantFromSession({ orgId: undefined, sub: 'u' }));
    assert.throws(() => tenantFromSession({ orgId: "1'; DROP TABLE tenants; --", sub: 'u' }));
});
test('rejects missing subject', () => {
    assert.throws(() => tenantFromSession({ orgId: UUID_A, sub: '' }));
    assert.throws(() => tenantFromSession({ orgId: UUID_A }));
});
test('unknown scope falls back to platform scope, never throws open', () => {
    const ctx = tenantFromSession({ orgId: UUID_A, sub: 'u', scope: 'something-else' });
    assert.equal(ctx.productScope, 'lottorito');
});
// ---------- AsyncLocalStorage discipline ----------
test('requireTenant throws outside a tenant-scoped request (fail closed)', async () => {
    await assert.rejects(async () => {
        // simulate a repository call outside request scope
        await Promise.resolve().then(() => requireTenant());
    });
});
test('requireTenant returns the bound context inside runWithTenant', async () => {
    await runWithTenant(tenantFromSession({ orgId: UUID_B, sub: 'user-2' }), async () => {
        const ctx = requireTenant();
        assert.equal(ctx.tenantId, UUID_B);
        // async boundary: context survives awaits
        await new Promise((r) => setTimeout(r, 5));
        assert.equal(requireTenant().tenantId, UUID_B);
    });
    // and is gone after the scope exits
    await assert.rejects(async () => { requireTenant(); });
});
// ---------- tenant B can never see tenant A through the hook ----------
test('two sessions resolve to strictly isolated contexts', async () => {
    const results = [];
    await Promise.all([
        runWithTenant(tenantFromSession({ orgId: UUID_A, sub: 'a' }), async () => {
            await new Promise((r) => setTimeout(r, 10));
            results.push(requireTenant().tenantId);
        }),
        runWithTenant(tenantFromSession({ orgId: UUID_B, sub: 'b' }), async () => {
            await new Promise((r) => setTimeout(r, 5));
            results.push(requireTenant().tenantId);
        }),
    ]);
    assert.deepEqual(results.sort(), [UUID_A, UUID_B]);
});
// ---------- HTTP surface: 401 fail-closed, session-only whoami ----------
test('unauthenticated request to scoped route is 401', async () => {
    const app = await buildServer({ verifySession: async () => null });
    const res = await app.inject({ method: 'GET', url: '/whoami' });
    assert.equal(res.statusCode, 401);
    const health = await app.inject({ method: 'GET', url: '/healthz' });
    assert.equal(health.statusCode, 200); // health is unauthenticated by design
    await app.close();
});
test('forged tenant header cannot override session tenant', async () => {
    const app = await buildServer({
        verifySession: async () => ({ orgId: UUID_A, sub: 'a-user' }),
    });
    const res = await app.inject({
        method: 'GET',
        url: '/whoami',
        headers: {
            authorization: 'Bearer anything',
            // attacker tries to impersonate tenant B — must be ignored
            'x-tenant-id': UUID_B,
        },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.tenantId, UUID_A); // session wins, header ignored
    assert.notEqual(body.tenantId, UUID_B);
    await app.close();
});
test('invalid session token is 401 with no tenant leak', async () => {
    let called = 0;
    const app = await buildServer({
        verifySession: async () => { called += 1; return null; },
    });
    const res = await app.inject({ method: 'GET', url: '/whoami', headers: { authorization: 'Bearer bad' } });
    assert.equal(res.statusCode, 401);
    assert.equal(called, 1); // verifier consulted, refused
    await app.close();
});
//# sourceMappingURL=tenant.isolation.test.js.map