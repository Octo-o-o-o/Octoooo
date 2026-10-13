import { createPublicKey, createHash, randomUUID, verify } from "node:crypto";
import { openSync, fstatSync, readFileSync, closeSync, constants } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";
import { request, Agent } from "node:https";
import { HostError, canonicalHost, closedObject, decimal, identifier, parseHostBytes } from "@anyvia/contracts/host";
import { olderHostVersion, verifyRootTransition, type HostRootTransition } from "./release.js";

export interface HostSecurityConfiguration { format: "anyvia.host.security-authority/1"; endpoint: string; host_id: string; ca: string; cert: string; key: string; proof_key: string }
export interface HostSecurityFloor { format: "anyvia.host.security-floor/1"; host_id: string; sequence: string; root_key: string; root_digest: string; root_sequence: string; policy_sequence: string; minimum_version: string; revoked_digests: string[] }
export type RootTransitionEnvelope = { transition: HostRootTransition; old_signature: string; new_signature: string };
export function privateSecurityFile(path: string, secret = true): Buffer {
  if (!isAbsolute(path)) throw new HostError("AUTH_REVOKED"); const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try { const stat = fstatSync(fd); if (!stat.isFile() || stat.nlink !== 1 || stat.size > 262144 || secret && process.platform !== "win32" && (stat.uid !== process.geteuid?.() || stat.mode & 0o077)) throw new HostError("AUTH_REVOKED"); return readFileSync(fd); } finally { closeSync(fd); }
}
export const publicKeyDigest = (pem: string) => "sha256:" + createHash("sha256").update(createPublicKey(pem).export({ format: "der", type: "spki" })).digest("hex");
export function securityFloor(raw: unknown): HostSecurityFloor {
  const f = closedObject(raw, ["format", "host_id", "sequence", "root_key", "root_digest", "root_sequence", "policy_sequence", "minimum_version", "revoked_digests"]);
  identifier(f.host_id); [f.sequence, f.root_sequence, f.policy_sequence].forEach(decimal);
  if (f.format !== "anyvia.host.security-floor/1" || typeof f.root_key !== "string" || f.root_key.length > 4096 || createPublicKey(f.root_key).asymmetricKeyType !== "ed25519" || f.root_digest !== publicKeyDigest(f.root_key) || typeof f.minimum_version !== "string" || !Array.isArray(f.revoked_digests) || f.revoked_digests.length > 100000 || f.revoked_digests.some(digest => typeof digest !== "string" || !/^sha256:[0-9a-f]{64}$/.test(digest)) || new Set(f.revoked_digests).size !== f.revoked_digests.length) throw new HostError("RESTORE_QUARANTINED");
  olderHostVersion(f.minimum_version, f.minimum_version); return f as unknown as HostSecurityFloor;
}
/** Authority-side monotonic rule, used inside its own durable transaction.
 * It never grants an execution effect or authorizes a task. */
