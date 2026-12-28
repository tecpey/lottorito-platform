# Identity Resolver Cache & Management Pool v1

**Document ID:** LOT-PROD-USERS-003 | **Version:** 1.0.0 | **Status:** Implemented | **Migration:** none (uses the V39 surface)

## Purpose

`buildProductionServer` resolved identity over a FRESH management `Client` per request — connection churn and head-of-line blocking under load. This slice introduces `platform/src/outbox/identity-resolver-cache.ts`: a **dedicated bounded management pool** + a **TTL cache implementing the owner's revocation budget** (LDR-138).

## Deep-research doctrine

Per the OWASP Authorization Policy and Data Distribution Cheat Sheet and the revocation-as-latency-requirement literature (Dec 2026 sweep): **"A revocation deadline is a security contract; a cache TTL is an implementation setting."** The design follows it literally:

- The TTL is documented as the OWNER'S revocation budget (default 5 s, clamp 1..300 s) — not "whatever the cache does".
- **Positive rows only.** Denials (unknown/disabled subject) are NEVER cached — every miss re-queries the authority, so the LDR-134 fail-closed posture is untouched by caching.
- No refresh-ahead, no outage grace: the cache never manufactures freshness the authority has not granted; an authority outage propagates and the upstream turns it into the opaque 401.
- Single-flight: concurrent identical lookups share ONE authority round-trip; a pending miss never serves an older entry.

## Mechanics

- `createManagementPool(url, {maxConnections=4 (1..32)})` — dedicated quota, `application_name=lottorito_identity_pool`, 5 s connect timeout.
- `IdentityResolverCache.resolve(subject)` — warm hit within TTL returns the cached row; stale entries are dropped (countered as staleDrops); misses run `private.resolve_user_subject` over the pool and cache ONLY `status='active'` rows with their `observedAt`.
- `invalidateAll()` — emergency revocation kill switch (drops every entry; next lookup re-queries).
- `invalidate(subject)` — targeted invalidation hook for future revocation events.
- `cache.stats` — hits/misses/staleDrops observability.

## Production wiring (buildProductionServer)

- `identityCacheTtlMs` / `identityMaxConnections` options (fail-closed defaults).
- `result.identityResolver` exposes the handle (kill switch + metrics) to operators.
- `shutdown()` ends the identity pool before draining tenant pools.
- v1's per-request `Client` is fully replaced — G19 wiring regression stays 2/2.

## Tests (G21-01..04, 4/4, real PostgreSQL with a V39-shaped authority)

- **G21-01** cache + single-flight: 10 concurrent identical lookups = ONE authority round-trip; warm hit re-queries nothing; stats model exact (1 miss / 1 hit / 0 staleDrops).
- **G21-02** revocation budget: row dies at TTL; disable-at-authority + `invalidateAll()` → immediate deny; two consecutive unknown-subject lookups = TWO authority round-trips (denials never cached).
- **G21-03** authority outage propagates (resolve throws → upstream 401); nothing cached.
- **G21-04** option validation (TTL/pool bounds) + end-to-end pooled `createIdentityResolver` resolve through the real authority.
