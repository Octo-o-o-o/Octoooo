import { createHash, sign, verify, type KeyObject } from "node:crypto";
import { openSync, closeSync, readFileSync, writeSync, fsyncSync, mkdirSync, existsSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { HostError, canonicalHost, identifier } from "@anyvia/contracts/host";
import type { RecoveryAnchor } from "../../modules/execution/ports/security.js";

interface AnchorEntry { sequence: string; previous: string; id: string; value: unknown; digest: string; signature: string }
export interface CurrentAnchorPointer { sequence: string; digest: string }
/** currentPointer must come from the separately protected recovery authority, outside the business backup. */
export class FileRecoveryAnchor implements RecoveryAnchor {
  constructor(private readonly directory: string, private readonly signingKey: KeyObject, private readonly publicKey: KeyObject, private readonly currentPointer: (tenant: string) => Promise<CurrentAnchorPointer | null>, private readonly publishPointer: (tenant: string, pointer: CurrentAnchorPointer) => Promise<void>) { mkdirSync(directory, { recursive: true, mode: 0o700 }); }
  private file(tenant: string): string { identifier(tenant); return join(resolve(this.directory), `${tenant}.jsonl`); }
  async read(tenant: string): Promise<{ complete: boolean; sequence: string; records: Array<{ id: string; value: unknown }> }> {
    const pointer = await this.currentPointer(tenant); if (!pointer) return { complete: false, sequence: "0", records: [] }; const path = this.file(tenant);
    const lines = existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").filter(Boolean) : [];
    let sequence = 0n, previous = "sha256:genesis"; const records: Array<{ id: string; value: unknown }> = [];
    for (const line of lines) { const row = JSON.parse(line) as AnchorEntry; const plain = canonicalHost({ tenant, sequence: row.sequence, previous: row.previous, id: row.id, value: row.value }); const digest = `sha256:${createHash("sha256").update(plain).digest("hex")}`;
      if (BigInt(row.sequence) !== sequence + 1n || row.previous !== previous || row.digest !== digest || !verify(null, Buffer.from(plain), this.publicKey, Buffer.from(row.signature, "base64url"))) throw new HostError("RESTORE_QUARANTINED"); sequence++; previous = digest; records.push({ id: row.id, value: row.value }); }
    return { complete: sequence.toString() === pointer.sequence && previous === pointer.digest, sequence: sequence.toString(), records };
  }
  async append(tenant: string, id: string, value: unknown): Promise<CurrentAnchorPointer> {
    const path = this.file(tenant); const lock = `${path}.lock`; let fd: number;
    try { fd = openSync(lock, "wx", 0o600); } catch { throw new HostError("RESTORE_QUARANTINED"); }
    try {
      const existing = await this.read(tenant); const pointer = await this.currentPointer(tenant); if (!existing.complete || !pointer) throw new HostError("RESTORE_QUARANTINED");
      const prior = existing.records.find(row => row.id === id); if (prior) { if (canonicalHost(prior.value) !== canonicalHost(value)) throw new HostError("IDEMPOTENCY_CONFLICT"); unlinkSync(lock); return pointer; }
      const sequence = (BigInt(existing.sequence) + 1n).toString(); const plain = canonicalHost({ tenant, sequence, previous: pointer.digest, id, value }); const digest = `sha256:${createHash("sha256").update(plain).digest("hex")}`;
      const out = openSync(path, "a", 0o600); try { writeSync(out, `${canonicalHost({ sequence, previous: pointer.digest, id, value, digest, signature: sign(null, Buffer.from(plain), this.signingKey).toString("base64url") })}\n`); fsyncSync(out); } finally { closeSync(out); }
      const next = { sequence, digest }; await this.publishPointer(tenant, next); unlinkSync(lock); return next;
    } finally { closeSync(fd); /* lock is an ownership/recovery marker, removed by the owning CLI after pointer confirmation */ }
  }
}
