# V32 — Session-Identity RLS on the Payout/Membership Policies

**Document ID:** LOT-SEC-V32-001 | **Version:** 1.0.0 | **Status:** Implemented and verified on staging

## 1. Finding

The independent staging bootstrap audit (2026-12-27) ran the runbook §5.3 forged-GUC probe
with a real tenant SCRAM identity and showed a leak: the V30/V31 per-tenant policies
predicated on the raw session GUCs (`current_setting('app.tenant_id'/'app.product_id')`),
which any tenant-role session can `SET` to any value.

The V4 ledger policies never had this issue: they resolve the tenant from the SESSION
identity via `private_creds.resolve_tenant_id()` / `resolve_product_id()` (role ->
`tenant_role_map`; `session_user` cannot be forged by the session itself).

## 2. Fix (V32)

V32 recreates all seven V30/V31 policies with the V4 predicate shape
(`tenant_id = private_creds.resolve_tenant_id() AND product_id = private_creds.resolve_product_id()`).
Behavior for the application is unchanged (the pool stamps the GUCs and the role is bound
to exactly one tenant/product), but the trust root moves from a client-settable GUC to the
session identity. No grants change; the V6 executor policies and V18/V23 guards are untouched.

## 3. Evidence (staging, real SCRAM identity)

| Probe | Before V32 | After V32 |
|---|---|---|
| Forged GUC read of another tenant's rows | LEAKED | 0 rows (blocked) |
| Forged GUC cross-tenant write | — | rejected by WITH CHECK |
| Own rows under forged GUC | visible | still visible (identity-based, GUC-irrelevant) |
| Regression: payout e2e 5/5, membership e2e (fail 0), credential pool 5/5, ledger e2e 4/4 | — | all green |