export function advanceSecurityFloor(prior: HostSecurityFloor | null, proposed: HostSecurityFloor, transition?: RootTransitionEnvelope): HostSecurityFloor {
  securityFloor(proposed);
  if (prior) {
    securityFloor(prior);
    if (proposed.host_id !== prior.host_id || BigInt(proposed.root_sequence) < BigInt(prior.root_sequence) || BigInt(proposed.policy_sequence) < BigInt(prior.policy_sequence) || olderHostVersion(proposed.minimum_version, prior.minimum_version) || prior.revoked_digests.some(digest => !proposed.revoked_digests.includes(digest))) throw new HostError("RESTORE_QUARANTINED");
    if (proposed.root_digest !== prior.root_digest) {
      if (!transition) throw new HostError("AUTH_REVOKED"); const next = verifyRootTransition(transition, createPublicKey(prior.root_key), prior.root_sequence, prior.minimum_version);
      if (publicKeyDigest(String(next.export({ format: "pem", type: "spki" }))) !== proposed.root_digest || transition.transition.sequence !== proposed.root_sequence) throw new HostError("AUTH_REVOKED");
    } else if (proposed.root_sequence !== prior.root_sequence) throw new HostError("IDEMPOTENCY_CONFLICT");
    const same = canonicalHost({ ...prior, sequence: "0" }) === canonicalHost({ ...proposed, sequence: "0" }); if (same) return prior;
  } else if (proposed.root_sequence !== "0" || proposed.policy_sequence !== "0") throw new HostError("RESTORE_QUARANTINED");
  return { ...proposed, sequence: (BigInt(prior?.sequence ?? "0") + 1n).toString() };
}
export class RemoteHostSecurity {
  readonly config: HostSecurityConfiguration;
  constructor(configurationFile: string, installationRoot: string, runtimeHome: string) {
    for (const root of [installationRoot, runtimeHome]) { const p = relative(root, configurationFile); if (!p || p !== ".." && !p.startsWith(`..${sep}`) && !isAbsolute(p)) throw new HostError("RESTORE_QUARANTINED"); }
    this.config = JSON.parse(privateSecurityFile(configurationFile).toString()); const c = this.config, url = new URL(c.endpoint);
    if (c.format !== "anyvia.host.security-authority/1" || url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new HostError("AUTH_REVOKED"); identifier(c.host_id);
    for (const file of [c.ca, c.cert, c.key, c.proof_key]) { for (const root of [installationRoot, runtimeHome]) { const p = relative(root, file); if (!p || p !== ".." && !p.startsWith(`..${sep}`) && !isAbsolute(p)) throw new HostError("RESTORE_QUARANTINED"); } }
  }
  async read(): Promise<HostSecurityFloor | null> { return this.exchange("read"); }
  async advance(floor: HostSecurityFloor, transition?: RootTransitionEnvelope): Promise<HostSecurityFloor> {
    const prior = await this.read(), proposed = advanceSecurityFloor(prior, floor, transition);
    const value = await this.exchange("advance", { floor: proposed, expected_sequence: prior?.sequence ?? "0", ...(transition ? { transition } : {}) });
    if (!value || canonicalHost(value) !== canonicalHost(proposed)) throw new HostError("RESTORE_QUARANTINED"); return value;
  }
  private async exchange(operation: string, value?: unknown): Promise<HostSecurityFloor | null> {
    const nonce = randomUUID(), c = this.config, agent = new Agent({ ca: privateSecurityFile(c.ca, false), cert: privateSecurityFile(c.cert, false), key: privateSecurityFile(c.key), minVersion: "TLSv1.3", rejectUnauthorized: true });
    const proofKey = createPublicKey(privateSecurityFile(c.proof_key, false)); if (proofKey.asymmetricKeyType !== "ed25519") throw new HostError("AUTH_REVOKED");
    try { return await new Promise((resolve, reject) => {
      const bytes = Buffer.from(canonicalHost({ format: "anyvia.host.security-request/1", host_id: c.host_id, nonce, ...((value as object) ?? {}) }));
      const req = request(new URL(`./${operation}`, c.endpoint), { method: "POST", agent, timeout: 10000, headers: { "content-type": "application/json", "content-length": bytes.length } }, response => {
        const chunks: Buffer[] = []; let size = 0; response.on("data", (part: Buffer) => { if ((size += part.length) > 8388608) response.destroy(); else chunks.push(part); }); response.once("error", () => reject(new HostError("RESTORE_QUARANTINED")));
        response.once("end", () => { try {
          if (response.statusCode !== 200) throw new HostError("RESTORE_QUARANTINED"); const envelope = closedObject(parseHostBytes(Buffer.concat(chunks)), ["proof", "signature"]), proof = closedObject(envelope.proof, ["format", "host_id", "nonce", "issued_at", "expires_at", "floor"]);
          if (proof.format !== "anyvia.host.security-proof/1" || proof.host_id !== c.host_id || proof.nonce !== nonce || !Number.isSafeInteger(proof.issued_at) || !Number.isSafeInteger(proof.expires_at) || Number(proof.issued_at) > Date.now() || Number(proof.expires_at) <= Date.now() || Number(proof.expires_at) - Number(proof.issued_at) > 60000 || typeof envelope.signature !== "string" || !verify(null, Buffer.from(canonicalHost(proof)), proofKey, Buffer.from(envelope.signature, "base64url"))) throw new HostError("RESTORE_QUARANTINED");
          const floor = proof.floor === null ? null : securityFloor(proof.floor); if (floor && floor.host_id !== c.host_id) throw new HostError("RESTORE_QUARANTINED"); resolve(floor);
        } catch { reject(new HostError("RESTORE_QUARANTINED")); } });
      }); req.once("error", () => reject(new HostError("RESTORE_QUARANTINED"))); req.once("timeout", () => req.destroy()); req.end(bytes);
    }); } finally { agent.destroy(); }
  }
}
