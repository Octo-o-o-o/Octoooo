import { randomUUID, createPublicKey, verify } from "node:crypto";
import { request, Agent } from "node:https";
import { constants, openSync, closeSync, fstatSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { canonicalHost, HostError, decimal, identifier, parseHostBytes } from "@anyvia/contracts/host";
import type { RecoveryAnchor } from "../../modules/execution/ports/security.js";
export interface RemoteRecoveryConfiguration { kind: "https_authority"; endpoint: string; ca: string; cert: string; key: string; authority_key: string }
export function recoveryFile(path: string, secret: boolean): Buffer {
  if (!isAbsolute(path)) throw new HostError("INVALID_REQUEST");
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)); try { const stat = fstatSync(fd); if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1048576 || secret && process.platform !== "win32" && ((stat.mode & 0o077) || stat.uid !== process.geteuid?.())) throw new HostError("AUTH_REVOKED"); return readFileSync(fd); } finally { closeSync(fd); }
}
interface SignedPage { format: "anyvia.recovery.response/1"; tenant: string; nonce: string; issued_at: number; expires_at: number; sequence: string; digest: string; complete: boolean; records: Array<{ id: string; sequence: string; value: unknown }>; next: string | null }
/** Fresh nonce + pinned authority signature on every page. The business backup
 * contains neither this authority's signing key nor its monotone head. */
export class RemoteRecoveryAnchor implements RecoveryAnchor {
  private readonly agent: Agent;
  private readonly key;
  private readonly url: URL;
  constructor(config: RemoteRecoveryConfiguration, private readonly now: () => number = Date.now) {
    this.url = new URL(config.endpoint); if (this.url.protocol !== "https:" || this.url.username || this.url.password || this.url.search || this.url.hash) throw new HostError("AUTH_REVOKED");
    this.key = createPublicKey(recoveryFile(config.authority_key, false)); if (this.key.asymmetricKeyType !== "ed25519") throw new HostError("PROTOCOL_INCOMPATIBLE");
    this.agent = new Agent({ ca: recoveryFile(config.ca, false), cert: recoveryFile(config.cert, false), key: recoveryFile(config.key, true), minVersion: "TLSv1.3", rejectUnauthorized: true, keepAlive: true, maxSockets: 4 });
  }
  private exchange(tenant: string, operation: "read" | "append", input: unknown): Promise<SignedPage> {
    identifier(tenant); const nonce = randomUUID(), payload = Buffer.from(canonicalHost({ format: "anyvia.recovery.request/1", tenant, nonce, operation, input }));
    return new Promise((resolve, reject) => {
      const req = request(new URL("./v1/recovery/" + operation, this.url), { method: "POST", agent: this.agent, timeout: 10000, headers: { "content-type": "application/json", "content-length": payload.length } }, response => {
        const bytes: Buffer[] = []; let size = 0; response.on("data", (chunk: Buffer) => { if ((size += chunk.length) > 65536) response.destroy(); else bytes.push(chunk); }); response.once("error", () => reject(new HostError("RESTORE_QUARANTINED")));
        response.once("end", () => { try {
          if (response.statusCode !== 200) throw new HostError("RESTORE_QUARANTINED"); const envelope = parseHostBytes(Buffer.concat(bytes)) as { page: SignedPage; signature: string };
          if (!envelope || Object.keys(envelope).sort().join(",") !== "page,signature" || typeof envelope.signature !== "string" || !verify(null, Buffer.from(canonicalHost(envelope.page)), this.key, Buffer.from(envelope.signature, "base64url"))) throw new HostError("RESTORE_QUARANTINED");
          const page = envelope.page; if (Object.keys(page).sort().join(",") !== "complete,digest,expires_at,format,issued_at,next,nonce,records,sequence,tenant" || page.format !== "anyvia.recovery.response/1" || page.tenant !== tenant || page.nonce !== nonce || !Number.isSafeInteger(page.issued_at) || !Number.isSafeInteger(page.expires_at) || page.issued_at > this.now() || page.expires_at <= this.now() || page.expires_at - page.issued_at > 60000 || typeof page.complete !== "boolean" || !/^sha256:[0-9a-f]{64}$/.test(page.digest) && page.digest !== "sha256:genesis" || !Array.isArray(page.records) || page.records.length > 100) throw new HostError("RESTORE_QUARANTINED");
          decimal(page.sequence); if (page.next !== null) decimal(page.next);
          for (const record of page.records) { if (Object.keys(record).sort().join(",") !== "id,sequence,value") throw new HostError("RESTORE_QUARANTINED"); identifier(record.id); decimal(record.sequence); } resolve(page);
        } catch { reject(new HostError("RESTORE_QUARANTINED")); } });
      }); req.once("timeout", () => req.destroy()); req.once("error", () => reject(new HostError("RESTORE_QUARANTINED"))); req.end(payload);
    });
  }
  async append(tenant: string, id: string, value: unknown) {
    identifier(id); const result = await this.exchange(tenant, "append", { id, value });
    if (!result.complete || !result.records.some(record => record.id === id && canonicalHost(record.value) === canonicalHost(value))) throw new HostError("RESTORE_QUARANTINED");
    return { sequence: result.sequence, digest: result.digest };
  }
  async read(tenant: string) {
    const records: Array<{ id: string; value: unknown }> = [], seen = new Set<string>(); let cursor = "0", sequence: string | undefined, digest: string | undefined;
    for (let pageNumber = 0; pageNumber < 100000; pageNumber++) {
      const page = await this.exchange(tenant, "read", { after: cursor, head: sequence ?? null, digest: digest ?? null });
      sequence ??= page.sequence; digest ??= page.digest; if (!page.complete || page.sequence !== sequence || page.digest !== digest) return { complete: false, sequence, records: [] };
      let position = BigInt(cursor); for (const record of page.records) { if (BigInt(record.sequence) !== position + 1n || seen.has(record.id)) throw new HostError("RESTORE_QUARANTINED"); position++; seen.add(record.id); records.push({ id: record.id, value: record.value }); }
      if (page.next === null) { if (position !== BigInt(sequence)) throw new HostError("RESTORE_QUARANTINED"); return { complete: true, sequence, records }; }
      if (page.next !== position.toString() || position <= BigInt(cursor)) throw new HostError("RESTORE_QUARANTINED"); cursor = page.next;
    }
    throw new HostError("CAPACITY_EXHAUSTED");
  }
  close() { this.agent.destroy(); }
}
