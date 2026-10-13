import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { canonicalHost, HostError } from "@anyvia/contracts/host";
import type { PayloadEncryption, PayloadScope } from "../modules/execution/ports/security.js";

export interface ScopedKey { id: string; key: Buffer; tenant: string; owner: string; vault: string; authorizationGeneration: string }
export interface ScopedKeys { acquire(scope: PayloadScope, keyId?: string): ScopedKey }
interface Envelope { format: "anyvia-scoped-vault/2"; key_id: string; nonce: string; tag: string; ciphertext: string }
/** The caller supplies request-scoped keys prepared before the business transaction. */
export class ScopedPayloadEncryption implements PayloadEncryption {
  constructor(private readonly keys: ScopedKeys) {}
  private key(scope: PayloadScope, keyId?: string): ScopedKey { const key = this.keys.acquire(scope, keyId); if (key.key.length !== 32 || key.tenant !== scope.tenant || key.owner !== scope.owner || key.vault !== scope.vault) throw new HostError("AUTH_REVOKED"); return key; }
  private aad(scope: PayloadScope, keyId: string): Buffer { return Buffer.from(canonicalHost({ format: "anyvia-scoped-vault/2", tenant: scope.tenant, owner: scope.owner, vault: scope.vault, object: scope.object, revision: scope.revision, key_id: keyId })); }
  seal(scope: PayloadScope, value: unknown): string {
    const key = this.key(scope); const nonce = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", key.key, nonce); cipher.setAAD(this.aad(scope, key.id));
    const bytes = Buffer.from(canonicalHost(value));
    try { const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]); return canonicalHost({ format: "anyvia-scoped-vault/2", key_id: key.id, nonce: nonce.toString("base64"), tag: cipher.getAuthTag().toString("base64"), ciphertext: ciphertext.toString("base64") }); } finally { bytes.fill(0); }
  }
  open(scope: PayloadScope, serialized: string): unknown {
    let bytes: Buffer | undefined;
    try {
      const envelope = JSON.parse(serialized) as Envelope;
      const key = this.key(scope, envelope.key_id);
      if (Object.keys(envelope).length !== 5 || envelope.format !== "anyvia-scoped-vault/2" || envelope.key_id !== key.id || Buffer.from(envelope.nonce, "base64").length !== 12 || Buffer.from(envelope.tag, "base64").length !== 16) throw new HostError("AUTH_REVOKED");
      const cipher = createDecipheriv("aes-256-gcm", key.key, Buffer.from(envelope.nonce, "base64")); cipher.setAAD(this.aad(scope, key.id)); cipher.setAuthTag(Buffer.from(envelope.tag, "base64")); bytes = Buffer.concat([cipher.update(Buffer.from(envelope.ciphertext, "base64")), cipher.final()]); return JSON.parse(bytes.toString("utf8")) as unknown;
    } catch { throw new HostError("AUTH_REVOKED"); } finally { bytes?.fill(0); }
  }
}
/** Keys, lock state, and generation use the full tenant/vault/owner identity. No Owner singleton. */
export class ScopedKeyring implements ScopedKeys {
  private readonly keys = new Map<string, ScopedKey>();
  private readonly versions = new Map<string, Map<string, ScopedKey>>();
  private index(scope: Pick<PayloadScope, "tenant" | "owner" | "vault">): string { return canonicalHost([scope.tenant, scope.vault, scope.owner]); }
  unlock(value: ScopedKey): void { const id = this.index(value); let versions = this.versions.get(id); if (!versions) { versions = new Map(); this.versions.set(id, versions); } const existing = versions.get(value.id); if (existing && !existing.key.equals(value.key)) throw new HostError("IDEMPOTENCY_CONFLICT"); const key = existing ?? { ...value, key: Buffer.from(value.key) }; versions.set(value.id, key); this.keys.set(id, key); }
  lock(scope: Pick<PayloadScope, "tenant" | "owner" | "vault">): void { const id = this.index(scope); for (const value of this.versions.get(id)?.values() ?? []) value.key.fill(0); this.versions.delete(id); this.keys.delete(id); }
  acquire(scope: PayloadScope, keyId?: string): ScopedKey { const id = this.index(scope); if (!this.keys.has(id)) throw new HostError("AUTH_REVOKED"); const key = keyId ? this.versions.get(id)?.get(keyId) : this.keys.get(id); if (!key) throw new HostError("AUTH_REVOKED"); return key; }
  retire(scope: Pick<PayloadScope, "tenant" | "owner" | "vault">, keyId: string, allObjectsRewrapped: boolean): void { const id = this.index(scope); if (!allObjectsRewrapped || this.keys.get(id)?.id === keyId) throw new HostError("AUTH_REVOKED"); this.versions.get(id)?.get(keyId)?.key.fill(0); this.versions.get(id)?.delete(keyId); }
  close(): void { for (const versions of this.versions.values()) for (const value of versions.values()) value.key.fill(0); this.versions.clear(); this.keys.clear(); }
}
