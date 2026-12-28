# User Identity Baseline v1 (global users + subject anchoring)

**Document ID:** LOT-PROD-USERS-001 | **Version:** 1.0.0 | **Status:** Implemented (PR pending) | **Migration:** V39

## Purpose

This slice closes the largest identity-plane gap found in the users/membership redesign sweep: the platform had per-tenant membership roles (V17, correctly tenant+product scoped, maker-checker managed per V18) but **no global identity anchor**. The session subject was an opaque string — there was no unique email, no way to disable a person across all tenants, and no way to enumerate a human's memberships.

## Research basis (December 2026 deep sweep)

- **AWcode — Designing RBAC for B2B SaaS:** a user is a global identity; access lives on the membership; roles attach to the membership, never to the user. The chain is `User → Membership → Role → Permissions`.
- **derar.dev — Multi-Tenant SaaS with PostgreSQL:** keep users global, store memberships per tenant, resolve the active tenant by verifying membership server-side before setting the tenant context.
- **OWASP Multi-Tenant Security Cheat Sheet:** bind tenant context to a server-verified identity AND current membership; the identity must be resolvable and revocable independently of any tenant.
- **Hernández — Multi-tenant RBAC:** identity, membership and role are separate concepts; collapsing them into one record is the classic early mistake.
- **schemity:** the subject→user mapping must be one-to-one or identity spoofing by re-registration becomes possible.

## What V39 adds (fully additive, backward compatible)

| Object | Purpose |
|---|---|
| `platform.users` | Global identity: unique `email`, `status` (`active`/`disabled`), no tenant column — identity is not tenant-scoped |
| `platform.user_subjects` | Anchors each session subject to exactly one user: `PRIMARY KEY(subject)` makes identity spoofing by re-registration impossible; one user may hold several subjects (re-issuance) |
| `tenant_member_roles.user_id` | Nullable additive link from a membership row to the global user; existing subject-keyed rows keep working unchanged |
| `private.resolve_user_subject` | Fail-closed session-path resolver: unknown / disabled / unlinked subject → NO row; callers must treat empty as denied |

## Security posture

- The identity plane is **platform-managed**: `ledger_executor`/`ledger_owner` hold **no grants** on `platform.users`/`platform.user_subjects` (a tenant cannot enumerate the global user base — fail closed at the grant level).
- The resolver is `SECURITY DEFINER` with `REVOKE ... FROM PUBLIC`; only `lottorito_app` may execute it.
- Backfill of `user_id` on existing membership rows and enforcement wiring into `tenantFromSession` are deliberately **not** in this migration — they are follow-up slices gated on owner approval.

## Tests (real PostgreSQL, fresh DB)

- **G15-01** unique email enforced (23505 on duplicate)
- **G15-02** subject anchors to exactly one user (PK refuses re-pointing)
- **G15-03** `resolve_user_subject` fail-closed: active → row; disabled → no row; unknown → no row
- **G15-04** membership `user_id` link additive; legacy subject-keyed rows still work
- **G15-05** identity plane invisible to the tenant plane (no grants, resolver not exposed)

Regression with V39 applied: relay 5/5, lane 8/8, runexec 3/3 — 16/16 green.
