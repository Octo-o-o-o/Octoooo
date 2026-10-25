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
/** Internal diagnostics contain no request, certificate, key or response body.
 * Public callers continue to receive the same fail-closed Host error code. */
function transportFailure(phase:'request'|'response',error:unknown):HostError {
  const code=error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&/^[A-Z_0-9]{1,80}$/.test(error.code)?error.code:'CONNECTION_CLOSED';
  return Object.assign(new HostError('RESTORE_QUARANTINED'),{cause:{phase,code}});
}
/** Fresh nonce + pinned authority signature on every page. The business backup
 * contains neither this authority's signing key nor its monotone head. */
export class RemoteRecoveryAnchor implements RecoveryAnchor {
  private readonly agent: Agent;
  private readonly key;
  private readonly url: URL;
  private freshness:{requestIssuedAt:number;responseReceivedAt:number;authorityIssuedAt:number;authorityExpiresAt:number;elapsedMs:number;localWallElapsedMs:number}|null=null;
  constructor(config: RemoteRecoveryConfiguration, private readonly now: () => number = Date.now,private readonly monotonic:()=>number=()=>performance.now()) {
    this.url = new URL(config.endpoint); if (this.url.protocol !== "https:" || this.url.username || this.url.password || this.url.search || this.url.hash) throw new HostError("AUTH_REVOKED");
    this.key = createPublicKey(recoveryFile(config.authority_key, false)); if (this.key.asymmetricKeyType !== "ed25519") throw new HostError("PROTOCOL_INCOMPATIBLE");
    this.agent = new Agent({ ca: recoveryFile(config.ca, false), cert: recoveryFile(config.cert, false), key: recoveryFile(config.key, true), minVersion: "TLSv1.3", rejectUnauthorized: true, keepAlive: true, maxSockets: 4 });
  }
  private exchange(tenant: string, operation: "read" | "append" | "enroll" | "retire", input: unknown): Promise<SignedPage> {
    identifier(tenant); const nonce = randomUUID(), payload = Buffer.from(canonicalHost({ format: "anyvia.recovery.request/1", tenant, nonce, operation, input })),started=this.monotonic(),requestIssuedAt=this.now();
    if(!Number.isFinite(started)||!Number.isSafeInteger(requestIssuedAt)||requestIssuedAt<0)throw new HostError('RESTORE_QUARANTINED');
    return new Promise((resolve, reject) => {
      const req = request(new URL("./v1/recovery/" + operation, this.url), { method: "POST", agent: this.agent, timeout: 10000, headers: { "content-type": "application/json", "content-length": payload.length } }, response => {
        const bytes: Buffer[] = []; let size = 0; response.on("data", (chunk: Buffer) => { if ((size += chunk.length) > 65536) response.destroy(); else bytes.push(chunk); }); response.once("error", error => reject(transportFailure('response',error)));
        response.once('aborted',()=>reject(transportFailure('response',null)));
        response.once("end", () => { let phase='HTTP_STATUS';try {
          if (response.statusCode === 403) throw new HostError('AUTH_REVOKED');
          if (response.statusCode !== 200){phase='HTTP_'+String(response.statusCode??0);throw new HostError("RESTORE_QUARANTINED");}phase='PARSE_ENVELOPE';const envelope = parseHostBytes(Buffer.concat(bytes)) as { page: SignedPage; signature: string };
          phase='ENVELOPE_SIGNATURE';
          if (!envelope || Object.keys(envelope).sort().join(",") !== "page,signature" || typeof envelope.signature !== "string" || !verify(null, Buffer.from(canonicalHost(envelope.page)), this.key, Buffer.from(envelope.signature, "base64url"))) throw new HostError("RESTORE_QUARANTINED");
          const page = envelope.page,elapsedMs=this.monotonic()-started,responseReceivedAt=this.now(),localWallElapsedMs=responseReceivedAt-requestIssuedAt;
          // The two installations have independent wall clocks. Freshness is
          // proved by this request's unpredictable signed nonce and a bounded
          // local round trip, within the signed authority lifetime. Some OS
          // monotone clocks exclude suspend: also bound the same local wall
          // interval and reject a rollback. A clock step fails this request
          // closed; it never permits replay under a newly generated operation.
          // Never infer freshness by comparing unrelated UTC clock readings.
          phase='PAGE_CORRELATION_AND_LIFETIME';if (Object.keys(page).sort().join(",") !== "complete,digest,expires_at,format,issued_at,next,nonce,records,sequence,tenant" || page.format !== "anyvia.recovery.response/1" || page.tenant !== tenant || page.nonce !== nonce || !Number.isSafeInteger(page.issued_at) || page.issued_at<0 || !Number.isSafeInteger(page.expires_at) || page.expires_at<=page.issued_at || page.expires_at - page.issued_at > 60000 || !Number.isFinite(elapsedMs) || elapsedMs<0 || !Number.isSafeInteger(responseReceivedAt) || responseReceivedAt<0 || localWallElapsedMs<0 || Math.max(elapsedMs,localWallElapsedMs)>=page.expires_at-page.issued_at || typeof page.complete !== "boolean" || !/^sha256:[0-9a-f]{64}$/.test(page.digest) && page.digest !== "sha256:genesis" || !Array.isArray(page.records) || page.records.length > 100) throw new HostError("RESTORE_QUARANTINED");
          phase='PAGE_RECORDS';
          decimal(page.sequence); if (page.next !== null) decimal(page.next);
          for (const record of page.records) { if (Object.keys(record).sort().join(",") !== "id,sequence,value") throw new HostError("RESTORE_QUARANTINED"); identifier(record.id); decimal(record.sequence); }
          this.freshness={requestIssuedAt,responseReceivedAt,authorityIssuedAt:page.issued_at,authorityExpiresAt:page.expires_at,elapsedMs,localWallElapsedMs};resolve(page);
        } catch(error) { reject(Object.assign(new HostError(error instanceof HostError&&error.code==='AUTH_REVOKED'?'AUTH_REVOKED':'RESTORE_QUARANTINED'),{cause:{phase:'validation',code:phase}})); } });
      }); req.once("timeout", () => req.destroy()); req.once("error", error => reject(transportFailure('request',error))); req.end(payload);
    });
  }
  freshnessEvidence(){return this.freshness?{...this.freshness}:null;}
  async enroll(tenant:string,bundle:unknown):Promise<void>{const page=await this.exchange(tenant,'enroll',{bundle});if(!page.complete)throw new HostError('RESTORE_QUARANTINED');}
  async retirePrevious(tenant:string,bundle:unknown):Promise<void>{const page=await this.exchange(tenant,'retire',{bundle});if(!page.complete)throw new HostError('RESTORE_QUARANTINED');}
  /** A fresh signed head query at the caller's already-applied watermark. It
   * cannot validate missing history or advance the caller's recovery floor. */
  async currentHead(tenant:string,appliedThrough:string){decimal(appliedThrough);const page=await this.exchange(tenant,'read',{after:appliedThrough,head:null,digest:null});if(!page.complete||BigInt(page.sequence)<BigInt(appliedThrough))throw new HostError('RESTORE_QUARANTINED');return{sequence:page.sequence,digest:page.digest};}
  async append(tenant: string, id: string, value: unknown) {
    identifier(id);
    const head = await this.exchange(tenant, 'read', { after: '0', head: null, digest: null });
    if (!head.complete) throw new HostError('RESTORE_QUARANTINED');
    const result = await this.exchange(tenant, "append", { id, value, head: head.sequence, digest: head.digest });
    if (!result.complete || !result.records.some(record => record.id === id && canonicalHost(record.value) === canonicalHost(value))) throw new HostError("RESTORE_QUARANTINED");
    return { sequence: result.sequence, digest: result.digest };
  }
  async read(tenant: string) {
    const records: Array<{ id: string; value: unknown }> = [], seen = new Set<string>(); let cursor = "0", sequence: string | undefined, digest: string | undefined;
    for (let pageNumber = 0; pageNumber < 100000; pageNumber++) {
      const page = await this.exchange(tenant, "read", { after: cursor, head: sequence ?? null, digest: digest ?? null });
      sequence ??= page.sequence; digest ??= page.digest; if (!page.complete || page.sequence !== sequence || page.digest !== digest) return { complete: false, sequence, digest, records: [] };
      let position = BigInt(cursor); for (const record of page.records) { if (BigInt(record.sequence) !== position + 1n || seen.has(record.id)) throw new HostError("RESTORE_QUARANTINED"); position++; seen.add(record.id); records.push({ id: record.id, value: record.value }); }
      if (page.next === null) { if (position !== BigInt(sequence)) throw new HostError("RESTORE_QUARANTINED"); return { complete: true, sequence, digest, records }; }
      if (page.next !== position.toString() || position <= BigInt(cursor)) throw new HostError("RESTORE_QUARANTINED"); cursor = page.next;
    }
    throw new HostError("CAPACITY_EXHAUSTED");
  }
  close() { this.agent.destroy(); }
}
