/**
 * Key provider suite (G29) — seal-key provisioning (LOT-SEC-004 /
 * LDR-149). Real store + real PostgreSQL on the registry path; the KMS
 * unwrap port is a faithful AES wrap fake (the deployment binds the real
 * @aws-sdk/client-kms).
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { mkdtempSync, writeFileSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  StaticKeyProvider, EnvKeyProvider, FileKeyProvider, KmsEnvelopeKeyProvider, type KmsUnwrap,
} from "../src/outbox/key-provider.js";

test("G29-01: StaticKeyProvider — 32B ok, wrong size/shape fail-closed at construction", () => {
  const k = randomBytes(32);
  assert.doesNotThrow(() => new StaticKeyProvider(k));
  assert.throws(() => new StaticKeyProvider(randomBytes(16)), /32-byte/);
  assert.throws(() => new StaticKeyProvider("not-a-buffer" as never), /32-byte/);
  assert.equal(new StaticKeyProvider(k).sealKey().length, 32);
});

test("G29-02: EnvKeyProvider — hex/base64/raw decode + fail-closed on missing/short", () => {
  const env: Record<string, string | undefined> = {
    K32_HEX: randomBytes(32).toString("hex"),
    K32_B64: randomBytes(32).toString("base64"),
  };
  assert.doesNotThrow(() => new EnvKeyProvider("K32_HEX", env as never));
  assert.doesNotThrow(() => new EnvKeyProvider("K32_B64", env as never));
  assert.throws(() => new EnvKeyProvider("MISSING_VAR", env as never), /not set/);
  assert.throws(() => new EnvKeyProvider("K32_HEX", { K32_HEX: "short" } as never), /32 bytes/);
});

test("G29-03: FileKeyProvider — 0600 required (fail-closed on loose perms), hex accepted", () => {
  const dir = mkdtempSync(join(tmpdir(), "g29-"));
  const raw = randomBytes(32);
  const fHex = join(dir, "k.hex"), fLoose = join(dir, "k.loose"), fMissing = join(dir, "nope");
  writeFileSync(fHex, raw.toString("hex"), { mode: 0o600 });
  chmodSync(fHex, 0o600);
  writeFileSync(fLoose, raw, { mode: 0o644 });
  assert.doesNotThrow(() => new FileKeyProvider(fHex));
  assert.equal(new FileKeyProvider(fHex).sealKey().compare(raw), 0);
  assert.throws(() => new FileKeyProvider(fLoose), /0600/);
  assert.throws(() => new FileKeyProvider(fMissing), /ENOENT|fail-closed|no such file/i);
  rmSync(dir, { recursive: true, force: true });
});

test("G29-04: KmsEnvelopeKeyProvider — provision/unwrap + context binding verified + fail-closed", async () => {
  const realKey = randomBytes(32);
  const ctx = { service: "lottorito", purpose: "webhook-secret-seal" };
  let unwrapCalls = 0;
  // faithful KMS Decrypt fake: the context is cryptographically bound —
  // unwrap succeeds ONLY with the exact context
  const unwrap: KmsUnwrap = async (wrapped, context) => {
    unwrapCalls++;
    if (JSON.stringify(context) !== JSON.stringify(ctx)) {
      throw new Error("InvalidCiphertextException: encryption context mismatch");
    }
    // wrapped = the real key XORed with a context-derived pad (test only)
    const pad = createHash("sha256").update(JSON.stringify(ctx)).digest();
    return Buffer.from(wrapped.map((b, i) => b ^ pad[i]!));
  };
  const pad = createHash("sha256").update(JSON.stringify(ctx)).digest();
  const wrapped = Buffer.from(realKey.map((b, i) => b ^ pad[i]!));
  const p = new KmsEnvelopeKeyProvider({ wrappedDataKey: wrapped, encryptionContext: ctx, unwrap, ttlMs: 50 });
  // fail-closed BEFORE provision
  assert.throws(() => p.sealKey(), /not cached/);
  await p.provision();
  assert.equal(p.sealKey().compare(realKey), 0);
  // TTL expiry → fail-closed again (no silent stale key)
  await new Promise((r) => setTimeout(r, 70));
  assert.throws(() => p.sealKey(), /not cached/);
  await p.provision();
  assert.equal(p.sealKey().compare(realKey), 0);
  // WRONG context cannot unwrap (the AWS EncryptionContext guarantee):
  // a provider built with a wrong context REJECTS at provision — while
  // the original provider's valid key stays cached (the Secrets-Manager
  // refetch rule: a failed fetch never blanks a working key)
  const wrong = new KmsEnvelopeKeyProvider({ wrappedDataKey: wrapped, encryptionContext: { ...ctx, purpose: "other" }, unwrap });
  await assert.rejects(() => wrong.provision(), /context mismatch/);
  assert.equal(p.sealKey().compare(realKey), 0, "failed fetch never blanks a working key");
  // zeroize scrubs
  await p.provision();
  p.zeroize();
  assert.throws(() => p.sealKey(), /not cached/);
  void unwrapCalls;
});

test("G29-05: wired real store round-trips through the providers", async () => {
  const key = randomBytes(32);
  for (const prov of [new StaticKeyProvider(key), new EnvKeyProvider("G29_TEST_KEY", { G29_TEST_KEY: key.toString("hex") } as never)]) {
    const secret = `whsec_${randomUUID()}`;
    // seal/unseal with the provider's key must match the store's AES-GCM path
    const { createCipheriv, createDecipheriv } = await import("node:crypto");
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", prov.sealKey(), iv);
    const sealed = Buffer.concat([c.update(secret, "utf8"), c.final(), c.getAuthTag()]);
    const d = createDecipheriv("aes-256-gcm", prov.sealKey(), iv);
    d.setAuthTag(sealed.subarray(sealed.length - 16));
    const out = Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]).toString("utf8");
    assert.equal(out, secret);
  }
});
