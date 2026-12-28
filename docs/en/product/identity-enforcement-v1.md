# Global-Identity Enforcement v1 (fail-closed session path)

**Document ID:** LOT-PROD-USERS-002 | **Version:** 1.0.0 | **Status:** Implemented (PR pending) | **Migration:** none (uses the V39 identity plane)

## Purpose

Closes the global-identity loop (LDR-132's owner-gated enforcement follow-up): when a `resolveIdentity` resolver is wired into `buildServer`, EVERY authenticated request is resolved against the platform identity plane BEFORE the tenant context is built. Unknown, disabled or unlinked subjects — and resolver outages — are denied with one opaque 401.

## Research basis (December 2026 deep sweep)

- **AWS Builder Center — JWT revocation:** "an unknown lookup result must not silently become permission"; keep the identity check and the session check distinct; sensitive paths must consult current session state.
- **psenger (RFC 9700 / OWASP aligned):** "fail closed — a security control that disables itself under load is not a security control; when a security check cannot run, the answer is no"; one opaque error for every denial path (no probing oracle).
- **piszczek.pl — Token revocation is not an endpoint:** the enforcement point needs fresher authorization state than the token contains; money movement and destructive actions should fail closed when current trust cannot be established.
- **OWASP JWT cheat sheet:** stateless-only verification cannot express revocation; server-side state is required where the revocation delay demands it.

## Enforcement design

- **Single choke point:** the hook runs at the authenticated-scope `onRequest` — no route can skip it (proven by G17-05).
- **Fail-closed matrix:** resolver row → proceed; no row → 401; status ≠ active → 401; resolver throws (store outage) → 401 with the SAME opaque error (no outage-vs-deny oracle, proven by G17-04).
- **Identity on the request:** downstream handlers read `request.identity` (`userId`, `email`, `status`) — proven by G17-06.
- **Opt-in, not breaking:** apps without `resolveIdentity` keep the legacy behavior (documented gap state, proven by G17-05's bare-app contrast); production wiring is a one-line addition at the call-site.
- **The resolver is the V39 `private.resolve_user_subject`** — SECURITY DEFINER, subject→exactly-one-user, disabled users resolve to nothing (G15-03).

## Contract notes

- `tenantFromSession` remains synchronous and pure — enforcement is at the hook (the enforcement point), not in the claim parser.
- One added DB round-trip per authenticated request (the resolver read) — the deliberate price of instant global disable; cache policy is a follow-up owner decision.

## Tests (e2e, real PostgreSQL)

- **G17-01** active anchored subject passes, tenant context intact
- **G17-02** unknown subject → 401
- **G17-03** disabled user → 401
- **G17-04** resolver outage → 401, identical opaque error
- **G17-05** wired resolver covers every route; bare app preserves legacy behavior
- **G17-06** `request.identity` populated for downstream code

Regression: relay 5/5, scheduler 5/5, wiring 2/2, identity 5/5 — 18/18 green.
