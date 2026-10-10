import type {DataAttachmentSubject} from "../../modules/shared/personal-data-media.js";
import type {DeviceMediaUploadGuards, DeviceMediaUploadTicket} from "../../modules/shared/personal-device-media-upload.js";
import { assertNoPersonalRotation } from "./personal-key-rotation-schema.js";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { constants, readSync, readdirSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type Database from "better-sqlite3";
import { setImmediate as yieldImmediate } from "node:timers/promises";
import { assertExistingDedicatedDirectory, assertSafeReadableFile, ensurePrivateDirectory, inspectPersistentPath, writePrivateFileExclusive } from "../../private-fs.js";
import { closeSync, fstatSync, openSync } from "../../windows-private-fs.js";
import { ClientError } from "../../modules/shared/client-error.js";
import { removePrivateAttachmentBlob } from "./personal-attachment-gc.js";
import type { PersonalVault } from "./personal-vault.js";
import type { PersonalAttachment, PersonalAttachmentLinks, PersonalWriteBoundary } from "@anyvia/contracts/types";

type Row = { id: string; space_id: string; revision: number; upload_id: string; state: "pending" | "ready" | "deleted"; blob_id: string | null; created_at: number; chunk_count: number | null };
type Metadata = { uploadBoundary?: PersonalWriteBoundary; info: PersonalAttachment; wrappedKey: string | null; binding: string | null };
export interface AttachmentFile { relativePath: string; byteLength: number; sha256: string }
export interface AttachmentBackupPin { pinId: string; checkpoint: number; restrictionSequence: number; vaultGeneration: number; objects: Array<{ id: string; revision: number; keyId: string; files: AttachmentFile[] }> }
const CHUNK = 1024 * 1024, MAX = 1024 * 1024 * 1024, FRAME_MAX = 2 * CHUNK;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** Pure read inventory for exact verification against a copied SQLite snapshot, including older databases. */
export function attachmentSnapshotInventory(db: Database.Database): Omit<AttachmentBackupPin, "pinId"> {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_attachments'").get()) return { checkpoint: 0, restrictionSequence: 0, vaultGeneration: 0, objects: [] };
  const hasKeyId=(db.pragma("table_info(personal_vault)") as Array<{name:string}>).some(column=>column.name==="active_key_id");
  const state = db.prepare(`SELECT vault_generation,restriction_sequence,${hasKeyId?"active_key_id":"'vault-v1' AS active_key_id"} FROM personal_vault WHERE singleton=1`).get() as { vault_generation: number; restriction_sequence: number;active_key_id:string } | undefined;
  const keyId=state?.active_key_id??"vault-v1";if(keyId!=="vault-v1"&&!/^vault-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(keyId))throw new Error("Invalid backup attachment key generation");
  const checkpoint = (db.prepare("SELECT sequence FROM personal_attachment_state").get() as { sequence: number }).sequence;
  const rows = db.prepare("SELECT * FROM personal_attachments WHERE state='ready' ORDER BY id").all() as Row[];
  const objects = rows.map(row => {
    if (!row.blob_id || !uuid.test(row.blob_id)) throw new Error("Ready attachment missing blob");
    const files = db.prepare("SELECT chunk_index,byte_length,sha256 FROM personal_attachment_files WHERE blob_id=? ORDER BY chunk_index").all(row.blob_id) as Array<{ chunk_index: number; byte_length: number; sha256: string }>;
    if (!Number.isSafeInteger(row.chunk_count) || row.chunk_count! < 0 || row.chunk_count! > 1024 || files.length !== row.chunk_count) throw new Error("Incomplete attachment manifest");
    return { id: row.id, revision: row.revision, keyId, files: files.map((file, index) => {
      if (file.chunk_index !== index || file.byte_length < 1 || file.byte_length > FRAME_MAX || !/^[a-f0-9]{64}$/.test(file.sha256)) throw new Error("Invalid attachment manifest");
      return { relativePath: `${row.blob_id}/${file.chunk_index}.chunk`, byteLength: file.byte_length, sha256: file.sha256 };
    }) };
  });
  return { checkpoint, restrictionSequence: state?.restriction_sequence ?? 0, vaultGeneration: state?.vault_generation ?? 0, objects };
}
/** Call inside the same IMMEDIATE transaction which serializes the database snapshot. No unlock or generation mutation. */
export function attachmentBackupManifest(db: Database.Database, pinId: string): AttachmentBackupPin {
  if (!db.inTransaction || !/^[A-Za-z0-9_-]{1,128}$/.test(pinId)) throw new Error("Backup pin requires snapshot transaction and valid ID");
  assertNoPersonalRotation(db);
  const inventory = attachmentSnapshotInventory(db);
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_attachment_pins'").get()) return { pinId, ...inventory };
  if (db.prepare("SELECT 1 FROM personal_attachment_pins WHERE pin_id=?").get(pinId)) throw new ClientError("备份pin已存在", 409);
  const rows = db.prepare("SELECT blob_id FROM personal_attachments WHERE state='ready'").all() as Array<{ blob_id: string }>;
  for (const row of rows) db.prepare("INSERT INTO personal_attachment_pins VALUES(?,?)").run(pinId, row.blob_id);
  return { pinId, ...inventory };
}
export function releaseAttachmentBackupPin(db: Database.Database, pinId: string): void {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(pinId)) throw new Error("Invalid backup pin ID");
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_attachment_pins'").get()) return;
  db.prepare("DELETE FROM personal_attachment_pins WHERE pin_id=?").run(pinId);
}

