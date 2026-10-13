import { createHash, randomBytes, randomUUID } from "node:crypto";
import { openSync, closeSync, fstatSync, readFileSync, writeFileSync, fsyncSync, renameSync, unlinkSync, constants } from "node:fs";
import { dirname } from "node:path";
import { HostError } from "@anyvia/contracts/host";
import type { ScopedKeyring } from "./scoped-vault.js";
interface KeyRecord { tenant: string; owner: string; vault: string; id: string; authorizationGeneration: string; key: string }
/** Private key file stays outside database archives. Public callers can select only their own scope. */
export class PrivateScopedKeyStore {
  constructor(private readonly file: string, private readonly ring: ScopedKeyring) {}
  private read(): KeyRecord[] { const fd = openSync(this.file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)); try { const stat = fstatSync(fd); if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16 * 1048576 || process.platform !== "win32" && (stat.mode & 0o077)) throw new HostError("AUTH_REVOKED"); return JSON.parse(readFileSync(fd, "utf8")) as KeyRecord[]; } finally { closeSync(fd); } }
  activate(tenant: string, owner: string, vault: string, generation: string): string {
    const lock = `${this.file}.lock`, marker = openSync(lock, "wx", 0o600), temporary = `${this.file}.${randomUUID()}.tmp`; let published = false;
    try { writeFileSync(marker, JSON.stringify({ pid: process.pid, purpose: "scoped-key-update" })); fsyncSync(marker); const entries = this.read(), own = entries.filter(entry => entry.tenant === tenant && entry.owner === owner && entry.vault === vault), old = own.find(entry => entry.authorizationGeneration === generation); const selected = old ?? { tenant, owner, vault, id: randomUUID(), authorizationGeneration: generation, key: randomBytes(32).toString("base64") }; if (!old) entries.push(selected);
      if (!old) { const fd = openSync(temporary, "wx", 0o600); try { writeFileSync(fd, JSON.stringify(entries) + "\n"); fsyncSync(fd); } finally { closeSync(fd); } renameSync(temporary, this.file); if (process.platform !== "win32") { const directory = openSync(dirname(this.file), "r"); try { fsyncSync(directory); } finally { closeSync(directory); } } }
      this.ring.lock({ tenant, owner, vault }); for (const entry of [...own.filter(entry => entry.id !== selected.id), selected]) { const key = Buffer.from(entry.key, "base64"); try { if (key.length !== 32) throw new HostError("AUTH_REVOKED"); this.ring.unlock({ ...entry, key }); } finally { key.fill(0); } } published = true; return selected.id;
    } finally { closeSync(marker); if (published) unlinkSync(lock); /* A failed publication retains the ownership marker for reconciliation. */ }
  }
  lock(tenant: string, owner: string, vault: string): void { this.ring.lock({ tenant, owner, vault }); }
  digest(): string { return `sha256:${createHash("sha256").update(readFileSync(this.file)).digest("hex")}`; }
}
