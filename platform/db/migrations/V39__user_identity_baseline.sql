-- V39__user_identity_baseline.sql
--
-- LOT-PROD-USERS-001 — global user identity baseline (users/membership
-- redesign sweep, LDR-132).
--
-- Research basis (2026-12 deep sweep):
--   - AWcode "Designing RBAC for B2B SaaS": a user is a global identity;
--     access lives on the membership; roles attach to the membership,
--     never to the user. The chain is User -> Membership -> Role.
--   - derar.dev multi-tenant PostgreSQL guide: keep users global,
--     store memberships per tenant, resolve the active tenant by
--     verifying membership server-side.
--   - OWASP Multi-Tenant Security Cheat Sheet: bind tenant context to a
--     server-verified identity AND current membership — the identity
--     must be resolvable and revocable independently of any tenant.
--   - Hernández multi-tenant RBAC: identity, membership and role are
--     separate concepts; collapsing them into one record is the classic
--     early mistake.
--
-- Gap this closes: tenant_member_roles (V17) correctly scopes roles per
-- (tenant, product) but keys them on the raw session subject — an opaque
-- string. There was no global identity anchor: no unique email, no way
-- to disable a person across all tenants, no way to enumerate a human's
-- memberships. This migration adds the minimal identity plane WITHOUT
-- breaking the existing subject-keyed membership rows (fully additive).
--
-- Design decisions:
--   - platform.users is the global identity table (no tenant column —
--     identity is not tenant-scoped).
--   - platform.user_subjects anchors the session subject claim to
--     exactly one user: PRIMARY KEY(subject) makes identity-spoofing by
--     re-registration impossible; one user may hold several subjects
--     (identity re-issuance), a subject must never point at two users.
--   - tenant_member_roles gains a nullable user_id link: additive, the
--     existing rows keep working (backfill is an owner decision later).
--   - Identity is platform-managed: tenant roles get NO grant on these
--     tables (fail closed at the grant level — a tenant cannot
--     enumerate the global user base).
--   - private.resolve_user_subject is the fail-closed session-path
--     resolver: an unknown, disabled or unlinked subject resolves to NO
--     row; callers must treat an empty result as denied.

-- ---------- global identity (platform-managed, not tenant-scoped) ----------
CREATE TABLE IF NOT EXISTS platform.users (
    id           uuid        PRIMARY KEY,
    email        text        NOT NULL UNIQUE,
    display_name text        NOT NULL DEFAULT '',
    status       text        NOT NULL DEFAULT 'active'
                 CHECK (status IN ('active', 'disabled')),
    created_at   timestamptz NOT NULL DEFAULT now()
);

-- ---------- session-subject anchor (subject -> exactly one user) ----------
CREATE TABLE IF NOT EXISTS platform.user_subjects (
    subject    text        PRIMARY KEY,
    user_id    uuid        NOT NULL REFERENCES platform.users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- additive membership link ----------
ALTER TABLE public.tenant_member_roles
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES platform.users(id);
CREATE INDEX IF NOT EXISTS tenant_member_roles_user_idx
  ON public.tenant_member_roles (user_id);

-- ---------- grants: platform-managed plane, invisible to tenants ----------
GRANT SELECT ON platform.users, platform.user_subjects TO lottorito_app;

-- ---------- fail-closed session-path resolver ----------
CREATE OR REPLACE FUNCTION private.resolve_user_subject(p_subject text)
RETURNS TABLE (user_id uuid, email text, status text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, private AS $$
    SELECT u.id, u.email, u.status
      FROM platform.user_subjects s
      JOIN platform.users u ON u.id = s.user_id
     WHERE s.subject = p_subject
       AND u.status = 'active'
$$;

REVOKE ALL ON FUNCTION private.resolve_user_subject(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.resolve_user_subject(text) TO lottorito_app;
