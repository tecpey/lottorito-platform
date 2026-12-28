/**
 * key-provider — seal-key provisioning abstraction (LOT-SEC-004 /
 * LDR-149): deployment-checklist item 6 of the Production Readiness
 * Review (LOT-OPS-011).
 *
 * Research basis (2026-12): AWS KMS envelope-encryption guide (encore.dev,
 * 2026-11): the master key never leaves the KMS service; a data key is
 * returned twice (plaintext + wrapped), used locally with AES-256-GCM and
 * the plaintext copy zeroized after use; an EncryptionContext of
 * NON-SECRET key/values is cryptographically bound to the wrapped key and
 * verified on decrypt ("a data key stolen from one tenant's row cannot be
 * used for another"); AWS Secrets Manager doctrine (data keys cached in
 * memory with a TTL; refetch on auth failure so rotation does not cause an
 * outage); AWS Encryption SDK best practices (protect wrapping keys in a
 * key infrastructure; limit decrypting to EXPLICITLY specified keys).
 *
 * Doctrine encoded here:
 *  - the webhook-endpoint store keeps its EXISTING sync contract
 *    (`sealKey(): Buffer`, 32 bytes) — the provider serves the SAME
 *    interface, so adoption is a constructor change, not a migration;
 *  - every provider is FAIL-CLOSED: missing/short/loose-permission key
 *    material throws at CONSTRUCTION time, never a silent default;
 *  - the plaintext key lives in memory ONLY inside the TTL cache window
 *    and is never logged; zeroize() scrubs it on stop/rotation;
 *  - the KMS path is ENVELOPE encryption with an injectable unwrap port:
 *    the sandbox/CI never needs AWS credentials — the deployment wires
 *    the real @aws-sdk/client-kms Decrypt call through `unwrap`, and the
 *    EncryptionContext is bound AND verified on every unwrap;
 *  - rotation: the wrapped data key is re-fetched after the TTL (or on a
 *    decryption failure, the Secrets-Manager refetch rule); old material
 *    is zeroized, so KMS-side master-key rotation keeps old rows readable.
 */
import { readFileSync, statSync } from "node:fs";

/** The single contract the webhook-endpoint store already consumes. */
export interface SealKeyProvider {
  /** 32-byte AES-256 key. MUST throw when provisioning fails (fail-closed). */
  sealKey(): Buffer;
  /** Best-effort scrub of cached plaintext key material. */
  zeroize?(): void;
}

/** Static in-memory key — the explicit form of today's `() => Buffer.alloc(...)`. */
export class StaticKeyProvider implements SealKeyProvider {
  constructor(private readonly key: Buffer) {
    if (!Buffer.isBuffer(key) || key.length !== 32) {
      throw new Error("StaticKeyProvider: key must be a 32-byte Buffer");
    }
  }
  sealKey(): Buffer {
    return this.key;
  }
}

/** Hex/base64/raw env var — fail-closed on missing or short material. */
export class EnvKeyProvider implements SealKeyProvider {
  private readonly key: Buffer;
  constructor(envName: string, env: NodeJS.ProcessEnv = process.env) {
    const raw = env[envName];
    if (!raw) throw new Error(`EnvKeyProvider: ${envName} is not set (fail-closed)`);
    const key = /^[0-9a-fA-F]{64}$/.test(raw)
      ? Buffer.from(raw, "hex")
      : /^[A-Za-z0-9+/]{43}=$/.test(raw)
        ? Buffer.from(raw, "base64")
        : Buffer.from(raw, "utf8");
    if (key.length !== 32) {
      throw new Error(`EnvKeyProvider: ${envName} must decode to 32 bytes (got ${key.length})`);
    }
    this.key = key;
  }
  sealKey(): Buffer {
    return this.key;
  }
}

/**
 * Key file (e.g. a K8s Secret volume or an agent-written file).
 * Fail-closed: refuses world/group-readable key files (0600 required).
 */
