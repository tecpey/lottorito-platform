/**
 * Credential Broker — per-tenant DB role issuance (LOT-OPS-006, P-01 gate).
 *
 * Research basis (2026, see V4 migration header): RLS keyed on
 * current_setting('app.tenant_id') trusts a session-written LABEL, not a
 * database-authenticated IDENTITY. This broker closes that gap for
 * tenant-facing access:
 *
 *  - `provisionTenantRole` issues a per-tenant DB role (`lot_<uuid32>_<product>`)
 *    via the V4 SECURITY DEFINER provisioning function and returns the role
 *    name. In production the credential (password) is minted by the secret
 *    manager out-of-band (owner-gated; recorded in the landing record).
 *  - `resolveTenantRole` is the runtime lookup used by the per-tenant pool.
 *
 * Identity rules enforced here and in V4:
 *  - tenant roles share PRIVILEGES (grants) but never IDENTITY (memberships):
 *    no tenant role is a member of another or of an executor role;
 *  - policies key on session_user through the V4 STABLE SECURITY DEFINER
 *    resolvers — SET ROLE cannot cross tenants, only a real login can;
 *  - unknown session_user resolves NULL -> default-deny (fail closed).
 */
import type { PoolClient } from "pg";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PRODUCT_RE = /^[a-z_]{1,26}$/;

export interface TenantCredential {
  tenantId: string;
  productId: string;
  /** Postgres role name — the credential subject; password is secret-manager scope. */
  roleName: string;
}

/** Build the deterministic role name (mirrors the V4 provisioning function). */
export function tenantRoleName(tenantId: string, productId: string): string {
  if (!UUID_RE.test(tenantId)) throw new Error("tenant id is not a valid UUID");
  if (!PRODUCT_RE.test(productId)) throw new Error("product id must match [a-z_]{1,26}");
  return `lot_${tenantId.replace(/-/g, "")}_${productId}`;
}

/**
 * Provision the per-tenant DB role + map binding via V4 SECURITY DEFINER.
 * Must run as a platform-management connection (lottorito_app or migration
 * owner) — never as a tenant role.
 */
export async function provisionTenantRole(
  client: PoolClient,
  tenantId: string,
  productId: string,
): Promise<TenantCredential> {
  const res = await client.query<{ provision_tenant_role: string }>(
    "SELECT private_creds.provision_tenant_role($1, $2)",
    [tenantId, productId],
  );
  const roleName = res.rows[0]?.provision_tenant_role;
  if (!roleName) throw new Error("provision_tenant_role returned no role name");
  return { tenantId, productId, roleName };
}

/**
 * Idempotent re-resolution of an existing binding (no role creation).
 * Fails closed: unknown binding throws instead of guessing.
 */
export async function resolveTenantRole(
  client: PoolClient,
  tenantId: string,
  productId: string,
): Promise<TenantCredential> {
  const roleName = tenantRoleName(tenantId, productId);
  // SECURITY DEFINER reader: callers never read tenant_role_map directly.
  const res = await client.query<{ bound: string | null; role_exists: boolean }>(
    `SELECT private_creds.tenant_role_binding($1, $2) AS bound,
            EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $3) AS role_exists`,
    [tenantId, productId, roleName],
  );
  const { bound, role_exists } = res.rows[0] ?? {};
  if (!bound || !role_exists || bound !== roleName) {
    throw new Error(`no credential binding for ${tenantId}/${productId}`);
  }
  return { tenantId, productId, roleName };
}
