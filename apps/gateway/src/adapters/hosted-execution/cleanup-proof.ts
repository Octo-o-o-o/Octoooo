import { request, Agent } from "node:https";
import { randomUUID, createPublicKey, verify, createHash } from "node:crypto";
import { HostError, canonicalHost, parseHostBytes } from "@anyvia/contracts/host";
import { recoveryFile } from "../host-transport/remote-recovery.js";
export interface CleanupProofConfiguration { service: string; endpoint: string; ca: string; cert: string; key: string; proof_key: string }
/** Read-only IAM/incarnation probe. It does not stop/delete a resource. A target
 * can assume responsibility only after its actual service proves this scope. */
export async function verifyCleanupCapability(config: CleanupProofConfiguration, tenant: string, allocation: string, incarnation: string, handoff?: { id: string; source_authority: string; target_authority: string }): Promise<string> {
  const url = new URL(config.endpoint); if (url.protocol !== "https:" || url.username || url.password || url.hash || url.search) throw new HostError("AUTH_REVOKED");
  const key = createPublicKey(recoveryFile(config.proof_key, false)), nonce = randomUUID(); if (key.asymmetricKeyType !== "ed25519") throw new HostError("AUTH_REVOKED");
  const agent = new Agent({ ca: recoveryFile(config.ca, false), cert: recoveryFile(config.cert, false), key: recoveryFile(config.key, true), minVersion: "TLSv1.3", rejectUnauthorized: true });
  try { return await new Promise<string>((resolve, reject) => {
    const bytes = Buffer.from(canonicalHost({ format: "anyvia.cleanup.probe/1", nonce, tenant, allocation, incarnation, service: config.service, operations: ["vm_hard_stop", "vm_delete"], read_only: true, ...(handoff ? { handoff } : {}) }));
    const req = request(new URL("./verify-cleanup", url), { method: "POST", agent, timeout: 10000, headers: { "content-type": "application/json", "content-length": bytes.length } }, response => {
      const parts: Buffer[] = []; let size = 0; response.on("data", (chunk: Buffer) => { if ((size += chunk.length) > 65536) response.destroy(); else parts.push(chunk); });
      response.once("error", () => reject(new HostError("CAPABILITY_UNVERIFIED"))); response.once("end", () => { try {
        if (response.statusCode !== 200) throw new HostError("CAPABILITY_UNVERIFIED"); const value = parseHostBytes(Buffer.concat(parts)) as { proof: { format: string; nonce: string; tenant: string; allocation: string; incarnation: string; service: string; operations: string[]; capability_digest: string; issued_at: number; expires_at: number }; signature: string };
        const proof = value.proof; if (!verify(null, Buffer.from(canonicalHost(proof)), key, Buffer.from(value.signature, "base64url")) || proof.format !== "anyvia.cleanup.capability/1" || proof.nonce !== nonce || proof.tenant !== tenant || proof.allocation !== allocation || proof.incarnation !== incarnation || proof.service !== config.service || proof.operations.join(",") !== "vm_hard_stop,vm_delete" || !Number.isSafeInteger(proof.issued_at) || !Number.isSafeInteger(proof.expires_at) || proof.issued_at > Date.now() || proof.expires_at <= Date.now() || proof.expires_at - proof.issued_at > 60000 || !/^sha256:[0-9a-f]{64}$/.test(proof.capability_digest)) throw new HostError("CAPABILITY_UNVERIFIED");
        if (handoff) { const assignment = (proof as unknown as { exclusive_assignment?: { handoff_id: string; source_authority: string; target_authority: string; generation: string; prior_credential_revoked: boolean; target_has_permission: boolean } }).exclusive_assignment; if (!assignment || assignment.handoff_id !== handoff.id || assignment.source_authority !== handoff.source_authority || assignment.target_authority !== handoff.target_authority || !/^[1-9][0-9]*$/.test(assignment.generation) || assignment.prior_credential_revoked !== true || assignment.target_has_permission !== true) throw new HostError("CAPABILITY_UNVERIFIED"); }
        // The authority-signed handoff binds this provider's permission digest.
        resolve(proof.capability_digest);
      } catch { reject(new HostError("CAPABILITY_UNVERIFIED")); } });
    }); req.once("timeout", () => req.destroy()); req.once("error", () => reject(new HostError("CAPABILITY_UNVERIFIED"))); req.end(bytes);
  }); } finally { agent.destroy(); }
}
export const cleanupStatementDigest = (statement: unknown) => "sha256:" + createHash("sha256").update(canonicalHost(statement)).digest("hex");
