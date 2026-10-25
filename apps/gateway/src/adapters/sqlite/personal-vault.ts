import {assertArtifactAttachmentUnreferenced} from "./personal-artifacts-erasure.js";
import {rejectRotatedErasedHumanSource} from "./personal-human-rotation-suppression.js";
import {eraseMandateActivationMaterial} from "./mandate-activation-cleanup.js";
import { erasePersonalDataScope } from "./personal-data-cleanup.js";
import { migratePersonalKeyRotation, installPersonalRotationWriteGuards } from "./personal-key-rotation-schema.js";
import { rotationOpen, openRotationEnvelope, sealRotationEnvelope } from "./personal-key-rotation-crypto.js";
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import type Database from "better-sqlite3";
import type { PersonalRecord, PersonalRecordInput, PersonalSpace, PersonalVaultStatus, PersonalRecordHistory, PersonalRecordVersion,
  PersonalRecordSearchInput, PersonalRecordSearchResult, PersonalRecordSearchSnapshot, PersonalWriteBoundary } from "@anyvia/contracts/types";
import { ClientError } from "../../modules/shared/client-error.js";
import { selectPersonalContext, validatePersonalRecord } from "../../modules/personal/domain/policy.js";
import { migratePersonalSchema, personalClockFloor } from "./personal-schema.js";
import { redactPersonalDispatchRecords } from "./personal-dispatch.js";
import { PersonalSearchIndex, PersonalSearchBudgetError, personalSearchDefaultBudget, type PersonalSearchHit, type PersonalSearchOptions } from "./personal-search-index.js";
import {capturePersonalIntegrationMetadata,assertPersonalIntegrationMetadata} from './personal-recovery-metadata.js';

type VaultRow = { active_key_id: string; node_id: string; owner_id: string; salt: string; wrapped_key: string;
  authority_epoch: number; vault_generation: number; restriction_sequence: number; restore_quarantined: number };
type ObjectRow = { id: string; kind: string; space_id: string; revision: number; state: string; envelope: string; created_at: number; updated_at: number };
type Sealed = { algorithm: "A256GCM"; nonce: string; ciphertext: string; tag: string };
type Envelope = { version: 1; keyId: "vault-v1"; wrappedKey: Sealed; payload: Sealed };
type ReadContext = { nodeId: string; key: Buffer; keyId: string };
type HistoryRow = { record_id: string; revision: number; space_id: string; envelope: string; recorded_at: number;
  evidence_kind: "observed_write" | "migrated_snapshot"; erased_at: number | null };
type SearchPartition = { spaceId: string; state: "building" | "ready" | "budget_limited" | "failed"; index: PersonalSearchIndex | null;
  indexed: number; total: number; lastId: string; used: number; delivered: boolean };

