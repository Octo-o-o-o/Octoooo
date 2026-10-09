import { randomBytes, randomUUID } from "node:crypto";
import { constants, readSync, opendirSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type Database from "better-sqlite3";
import { inspectPersistentPath, ensurePrivateDirectory, writePrivateFileExclusive } from "../../private-fs.js";
import { localProtectionAvailable, closeSync, fstatSync, openSync, protectLocal, unprotectLocal, removePrivateSync } from "../../windows-private-fs.js";
import { ClientError } from "../../modules/shared/client-error.js";
import type { PersonalVault } from "./personal-vault.js";
import type { PersonalLocalUnlockStatus } from "@anyvia/contracts/types";
type Registration = { registration_id: string; node_id: string; owner_id: string; revision: number; enabled: number };
/** Owner-only application service. HTTP authentication is mandatory separately; opt-in is not a credential. */
export class PersonalLocalUnlock {
  constructor(private readonly db: Database.Database, private readonly vault: PersonalVault, private readonly directory: string, private readonly allowed = false) {
    if (!vault.usesDatabase(db)) throw new Error("Local unlock must share vault database");
    if (!isAbsolute(directory)) throw new Error("Local protection requires absolute node-owned directory");
  }
  private row() { return this.db.prepare("SELECT * FROM personal_local_unlock WHERE singleton=1").get() as Registration | undefined; }
  status(): PersonalLocalUnlockStatus { const row = this.row(); return { provider: process.platform === "win32" ? "windows-dpapi" : null, availability: this.allowed && localProtectionAvailable() ? "available" : "unavailable", enabled: !!row?.enabled, revision: row?.revision ?? 0, nodeId: this.vault.status().nodeId, location: "gateway-node", requiresExplicitAction: true, ...this.retention(row) }; }
  /** Counts only this fixed module directory; never promises absence of copied/offline material. */
  private retention(row?: Registration): Pick<PersonalLocalUnlockStatus, "materialRetained" | "retentionState" | "retainedMaterialCount"> {
    let fd: number | undefined;
    try {
      if (!inspectPersistentPath(this.directory).exists) return { materialRetained: false, retentionState: "none", retainedMaterialCount: 0 };
      fd = openSync(this.directory, constants.O_RDONLY | constants.O_NOFOLLOW);
      const stat = fstatSync(fd); if (!stat.isDirectory() || (stat.mode & 0o777) !== 0o700) throw new Error("Unsafe material directory");
      const entries = opendirSync(this.directory); let count = 0, visited = 0;
      try { for (;;) {
        const entry = entries.readSync(); if (!entry) break;
        if (++visited > 1024 || !entry.isFile() || !/^[a-f0-9-]{36}\.json$/.test(entry.name)) throw new Error("Unrecognized retained material");
        if (!row?.enabled || entry.name !== `${row.registration_id}.json`) count++;
      } } finally { entries.closeSync(); }
      return { materialRetained: count > 0, retentionState: count ? "retained" : "none", retainedMaterialCount: count };
    } catch { return { materialRetained: true, retentionState: "unknown", retainedMaterialCount: null }; }
    finally { if (fd !== undefined) closeSync(fd); }
  }
  private path(row: Registration) { if (!/^[a-f0-9-]{36}$/.test(row.registration_id)) throw new ClientError("本机注册损坏", 422); return join(this.directory, `${row.registration_id}.json`); }
  private binding(row: Registration) { return JSON.stringify(["anyvia-local-unlock-v1", row.node_id, row.owner_id, row.registration_id, "vault-v1"]); }
  private check(revision: number, generation: number, expectedNodeId: string, enabling = true) {
    const status = this.vault.status(), row = this.row();
    if(typeof expectedNodeId!=="string"||!expectedNodeId||expectedNodeId.length>200)throw new ClientError("缺少原始节点标识",400);
    if(status.nodeId!==expectedNodeId)throw new ClientError("本机解锁节点已变化",409);
    if (!Number.isSafeInteger(revision) || revision < 0 || !Number.isSafeInteger(generation) || generation < 0 || revision !== (row?.revision ?? 0) || generation !== status.vaultGeneration) throw new ClientError("本机解锁设置已变化", 409);
    if (enabling && (!this.allowed || !localProtectionAvailable())) throw new ClientError("未启用本节点OS便利解锁", 503);
    if (enabling && (!status.initialized || status.restoreQuarantined)) throw new ClientError("恢复节点须重新建立信任", 409);
    return { status, row };
  }
  private audit(operation: string, row: Registration, time: number) { this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)").run(operation, row.registration_id, row.revision, time); }
  enable(revision: number, generation: number, expectedNodeId: string) {
    const initial = this.check(revision, generation, expectedNodeId);
    if (initial.status.state !== "unlocked") throw new ClientError("请先解锁资料库", 423);
    if (initial.row?.enabled) return this.status();
    const row: Registration = { registration_id: randomUUID(), node_id: initial.status.nodeId!, owner_id: "owner", revision: revision + 1, enabled: 1 };
    const binding = this.binding(row), wrapping = randomBytes(32);
    try {
      const envelope = this.vault.wrapLocalUnlock(wrapping, binding), protectedKey = protectLocal(wrapping, Buffer.from(binding));
      ensurePrivateDirectory(this.directory);
      writePrivateFileExclusive(this.path(row), JSON.stringify({ version: 1, protectedKey: protectedKey.toString("base64"), envelope }));
      // Inactive orphan on failure is deliberately unusable; cleanup is separate from activation.
      this.vault.withObservedTime(time => this.db.transaction(() => {
        this.check(revision, generation, expectedNodeId);
        this.db.prepare("INSERT INTO personal_local_unlock VALUES(1,?,?,?,?,?) ON CONFLICT(singleton) DO UPDATE SET registration_id=excluded.registration_id,node_id=excluded.node_id,owner_id=excluded.owner_id,revision=excluded.revision,enabled=1").run(row.registration_id, row.node_id, row.owner_id, row.revision, 1);
        this.audit("vault.local_enabled", row, time);
      }).immediate());
      return this.status();
    } finally { wrapping.fill(0); }
  }
  use(revision: number, generation: number, expectedNodeId: string) {
    const { row, status } = this.check(revision, generation, expectedNodeId);
    if (!row?.enabled || row.node_id !== status.nodeId || row.owner_id !== "owner") throw new ClientError("本机解锁未启用", 409);
    let raw: Buffer | undefined, wrapping: Buffer | undefined;
    try {
      const fd = openSync(this.path(row), constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const st = fstatSync(fd); if (!st.isFile() || st.nlink !== 1 || (st.mode & 0o777) !== 0o600 || st.size < 1 || st.size > 32768) throw new ClientError("本机材料不安全", 422);
        raw = Buffer.alloc(st.size); let offset = 0;
        while (offset < raw.length) { const count = readSync(fd, raw, offset, raw.length - offset, offset); if (!count) throw new ClientError("本机材料截断", 422); offset += count; }
      } finally { closeSync(fd); }
      const data = JSON.parse(raw.toString()) as { version: number; protectedKey: string; envelope: string };
      if (data.version !== 1 || typeof data.protectedKey !== "string" || typeof data.envelope !== "string") throw new ClientError("本机材料无效", 422);
      const binding = this.binding(row); wrapping = unprotectLocal(Buffer.from(data.protectedKey, "base64"), Buffer.from(binding));
      return this.vault.unlockLocal(wrapping, data.envelope, binding, () => { const current = this.check(revision, generation, expectedNodeId).row; if (!current?.enabled || current.registration_id !== row.registration_id) throw new ClientError("本机解锁已撤销", 409); });
    } catch (error) { if (error instanceof ClientError) throw error; throw new ClientError("本机解锁材料无效或不可用", 422); }
    finally { wrapping?.fill(0); raw?.fill(0); }
  }

  revoke(revision: number, generation: number, expectedNodeId: string) {
    const { row } = this.check(revision, generation, expectedNodeId, false); if (!row?.enabled) return this.status();
    this.vault.withObservedTime(time => this.db.transaction(() => {
      this.check(revision, generation, expectedNodeId, false);
      this.db.prepare("UPDATE personal_local_unlock SET enabled=0,revision=revision+1 WHERE singleton=1").run();
      this.audit("vault.local_revoked", { ...row, revision: revision + 1 }, time);
    }).immediate());
    // lock() clears in-memory keys in finally even if its audit fails; registration is already durably disabled.
    try { this.vault.lock(); } catch { /* Expose actual disabled status; never reactivate. */ }
    try { const fd = openSync(this.path(row), constants.O_RDONLY | constants.O_NOFOLLOW); let identity;
      try { const st = fstatSync(fd); identity = { ino: st.ino, dev: st.dev, type: "file" as const }; } finally { closeSync(fd); }
      removePrivateSync(this.path(row), identity);
    } catch { /* Disabled registration remains authoritative even when physical cleanup is unavailable. */ }
    return this.status();
  }
}
