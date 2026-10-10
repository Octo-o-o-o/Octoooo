import { randomBytes, randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { PersonalVault } from "./personal-vault.js";
import type { Binding } from "../macos/local-protection.js";
import { ClientError } from "../../modules/shared/client-error.js";
type LocalTicket = ReturnType<PersonalVault["beginLocalUnlock"]>;
export interface OSProvider { id: string; availability(): "available" | "unavailable"; store(binding: Binding, key: Buffer, signal: AbortSignal): Promise<void>; load(binding: Binding, signal: AbortSignal): Promise<Buffer>; remove(binding: Binding, signal: AbortSignal): Promise<"removed" | "retained"> }
type Row = { registration_id: string | null; revision: number; enabled: number; envelope: string | null; node_id: string | null };
/** Owner authentication occurs in HTTP before calling this service, as for current Windows service. */
export class OSLocalUnlockService {
  private current: AbortController | null = null;
  private disposed = false;
  private readonly unsubscribe: () => void;
  constructor(private readonly db: Database.Database, private readonly vault: PersonalVault, private readonly provider: OSProvider, private readonly allowed = false) {
    if (!vault.usesDatabase(db) || provider.id !== "macos-data-protection") throw new Error("Invalid OS provider/database");
    db.exec(`CREATE TABLE IF NOT EXISTS personal_local_os_registration(singleton INTEGER PRIMARY KEY CHECK(singleton=1),registration_id TEXT,revision INTEGER NOT NULL,enabled INTEGER NOT NULL CHECK(enabled IN(0,1)),envelope TEXT,node_id TEXT);
      INSERT INTO personal_local_os_registration VALUES(1,NULL,0,0,NULL,NULL) ON CONFLICT DO NOTHING;
      CREATE TABLE IF NOT EXISTS personal_local_os_materials(registration_id TEXT PRIMARY KEY,node_id TEXT NOT NULL,owner_id TEXT NOT NULL,provider TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN('prepared','active','revoked','cleanup_unknown','removed')),created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);`);
    this.unsubscribe = vault.onLock(() => { this.current?.abort(); });
  }
  private row() { return this.db.prepare("SELECT * FROM personal_local_os_registration WHERE singleton=1").get() as Row; }
  private guard(revision: number, generation: number, expectedNodeId: string, enabling = true) {
    if (this.disposed) throw new Error("Local unlock service closed");
    const status = this.vault.status(), row = this.row();
    if (typeof expectedNodeId !== "string" || !expectedNodeId || expectedNodeId.length > 200) throw new ClientError("缺少原始本机解锁节点", 400);
    if (status.nodeId !== expectedNodeId) throw new ClientError("本机解锁目标节点已变化", 409);
    if (!Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER || revision !== row.revision || !Number.isSafeInteger(generation) || generation !== status.vaultGeneration) throw new Error("Local unlock state changed");
    if (enabling && (!this.allowed || this.provider.availability() !== "available")) throw new ClientError("Local unlock unavailable", 503);
    if (enabling && (!status.initialized || status.restoreQuarantined)) throw new ClientError("Local unlock unavailable", 409);
    // Explicit cross-provider migration only; existing active DPAPI is never silently replaced.
    if (enabling && (this.db.prepare("SELECT enabled FROM personal_local_unlock WHERE singleton=1").get() as { enabled: number } | undefined)?.enabled) throw new Error("Revoke previous local provider first");
    return { row, status };
  }
  status() { const row = this.row(), count = (this.db.prepare("SELECT count(*) n FROM personal_local_os_materials WHERE state NOT IN('active','removed')").get() as { n: number }).n;
    return { provider: "macos-data-protection" as const, availability: this.allowed ? this.provider.availability() : "unavailable" as const, enabled: !!row.enabled, revision: row.revision, nodeId: this.vault.status().nodeId, location: "gateway-node" as const, requiresExplicitAction: true as const, materialRetained: count > 0, retentionState: count ? "retained" as const : "none" as const, retainedMaterialCount: count };
  }
  private binding(registrationId: string, nodeId: string): Binding { return { nodeId, ownerId: "owner", registrationId }; }
  private aad(binding: Binding) { return JSON.stringify(["anyvia-local-unlock-v1", binding.nodeId, binding.ownerId, binding.registrationId, "vault-v1"]); }
  private audit(operation: string, id: string, revision: number, time: number) { this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)").run(operation,id,revision,time); }
  private beginOperation(signal?: AbortSignal) {
    if (signal?.aborted) throw new ClientError("本机解锁请求已取消", 409);
    if (this.current || this.disposed) throw new Error("Local unlock busy");
    const controller = new AbortController(), abort = () => controller.abort(); this.current = controller;
    signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, 18000);
    return { controller, close: () => { clearTimeout(timer); signal?.removeEventListener("abort", abort); if (this.current === controller) this.current = null; } };
  }
  async enable(revision: number, generation: number, expectedNodeId: string, signal?: AbortSignal) {
    if (signal?.aborted) throw new ClientError("本机解锁请求已取消", 409);
    const { row, status } = this.guard(revision,generation,expectedNodeId); if (row.enabled) return this.status();
    if (status.state !== "unlocked") throw new Error("Unlock vault first");
    const operation = this.beginOperation(signal), binding = this.binding(randomUUID(),expectedNodeId), wrapping = randomBytes(32);
    try {
      const envelope = this.vault.wrapLocalUnlock(wrapping,this.aad(binding));
      this.vault.withObservedTime(time => this.db.transaction(() => {
        this.guard(revision,generation,expectedNodeId);
        this.db.prepare("INSERT INTO personal_local_os_materials VALUES(?,?,?,'macos-data-protection','prepared',?,?)").run(binding.registrationId,binding.nodeId,binding.ownerId,time,time);
      }).immediate()); // Durable metadata precedes any OS mutation.
      await this.provider.store(binding,wrapping,operation.controller.signal);
      if (operation.controller.signal.aborted) throw new Error("Enable cancelled; material retained");
      this.vault.withObservedTime(time => this.db.transaction(() => {
        const current = this.guard(revision,generation,expectedNodeId); if (current.status.state !== "unlocked") throw new Error("Vault locked during enable");
        this.db.prepare("UPDATE personal_local_os_registration SET registration_id=?,revision=revision+1,enabled=1,envelope=?,node_id=? WHERE singleton=1").run(binding.registrationId,envelope,binding.nodeId);
        if (this.db.prepare("UPDATE personal_local_os_materials SET state='active',updated_at=? WHERE registration_id=? AND state='prepared'").run(time,binding.registrationId).changes !== 1) throw new Error("Prepared material changed");
        this.audit("vault.local_enabled",binding.registrationId,revision+1,time);
      }).immediate());
      return this.status();
    } finally { wrapping.fill(0); operation.close(); } // Failure leaves prepared ledger; never pretends OS rollback.
  }
  async use(revision: number, generation: number, expectedNodeId: string, signal?: AbortSignal) {
    const { row, status } = this.guard(revision,generation,expectedNodeId);
    if (!row.enabled || !row.registration_id || !row.envelope || !row.node_id || row.node_id !== status.nodeId) throw new Error("Local unlock disabled");
    const operation = this.beginOperation(signal), binding = this.binding(row.registration_id,row.node_id);
    let key: Buffer | undefined, ticket: LocalTicket | undefined;
    const cancelTicket = () => { if (ticket) this.vault.cancelLocalUnlock(ticket); };
    try {
      ticket = this.vault.beginLocalUnlock(this.aad(binding));
      operation.controller.signal.addEventListener("abort", cancelTicket, { once: true });
      key = await this.provider.load(binding,operation.controller.signal);
      if (operation.controller.signal.aborted) throw new Error("Unlock cancelled");
      return this.vault.finishLocalUnlock(ticket,key,row.envelope,() => { const current = this.guard(revision,generation,expectedNodeId).row; if (!current.enabled || current.registration_id !== binding.registrationId) throw new Error("Local unlock revoked"); });
    } finally { key?.fill(0); operation.controller.signal.removeEventListener("abort", cancelTicket); cancelTicket(); operation.close(); }
  }
  async revoke(revision: number, generation: number, expectedNodeId: string, signal?: AbortSignal) {
    if (signal?.aborted) throw new ClientError("本机解锁请求已取消", 409);
    const { row, status } = this.guard(revision,generation,expectedNodeId,false);
    this.vault.withObservedTime(time => this.db.transaction(() => {
      this.guard(revision,generation,expectedNodeId,false);
      this.db.prepare("UPDATE personal_local_os_registration SET enabled=0,revision=revision+1,envelope=NULL WHERE singleton=1").run();
      this.db.prepare("UPDATE personal_local_os_materials SET state='revoked',updated_at=? WHERE state IN('active','prepared')").run(time);
      this.audit("vault.local_revoked",row.registration_id ?? status.nodeId ?? "uninitialized",revision+1,time);
    }).immediate());
    this.current?.abort(); try { this.vault.lock(); } catch { /* Durable revoke remains authoritative. */ }
    if (row.registration_id && row.node_id) {
      const binding = this.binding(row.registration_id,row.node_id); let state = "cleanup_unknown";
      try { state = await this.provider.remove(binding,signal ? AbortSignal.any([signal,AbortSignal.timeout(18000)]) : AbortSignal.timeout(18000)) === "removed" ? "removed" : "cleanup_unknown"; } catch { /* Retain exact own reference. */ }
      if (this.db.open) this.vault.withObservedTime(time => this.db.prepare("UPDATE personal_local_os_materials SET state=?,updated_at=? WHERE registration_id=? AND state!='active'").run(state,time,row.registration_id));
    }
    return this.status();
  }
  dispose() { if (this.disposed) return; this.disposed = true; this.current?.abort(); this.unsubscribe(); }
}