function seal(key: Buffer, bytes: Buffer, aad: string): Sealed {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(aad));
  const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return { algorithm: "A256GCM", nonce: nonce.toString("base64"), ciphertext: ciphertext.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
}
function open(key: Buffer, value: Sealed, aad: string): Buffer {
  if (value.algorithm !== "A256GCM" || Buffer.from(value.nonce, "base64").length !== 12 || Buffer.from(value.tag, "base64").length !== 16) throw new Error("Invalid sealed object");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(value.nonce, "base64"));
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(Buffer.from(value.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(value.ciphertext, "base64")), decipher.final()]);
}
function derive(passphrase: string, salt: string): Promise<Buffer> {
  if (typeof passphrase !== "string" || passphrase.length < 12 || Buffer.byteLength(passphrase) > 1024) throw new ClientError("恢复口令需为 12–1024 字节，建议使用随机长口令");
  return new Promise((resolve, reject) => scrypt(passphrase, Buffer.from(salt, "base64"), 32,
    { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => error ? reject(error) : resolve(key)));
}

/** Offline preflight on an authenticated snapshot. Does not migrate, unlock a
 * running vault, or change its generation. Secrets never enter the receipt. */
export async function verifySnapshotRecoveryPhrase(db:Database.Database,passphrase:string):Promise<boolean>{
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_vault'").get())return false;
  const row=db.prepare("SELECT * FROM personal_vault WHERE singleton=1").get() as (VaultRow&{active_key_id?:string})|undefined;
  if(!row)return false;
  let wrapping:Buffer|undefined,clear:Buffer|undefined;
  try{wrapping=await derive(passphrase,row.salt);const keyId=row.active_key_id??"vault-v1";
    clear=rotationOpen(wrapping,JSON.parse(row.wrapped_key),keyId==="vault-v1"?`${row.node_id}:owner:vault-v1`:JSON.stringify(["anyvia-personal-root-v2",row.node_id,row.owner_id,keyId]),32);
    if(clear.length!==32)throw Error("invalid key");return true;
  }catch{throw new ClientError("资料库口令不正确；尚未切换当前资料",422);}finally{wrapping?.fill(0);clear?.fill(0);}
}

/** Single gateway-owned vault. No key is persisted outside an authenticated recovery envelope. */
export class PersonalVault {
  private key: Buffer | null = null;
  private keyId = "vault-v1";
  private rotationWriterKeyId: string | null = null;
  private state: PersonalVaultStatus["state"] = "locked";
  private attemptGeneration = 0;
  private nextUnlockAt = 0;
  private localTicket: { attempt: number; row: VaultRow; binding: string; deadline: number } | null = null;
  private disposed = false;
  private operationClock: { effective: number; wall: number } | null = null;
  private readonly lockObservers = new Set<() => void>();
  private readonly attachmentObservers = new Set<() => void>();
  private attachmentMutationSequence: number | null = null;
  private readonly searchPartitions = new Map<string, SearchPartition>();
  private searchSnapshot: PersonalRecordSearchSnapshot | null = null;
  private searchQueue: string[] = [];
  private searchHandle: NodeJS.Immediate | null = null;
  private searchUse = 0;
  private readonly searchBudget: number;
  private readonly searchBatch: number;
  private vaultRowStatement: Database.Statement | undefined;
  private searchRowsStatement: Database.Statement | undefined;
  constructor(private readonly db: Database.Database, private readonly now: () => number = Date.now, searchOptions: PersonalSearchOptions = {}) {
    this.searchBudget = searchOptions.budgetBytes ?? personalSearchDefaultBudget;
    this.searchBatch = searchOptions.batchSize ?? 32;
    if (!Number.isSafeInteger(this.searchBudget) || this.searchBudget < 64 * 1024 || this.searchBudget > personalSearchDefaultBudget ||
      !Number.isSafeInteger(this.searchBatch) || this.searchBatch < 1 || this.searchBatch > 32) throw new Error("Invalid personal search options");
    db.function("anyvia_personal_rotation_write_authorized", () => Number(this.rotationWriterKeyId !== null));
    db.function("anyvia_personal_writer_key_id", () => this.rotationWriterKeyId ?? (this.key ? this.keyId : null));
    db.transaction(() => {
      migratePersonalSchema(db);
      migratePersonalKeyRotation(db);
      installPersonalRotationWriteGuards(db);
      db.prepare("UPDATE personal_vault SET vault_generation=vault_generation+1").run();
      db.prepare("UPDATE personal_dispatches SET state='unknown', revision=revision+1 WHERE state='admitted'").run();
    })();
  }
  private row(): VaultRow | undefined {
    this.vaultRowStatement ??= this.db.prepare("SELECT * FROM personal_vault WHERE singleton=1");
    const row = this.vaultRowStatement.get() as VaultRow | undefined;
    // This format's AEAD binds the single node-local Owner. A changed label is
    // corruption, not an owner transfer or a new offline-draft identity.
    if (row && row.owner_id !== "owner") {
      this.clearSearch(); ++this.attemptGeneration; this.key?.fill(0); this.key = null; this.state = "locked";
      throw new ClientError("个人资料库本人身份损坏", 422);
    }
    return row;
  }
  /** Synchronous application boundary. Observe once, before any transaction which may roll back. */
  withObservedTime<T>(action: (effectiveTime: number, wallTime: number) => T, clock: () => number = this.now): T {
    if (action.constructor.name === "AsyncFunction") throw new ClientError("资料时钟事务必须同步执行", 422);
    const invoke = (effective: number, wall: number): T => { const value = action(effective, wall); if (value && typeof (value as {then?:unknown}).then === "function") throw new ClientError("资料时钟事务不能返回 thenable", 422); return value; };
    if (this.operationClock) return invoke(this.operationClock.effective, this.operationClock.wall);
    if (this.disposed || !this.db.open) throw new ClientError("资料库已关闭", 503);
    if (this.db.inTransaction) throw new ClientError("资料时钟必须在外层事务之前观察", 409);
    const wall = clock();
    if (!Number.isSafeInteger(wall) || wall < 0) throw new ClientError("资料时钟不可置信", 409);
    const effective = this.db.transaction(() => {
      const value = Math.max(wall, personalClockFloor(this.db));
      this.db.prepare("UPDATE personal_vault_clock SET high_water=? WHERE singleton=1 AND high_water<?").run(value, value);
      return value;
    }).immediate();
    this.operationClock = { effective, wall };
    try { return invoke(effective, wall); } finally {
      this.operationClock = null;
      // Only committed projection changes invalidate the shared derived cache.
      if (this.searchSnapshot && !this.db.inTransaction) {
        try { if (!this.sameSearchSnapshot(this.searchSnapshot, this.currentSearchSnapshot())) this.clearSearch(); }
        catch { this.clearSearch(); }
      }
      if (this.attachmentMutationSequence !== null && !this.db.inTransaction) {
        const before = this.attachmentMutationSequence; this.attachmentMutationSequence = null;
        const after = (this.db.prepare("SELECT sequence FROM personal_attachment_state").get() as { sequence: number }).sequence;
        if (before !== after) for (const observer of this.attachmentObservers) observer();
      }
    }
  }
  private requireForwardClock(): void {
    if (!this.operationClock || this.operationClock.wall < this.operationClock.effective) throw new ClientError("系统时钟回拨，不能新增或确认资料", 409);
  }
  private timestamp(): number { return this.operationClock?.effective ?? this.now(); }
  /** Prevent a caller from mistaking another connection's rollback for this vault's atomic boundary. */
  usesDatabase(database: Database.Database): boolean { return this.db === database; }
  status(): PersonalVaultStatus {
    const row = this.row();
    // External writers cannot notify this process synchronously; owner polling is another invalidation boundary.
    if (this.searchSnapshot) {
      try { if (!this.sameSearchSnapshot(this.searchSnapshot, this.currentSearchSnapshot())) this.clearSearch(); }
      catch { this.clearSearch(); }
    }
    return { initialized: !!row, state: this.state, nodeId: row?.node_id ?? null, ownerId: row?.owner_id ?? null, authorityEpoch: row?.authority_epoch ?? 0,
      vaultGeneration: row?.vault_generation ?? 0, restrictionSequence: row?.restriction_sequence ?? 0, restoreQuarantined: row?.restore_quarantined === 1 };
  }
  private assertRotationIdle(): void {
    if (this.db.prepare("SELECT 1 FROM personal_key_rotation WHERE phase IN ('prepare','rewrap','verify','activate','retire')").get()) throw new ClientError("个人资料密钥正在轮换，请在轮换页面继续或取消；没有解锁资料。", 423);
  }
  private requireUnlocked(): { row: VaultRow; key: Buffer } {
    this.assertRotationIdle();
    const row = this.row();
    if (row && this.key && this.keyId !== row.active_key_id) { this.clearSearch(); this.key.fill(0); this.key = null; this.state = "locked"; }
    if (this.disposed || !row || !this.key || this.state !== "unlocked") throw new ClientError("请先解锁个人资料库", 423);
    return { row, key: this.key };
  }
  private beginUnlock(): number {
    if (this.disposed) throw new ClientError("资料库已关闭", 503);
    if (this.state !== "locked") throw new ClientError("资料库正在处理或已解锁", 409);
    const time = this.now();
    if (!Number.isSafeInteger(time) || time < 0) throw new ClientError("资料时钟不可置信", 409);
    if (time < this.nextUnlockAt) throw new ClientError("请稍后重试解锁", 429);
    this.nextUnlockAt = time + 1000;
    this.state = "unlocking";
    return ++this.attemptGeneration;
  }
  async initialize(passphrase: string): Promise<PersonalVaultStatus> {
    if (this.row()) throw new ClientError("资料库已存在，请解锁或在新节点恢复", 409);
    const generation = this.beginUnlock();
    const nodeId = randomUUID(), salt = randomBytes(32).toString("base64"), dataKey = randomBytes(32);
    let wrapping: Buffer | undefined;
    try {
      wrapping = await derive(passphrase, salt);
      if (this.disposed || generation !== this.attemptGeneration) throw new ClientError("初始化已取消", 409);
      const wrapped = JSON.stringify(seal(wrapping, dataKey, `${nodeId}:owner:vault-v1`));
      this.withObservedTime(() => this.db.transaction(() => {
        if (this.row()) throw new ClientError("资料库已存在", 409);
        this.db.prepare(`INSERT INTO personal_vault(singleton,schema_version,node_id,owner_id,salt,wrapped_key,authority_epoch,vault_generation)
          VALUES(1,1,?,'owner',?,?,1,1)`).run(nodeId, salt, wrapped);
        this.key = Buffer.from(dataKey); this.state = "unlocked";
        this.put("space", "unified", "unified", 1, "active", { id: "unified", name: "统一空间", revision: 1 });
        this.audit("vault.initialized", nodeId, 1);
      })());
      return this.status();
    } catch (error) {
      if (generation === this.attemptGeneration) { this.key?.fill(0); this.key = null; this.state = "locked"; }
      throw error;
    } finally { wrapping?.fill(0); dataKey.fill(0); }
  }
  async unlock(passphrase: string): Promise<PersonalVaultStatus> {
    this.assertRotationIdle();
    const row = this.row();
    if (!row) throw new ClientError("尚未创建个人资料库", 409);
    const generation = this.beginUnlock();
    let wrapping: Buffer | undefined, clear: Buffer | undefined;
    try {
      wrapping = await derive(passphrase, row.salt);
      clear = rotationOpen(wrapping, JSON.parse(row.wrapped_key), row.active_key_id === "vault-v1" ? `${row.node_id}:owner:vault-v1` : JSON.stringify(["anyvia-personal-root-v2", row.node_id, row.owner_id, row.active_key_id]), 32);
      if (this.disposed || generation !== this.attemptGeneration) throw new ClientError("解锁已取消", 409);
      if (clear.length !== 32) throw new Error("Invalid key");
      this.key = Buffer.from(clear); this.keyId = row.active_key_id; this.state = "unlocked";
      return this.status();
    } catch (error) {
      if (generation === this.attemptGeneration) this.state = "locked";
      if (error instanceof ClientError) throw error;
      throw new ClientError("口令错误或资料库损坏", 422);
    } finally { wrapping?.fill(0); clear?.fill(0); }
  }
  /** Explicit Owner takeover, after independently verifying the source secret.
   * The encrypted node identity stays unchanged; only new authority is enabled.
   * Every old row quarantine and the restored-grant denylist remain intact. */
  async acceptRestoredVault(passphrase:string,expected:PersonalWriteBoundary,establishWitness:(runtimeId:string)=>void):Promise<PersonalVaultStatus>{
    const initial=this.db.transaction(()=>{this.assertOwnerWriteBoundary(expected);return this.requireUnlocked();})(),attempt=this.attemptGeneration;
    if(!initial.row.restore_quarantined)throw new ClientError("资料库不在恢复隔离中",409);
    if(this.now()<this.nextUnlockAt)throw new ClientError("请稍后重试恢复确认",429);
    this.nextUnlockAt=this.now()+1000;
    let wrapping:Buffer|undefined,clear:Buffer|undefined;
    try{
      wrapping=await derive(passphrase,initial.row.salt);
      clear=rotationOpen(wrapping,JSON.parse(initial.row.wrapped_key),initial.row.active_key_id==="vault-v1"?`${initial.row.node_id}:owner:vault-v1`:JSON.stringify(["anyvia-personal-root-v2",initial.row.node_id,initial.row.owner_id,initial.row.active_key_id]),32);
      if(attempt!==this.attemptGeneration||this.disposed||!this.key||clear.length!==this.key.length||!timingSafeEqual(clear,this.key))throw Error("changed");
    }catch{throw new ClientError("恢复口令错误或确认已失效",422);}finally{wrapping?.fill(0);clear?.fill(0);}
    return this.withObservedTime(time=>this.db.transaction(()=>{
      this.assertOwnerWriteBoundary(expected);const {row}=this.requireUnlocked();
      const runtime=this.db.prepare("SELECT id FROM personal_recovery_runtimes WHERE current=1 AND state='staged'").get() as {id:string}|undefined;
      if(!row.restore_quarantined||!runtime)throw new ClientError("恢复准备身份缺失，请重新准备备份",409);
      if(this.db.prepare("SELECT 1 FROM personal_objects o WHERE kind='dispatch_grant' AND NOT EXISTS (SELECT 1 FROM personal_restored_grants r WHERE r.grant_id=o.id)").get())throw new ClientError("旧出站授权隔离不完整",409);
      establishWitness(runtime.id);
      this.db.prepare("INSERT INTO personal_recovery_attention SELECT ?,space_id,revision,object_id FROM personal_attention_policies").run(runtime.id);
      this.db.exec("DELETE FROM personal_attention_policies");
      this.db.prepare("UPDATE personal_recovery_runtimes SET state='active',activated_at=? WHERE id=? AND state='staged'").run(time,runtime.id);
      this.db.exec("UPDATE personal_vault SET restore_quarantined=0,authority_epoch=authority_epoch+1,vault_generation=vault_generation+1 WHERE singleton=1");
      this.audit("vault.restore_accepted_source_freshness_unknown",runtime.id,1);
      return this.status();
    }).immediate());
  }
  /** Scope new singleton configuration away from source-machine history. */
  recoveryRuntimeId():string|null {
    // While a new target is staged, retain the source's most recent namespace
    // for historical reads. Activation selects the new namespace atomically.
    const row=this.db.prepare("SELECT id FROM personal_recovery_runtimes WHERE state='active' ORDER BY current DESC,rowid DESC LIMIT 1").get() as {id:string}|undefined;
    return row?.id??null;
  }
  /** Additional recovery-secret factor for one in-flight credential enrollment. Never unlocks or returns key material. */
  async verifyRecoveryConfirmation(passphrase:string,expected:PersonalWriteBoundary):Promise<void>{
    if(this.db.inTransaction)throw new ClientError("恢复确认不能在未提交事务内运行",409);
    const snapshot=this.withObservedTime(time=>this.db.transaction(()=>{
      this.assertOwnerWriteBoundary(expected);this.requireForwardClock();const {row}=this.requireUnlocked();if(row.restore_quarantined)throw new ClientError("恢复隔离中不能登记认证器",409);
      const throttle=this.db.prepare("SELECT attempts,next_at FROM personal_recovery_confirmation WHERE singleton=1").get() as {attempts:number;next_at:number};
      if(time<throttle.next_at)throw new ClientError("恢复确认过于频繁，请稍后重试",429);
      const attempts=Math.min(throttle.attempts+1,20);this.db.prepare("UPDATE personal_recovery_confirmation SET attempts=?,next_at=? WHERE singleton=1").run(attempts,time+Math.min(300000,1000*2**Math.min(attempts-1,9)));
      return {row,attempt:this.attemptGeneration};
    }).immediate());
    let wrapping:Buffer|undefined,clear:Buffer|undefined;
    try{wrapping=await derive(passphrase,snapshot.row.salt);clear=rotationOpen(wrapping,JSON.parse(snapshot.row.wrapped_key),snapshot.row.active_key_id==="vault-v1"?`${snapshot.row.node_id}:owner:vault-v1`:JSON.stringify(["anyvia-personal-root-v2",snapshot.row.node_id,snapshot.row.owner_id,snapshot.row.active_key_id]),32);
      this.withObservedTime(time=>this.db.transaction(()=>{this.assertOwnerWriteBoundary(expected);this.requireForwardClock();const current=this.requireUnlocked();if(this.disposed||snapshot.attempt!==this.attemptGeneration||current.row.restore_quarantined||current.row.wrapped_key!==snapshot.row.wrapped_key||clear!.length!==current.key.length||!timingSafeEqual(clear!,current.key))throw new ClientError("恢复确认已取消或口令不正确",409);this.db.prepare("UPDATE personal_recovery_confirmation SET attempts=0,next_at=? WHERE singleton=1").run(time+1000);}).immediate());
    }catch(error){if(error instanceof ClientError)throw error;throw new ClientError("恢复口令错误或加密材料损坏",422);}finally{wrapping?.fill(0);clear?.fill(0);}
  }

  /** Internal adapter only; never returned by an HTTP DTO. */
  wrapLocalUnlock(wrapping: Buffer, binding: string): string {
    const { row, key } = this.requireUnlocked();
    if (row.restore_quarantined || wrapping.length !== 32) throw new ClientError("恢复隔离或本机材料无效", 409);
    return JSON.stringify(seal(wrapping, key, binding));
  }
  beginLocalUnlock(binding: string): NonNullable<PersonalVault['localTicket']> {
    this.assertRotationIdle();
    const row = this.row();
    if (!row || row.restore_quarantined || typeof binding !== "string" || binding.length > 512) throw new ClientError("本机解锁不可用", 409);
    const attempt = this.beginUnlock();
    const ticket = Object.freeze({ attempt, row: { ...row }, binding, deadline: performance.now() + 20000 });
    this.localTicket = ticket; return ticket;
  }
  cancelLocalUnlock(ticket: NonNullable<PersonalVault['localTicket']>): void {
    if (this.localTicket !== ticket) return;
    this.localTicket = null; ++this.attemptGeneration;
    this.key?.fill(0); this.key = null; this.state = "locked";
  }
  unlockLocal(wrapping: Buffer, envelope: string, binding: string, commitGuard: () => void): PersonalVaultStatus {
    const ticket = this.beginLocalUnlock(binding);
    try { return this.finishLocalUnlock(ticket, wrapping, envelope, commitGuard); }
    finally { this.cancelLocalUnlock(ticket); }
  }
  finishLocalUnlock(ticket: NonNullable<PersonalVault['localTicket']>, wrapping: Buffer, envelope: string, commitGuard: () => void): PersonalVaultStatus {
    if (this.localTicket !== ticket || this.state !== "unlocking") throw new ClientError("解锁票据已失效", 409);
    const row = ticket.row, binding = ticket.binding;
    const attempt = ticket.attempt; let clear: Buffer | undefined;
    try {
      if (wrapping.length !== 32) throw new Error("Invalid wrapping key");
      clear = open(wrapping, JSON.parse(envelope) as Sealed, binding);
      if (clear.length !== 32) throw new Error("Invalid key");
      const proof = this.db.prepare("SELECT * FROM personal_objects WHERE id='unified' AND kind='space' AND state!='deleted'").get() as ObjectRow | undefined;
      if (!proof) throw new Error("Missing identity proof");
      this.readInContext(proof, { nodeId: row.node_id, key: clear, keyId: row.active_key_id });
      this.withObservedTime(() => this.db.transaction(() => {
        const current = this.row();
        if (this.disposed || attempt !== this.attemptGeneration || !current || current.restore_quarantined || current.node_id !== row.node_id || current.vault_generation !== row.vault_generation || current.owner_id !== row.owner_id || current.authority_epoch !== row.authority_epoch || current.restriction_sequence !== row.restriction_sequence || performance.now() > ticket.deadline) throw new ClientError("解锁已取消", 409);
        commitGuard(); this.audit("vault.local_unlocked", row.node_id, row.vault_generation);
      }).immediate());
      this.key = Buffer.from(clear); this.keyId = row.active_key_id; this.state = "unlocked"; return this.status();
    } catch (error) {
      if (attempt === this.attemptGeneration) this.state = "locked";
      if (error instanceof ClientError) throw error;
      throw new ClientError("本机解锁材料无效或不可用", 422);
    } finally { clear?.fill(0); if (this.localTicket === ticket) this.localTicket = null; }
  }
  lock(): PersonalVaultStatus {
    if (this.localTicket) this.cancelLocalUnlock(this.localTicket);
    for (const observer of this.lockObservers) observer();
    this.clearSearch();
    ++this.attemptGeneration;
    this.state = "locking";
    try {
      this.db.transaction(() => {
        this.db.prepare("UPDATE personal_vault SET vault_generation=vault_generation+1").run();
        this.db.prepare("UPDATE personal_dispatches SET state='cancelled', revision=revision+1 WHERE state='pending'").run();
        if (this.row()) this.audit("vault.locked", "vault", this.row()!.vault_generation);
      })();
    } finally { this.key?.fill(0); this.key = null; this.state = "locked"; }
    return this.status();
  }
  dispose(): void {
    if (this.disposed) return;
    if (this.localTicket) this.cancelLocalUnlock(this.localTicket);
    try {
      // Startup rollback can close SQLite before the outer Gateway cleanup runs.
      if (this.db.open) this.lock();
      else { this.clearSearch(); ++this.attemptGeneration; this.key?.fill(0); this.key = null; this.state = "locked"; }
    } finally { this.disposed = true; }
  }
  private aad(row: Pick<ObjectRow, "id" | "kind" | "space_id" | "revision">, nodeId = this.row()!.node_id): string {
    return JSON.stringify(["anyvia-personal-v1", nodeId, "owner", row.kind, row.id, row.space_id, row.revision]);
  }
  onLock(observer: () => void): () => void { this.lockObservers.add(observer); return () => { this.lockObservers.delete(observer); }; }
  onAttachmentDeletion(observer: () => void): () => void { this.attachmentObservers.add(observer); return () => { this.attachmentObservers.delete(observer); }; }
  attachmentScope(spaceId: string): PersonalVaultStatus { this.requireSpace(spaceId); return this.status(); }
  attachmentWrite(id: string, spaceId: string, revision: number, value: unknown): void {
    this.requireSpace(spaceId);
    if (!this.db.inTransaction) throw new Error("Attachment metadata requires transaction");
    this.put("attachment", id, spaceId, revision, "active", value);
  }
  attachmentRead<T>(id: string, spaceId: string): T {
    this.requireSpace(spaceId);
    const row = this.db.prepare("SELECT * FROM personal_objects WHERE id=? AND space_id=? AND kind='attachment' AND state='active'").get(id, spaceId) as ObjectRow | undefined;
    if (!row) throw new ClientError("附件不存在", 404);
    return this.read<T>(row);
  }
  attachmentErase(id: string): void {
    this.requireUnlocked(); if (!this.db.inTransaction) throw new Error("Attachment deletion requires transaction");
    assertArtifactAttachmentUnreferenced(this.db,this,id);
    erasePersonalDataScope(this.db,this,{attachmentIds:[id]},this.timestamp());
    this.db.prepare("UPDATE personal_objects SET envelope='',state='deleted',revision=revision+1 WHERE id=? AND kind='attachment'").run(id);
    this.restrict("attachment.deleted", id); this.audit("attachment.deleted", id, 1);
  }
  attachmentKeyGeneration(): string { return this.requireUnlocked().row.active_key_id; }
  attachmentKey(binding: string): string {
    const { key, row } = this.requireUnlocked(), dataKey = randomBytes(32);
    try { return JSON.stringify(seal(key, dataKey, JSON.stringify(["attachment-key-v1", row.node_id, "owner", binding]))); }
    finally { dataKey.fill(0); }
  }
  /** Internal ingestion-only negative check; never returns a key, digest or authorization. */
  assertHumanSourceNotErased(registrationId:string,canonical:string):void {const {row,key}=this.requireUnlocked();rejectRotatedErasedHumanSource(this.db,key,{nodeId:row.node_id,ownerId:row.owner_id,keyId:row.active_key_id},registrationId,canonical);}
  attachmentCursor(value: string): string { return createHmac("sha256", this.requireUnlocked().key).update(`attachment-cursor-v1:${value}`).digest("hex"); }
  attachmentCrypt(binding: string, wrapped: string, aad: string, bytes: Buffer, decrypt = false): Buffer {
    const { key, row } = this.requireUnlocked();
    const dataKey = open(key, JSON.parse(wrapped) as Sealed, JSON.stringify(["attachment-key-v1", row.node_id, "owner", binding]));
    try { return decrypt ? open(dataKey, JSON.parse(bytes.toString("utf8")) as Sealed, aad) : Buffer.from(JSON.stringify(seal(dataKey, bytes, aad))); }
    finally { dataKey.fill(0); }
  }
  private put(kind: string, id: string, spaceId: string, revision: number, state: string, value: unknown): void {
    const { key } = this.requireUnlocked();
    const aad = this.aad({ id, kind, space_id: spaceId, revision });
    const dataKey = randomBytes(32), bytes = Buffer.from(JSON.stringify(value));
    try {
      const envelope: Envelope = { version: 1, keyId: "vault-v1", wrappedKey: seal(key, dataKey, `${aad}:key`), payload: seal(dataKey, bytes, aad) };
      const serialized = this.keyId === "vault-v1" ? JSON.stringify(envelope) : sealRotationEnvelope(bytes, key, this.keyId, { nodeId: this.row()!.node_id, ownerId: this.row()!.owner_id, id, kind, spaceId, revision }), time = this.timestamp();
      if (kind === "record") {
        if (!this.db.inTransaction) throw new Error("Record history requires an atomic transaction");
        const previous = this.db.prepare("SELECT first_revision FROM personal_record_versions WHERE record_id=? AND revision=? AND erased_at IS NULL").get(id, revision - 1) as { first_revision: number } | undefined;
        if (revision !== 1 && !previous) throw new ClientError("资料历史不完整", 422);
        this.db.prepare(`INSERT INTO personal_record_versions(record_id,revision,space_id,envelope,recorded_at,first_revision,evidence_kind)
          VALUES(?,?,?,?,?,?,'observed_write')`).run(id, revision, spaceId, serialized, time, previous?.first_revision ?? 1);
      }
      this.db.prepare(`INSERT INTO personal_objects(id,kind,space_id,revision,state,envelope,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,state=excluded.state,envelope=excluded.envelope,updated_at=excluded.updated_at`)
        .run(id, kind, spaceId, revision, state, serialized, time, time);
    } finally { dataKey.fill(0); bytes.fill(0); }
  }
  private read<T>(object: ObjectRow): T {
    const { row, key } = this.requireUnlocked();
    return this.readInContext<T>(object, { nodeId: row.node_id, key, keyId: row.active_key_id });
  }
  /** Only a synchronous read boundary may retain this context; never store it with a partition. */
  private readInContext<T>(object: ObjectRow, context: ReadContext): T {
    let dataKey: Buffer | undefined, bytes: Buffer | undefined;
    try {
      if (context.keyId !== "vault-v1") {
        bytes = openRotationEnvelope(object.envelope, context.key, context.keyId, { nodeId: context.nodeId, ownerId: this.row()!.owner_id, id: object.id, kind: object.kind, spaceId: object.space_id, revision: object.revision });
        return JSON.parse(bytes.toString("utf8")) as T;
      }
      const envelope = JSON.parse(object.envelope) as Envelope;
      if (envelope.version !== 1 || envelope.keyId !== "vault-v1") throw new Error("Unsupported envelope");
      const aad = this.aad(object, context.nodeId);
      dataKey = open(context.key, envelope.wrappedKey, `${aad}:key`);
      bytes = open(dataKey, envelope.payload, aad);
      return JSON.parse(bytes.toString("utf8")) as T;
    } catch { throw new ClientError("加密资料校验失败", 422); }
    finally { dataKey?.fill(0); bytes?.fill(0); }
  }
  /** Internal synchronous rotation activation only; never exposed as an Owner operation. */
  withRotationWriteGuard<T>(keyId: string, action: () => T): T {
    if (!this.db.inTransaction || this.rotationWriterKeyId || this.row()?.active_key_id !== keyId || !this.db.prepare("SELECT 1 FROM personal_key_rotation WHERE phase IN ('activate','retire') AND new_key_id=?").get(keyId)) throw new ClientError("轮换激活写入边界无效", 409);
    this.rotationWriterKeyId = keyId;
    try { return action(); } finally { this.rotationWriterKeyId = null; }
  }
  private audit(operation: string, id: string, revision: number): void {
    this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)").run(operation, id, revision, this.timestamp());
  }
  /** Internal Case storage is scoped independently; its text never creates a Grant. */
  writeCaseObject(spaceId: string, id: string, revision: number, value: unknown): void {
    this.attachmentScope(spaceId);
    if (!this.db.inTransaction || !id || id.length > 200 || !Number.isSafeInteger(revision) || revision < 1) throw new ClientError("事项写入须在领域事务中",409);
    const existing = this.db.prepare("SELECT kind,space_id,revision FROM personal_objects WHERE id=?").get(id) as {kind:string;space_id:string;revision:number}|undefined;
    if (id.startsWith("case-revision:") && existing) throw new ClientError("事项历史版本不可覆盖",409);
    if ((existing && (existing.kind !== "case" || existing.space_id !== spaceId)) || revision !== (existing?.revision ?? 0)+1) throw new ClientError("事项对象版本冲突",409);
    this.put("case",id,spaceId,revision,"active",value);
  }
  eraseCaseObject(spaceId: string, id: string): void {
    this.attachmentScope(spaceId);
    if (!this.db.inTransaction) throw new ClientError("事项擦除需要已有事务",409);
    const result=this.db.prepare("UPDATE personal_objects SET envelope='',state='deleted',revision=revision+1,updated_at=? WHERE id=? AND space_id=? AND kind='case' AND state='active'").run(this.timestamp(),id,spaceId);
    if(result.changes!==1)throw new ClientError("事项擦除对象缺失",409);
  }
  /** Erasure-only authenticated residual read. Never used for authority or ordinary visibility. */
  readCaseObjectForErasure<T>(spaceId: string, id: string): {revision:number;value:T}|null {
    this.attachmentScope(spaceId);
    if (!this.db.inTransaction) throw new ClientError("事项残留读取需要已有事务",409);
    const row=this.db.prepare("SELECT * FROM personal_objects WHERE id=? AND space_id=? AND kind='case' AND envelope<>''").get(id,spaceId) as ObjectRow|undefined;
    return row ? {revision:row.revision,value:this.read<T>(row)} : null;
  }
  /** Caller must first authenticate the residual namespace and aggregate identity in this transaction. */
  eraseCaseObjectResidual(spaceId: string, id: string): void {
    this.attachmentScope(spaceId);
    if (!this.db.inTransaction) throw new ClientError("事项残留擦除需要已有事务",409);
    const result=this.db.prepare("UPDATE personal_objects SET envelope='',state='deleted',revision=revision+1,updated_at=? WHERE id=? AND space_id=? AND kind='case' AND envelope<>''").run(this.timestamp(),id,spaceId);
    if(result.changes!==1)throw new ClientError("事项残留擦除对象缺失",409);
  }
  /** Narrow authenticated Case snapshot for final dispatch checks; never authorizes from metadata alone. */
  caseDispatchState(spaceId: string, id: string): { id:string;spaceId:string;revision:number;state:string;controlGeneration:number;hardConstraintsRevision:number;hardConstraintsCount:number } | null {
    const item = this.readCaseObject<{id:string;spaceId:string;revision:number;state:string;controlGeneration:number;hardConstraintsRevision:number;hardConstraints:unknown}>(spaceId,id);
    if (!item) return null;
    const value=item.value;
    if (!value || value.id!==id || value.spaceId!==spaceId || item.revision!==value.revision ||
      ![value.revision,value.controlGeneration,value.hardConstraintsRevision].every(n=>Number.isSafeInteger(n)&&n>=1) ||
      !["open","active","waiting","paused","closed","abandoned"].includes(value.state) ||
      !Array.isArray(value.hardConstraints) || value.hardConstraints.length>64 ||
      !value.hardConstraints.every(rule=>typeof rule==="string"&&rule.trim().length>0&&Buffer.byteLength(rule,"utf8")<=2048&&!rule.includes("\0")))
      throw new ClientError("事项授权正文身份或规则损坏",422);
    return {id:value.id,spaceId:value.spaceId,revision:value.revision,state:value.state,controlGeneration:value.controlGeneration,hardConstraintsRevision:value.hardConstraintsRevision,hardConstraintsCount:value.hardConstraints.length};
  }
  readCaseObject<T>(spaceId: string, id: string): {revision:number;value:T}|null {
    this.attachmentScope(spaceId);
    const row = this.db.prepare("SELECT * FROM personal_objects WHERE id=? AND space_id=? AND kind='case' AND state='active'").get(id,spaceId) as ObjectRow|undefined;
    return row ? {revision:row.revision,value:this.read<T>(row)} : null;
  }
  /** Internal application storage; never exposed as a generic HTTP write capability. */
  writeServiceObject(kind: "dispatch" | "dispatch_grant" | "dispatch_budget" | "integration", id: string, revision: number, value: unknown): void {
    this.requireUnlocked();
    if (!["dispatch", "dispatch_grant", "dispatch_budget", "integration"].includes(kind) || !id || id.length > 200) throw new ClientError("无效服务对象");
    const existing = this.db.prepare("SELECT kind,revision FROM personal_objects WHERE id=?").get(id) as {kind:string;revision:number}|undefined;
    if ((existing && existing.kind !== kind) || revision !== (existing?.revision ?? 0) + 1) throw new ClientError("服务对象版本冲突", 409);
    this.put(kind, id, "unified", revision, "active", value);
  }
  readServiceObject<T>(kind: "dispatch" | "dispatch_grant" | "dispatch_budget" | "integration", id: string): { revision: number; value: T } | null {
    this.requireUnlocked();
    if (!["dispatch", "dispatch_grant", "dispatch_budget", "integration"].includes(kind)) throw new ClientError("无效服务对象");
    const row = this.db.prepare("SELECT * FROM personal_objects WHERE id=? AND kind=? AND state='active'").get(id,kind) as ObjectRow|undefined;
    return row ? {revision:row.revision,value:this.read<T>(row)} : null;
  }
  private restrict(kind: string, id: string): void {
    const row = this.row()!;
    const result = this.db.prepare("INSERT INTO personal_restrictions(kind,object_id,authority_epoch,created_at) VALUES(?,?,?,?)")
      .run(kind, id, row.authority_epoch + 1, this.timestamp());
    this.db.prepare("UPDATE personal_vault SET authority_epoch=authority_epoch+1, restriction_sequence=?").run(Number(result.lastInsertRowid));
    this.db.prepare("UPDATE personal_dispatches SET state='cancelled', revision=revision+1 WHERE state='pending'").run();
  }
  /** Metadata and its recovery outbox share the caller's ORIGINAL transaction.
   * This does not change global grants, budgets, or confirm a native stop. */
  recordIntegrationMemoryMetadata(id:string,expected:PersonalWriteBoundary):void {
    if(!this.db.inTransaction)throw new ClientError('集成资料登记须在原权威事务中提交',409);
    this.assertOwnerWriteBoundary(expected);
    const item=this.readServiceObject<unknown>('integration',id);if(!item)throw new ClientError('集成资料登记缺失',409);
    capturePersonalIntegrationMetadata(this.db,id,item.revision,item.value,this.timestamp());this.audit('integration.memory.metadata',id,item.revision);
  }
  assertIntegrationMemoryMetadata(id:string,revision:number,value:unknown):void {
    this.requireUnlocked();assertPersonalIntegrationMetadata(this.db,id,revision,value);
  }
  spaces(): PersonalSpace[] {
    this.requireUnlocked();
    return (this.db.prepare("SELECT * FROM personal_objects WHERE kind='space' AND state='active' ORDER BY created_at,id").all() as ObjectRow[])
      .map(row => this.read<PersonalSpace>(row));
  }
  createOwnerSpace(name: string, expected: PersonalWriteBoundary): PersonalSpace {
    return this.withObservedTime(() => this.db.transaction(() => {
      this.assertOwnerWriteBoundary(expected); return this.createSpace(name);
    }).immediate());
  }
  /** Trusted synchronous internal initialization/fixture path. Owner HTTP uses createOwnerSpace. */
  createSpace(name: string): PersonalSpace {
    this.requireUnlocked();
    if (typeof name !== "string" || !name.trim() || name.length > 100) throw new ClientError("空间名称无效");
    const space = { id: randomUUID(), name: name.trim(), revision: 1 };
    this.withObservedTime(() => this.db.transaction(() => { this.put("space", space.id, space.id, 1, "active", space); this.audit("space.created", space.id, 1); })());
    return space;
  }
  private requireSpace(id: string): void {
    this.requireUnlocked();
    if (!this.db.prepare("SELECT 1 FROM personal_objects WHERE kind='space' AND id=? AND state='active'").get(id)) throw new ClientError("空间不存在", 404);
  }
  records(spaceId: string, query = "", includeInactive = false): PersonalRecord[] {
    this.requireSpace(spaceId);
    return this.withObservedTime(time => this.recordsAt(spaceId, query, includeInactive, time));
  }
  /** Bounded current-record lookup for authority checks; never consults the derived search cache. */
  recordsByIds(spaceId: string, ids: string[]): PersonalRecord[] {
    this.requireSpace(spaceId);
    if (!Array.isArray(ids) || ids.length > 100 || ids.some(id => typeof id !== "string" || !id || id.length > 200) || new Set(ids).size !== ids.length) throw new ClientError("资料标识集合无效");
    return this.withObservedTime(time => {
      const read = this.db.prepare("SELECT * FROM personal_objects WHERE id=? AND space_id=? AND kind='record' AND state!='deleted'");
      const records: PersonalRecord[] = [];
      for (const id of ids) {
        const row = read.get(id, spaceId) as ObjectRow | undefined;
        if (!row) continue;
        const record = this.read<PersonalRecord>(row);
        if (record.id !== row.id || record.spaceId !== row.space_id || record.revision !== row.revision || record.state !== row.state || record.updatedAt !== row.updated_at) throw new ClientError("资料身份校验失败", 422);
        if (record.validUntil === null || record.validUntil > time) records.push(record);
      }
      return records;
    });
  }
  private recordsAt(spaceId: string, query: string, includeInactive: boolean, time: number): PersonalRecord[] {
    if (typeof query !== "string" || query.length > 200) throw new ClientError("搜索词过长");
    // Strict vault: decrypt only the selected partition; no persistent plaintext search index.
    return (this.db.prepare("SELECT * FROM personal_objects WHERE kind='record' AND space_id=? AND state!='deleted' ORDER BY updated_at DESC,id").all(spaceId) as ObjectRow[])
      .map(row => this.read<PersonalRecord>(row)).filter(r => (includeInactive || r.validUntil === null || r.validUntil > time) &&
        (!query || `${r.text}\n${r.semanticKey}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())));
  }
  private sourceDigests(input: PersonalRecordInput): Array<{ digest: string; keyId: string }> {
    const { key, row } = this.requireUnlocked();
    const material = JSON.stringify([input.source.namespace, input.source.eventId]);
    const epochs = this.db.prepare("SELECT key_id,envelope,role,is_current,generation FROM personal_source_key_epochs ORDER BY is_current DESC,generation DESC LIMIT 130").all() as Array<{key_id:string;envelope:string;role:string;is_current:number;generation:number}>;
    if (!epochs.length) {
      if (row.active_key_id !== "vault-v1") throw new ClientError("来源删除抑制密钥迁移不完整",422);
      return [{ digest: createHmac("sha256",key).update(material).digest("hex"), keyId: "vault-v1" }];
    }
    if (epochs.length > 129 || epochs.filter(item=>item.is_current===1).length!==1 || epochs[0]?.role!=="source-mac" || epochs.some(item=>!Number.isSafeInteger(item.generation)||item.generation<0)) throw new ClientError("来源删除抑制密钥状态无效",422);
    return epochs.map(epoch => {
      const macKey = rotationOpen(key,JSON.parse(epoch.envelope),JSON.stringify(["anyvia-source-mac-v2",row.node_id,row.owner_id,epoch.key_id,epoch.role,epoch.generation,epoch.is_current]),32);
      try { return { digest: createHmac("sha256",macKey).update(material).digest("hex"),keyId:epoch.key_id }; }
      finally { macKey.fill(0); }
    });
  }
  /** Mandatory external Owner boundary. Never capture a newer status in place of it. */
  assertOwnerWriteBoundary(expected: PersonalWriteBoundary): void {
    if (!this.db.inTransaction) throw new ClientError("资料写入边界须在事务内核验", 409);
    if (!expected || typeof expected !== "object" || Array.isArray(expected) ||
      Object.keys(expected).some(key => !["nodeId", "authorityEpoch", "vaultGeneration", "restrictionSequence"].includes(key)) ||
      typeof expected.nodeId !== "string" || !expected.nodeId || expected.nodeId.length > 200 ||
      ![expected.authorityEpoch, expected.vaultGeneration, expected.restrictionSequence].every(value => Number.isSafeInteger(value) && value >= 0))
      throw new ClientError("缺少或无效的原始资料写入边界", 400);
    const current = this.status();
    if (current.state !== "unlocked") throw new ClientError("请先解锁个人资料库", 423);
    if (current.nodeId !== expected.nodeId || current.authorityEpoch !== expected.authorityEpoch ||
      current.vaultGeneration !== expected.vaultGeneration || current.restrictionSequence !== expected.restrictionSequence)
      throw new ClientError("资料请求的节点或权限代次已变化，请重新核对", 409);
  }
  saveOwnerRecord(input: PersonalRecordInput, expected: PersonalWriteBoundary, edit?: { id: string; revision: number }): PersonalRecord {
    return this.withObservedTime(time => this.db.transaction(() => {
      this.assertOwnerWriteBoundary(expected); this.requireForwardClock();
      return this.saveRecordAt(input, edit, time);
    }).immediate());
  }
  confirmOwnerRecord(spaceId: string, id: string, revision: number, expected: PersonalWriteBoundary): PersonalRecord {
    return this.withObservedTime(time => this.db.transaction(() => {
      this.assertOwnerWriteBoundary(expected); this.requireForwardClock(); this.requireSpace(spaceId);
      return this.confirmRecordAt(spaceId, id, revision, time);
    }).immediate());
  }
  deleteOwnerRecord(spaceId: string, id: string, revision: number, expected: PersonalWriteBoundary): { deleted: string[]; externalRetention: "not_erased" } {
    return this.withObservedTime(time => this.db.transaction(() => {
      this.assertOwnerWriteBoundary(expected); this.requireSpace(spaceId);
      return this.deleteRecordAt(spaceId, id, revision, time);
    }).immediate());
  }
  /** Trusted synchronous internal write, used by Import after its original binding is checked in the same transaction. Not an HTTP entry. */
  saveRecord(input: PersonalRecordInput, edit?: { id: string; revision: number }): PersonalRecord {
    this.requireUnlocked();
    return this.withObservedTime(time => { this.requireForwardClock(); return this.saveRecordAt(input, edit, time); });
  }
  private saveRecordAt(input: PersonalRecordInput, edit: { id: string; revision: number } | undefined, time: number): PersonalRecord {
    validatePersonalRecord(input, time); this.requireSpace(input.spaceId);
    return this.db.transaction(() => {
      const digests = this.sourceDigests(input), digest = digests[0]!.digest;
      const matches = digests.map(item=>this.db.prepare("SELECT record_id,suppressed FROM personal_sources WHERE digest=? AND key_id=?").get(item.digest,item.keyId) as {record_id:string;suppressed:number}|undefined).filter((item):item is {record_id:string;suppressed:number}=>!!item);
      if (matches.some(item=>item.suppressed) || new Set(matches.map(item=>item.record_id)).size>1) throw new ClientError("该旧来源已删除或冲突，不能重新生成资料",409);
      const source = matches[0];
      if (source?.suppressed) throw new ClientError("该旧来源已删除，不能重新生成资料", 409);
      if (source && source.record_id !== edit?.id) {
        const object = this.db.prepare("SELECT * FROM personal_objects WHERE id=? AND kind='record' AND state!='deleted'").get(source.record_id) as ObjectRow | undefined;
        if (!edit && object && object.space_id === input.spaceId) {
          const existing = this.read<PersonalRecord>(object);
          const fields = ["spaceId", "kind", "semanticKey", "text", "purposes", "validUntil", "caseId"] as const;
          const sourceFields = ["namespace", "eventId", "revision", "actor", "derivedFrom"] as const;
          if (fields.every(field => JSON.stringify(existing[field]) === JSON.stringify(input[field])) &&
            sourceFields.every(field => JSON.stringify(existing.source[field]) === JSON.stringify(input.source[field]))) return existing;
        }
        throw new ClientError("该来源已导入；内容不一致时请读取原记录后编辑", 409);
      }
      let previous: ObjectRow | undefined;
      if (edit) {
        previous = this.db.prepare("SELECT * FROM personal_objects WHERE id=? AND kind='record' AND space_id=? AND state!='deleted'").get(edit.id, input.spaceId) as ObjectRow | undefined;
        if (!previous) throw new ClientError("资料不存在", 404);
        if (previous.revision !== edit.revision) throw new ClientError("资料已变化，请重新读取", 409);
        const original = this.read<PersonalRecord>(previous);
        // Editing text cannot detach its deletion lineage. A genuinely new statement is a new record.
        input = { ...input, source: { ...input.source,
          derivedFrom: [...new Set([...original.source.derivedFrom, ...input.source.derivedFrom])] } };
        if (input.source.derivedFrom.length > 100) throw new ClientError("派生来源过多");
      }
      const record: PersonalRecord = { ...input, id: edit?.id ?? randomUUID(), revision: (previous?.revision ?? 0) + 1,
        state: input.source.actor === "owner" && input.source.derivedFrom.length === 0 ? "confirmed" : "candidate",
        createdAt: previous?.created_at ?? time, updatedAt: time };
      const conflicts = this.records(input.spaceId, "", true).filter(r => r.id !== record.id && r.semanticKey === record.semanticKey &&
        r.caseId === record.caseId && r.kind === record.kind && r.purposes.some(p => record.purposes.includes(p)) && r.state === "confirmed" && r.text !== record.text &&
        (r.validUntil === null || r.validUntil > time));
      if (conflicts.length) record.state = "conflicted";
      for (const ancestor of input.source.derivedFrom) {
        const row = this.db.prepare("SELECT state,space_id FROM personal_objects WHERE id=? AND kind='record'").get(ancestor) as {state: string; space_id: string} | undefined;
        if (!row || row.state === "deleted" || row.space_id !== input.spaceId) throw new ClientError("派生来源不存在、已删除或不在此空间", 409);
      }
      if (edit) {
        const lineage = new Map(this.records(input.spaceId, "", true).map(r => [r.id, r.source.derivedFrom]));
        const pending = [...input.source.derivedFrom], visited = new Set<string>();
        while (pending.length) {
          const ancestor = pending.pop()!;
          if (ancestor === edit.id) throw new ClientError("派生来源不能形成循环", 409);
          if (!visited.has(ancestor)) { visited.add(ancestor); pending.push(...(lineage.get(ancestor) ?? [])); }
        }
      }
      this.put("record", record.id, record.spaceId, record.revision, record.state, record);
      this.db.prepare("INSERT INTO personal_sources(digest,record_id,suppressed,key_id) VALUES(?,?,0,?) ON CONFLICT(digest) DO NOTHING").run(digest, record.id, digests[0]!.keyId);
      if (edit) this.restrict("record.changed", record.id);
      this.audit("record.saved", record.id, record.revision);
      return record;
    })();
  }
  /** Trusted synchronous internal write; external Owner calls use confirmOwnerRecord. */
  confirmRecord(spaceId: string, id: string, revision: number): PersonalRecord {
    this.requireSpace(spaceId);
    return this.withObservedTime(time => { this.requireForwardClock(); return this.confirmRecordAt(spaceId, id, revision, time); });
  }
  private confirmRecordAt(spaceId: string, id: string, revision: number, time: number): PersonalRecord {
    return this.db.transaction(() => {
      const object = this.db.prepare("SELECT * FROM personal_objects WHERE id=? AND kind='record' AND space_id=? AND state!='deleted'").get(id, spaceId) as ObjectRow | undefined;
      if (!object) throw new ClientError("资料不存在", 404);
      if (object.revision !== revision) throw new ClientError("资料已变化", 409);
      const record = this.read<PersonalRecord>(object);
      if (this.records(spaceId, "", true).some(other => other.id !== id && other.state === "confirmed" &&
        other.semanticKey === record.semanticKey && other.caseId === record.caseId && other.kind === record.kind &&
        other.purposes.some(p => record.purposes.includes(p)) && other.text !== record.text &&
        (other.validUntil === null || other.validUntil > time))) throw new ClientError("请先编辑或删除冲突资料再确认", 409);
      if (record.validUntil !== null && record.validUntil <= time) throw new ClientError("资料已过期", 409);
      record.state = "confirmed"; record.revision++; record.updatedAt = time;
      this.put("record", id, spaceId, record.revision, record.state, record); this.audit("record.owner_confirmed", id, record.revision);
      return record;
    })();
  }
  /** Trusted synchronous internal write; external Owner calls use deleteOwnerRecord. */
  deleteRecord(spaceId: string, id: string, revision: number): { deleted: string[]; externalRetention: "not_erased" } {
    this.requireSpace(spaceId);
    return this.withObservedTime(time => this.deleteRecordAt(spaceId, id, revision, time));
  }
  private deleteRecordAt(spaceId: string, id: string, revision: number, time: number): { deleted: string[]; externalRetention: "not_erased" } {
    return this.db.transaction(() => {
      const records = this.records(spaceId, "", true), byId = new Map(records.map(r => [r.id, r])), record = byId.get(id);
      if (!record) throw new ClientError("资料不存在", 404);
      if (record.revision !== revision) throw new ClientError("资料已变化", 409);
      const children = new Map<string, string[]>();
      for (const r of records) for (const parent of r.source.derivedFrom) {
        const bucket = children.get(parent);
        if (bucket) bucket.push(r.id); else children.set(parent, [r.id]);
      }
      const deleted = new Set([id]), pending = [id];
      for (let position = 0; position < pending.length; position++) for (const child of children.get(pending[position]!) ?? []) {
        if (!deleted.has(child)) { deleted.add(child); pending.push(child); }
      }
      // Snapshot before reference triggers run, so rollback cannot look like a committed deletion.
      this.attachmentMutationSequence ??= (this.db.prepare("SELECT sequence FROM personal_attachment_state").get() as { sequence: number }).sequence;
      for (const recordId of deleted) {
        this.db.prepare("UPDATE personal_record_versions SET envelope='',erased_at=? WHERE record_id=? AND erased_at IS NULL").run(time, recordId);
        this.db.prepare("UPDATE personal_objects SET envelope='',state='deleted',revision=revision+1,updated_at=? WHERE id=?").run(time, recordId);
        this.db.prepare("UPDATE personal_sources SET suppressed=1 WHERE record_id=?").run(recordId);
        this.restrict("record.deleted", recordId); this.audit("record.deleted", recordId, byId.get(recordId)!.revision + 1);
        const attachments = this.db.prepare("SELECT attachment_id FROM personal_attachment_refs WHERE record_id=?").all(recordId) as Array<{ attachment_id: string }>;
        this.db.prepare("DELETE FROM personal_attachment_refs WHERE record_id=?").run(recordId);
        for (const attachment of attachments) if (!this.db.prepare("SELECT 1 FROM personal_attachment_refs WHERE attachment_id=?").get(attachment.attachment_id)) {
          this.db.prepare("UPDATE personal_attachments SET state='deleted',revision=revision+1 WHERE id=? AND state!='deleted'").run(attachment.attachment_id);
          this.attachmentErase(attachment.attachment_id);
        }
      }
      eraseMandateActivationMaterial(this.db,this,{recordIds:[...deleted]},time);
      erasePersonalDataScope(this.db,this,{recordIds:[...deleted]},time);
      redactPersonalDispatchRecords(this.db, this, [...deleted], time);
      return { deleted: [...deleted], externalRetention: "not_erased" as const };
    })();
  }
  contextPreview(spaceId: string, purpose: string, caseId: string | null): PersonalRecord[] {
    this.requireSpace(spaceId);
    if (!purpose || purpose.length > 100) throw new ClientError("用途无效");
    return this.withObservedTime(time => selectPersonalContext(this.records(spaceId), purpose, caseId, time));
  }
  exportSpace(spaceId: string): { schemaVersion: 1; space: PersonalSpace; records: PersonalRecord[]; recoveryPackage: false } {
    this.requireSpace(spaceId);
    return this.withObservedTime(() => {
      // Compatibility endpoint stays bounded; large spaces use export-content streaming.
      const rows = this.db.prepare("SELECT id FROM personal_objects WHERE space_id=? AND kind='record' AND state!='deleted' LIMIT 101").all(spaceId);
      if (rows.length > 100) throw new ClientError("资料超过单次 JSON 上限，请使用流式导出", 413);
      const result = { schemaVersion: 1 as const, space: this.spaces().find(s => s.id === spaceId)!, records: this.records(spaceId, "", true), recoveryPackage: false as const };
      if (Buffer.byteLength(JSON.stringify(result), "utf8") > 1024 * 1024) throw new ClientError("资料超过单次 JSON 上限，请使用流式导出", 413);
      return result;
    });
  }
  private clearSearch(): void {
    if (this.searchHandle) clearImmediate(this.searchHandle);
    this.searchHandle = null;
    for (const partition of this.searchPartitions.values()) partition.index?.close();
    this.searchPartitions.clear(); this.searchQueue = []; this.searchSnapshot = null;
  }
  private currentSearchSnapshot(): PersonalRecordSearchSnapshot {
    const { row } = this.requireUnlocked();
    const state = this.db.prepare("SELECT change_sequence FROM personal_search_state WHERE singleton=1").get() as { change_sequence: number } | undefined;
    if (!state || !Number.isSafeInteger(state.change_sequence) || state.change_sequence < 0) throw new ClientError("检索变更水位损坏", 422);
    return { nodeId: row.node_id, vaultGeneration: row.vault_generation, restrictionSequence: row.restriction_sequence, changeSequence: state.change_sequence };
  }
  private sameSearchSnapshot(a: PersonalRecordSearchSnapshot | null, b: PersonalRecordSearchSnapshot): boolean {
    return !!a && a.nodeId === b.nodeId && a.vaultGeneration === b.vaultGeneration && a.restrictionSequence === b.restrictionSequence && a.changeSequence === b.changeSequence;
  }
  /** Internal resource evidence only; never contains terms, body, source or key material. */
  searchDiagnostics() {
    return { budgetBytes: this.searchBudget, indexBytes: [...this.searchPartitions.values()].reduce((n, p) => n + (p.index?.bytes() ?? 0), 0),
      reservedBytes: this.searchReserved(), queueLength: this.searchQueue.length,
      partitions: [...this.searchPartitions.values()].map(p => ({ spaceId: p.spaceId, state: p.state, indexed: p.indexed, total: p.total })) };
  }
  private searchReserved(): number { return [...this.searchPartitions.values()].reduce((n, p) => n + (p.index?.reservedBytes() ?? 0), 0); }
  private searchRoom(bytes: number, protectedSpace: string): boolean {
    while (this.searchReserved() + bytes > this.searchBudget) {
      // Abandoned results cannot pin the entire budget indefinitely.
      const candidate = [...this.searchPartitions.values()].filter(p => p.spaceId !== protectedSpace && p.state === "ready").sort((a, b) => a.used - b.used)[0];
      if (!candidate) return false;
      candidate.index?.close(); this.searchPartitions.delete(candidate.spaceId);
    }
    return true;
  }
  private scheduleSearch(): void {
    // Requested rebuilds remain runnable between HTTP polls. Each batch still
    // yields after 32 records/8 ms; lock/dispose explicitly cancels the handle.
    if (!this.searchHandle && this.searchQueue.length) this.searchHandle = setImmediate(() => { this.searchHandle = null; this.buildSearchBatch(); });
  }
  private buildSearchBatch(): void {
    const spaceId = this.searchQueue[0], partition = spaceId ? this.searchPartitions.get(spaceId) : undefined;
    if (!partition) { this.searchQueue.shift(); this.scheduleSearch(); return; }
    try {
      if (!this.sameSearchSnapshot(this.searchSnapshot, this.currentSearchSnapshot())) { this.clearSearch(); return; }
      // Never read an enclosing caller's uncommitted data, including import preview.
      if (this.db.inTransaction) { partition.state = "failed"; partition.index?.close(); partition.index = null; this.searchQueue.shift(); this.scheduleSearch(); return; }
      if (!partition.index) {
        if (!this.searchRoom(64 * 1024, partition.spaceId)) throw new PersonalSearchBudgetError();
        partition.index = new PersonalSearchIndex(this.searchBudget);
      }
      const started = performance.now();
      const unlocked = this.requireUnlocked();
      const context: ReadContext = { nodeId: unlocked.row.node_id, key: unlocked.key, keyId: unlocked.row.active_key_id };
      this.searchRowsStatement ??= this.db.prepare("SELECT * FROM personal_objects WHERE space_id=? AND kind='record' AND state!='deleted' AND id>? ORDER BY id LIMIT ?");
      const rows = this.searchRowsStatement.all(partition.spaceId, partition.lastId, this.searchBatch) as ObjectRow[];
      let transient = 0, processed = 0, lastId = partition.lastId;
      partition.index.batch(() => { for (const row of rows) {
        const record = this.readInContext<PersonalRecord>(row, context);
        if (record.id !== row.id || record.spaceId !== partition.spaceId || record.revision !== row.revision || record.updatedAt !== row.updated_at) throw new Error("Search record identity mismatch");
        // Pending FTS transaction terms are not yet counted in SQLite pages. Reserve the whole batch.
        transient += PersonalSearchIndex.transientBytes(record);
        if (partition.index!.reservedBytes() + transient > this.searchBudget) throw new PersonalSearchBudgetError();
        if (!this.searchRoom(transient, partition.spaceId)) throw new PersonalSearchBudgetError();
        partition.index!.append(record); lastId = row.id; processed++;
        if (performance.now() - started >= 8) break;
      } });
      if (this.searchReserved() > this.searchBudget) throw new PersonalSearchBudgetError();
      partition.lastId = lastId; partition.indexed += processed;
      if (!this.sameSearchSnapshot(this.searchSnapshot, this.currentSearchSnapshot())) { this.clearSearch(); return; }
      if (partition.indexed === partition.total) { partition.state = "ready"; this.searchQueue.shift(); }
      else if (!rows.length) throw new Error("Search snapshot incomplete");
    } catch (error) {
      partition.index?.close(); partition.index = null;
      partition.state = error instanceof PersonalSearchBudgetError ? "budget_limited" : "failed";
      this.searchQueue.shift();
    }
    this.scheduleSearch();
  }
  private searchPartition(spaceId: string): SearchPartition | null {
    const existing = this.searchPartitions.get(spaceId);
    if (existing) return existing;
    if (this.searchPartitions.size >= 64) {
      const idle = [...this.searchPartitions.values()].filter(p => p.state !== "building").sort((a, b) => a.used - b.used)[0];
      if (!idle) return null;
      idle.index?.close(); this.searchPartitions.delete(idle.spaceId);
    }
    const count = this.db.prepare("SELECT COUNT(*) AS total FROM personal_objects WHERE space_id=? AND kind='record' AND state!='deleted'").get(spaceId) as { total: number };
    const partition: SearchPartition = { spaceId, state: "building", index: null, total: count.total, indexed: 0, lastId: "", used: ++this.searchUse, delivered: false };
    this.searchPartitions.set(spaceId, partition); this.searchQueue.push(spaceId); this.scheduleSearch(); return partition;
  }
  rebuildRecordSearch(spaceId: string): PersonalRecordSearchResult {
    this.requireSpace(spaceId);
    if (this.db.inTransaction) throw new ClientError("检索不能在外层事务中构建", 409);
    const partition = this.searchPartitions.get(spaceId); partition?.index?.close(); this.searchPartitions.delete(spaceId);
    this.searchQueue = this.searchQueue.filter(id => id !== spaceId);
    return this.searchRecords({ spaceId });
  }
  searchRecords(input: PersonalRecordSearchInput): PersonalRecordSearchResult {
    if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(k => !["spaceId", "query", "limit", "cursor", "includeInactive"].includes(k))) throw new ClientError("检索参数无效");
    const { spaceId, cursor } = input, query = input.query ?? "", limit = input.limit ?? 20, includeInactive = input.includeInactive ?? true;
    if (typeof spaceId !== "string" || !spaceId || spaceId.length > 200 || typeof query !== "string" || query.length > 200 || query.includes("\0") ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 50 || typeof includeInactive !== "boolean") throw new ClientError("检索参数无效");
    this.requireSpace(spaceId);
    if (this.db.inTransaction) throw new ClientError("检索不能在外层事务中读取或构建", 409);
      const snapshot = this.currentSearchSnapshot(), key = this.requireUnlocked().key;
      const changed = this.searchSnapshot !== null && !this.sameSearchSnapshot(this.searchSnapshot, snapshot);
      if (changed) this.clearSearch();
      this.searchSnapshot = snapshot;
      const normalized = query.toLowerCase();
      const queryDigest = createHmac("sha256", key).update(JSON.stringify(["personal-search-query-v1", normalized, includeInactive])).digest("hex");
      const mac = (value: string) => createHmac("sha256", key).update(`personal-search-cursor-v1:${value}`).digest();
      let after: PersonalSearchHit | null = null;
      if (cursor !== undefined) {
        if (typeof cursor !== "string" || cursor.length > 2048 || !/^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(cursor)) throw new ClientError("检索游标无效", 409);
        const [encoded, signature] = cursor.split(".") as [string, string];
        if (!timingSafeEqual(mac(encoded), Buffer.from(signature, "hex"))) throw new ClientError("检索游标无效", 409);
        let parsed: unknown;
        try { parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")); } catch { throw new ClientError("检索游标无效", 409); }
        if (!Array.isArray(parsed) || parsed.length !== 9 || parsed[0] !== 1 || parsed[1] !== snapshot.nodeId || parsed[2] !== snapshot.vaultGeneration ||
          parsed[3] !== snapshot.restrictionSequence || parsed[4] !== snapshot.changeSequence || parsed[5] !== spaceId || parsed[6] !== queryDigest ||
          !Number.isSafeInteger(parsed[7]) || parsed[7] < 0 || typeof parsed[8] !== "string" || !parsed[8] || parsed[8].length > 200) throw new ClientError("检索游标已失效，请重新读取", 409);
        after = { id: parsed[8], updated: parsed[7], revision: 0 };
      }
      const partition = this.searchPartition(spaceId);
      if (!partition) return { state: "not_ready", spaceId, reason: "budget_limited", progress: null };
      const progress = { indexed: partition.indexed, total: partition.total };
      if (changed) return { state: "not_ready", spaceId, reason: "stale", progress };
      if (partition.state !== "ready" || !partition.index) return { state: "not_ready", spaceId, reason: partition.state === "ready" ? "failed" : partition.state, progress };
      // Readiness contains no body or expiry decision. Observe durable time only before a ready disclosure.
      return this.withObservedTime(time => {
      const result = this.db.transaction((): PersonalRecordSearchResult => {
        if (!this.sameSearchSnapshot(snapshot, this.currentSearchSnapshot())) { this.clearSearch(); return { state: "not_ready", spaceId, reason: "stale", progress: null }; }
        const hits = partition.index!.search(normalized, limit + 1, includeInactive, time, after);
        const records: PersonalRecord[] = [];
        for (const hit of hits.slice(0, limit)) {
          const row = this.db.prepare("SELECT * FROM personal_objects WHERE id=? AND space_id=? AND kind='record' AND state!='deleted'").get(hit.id, spaceId) as ObjectRow | undefined;
          if (!row || row.revision !== hit.revision) { this.clearSearch(); return { state: "not_ready", spaceId, reason: "stale", progress: null }; }
          const record = this.read<PersonalRecord>(row);
          if (record.id !== hit.id || record.revision !== hit.revision || record.spaceId !== spaceId || record.updatedAt !== hit.updated ||
            (!includeInactive && record.validUntil !== null && record.validUntil <= time) || !`${record.text}\n${record.semanticKey}`.toLowerCase().includes(normalized)) throw new ClientError("检索资料身份校验失败", 422);
          records.push(record);
        }
        partition.delivered = true; partition.used = ++this.searchUse; this.scheduleSearch();
        let nextCursor: string | null = null;
        if (hits.length > limit) {
          const last = hits[limit - 1]!;
          const value = Buffer.from(JSON.stringify([1, snapshot.nodeId, snapshot.vaultGeneration, snapshot.restrictionSequence, snapshot.changeSequence, spaceId, queryDigest, last.updated, last.id])).toString("base64url");
          nextCursor = `${value}.${mac(value).toString("hex")}`;
        }
        return { state: "ready", spaceId, records, nextCursor, snapshot };
      })();
      if (!this.sameSearchSnapshot(snapshot, this.currentSearchSnapshot())) { this.clearSearch(); return { state: "not_ready", spaceId, reason: "stale", progress: null }; }
      return result;
    });
  }
  private historyCurrent(spaceId: string, id: string): ObjectRow {
    this.requireUnlocked();
    if (typeof spaceId !== "string" || !spaceId || spaceId.length > 200 || typeof id !== "string" || !id || id.length > 200) throw new ClientError("资料不存在", 404);
    const row = this.db.prepare("SELECT * FROM personal_objects WHERE id=? AND space_id=? AND kind='record' AND state!='deleted'").get(id, spaceId) as ObjectRow | undefined;
    if (!row) throw new ClientError("资料不存在", 404);
    return row;
  }
  /** Metadata only, indexed keyset pagination. History grants no current context or execution authority. */
  recordHistory(spaceId: string, id: string, limit = 20, cursor?: string): PersonalRecordHistory {
    const snapshot = this.currentSearchSnapshot();
    const current = this.historyCurrent(spaceId, id), { key, row: vault } = this.requireUnlocked();
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw new ClientError("历史分页数量无效");
    let highest = current.revision, before: number | null = null;
    const mac = (value: string) => createHmac("sha256", key).update(`personal-history-cursor-v1:${value}`).digest();
    if (cursor !== undefined) {
      if (typeof cursor !== "string" || cursor.length > 2048 || !/^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(cursor)) throw new ClientError("历史游标无效", 409);
      const [encoded, signature] = cursor.split(".") as [string, string];
      if (!timingSafeEqual(mac(encoded), Buffer.from(signature, "hex"))) throw new ClientError("历史游标无效", 409);
      let parsed: unknown;
      try { parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")); } catch { throw new ClientError("历史游标无效", 409); }
      const item = parsed as Record<string, unknown>;
      if (!item || typeof item !== "object" || Array.isArray(item) || Object.keys(item).sort().join(",") !== "before,generation,highest,id,node,restriction,space,v" ||
        item.v !== 1 || item.node !== vault.node_id || item.space !== spaceId || item.id !== id || item.generation !== vault.vault_generation || item.restriction !== vault.restriction_sequence ||
        !Number.isSafeInteger(item.highest) || Number(item.highest) < 1 || Number(item.highest) > current.revision ||
        !Number.isSafeInteger(item.before) || Number(item.before) < 1 || Number(item.before) > Number(item.highest)) throw new ClientError("历史游标已失效，请重新读取", 409);
      highest = Number(item.highest); before = Number(item.before);
    }
    const rows = this.db.prepare(`SELECT revision,recorded_at,evidence_kind FROM personal_record_versions
      WHERE record_id=? AND space_id=? AND erased_at IS NULL AND revision<=? ORDER BY revision DESC LIMIT ?`)
      .all(id, spaceId, Math.min(highest, before === null ? highest : before - 1), limit + 1) as HistoryRow[];
    const start = this.db.prepare("SELECT MIN(revision) AS revision FROM personal_record_versions WHERE record_id=? AND space_id=? AND erased_at IS NULL").get(id, spaceId) as { revision: number | null };
    if (start.revision === null) throw new ClientError("资料历史不完整", 422);
    const entries = rows.slice(0, limit).map(row => ({ revision: row.revision, recordedAt: row.recorded_at, evidenceKind: row.evidence_kind }));
    let nextCursor: string | null = null;
    if (rows.length > limit) {
      const value = Buffer.from(JSON.stringify({ v: 1, node: vault.node_id, space: spaceId, id, generation: vault.vault_generation,
        restriction: vault.restriction_sequence, highest, before: entries.at(-1)!.revision })).toString("base64url");
      nextCursor = `${value}.${mac(value).toString("hex")}`;
    }
    if (!this.sameSearchSnapshot(snapshot, this.currentSearchSnapshot())) throw new ClientError("资料在历史读取期间发生变化，请重新读取", 409);
    return { spaceId, recordId: id, currentRevision: current.revision, highestRevision: highest, historyStartRevision: start.revision,
      earlierVersionsUnavailable: start.revision > 1, entries, nextCursor };
  }
  recordVersion(spaceId: string, id: string, revision: number): PersonalRecordVersion {
    const snapshot = this.currentSearchSnapshot();
    const current = this.historyCurrent(spaceId, id);
    if (!Number.isSafeInteger(revision) || revision < 1) throw new ClientError("历史版本无效");
    if (revision > current.revision) throw new ClientError("历史版本不存在", 404);
    const row = this.db.prepare("SELECT * FROM personal_record_versions WHERE record_id=? AND space_id=? AND revision=? AND erased_at IS NULL").get(id, spaceId, revision) as HistoryRow | undefined;
    if (!row) throw new ClientError("历史版本不存在", 404);
    const record = this.read<PersonalRecord>({ id: row.record_id, revision: row.revision, space_id: row.space_id, envelope: row.envelope,
      kind: "record", state: "historical", created_at: 0, updated_at: row.recorded_at });
    if (record.id !== row.record_id || record.revision !== row.revision || record.spaceId !== row.space_id || record.updatedAt !== row.recorded_at) throw new ClientError("历史身份校验失败", 422);
    if (!this.sameSearchSnapshot(snapshot, this.currentSearchSnapshot())) throw new ClientError("资料在历史读取期间发生变化，请重新读取", 409);
    return { historical: true, record, recordedAt: row.recorded_at, evidenceKind: row.evidence_kind };
  }
}

