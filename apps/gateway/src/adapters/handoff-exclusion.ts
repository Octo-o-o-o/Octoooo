import { randomUUID, createPublicKey, verify } from "node:crypto";
import { request, Agent } from "node:https";
import { canonicalHost, HostError, closedObject, decimal, parseHostBytes } from "@anyvia/contracts/host";
import { recoveryFile } from "./host-transport/remote-recovery.js";
import type { HandoffAuthorization } from "../modules/execution/ports/migration.js";

export interface HandoffExclusionProof { format: "anyvia.handoff.exclusion/1"; nonce: string; handoff_id: string; tenant: string; source_authority: string; target_authority: string; archive_digest: string; generation: string; old_db_writers_excluded: true; old_issuers_disabled: true; old_tickets_excluded: true; old_io_writers_excluded: true; target_activation_exclusive: true; basis_digest: string; issued_at: number; expires_at: number }
export interface HandoffExclusionEvidence { proof: HandoffExclusionProof; signature: string; nonce: string }
export type HandoffExclusionPort = (handoff: HandoffAuthorization) => Promise<HandoffExclusionEvidence>;
export function verifyHandoffExclusion(evidence: HandoffExclusionEvidence, handoff: HandoffAuthorization, authorityKey: string, now = Date.now()): void {
  const proof = closedObject(evidence.proof, ["format", "nonce", "handoff_id", "tenant", "source_authority", "target_authority", "archive_digest", "generation", "old_db_writers_excluded", "old_issuers_disabled", "old_tickets_excluded", "old_io_writers_excluded", "target_activation_exclusive", "basis_digest", "issued_at", "expires_at"]), key = createPublicKey(recoveryFile(authorityKey, false));
  decimal(proof.generation);
  if (key.asymmetricKeyType !== "ed25519" || !verify(null, Buffer.from(canonicalHost(proof)), key, Buffer.from(evidence.signature, "base64url")) || proof.format !== "anyvia.handoff.exclusion/1" || proof.nonce !== evidence.nonce || proof.handoff_id !== handoff.id || proof.tenant !== handoff.tenant || proof.source_authority !== handoff.source_authority || proof.target_authority !== handoff.target_authority || proof.archive_digest !== handoff.archive_digest || proof.generation === "0" || ["old_db_writers_excluded", "old_issuers_disabled", "old_tickets_excluded", "old_io_writers_excluded", "target_activation_exclusive"].some(key => proof[key] !== true) || !/^sha256:[0-9a-f]{64}$/.test(String(proof.basis_digest)) || !Number.isSafeInteger(proof.issued_at) || !Number.isSafeInteger(proof.expires_at) || Number(proof.issued_at) > now || Number(proof.expires_at) <= now || Number(proof.expires_at) - Number(proof.issued_at) > 60000) throw new HostError("RESTORE_QUARANTINED");
}
export interface HandoffExclusionConfiguration { endpoint: string; ca: string; cert: string; key: string }
/** Only verifies the independent authority's existing exclusive assignment.
 * It cannot revoke IAM, kill a Host, create an assignment or change a DB role. */
export async function fetchHandoffExclusion(config: HandoffExclusionConfiguration, handoff: HandoffAuthorization, authorityKey: string): Promise<HandoffExclusionEvidence> {
  const url = new URL(config.endpoint); if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new HostError("AUTH_REVOKED");
  const nonce = randomUUID(), agent = new Agent({ ca: recoveryFile(config.ca, false), cert: recoveryFile(config.cert, false), key: recoveryFile(config.key, true), minVersion: "TLSv1.3", rejectUnauthorized: true });
  try { return await new Promise((resolve, reject) => {
    const body = Buffer.from(canonicalHost({ format: "anyvia.handoff.exclusion-probe/1", nonce, handoff, read_only: true }));
    const req = request(new URL("./verify-handoff", url), { method: "POST", agent, timeout: 10000, headers: { "content-type": "application/json", "content-length": body.length } }, response => {
      const chunks: Buffer[] = []; let size = 0; response.on("data", (chunk: Buffer) => { if ((size += chunk.length) > 65536) response.destroy(); else chunks.push(chunk); }); response.once("error", () => reject(new HostError("RESTORE_QUARANTINED")));
      response.once("end", () => { try { if (response.statusCode !== 200) throw new HostError("RESTORE_QUARANTINED"); const envelope = closedObject(parseHostBytes(Buffer.concat(chunks)), ["proof", "signature"]), evidence = { ...envelope, nonce } as unknown as HandoffExclusionEvidence; verifyHandoffExclusion(evidence, handoff, authorityKey); resolve(evidence); } catch { reject(new HostError("RESTORE_QUARANTINED")); } });
    }); req.once("error", () => reject(new HostError("RESTORE_QUARANTINED"))); req.once("timeout", () => req.destroy()); req.end(body);
  }); } finally { agent.destroy(); }
}