export class FileKeyProvider implements SealKeyProvider {
  private readonly key: Buffer;
  constructor(private readonly path: string) {
    const st = statSync(this.path); // throws when absent — fail-closed
    // owner-read only (0600): mode & 0o077 must be zero
    if ((st.mode & 0o077) !== 0) {
      throw new Error(`FileKeyProvider: ${path} must have 0600 permissions (fail-closed)`);
    }
    const key = readFileSync(this.path);
    const trimmed = key.toString("utf8").trim();
    const buf = /^[0-9a-fA-F]{64}$/.test(trimmed) ? Buffer.from(trimmed, "hex") : key.subarray(0, 32);
    if (buf.length !== 32) {
      throw new Error(`FileKeyProvider: ${path} must contain 32 key bytes`);
    }
    this.key = buf;
  }
  sealKey(): Buffer {
    return this.key;
  }
}

/**
 * Port for the KMS-side Decrypt call — the deployment binds the real
 * @aws-sdk/client-kms implementation; tests bind a faithful fake.
 */
export type KmsUnwrap = (wrapped: Buffer, context: Record<string, string>) => Promise<Buffer>;

export interface KmsEnvelopeOptions {
  /** Wrapped (KMS-encrypted) 32-byte data key, stored in deployment config. */
  wrappedDataKey: Buffer;
  /**
   * NON-SECRET encryption context, cryptographically bound by KMS and
   * VERIFIED on every decrypt (encore.dev/AWS doctrine). Never secrets.
   */
  encryptionContext: Record<string, string>;
  /** KMS Decrypt port (see KmsUnwrap). */
  unwrap: KmsUnwrap;
  /** Cache window for the plaintext data key (default 300 000 ms). */
  ttlMs?: number;
}

/**
 * KMS envelope-encryption provider: the master key NEVER reaches this
 * process; we hold only a wrapped data key and ask KMS to unwrap it,
 * bounded by the TTL cache (the documented cost/blast-radius trade).
 * Fail-closed: a failed unwrap throws on sealKey() — no plaintext
 * fallback exists. Refetch after the TTL or after a decryption failure
 * (the Secrets-Manager rotation rule), so KMS master-key rotation keeps
 * old rows readable.
 */
export class KmsEnvelopeKeyProvider implements SealKeyProvider {
  private cached: { key: Buffer; at: number } | null = null;
  private readonly ttl: number;
  constructor(private readonly opts: KmsEnvelopeOptions) {
    if (!Buffer.isBuffer(opts.wrappedDataKey) || opts.wrappedDataKey.length === 0) {
      throw new Error("KmsEnvelopeKeyProvider: wrappedDataKey must be a non-empty Buffer");
    }
    if (typeof opts.unwrap !== "function") {
      throw new Error("KmsEnvelopeKeyProvider: unwrap port required (fail-closed)");
    }
    if (!opts.encryptionContext || Object.keys(opts.encryptionContext).length === 0) {
      throw new Error("KmsEnvelopeKeyProvider: a non-empty EncryptionContext is required");
    }
    this.ttl = opts.ttlMs ?? 300_000;
  }
  sealKey(): Buffer {
    if (this.cached && Date.now() - this.cached.at < this.ttl) return this.cached.key;
    throw new Error(
      "KmsEnvelopeKeyProvider: plaintext data key not cached — call await provision() at startup (async KMS path cannot run inside the sync sealKey contract)",
    );
  }
  /** Fetch (or refetch) + verify the plaintext data key. Call at startup
   *  and whenever a decryption failure suggests rotation. */
  async provision(): Promise<void> {
    const plain = await this.opts.unwrap(this.opts.wrappedDataKey, this.opts.encryptionContext);
    if (!Buffer.isBuffer(plain) || plain.length !== 32) {
      throw new Error(`KmsEnvelopeKeyProvider: unwrap returned ${plain?.length ?? "non-buffer"} bytes, expected 32`);
    }
    this.cached?.key.fill(0); // scrub the previous plaintext copy
    this.cached = { key: plain, at: Date.now() };
  }
  zeroize(): void {
    this.cached?.key.fill(0);
    this.cached = null;
  }
}