/** Immutable chunk files contain only authenticated ciphertext. The vault retains the only wrapping key. */
export class PersonalAttachments {
  private readonly active = new Map<string, AbortController>();
  private uploads = 0;
  private downloads = 0;
  private disposed = false;
  private readonly uploadCompletions = new Set<Promise<void>>();
  private readonly downloadStreams = new Set<AsyncGenerator<Buffer, void, unknown>>();
  private readonly unobserve: () => void;
  private readonly unobserveDeletion: () => void;
  constructor(private readonly db: Database.Database, private readonly vault: PersonalVault, readonly rootDirectory: string) {
    if (!vault.usesDatabase(db)) throw new Error("Attachments must share vault database");
    if (!isAbsolute(rootDirectory)) throw new Error("Attachment directory must be absolute");
    if (inspectPersistentPath(rootDirectory).exists) assertExistingDedicatedDirectory(rootDirectory);
    this.unobserve = vault.onLock(() => this.stopStreams());
    this.unobserveDeletion = vault.onAttachmentDeletion(() => { this.stopStreams(); this.collectGarbage(); });
  }
  private stopStreams(): void {
    for (const controller of this.active.values()) controller.abort();
    for (const stream of this.downloadStreams) void stream.return().catch(() => undefined);
  }
  private audit(operation: string, id: string, revision: number, time: number): void {
    this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)").run(operation, id, revision, time);
  }
  async dispose(): Promise<void> {
    this.disposed = true; this.unobserve(); this.unobserveDeletion();
    for (const controller of this.active.values()) controller.abort();
    await Promise.all([...this.uploadCompletions, ...[...this.downloadStreams].map(stream => stream.return().catch(() => undefined))]);
  }
  usesDatabase(db:unknown){return db===this.db;}
  diagnostics() { return { uploads: this.uploads, downloads: this.downloads, reservedBufferBytes: (this.uploads + this.downloads) * 32 * CHUNK, maximumReservedBufferBytes: 128 * CHUNK }; }
  private scope(spaceId: string) {
    if (this.disposed) throw new ClientError("附件服务已关闭", 503);
    return this.vault.attachmentScope(spaceId);
  }
  private row(spaceId: string, id: string, revision?: number): Row {
    this.scope(spaceId);
    const row = this.db.prepare("SELECT * FROM personal_attachments WHERE id=? AND space_id=? AND state!='deleted'").get(id, spaceId) as Row | undefined;
    if (!row) throw new ClientError("附件不存在", 404);
    if (revision !== undefined && (!Number.isSafeInteger(revision) || row.revision !== revision)) throw new ClientError("附件版本已变化", 409);
    return row;
  }
  private metadata(row: Row): Metadata {
    const value = this.vault.attachmentRead<Metadata>(row.id, row.space_id);
    if (value.info.id !== row.id || value.info.spaceId !== row.space_id || value.info.revision !== row.revision || value.info.state !== row.state) throw new ClientError("附件身份校验失败", 422);
    return value;
  }
  private directory(blob: string): string { if (!uuid.test(blob)) throw new ClientError("附件路径损坏", 422); return join(this.rootDirectory, blob); }
  private path(blob: string, index: number): string { if (!Number.isInteger(index) || index < 0 || index > 1023) throw new ClientError("附件块编号损坏", 422); return join(this.directory(blob), `${index}.chunk`); }
  private frozenUploadBoundary(): PersonalWriteBoundary {
    const status=this.vault.status(); if(status.state!=="unlocked"||!status.nodeId)throw new ClientError("请先解锁",423);
    return {nodeId:status.nodeId,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
  }
  private checkUploadBoundary(expected: PersonalWriteBoundary | undefined): void {
    const current=this.frozenUploadBoundary();
    if(!expected||Object.keys(current).some(key=>current[key as keyof PersonalWriteBoundary]!==expected[key as keyof PersonalWriteBoundary]))throw new ClientError("上传会话已失效，请以新上传标识重新准备",409);
  }
  prepareOwnerUpload(input: Parameters<PersonalAttachments["prepareUpload"]>[0], expected: PersonalWriteBoundary): PersonalAttachment {
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{this.vault.assertOwnerWriteBoundary(expected);return this.prepareUpload(input);}).immediate());
  }
  uploadOwner(spaceId:string,id:string,revision:number,source:AsyncIterable<Uint8Array>,expected:PersonalWriteBoundary,signal?:AbortSignal):Promise<PersonalAttachment>{
    this.vault.withObservedTime(()=>this.db.transaction(()=>this.vault.assertOwnerWriteBoundary(expected)).immediate());
    return this.upload(spaceId,id,revision,source,signal,expected);
  }
  deleteOwner(spaceId:string,id:string,revision:number,expected:PersonalWriteBoundary):ReturnType<PersonalAttachments["delete"]>{
    // delete() performs native GC only after its durable deletion transaction.
    if(expected===undefined)throw new ClientError("缺少原始附件删除边界",400);
    return this.delete(spaceId,id,revision,expected);
  }
  linkOwner(spaceId:string,id:string,revision:number,recordId:string,recordRevision:number,expected:PersonalWriteBoundary):void{
    this.vault.withObservedTime(()=>this.db.transaction(()=>{this.vault.assertOwnerWriteBoundary(expected);this.link(spaceId,id,revision,recordId,recordRevision);}).immediate());
  }
  unlinkOwner(spaceId:string,id:string,revision:number,recordId:string,recordRevision:number,expected:PersonalWriteBoundary):void{
    this.vault.withObservedTime(()=>this.db.transaction(()=>{this.vault.assertOwnerWriteBoundary(expected);this.unlink(spaceId,id,revision,recordId,recordRevision);}).immediate());
  }
  prepareUpload(input: { spaceId: string; fileName: string; mimeType: string; byteLength: number; uploadId: string }): PersonalAttachment {
    if (!input || typeof input.spaceId !== "string" || typeof input.uploadId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(input.uploadId) ||
      typeof input.fileName !== "string" || !input.fileName.trim() || input.fileName.length > 255 || [...input.fileName].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 || (c.length === 1 && c.charCodeAt(0) >= 0xd800 && c.charCodeAt(0) <= 0xdfff) || c === "/" || c === "\\") ||
      typeof input.mimeType !== "string" || input.mimeType.length > 200 || !/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(input.mimeType) ||
      !Number.isSafeInteger(input.byteLength) || input.byteLength < 0 || input.byteLength > MAX) throw new ClientError("附件名称、类型或大小无效");
    this.scope(input.spaceId);
    ensurePrivateDirectory(this.rootDirectory);
    return this.vault.withObservedTime(time => this.db.transaction(() => {
      const existing = this.db.prepare("SELECT * FROM personal_attachments WHERE upload_id=?").get(input.uploadId) as Row | undefined;
      if (existing) {
        if (existing.state === "deleted" || existing.space_id !== input.spaceId) throw new ClientError("上传标识已使用", 409);
        const existingMetadata = this.metadata(existing); if(existing.state==="pending")this.checkUploadBoundary(existingMetadata.uploadBoundary); const info = existingMetadata.info;
        if (info.fileName !== input.fileName || info.mimeType !== input.mimeType || info.byteLength !== input.byteLength) throw new ClientError("上传标识内容不同", 409);
        return info;
      }
      const info: PersonalAttachment = { id: randomUUID(), spaceId: input.spaceId, revision: 1, fileName: input.fileName, mimeType: input.mimeType,
        byteLength: input.byteLength, sha256: null, createdAt: time, state: "pending" };
      this.db.prepare("INSERT INTO personal_attachments(id,space_id,revision,upload_id,state,blob_id,created_at) VALUES(?,?,?,?,?,?,?)").run(info.id, info.spaceId, 1, input.uploadId, "pending", null, time);
      this.vault.attachmentWrite(info.id, info.spaceId, 1, { info, wrappedKey: null, binding: null, uploadBoundary: this.frozenUploadBoundary() } satisfies Metadata);
      this.audit("attachment.prepared", info.id, 1, time);
      return info;
    }).immediate());
  }
  private aad(binding: string, index: number, size: number) { return JSON.stringify(["attachment-chunk-v1", binding, index, size, Math.ceil(size / CHUNK), Math.min(CHUNK, Math.max(0, size - index * CHUNK))]); }
  async upload(spaceId: string, id: string, revision: number, source: AsyncIterable<Uint8Array>, signal?: AbortSignal, expected?: PersonalWriteBoundary, media?: {guards:DeviceMediaUploadGuards;ticket:DeviceMediaUploadTicket;commit(info:PersonalAttachment):void}): Promise<PersonalAttachment> {
    media?.guards.assertCurrent(media.ticket);
    const row = this.row(spaceId, id, revision), meta = this.metadata(row), initial = this.scope(spaceId);
    this.checkUploadBoundary(meta.uploadBoundary);
    if (row.state !== "pending" || this.active.has(`upload:${id}`)) throw new ClientError("附件已上传或正在上传", 409);
    if (this.uploads >= 2) throw new ClientError("附件上传繁忙", 429);
    // Perform fallible cryptographic/allocation setup before reserving any lifecycle resources.
    const blob = randomUUID(), keyId=this.vault.attachmentKeyGeneration(), binding = JSON.stringify([initial.nodeId, "owner", spaceId, id, revision, blob, ...(keyId==="vault-v1"?[]:[keyId])]);
    const wrappedKey = this.vault.attachmentKey(binding), buffer = Buffer.alloc(CHUNK), digest = createHash("sha256"), files: Array<{ index: number; bytes: number; hash: string }> = [];
    const controller = new AbortController(), abort = () => controller.abort(); signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) controller.abort(); this.active.set(`upload:${id}`, controller); this.uploads++;
    let complete!: () => void; const completion = new Promise<void>(resolve => { complete = resolve; }); this.uploadCompletions.add(completion);
    let used = 0, total = 0, committed = false, sourceEnded = false;
    let iterator: AsyncIterator<Uint8Array> | undefined;
    const guard = () => {
      media?.guards.assertCurrent(media.ticket);
      this.checkUploadBoundary(meta.uploadBoundary);
      const status = this.scope(spaceId);
      const current = this.row(spaceId, id, revision);
      if (controller.signal.aborted || status.vaultGeneration !== initial.vaultGeneration || status.restrictionSequence !== initial.restrictionSequence || current.state !== "pending" || current.blob_id !== blob) throw new ClientError("附件上传已中止，请重新上传", 409);
    };
    const flush = async () => {
      guard(); const index = files.length, clear = buffer.subarray(0, used);
      const encrypted = this.vault.attachmentCrypt(binding, wrappedKey, this.aad(binding, index, meta.info.byteLength), clear);
      try { writePrivateFileExclusive(this.path(blob, index), encrypted); files.push({ index, bytes: encrypted.length, hash: hash(encrypted) }); }
      finally { encrypted.fill(0); clear.fill(0); }
      used = 0; await yieldImmediate(); guard();
    };
    try {
      this.vault.withObservedTime(()=>this.db.transaction(() => {
        media?.guards.assertCurrent(media.ticket);
        if(expected!==undefined)this.vault.assertOwnerWriteBoundary(expected);
        this.checkUploadBoundary(meta.uploadBoundary);
        if (this.row(spaceId, id, revision).state !== "pending") throw new ClientError("附件已上传", 409);
        this.db.prepare("UPDATE personal_attachments SET blob_id=? WHERE id=?").run(blob, id);
      }).immediate());
      guard(); ensurePrivateDirectory(this.directory(blob));
      iterator = source[Symbol.asyncIterator]();
      while (true) {
        const next = await new Promise<IteratorResult<Uint8Array>>((resolve, reject) => {
          const cancel = () => { controller.signal.removeEventListener("abort", cancel); reject(new ClientError("附件上传已中止", 409)); };
          if (controller.signal.aborted) { cancel(); return; }
          controller.signal.addEventListener("abort", cancel, { once: true });
          Promise.resolve().then(() => {
            if (controller.signal.aborted) throw new ClientError("附件上传已中止", 409);
            return iterator!.next();
          }).then(value => { controller.signal.removeEventListener("abort", cancel); resolve(value); }, error => { controller.signal.removeEventListener("abort", cancel); reject(error); });
        });
        if (next.done) { sourceEnded = true; break; } const incoming = next.value;
        guard(); if (!(incoming instanceof Uint8Array) || incoming.byteLength > 2 * CHUNK) throw new ClientError("上传块过大", 413);
        if (total + incoming.byteLength > meta.info.byteLength) throw new ClientError("附件长度不匹配", 413);
        media?.guards.accept(media.ticket,incoming);
        for (let offset = 0; offset < incoming.byteLength;) {
          const n = Math.min(CHUNK - used, incoming.byteLength - offset), part = incoming.subarray(offset, offset + n);
          buffer.set(part, used); digest.update(part); used += n; total += n; offset += n;
          if (used === CHUNK) await flush();
        }
      }
      if (total !== meta.info.byteLength) throw new ClientError("附件长度不匹配", 400);
      if (used) await flush(); guard();
      media?.guards.verify(media.ticket);
      const info: PersonalAttachment = { ...meta.info, state: "ready", sha256: digest.digest("hex") };
      this.vault.withObservedTime(time => this.db.transaction(() => {
        if(expected!==undefined)this.vault.assertOwnerWriteBoundary(expected);
        guard();
        media?.guards.beforeCommit(media.ticket);
        this.db.prepare("UPDATE personal_attachments SET state='ready',blob_id=?,chunk_count=? WHERE id=?").run(blob, files.length, id);
        for (const file of files) this.db.prepare("INSERT INTO personal_attachment_files VALUES(?,?,?,?)").run(blob, file.index, file.bytes, file.hash);
        this.vault.attachmentWrite(id, spaceId, revision, { info, wrappedKey, binding, uploadBoundary: meta.uploadBoundary! } satisfies Metadata);
        media?.commit(info);
        this.audit("attachment.stored", id, revision, time);
      }).immediate()); committed = true; return info;
    } finally {
      // A stalled async generator may never settle return(). Signal cleanup without letting it hold vault disposal.
      if (!sourceEnded && iterator?.return) {
        try { void Promise.resolve(iterator.return()).catch(() => undefined); } catch { /* The original operation still fails; transport owns socket cleanup. */ }
      }
      media?.guards.close(media.ticket);
      buffer.fill(0); this.uploads--; this.active.delete(`upload:${id}`); signal?.removeEventListener("abort", abort);
      try { if (!committed) this.removeBlob(blob); } finally { this.uploadCompletions.delete(completion); complete(); }
    }
  }
  private readFrame(blob: string, index: number, expected: number): Buffer {
    const path = this.path(blob, index); assertSafeReadableFile(path);
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = fstatSync(fd); if (!stat.isFile() || stat.size !== expected || expected > FRAME_MAX || expected < 1) throw new ClientError("附件块大小损坏", 422);
      const bytes = Buffer.alloc(expected); let offset = 0;
      while (offset < expected) { const n = readSync(fd, bytes, offset, expected - offset, offset); if (!n) throw new ClientError("附件块截断", 422); offset += n; }
      if (fstatSync(fd).size !== expected) throw new ClientError("附件块发生变化", 422); return bytes;
    } finally { closeSync(fd); }
  }
  /** Metadata-only exact subject check for the existing dual DataAccess grants. */
  inspectReady(spaceId:string,id:string,revision:number):PersonalAttachment {
    const row=this.row(spaceId,id,revision),meta=this.metadata(row);
    if(row.state!=="ready"||!row.blob_id||!meta.binding||!meta.wrappedKey||!meta.info.sha256)throw new ClientError("附件尚未上传完成",409);
    return structuredClone(meta.info);
  }
  dataSubject(spaceId:string,subject:DataAttachmentSubject){
    const row=this.row(spaceId,subject.id,subject.revision),meta=this.metadata(row);
    if(row.state!=="ready"||!row.blob_id||!meta.binding||!meta.wrappedKey||meta.info.sha256!==subject.sha256||meta.info.byteLength!==subject.byteLength||meta.info.mimeType!==subject.mimeType)throw new ClientError("附件资料主体已变化",409);
    return structuredClone(subject);
  }
  download(spaceId: string, id: string, revision: number): { info: PersonalAttachment; body: AsyncIterable<Buffer>; signal: AbortSignal } {
    const row = this.row(spaceId, id, revision), meta = this.metadata(row), initial = this.scope(spaceId);
    if (this.downloads >= 2) throw new ClientError("附件下载繁忙", 429);
    if (row.state !== "ready" || !row.blob_id || !meta.binding || !meta.wrappedKey) throw new ClientError("附件尚未上传完成", 409);
    // The generator outlives this synchronous admission method and retains its service instance.
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this, blob = row.blob_id, binding = meta.binding, wrapped = meta.wrappedKey, controller = new AbortController();
    async function* generate(): AsyncGenerator<Buffer, void, unknown> {
      if (self.downloads >= 2) throw new ClientError("附件下载繁忙", 429);
      self.downloadStreams.add(body);
      const token = randomUUID(); self.active.set(token, controller); self.downloads++;
      const guard = () => { const status = self.scope(spaceId); if (controller.signal.aborted || status.vaultGeneration !== initial.vaultGeneration || status.restrictionSequence !== initial.restrictionSequence || self.row(spaceId, id, revision).blob_id !== blob) throw new ClientError("附件下载已中止", 409); };
      const digest = createHash("sha256"); let total = 0;
      try {
        guard();
        const files = self.db.prepare("SELECT chunk_index,byte_length,sha256 FROM personal_attachment_files WHERE blob_id=? ORDER BY chunk_index").all(blob) as Array<{ chunk_index: number; byte_length: number; sha256: string }>;
        if (files.length !== Math.ceil(meta.info.byteLength / CHUNK)) throw new ClientError("附件清单不完整", 422);
        for (let index = 0; index < files.length; index++) {
          guard(); const file = files[index]!; if (file.chunk_index !== index) throw new ClientError("附件块序号不完整", 422);
          const frame = self.readFrame(blob, index, file.byte_length); let clear: Buffer | undefined;
          try {
            if (hash(frame) !== file.sha256) throw new ClientError("附件密文摘要不匹配", 422);
            clear = self.vault.attachmentCrypt(binding, wrapped, self.aad(binding, index, meta.info.byteLength), frame, true);
            if (clear.length !== Math.min(CHUNK, meta.info.byteLength - total)) throw new ClientError("附件正文长度不匹配", 422);
            total += clear.length; digest.update(clear); guard();
            // Ownership transfers to the backpressured consumer; wiping after yield would corrupt queued HTTP buffers.
            const authenticated = clear; clear = undefined; yield authenticated;
          } finally { frame.fill(0); clear?.fill(0); }
          await yieldImmediate();
        }
        guard(); if (total !== meta.info.byteLength || digest.digest("hex") !== meta.info.sha256) throw new ClientError("附件正文摘要不匹配", 422);
      } finally { self.downloads--; self.active.delete(token); self.downloadStreams.delete(body); }
    }
    const body = generate();
    return { info: meta.info, body, signal: controller.signal };
  }
  list(spaceId: string, limit = 20, cursor?: string): { attachments: PersonalAttachment[]; nextCursor: string | null } {
    const status = this.scope(spaceId); if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw new ClientError("分页数量无效");
    const sequence = (this.db.prepare("SELECT sequence FROM personal_attachment_state").get() as { sequence: number }).sequence;
    let after = "";
    if (cursor) {
      if (cursor.length > 2048 || !/^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(cursor)) throw new ClientError("附件游标无效", 409);
      const [encoded, signature] = cursor.split(".") as [string, string];
      if (!timingSafeEqual(Buffer.from(this.vault.attachmentCursor(encoded), "hex"), Buffer.from(signature, "hex"))) throw new ClientError("附件游标无效", 409);
      let parsed: unknown; try { parsed = JSON.parse(Buffer.from(encoded, "base64url").toString()); } catch { throw new ClientError("附件游标无效", 409); }
      if (!Array.isArray(parsed) || parsed.length !== 5 || parsed[0] !== spaceId || parsed[1] !== status.vaultGeneration || parsed[2] !== status.restrictionSequence || parsed[3] !== sequence || typeof parsed[4] !== "string") throw new ClientError("附件游标已失效", 409);
      after = parsed[4];
    }
    const rows = this.db.prepare("SELECT * FROM personal_attachments WHERE space_id=? AND state!='deleted' AND id>? ORDER BY id LIMIT ?").all(spaceId, after, limit + 1) as Row[];
    const value = rows.length > limit ? Buffer.from(JSON.stringify([spaceId, status.vaultGeneration, status.restrictionSequence, sequence, rows[limit - 1]!.id])).toString("base64url") : null;
    return { attachments: rows.slice(0, limit).map(row => this.metadata(row).info), nextCursor: value ? `${value}.${this.vault.attachmentCursor(value)}` : null };
  }
  delete(spaceId: string, id: string, revision: number, expected?: PersonalWriteBoundary): { deleted: true; storageDisposition: "removed" | "retained_by_pin" | "retained_for_safety"; externalRetention: "not_erased" } {
    const row = this.row(spaceId, id, revision);
    this.vault.withObservedTime(() => this.db.transaction(() => {
      if(expected!==undefined)this.vault.assertOwnerWriteBoundary(expected);
      this.row(spaceId, id, revision); this.db.prepare("DELETE FROM personal_attachment_refs WHERE attachment_id=?").run(id);
      this.db.prepare("UPDATE personal_attachments SET state='deleted',revision=revision+1 WHERE id=?").run(id); this.vault.attachmentErase(id);
    }).immediate());
    this.stopStreams();
    const pinned = !!row.blob_id && !!this.db.prepare("SELECT 1 FROM personal_attachment_pins WHERE blob_id=?").get(row.blob_id);
    const disposition = pinned ? "retained_by_pin" : row.blob_id ? this.removeBlob(row.blob_id) : "removed";
    return { deleted: true, storageDisposition: disposition, externalRetention: "not_erased" };
  }
  link(spaceId: string, id: string, revision: number, recordId: string, recordRevision: number): void {
    this.vault.withObservedTime(time => this.db.transaction(() => {
      this.row(spaceId, id, revision);
      this.linkRecord(spaceId, recordId, recordRevision);
      if (this.db.prepare("INSERT INTO personal_attachment_refs VALUES(?,?) ON CONFLICT DO NOTHING").run(recordId, id).changes) this.audit("attachment.linked", id, revision, time);
    }).immediate());
  }
  unlink(spaceId: string, id: string, revision: number, recordId: string, recordRevision: number): void {
    this.vault.withObservedTime(time => this.db.transaction(() => {
      this.row(spaceId, id, revision);
      this.linkRecord(spaceId, recordId, recordRevision);
      if (this.db.prepare("DELETE FROM personal_attachment_refs WHERE record_id=? AND attachment_id=?").run(recordId, id).changes) this.audit("attachment.unlinked", id, revision, time);
    }).immediate());
  }
  private linkRecord(spaceId: string, recordId: string, recordRevision: number): void {
    if (typeof recordId !== "string" || !recordId || recordId.length > 200 || !Number.isSafeInteger(recordRevision) || recordRevision < 1) throw new ClientError("资料标识或版本无效");
    const record = this.db.prepare("SELECT revision FROM personal_objects WHERE id=? AND space_id=? AND kind='record' AND state!='deleted'").get(recordId, spaceId) as { revision: number } | undefined;
    if (!record || record.revision !== recordRevision) throw new ClientError("资料版本已变化或不存在", 409);
  }
  /** Current labels for explicit Owner attachment management, including inactive records. This grants no context eligibility. */
  getLinks(spaceId: string, id: string, revision: number, limit = 20, cursor?: string): PersonalAttachmentLinks {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw new ClientError("分页数量无效");
    if (this.db.inTransaction) throw new ClientError("附件关联查询不能读取未提交事务", 409);
    this.row(spaceId, id, revision);
    const watermark = () => {
      const status = this.scope(spaceId), attachments = this.db.prepare("SELECT sequence FROM personal_attachment_state").get() as { sequence: number },
        records = this.db.prepare("SELECT change_sequence FROM personal_search_state").get() as { change_sequence: number };
      return ["attachment-links-v1", status.nodeId, status.vaultGeneration, status.restrictionSequence, attachments.sequence, records.change_sequence, spaceId, id, revision];
    };
    const result = this.db.transaction(() => {
      const binding = watermark(); let after = "";
      if (cursor !== undefined) {
        if (typeof cursor !== "string" || cursor.length > 2048 || !/^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(cursor)) throw new ClientError("附件关联游标无效", 409);
        const [encoded, signature] = cursor.split(".") as [string, string];
        if (!timingSafeEqual(Buffer.from(this.vault.attachmentCursor(encoded), "hex"), Buffer.from(signature, "hex"))) throw new ClientError("附件关联游标无效", 409);
        let parsed: unknown; try { parsed = JSON.parse(Buffer.from(encoded, "base64url").toString()); } catch { throw new ClientError("附件关联游标无效", 409); }
        if (!Array.isArray(parsed) || parsed.length !== binding.length + 1 || JSON.stringify(parsed.slice(0, -1)) !== JSON.stringify(binding) || typeof parsed.at(-1) !== "string" || !(parsed.at(-1) as string).length || (parsed.at(-1) as string).length > 200) throw new ClientError("附件关联游标已失效", 409);
        after = parsed.at(-1) as string;
      }
      const refs = this.db.prepare(`SELECT r.id,r.revision FROM personal_attachment_refs a JOIN personal_objects r ON r.id=a.record_id
        WHERE a.attachment_id=? AND r.space_id=? AND r.kind='record' AND r.state!='deleted' AND r.id>? ORDER BY r.id LIMIT ?`).all(id, spaceId, after, limit + 1) as Array<{ id: string; revision: number }>;
      const links = refs.slice(0, limit).map(ref => {
        const record = this.vault.recordVersion(spaceId, ref.id, ref.revision).record;
        return { recordId: record.id, recordRevision: record.revision, semanticKey: record.semanticKey, kind: record.kind, state: record.state };
      });
      const value = refs.length > limit ? Buffer.from(JSON.stringify([...binding, refs[limit - 1]!.id])).toString("base64url") : null;
      return { binding, page: { attachmentId: id, attachmentRevision: revision, links, nextCursor: value ? `${value}.${this.vault.attachmentCursor(value)}` : null } };
    })();
    if (JSON.stringify(watermark()) !== JSON.stringify(result.binding)) throw new ClientError("附件关联已变化，请重新读取", 409);
    return result.page;
  }
  beginBackupPin(pinId: string): AttachmentBackupPin {
    return attachmentBackupManifest(this.db, pinId);
  }
  releaseBackupPin(pinId: string): void { releaseAttachmentBackupPin(this.db, pinId); this.collectGarbage(); }
  private removeBlob(blob: string): "removed" | "retained_for_safety" {
    return removePrivateAttachmentBlob(this.db, this.rootDirectory, blob);
  }
  collectGarbage(): void {
    if (this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_key_rotation'").get() && this.db.prepare("SELECT 1 FROM personal_key_rotation WHERE phase NOT IN ('complete','aborted')").get()) return;
    if (this.uploads || !inspectPersistentPath(this.rootDirectory).exists) return; assertExistingDedicatedDirectory(this.rootDirectory);
    for (const blob of readdirSync(this.rootDirectory)) {
      if (!uuid.test(blob)) throw new Error("Unexpected attachment directory");
      if (this.db.prepare("SELECT 1 FROM personal_attachments WHERE blob_id=? AND state!='deleted'").get(blob) || this.db.prepare("SELECT 1 FROM personal_attachment_pins WHERE blob_id=?").get(blob)) continue;
      this.removeBlob(blob);
    }
  }
}
