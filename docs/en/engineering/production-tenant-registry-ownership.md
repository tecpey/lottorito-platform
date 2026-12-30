# Production Tenant Registry Ownership

**Document ID:** LOT-OPS-016 | **Version:** 0.1.0 | **Status:** Implemented candidate; validation pending | **Reviewed:** 2026-12-30

## Purpose

The HTTP tenant database adapter, payout rail scheduler and outbox relay must use one process-level `TenantPoolRegistry` instance in the production composition root.

## Why singleton ownership matters

A registry lazily resolves a tenant/product database role, issues its login credential and constructs a pool that retains that credential. Credential issuance is a rotation operation. Two independent registries for the same tenant/product can therefore issue different passwords for the same PostgreSQL role; the later issuance may invalidate connections opened or retained by the earlier pool.

The invariant is not merely pool reuse for performance. It is credential ownership and lifecycle consistency.

## Required composition

- `buildProductionServer` constructs one `TenantPoolRegistry`.
- The same object is injected into the HTTP tenant database plugin.
- Rail and Outbox scheduler adapters use that same object.
- Shutdown drains the shared registry exactly once.
- Standalone uses of the tenant database plugin may still construct a private registry when no shared instance is supplied.

## Validation

The production wiring PostgreSQL integration test asserts object identity between the registry returned by `buildProductionServer` and the registry attached by the HTTP tenant plugin. This is a structural regression guard. A full real-PostgreSQL test must additionally exercise issuance/reuse across HTTP and scheduler paths and verify exactly-once issuance under concurrent first use.

## Security and operational boundaries

- Never rotate production tenant credentials as part of this test.
- Use synthetic tenants and credentials on disposable PostgreSQL 16/18 instances.
- Preserve session_user and tenant/product binding checks.
- Revoke must stop new authentication and drain every connection in the shared pool.
- Explicit reissue is an operator-controlled lifecycle action, not an automatic recovery from a missing pool.
- This document does not establish production deployment, credential-management readiness or a security certification.

## Related work

- Issue #227 — duplicate registry / credential rotation risk.
- PR #181 — original TenantPoolRegistry primitive.
- LOT-OPS-009 / LDR-136 — production composition.

## CI gate

`.github/workflows/production-wiring-postgres.yml` builds the platform and runs `production.wiring.e2e.pg.test.ts` against PostgreSQL 16.16 and 18.7. The workflow records runtime provenance and uploads the TAP output. A passing run validates the structural shared-registry assertion and existing production-wiring scenarios; it does not prove a live production credential boundary or external secret-manager behavior.
