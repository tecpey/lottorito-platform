/**
 * Canonical JSON + domain-separated versioned fingerprint (LOT-P1, F-A/F-B fix).
 *
 * Research basis: canonicalization (RFC 8785 JCS semantics — recursive key
 * sort, no whitespace) makes JSON key order immaterial; domain separation +
 * version prefix make fingerprints self-describing and migration-safe
 * (hash-domain-separation canon, 2026).
 */
const DOMAIN = "lottorito.payout.dest.v2";

/** Recursively sort object keys and serialize without whitespace (JCS-like). */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonicalJson).join(",") + "]";
  const keys = Object.keys(v as Record<string, unknown>).sort();
  return "{" + keys.map(k =>
    JSON.stringify(k) + ":" + canonicalJson((v as Record<string, unknown>)[k])).join(",") + "}";
}

/** Build the full, domain-separated identity string for a destination. */
export function destinationIdentity(
  tenantId: string, productId: string, holderRef: string,
  kind: string, network: string, currencyCode: string,
  details: Record<string, unknown>,
): string {
  // every effective attribute participates — two destinations differing in
  // ANY of these are different destinations (audit finding F-A/F2)
  return [DOMAIN, tenantId, productId, holderRef, kind, network, currencyCode,
    canonicalJson(details)].join("|");
}
