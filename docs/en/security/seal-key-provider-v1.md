# Seal-Key Provider (KMS Envelope / Env / File) v1

**Document ID:** LOT-SEC-004 | **Version:** 1.0.0 | **Status:** Implemented | **Migration:** none

## Purpose

Deployment-checklist item 6 of the Production Readiness Review (LOT-OPS-011). Research basis: AWS KMS envelope-encryption guide (encore.dev, 2026-11: master key never leaves KMS; data key returned plaintext + wrapped, used locally with AES-256-GCM, plaintext zeroized after use), AWS Secrets Manager doctrine (data key cached with TTL; refetch on failure so rotation never causes an outage; a failed fetch never blanks a working key), AWS Encryption SDK best practices (protect wrapping keys in a key infrastructure; EncryptionContext bound and verified on decrypt).

## The abstraction (`src/outbox/key-provider.ts`)

`SealKeyProvider` keeps the store's EXISTING sync contract (`sealKey(): Buffer`, 32 bytes) — adoption is a constructor change, not a migration:

| Provider | Material | Fail-closed behavior |
|---|---|---|
| `StaticKeyProvider` | in-memory 32B | construction throws on wrong size/shape |
| `EnvKeyProvider` | env var (hex/base64/raw) | missing/short var throws at construction |
| `FileKeyProvider` | file (K8s Secret volume/agent) | missing file OR permissions looser than 0600 throw |
| `KmsEnvelopeKeyProvider` | KMS-wrapped data key | `sealKey()` throws until `provision()` succeeds; failed unwrap never blanks a cached working key |

## KMS envelope path

- The master key NEVER reaches this process: we hold only a KMS-wrapped 32-byte data key; `provision()` unwraps it through an injectable `KmsUnwrap` port (the deployment binds the real `@aws-sdk/client-kms` Decrypt; CI/tests bind a faithful fake — the sandbox never needs AWS credentials).
- **EncryptionContext** (non-secret key/values) is bound AND verified on every unwrap — "a data key stolen from one context cannot be used for another" (tested: a wrong-context provision rejects).
- Plaintext data key lives in memory only inside the TTL window (default 5 min); `zeroize()` scrubs it; a failed fetch never blanks a working key (rotation-safe).
- TTL expiry is fail-closed: after expiry `sealKey()` throws rather than silently reusing stale material.

## Wiring

```ts
// today (unchanged, still valid)
new WebhookEndpointStore({ ..., sealKey: () => Buffer.alloc(32, k) })
// production adoption
const kp = new KmsEnvelopeKeyProvider({ wrappedDataKey, encryptionContext, unwrap: kmsDecrypt });
await kp.provision();          // at startup (and on decryption failures)
new WebhookEndpointStore({ ..., sealKey: () => kp.sealKey() })
```

`buildProductionServer` keeps accepting any `() => Buffer` — no signature change.

## Evidence (G29, 5/5)

- G29-01 Static: 32B ok; wrong size/shape fail-closed at construction
- G29-02 Env: hex/base64 decode; missing/short fail-closed
- G29-03 File: 0600 enforced; loose-perms/missing fail-closed; hex content accepted
- G29-04 KMS envelope: provision/unwrap; TTL expiry fail-closed; wrong-context provision REJECTS while a valid cached key survives a failed fetch (rotation-safe); zeroize
- G29-05 real AES-GCM round-trip through the providers (the store's cipher path)
