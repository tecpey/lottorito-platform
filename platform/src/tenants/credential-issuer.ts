/**
 * Tenant credential issuance — runtime half of V25 (LOT-OPS-006).
 *
 * Complements credential-broker.ts (V4 provisioning): provisioning creates
 * the NOLOGIN role + map binding; issuance flips it to LOGIN with a fresh
 * secret and returns it ONCE to the caller. What this layer guarantees:
 *
 *  - passwords are 32 random bytes, base64url-encoded (43 chars — matches
 *    the DB backstop), generated with node:crypto randomBytes;
 *  - the plaintext is returned exactly once and never logged or stored;
 *  - the DB records a SHA-256 fingerprint in private_creds.credential_issuance
 *    (append-only, SECURITY DEFINER) for audit WITHOUT the plaintext;
 *  - issuance/revoke REQUIRE a management connection (lottorito_app or the
 *    migration owner) — never a tenant role: EXECUTE is granted to
 *    lottorito_app only, and a tenant role calling it fails closed;
 *  - revoke -> NOLOGIN stops NEW authentications immediately; existing
 *    pooled sessions must be dropped by the caller (closeTenantPools).
 */
import { randomBytes, createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { tenantRoleName, type TenantCredential } from "./credential-broker.js";

/** 32 random bytes, base64url — 43 chars, ~256 bits of entropy. */
export function generateCredentialSecret(): string {
  return randomBytes(32).toString("base64url");
}

export interface IssuedTenantCredential extends TenantCredential {
  /** base64url secret — returned ONCE; the caller hands it to its secret manager. */
  password: string;
  /** SHA-256 fingerprint of the secret as recorded in the audit table. */
  passwordFingerprint: string;
}

/**
 * Issue (or rotate) the LOGIN credential for a provisioned tenant role.
 * Runs on a management connection; fails closed if V4 provisioning has not
 * created the binding. Idempotent-safe: re-issuing rotates the password.
 */
export async function issueTenantCredential(
  managementClient: PoolClient,
  tenantId: string,
  productId: string,
): Promise<IssuedTenantCredential> {
  const password = generateCredentialSecret();
  const res = await managementClient.query<{ issue_tenant_credential: string }>(
    "SELECT private_creds.issue_tenant_credential($1, $2, $3)",
    [tenantId, productId, password],
  );
  const roleName = res.rows[0]?.issue_tenant_credential;
  if (!roleName) throw new Error("issue_tenant_credential returned no role name");
  const expected = tenantRoleName(tenantId, productId);
  if (roleName !== expected) {
    throw new Error(`issuance returned unexpected role ${roleName} (expected ${expected})`);
  }
  return {
    tenantId,
    productId,
    roleName,
    password,
    passwordFingerprint: createHash("sha256").update(password, "utf8").digest("hex"),
  };
}

/**
 * Revoke a tenant's LOGIN credential (NOLOGIN). New connections using the
 * old secret stop authenticating; the caller MUST drop any pooled sessions
 * opened with the revoked secret (see closeTenantPools).
 */
export async function revokeTenantCredential(
  managementClient: PoolClient,
  tenantId: string,
  productId: string,
): Promise<string> {
  const res = await managementClient.query<{ revoke_tenant_credential: string }>(
    "SELECT private_creds.revoke_tenant_credential($1, $2)",
    [tenantId, productId],
  );
  const roleName = res.rows[0]?.revoke_tenant_credential;
  if (!roleName) throw new Error("revoke_tenant_credential returned no role name");
  return roleName;
}

/**
 * Registry of live tenant pools per role — revoke-time safety: after a
 * revoke the caller drops every pool bound to that role so no connection
 * authenticated with the old secret survives.
 */
const liveRoles = new Set<string>();

export function registerTenantPoolRole(roleName: string): void {
  liveRoles.add(roleName);
}

export function closeTenantPoolsFor(roleName: string): boolean {
  return liveRoles.delete(roleName);
}
