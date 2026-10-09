import Database from "better-sqlite3";
import { createHash } from "node:crypto";
import { getEventListeners } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalAttachments, attachmentBackupManifest, attachmentSnapshotInventory, releaseAttachmentBackupPin } from "../apps/gateway/src/adapters/sqlite/personal-attachments.js";

const resources: Array<{ db: Database.Database; vault: PersonalVault; service: PersonalAttachments; directory: string }> = [];
afterEach(async () => { for (const r of resources.splice(0)) { await r.service.dispose(); r.vault.dispose(); r.db.close(); rmSync(r.directory, { recursive: true }); } });
async function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-attachment-")), root = join(directory, "attachments"), db = new Database(join(directory, "vault.sqlite"));
  let time = 1_900_000_000_000;
  const vault = new PersonalVault(db, () => time), service = new PersonalAttachments(db, vault, root);
  const resource = { directory, db, vault, service }; resources.push(resource); await vault.initialize("attachment-test-recovery-phrase"); return { directory, root, db, vault, service, resource, advance: (ms = 2000) => { time += ms; } };
}
function prepare(service: PersonalAttachments, length: number, uploadId = "upload") {
  return service.prepareUpload({ spaceId: "unified", fileName: "private-filename.txt", mimeType: "text/plain", byteLength: length, uploadId });
}
async function* chunks(bytes: Buffer) { for (let i = 0; i < bytes.length; i += 64 * 1024) yield bytes.subarray(i, i + 64 * 1024); }
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const blobId = (db: Database.Database, id: string) => (db.prepare("SELECT blob_id FROM personal_attachments WHERE id=?").get(id) as { blob_id: string }).blob_id;
const blobLedger = (db: Database.Database, blob: string) => db.prepare("SELECT * FROM personal_attachment_files WHERE blob_id=? ORDER BY chunk_index").all(blob);
function expectFailedAttempt(f: Awaited<ReturnType<typeof fixture>>, id: string, chunkCount: number) {
  const blob = blobId(f.db, id);
  expect(blob).toEqual(expect.any(String));
  expect(blobLedger(f.db, blob)).toEqual([]); // The ready transaction never committed.
  expect(() => f.service.download("unified", id, 1)).toThrow();
  if (process.platform === "win32") expect(existsSync(join(f.root, blob))).toBe(false);
  else {
    expect(readdirSync(join(f.root, blob))).toHaveLength(chunkCount);
    for (let i = 0; i < chunkCount; i++) expect(JSON.parse(readFileSync(join(f.root, blob, `${i}.chunk`), "utf8"))).toHaveProperty("ciphertext");
  }
  return blob;
}
function captureBlob(f: Awaited<ReturnType<typeof fixture>>, id: string) {
  const blob = blobId(f.db, id), ledger = blobLedger(f.db, blob);
  const frames = readdirSync(join(f.root, blob)).map(name => ({ name, bytes: readFileSync(join(f.root, blob, name)) }));
  return () => {
    if (process.platform === "win32") { expect(existsSync(join(f.root, blob))).toBe(false); expect(blobLedger(f.db, blob)).toEqual([]); }
    else {
      expect(blobLedger(f.db, blob)).toEqual(ledger); expect(ledger.length).toBeGreaterThan(0);
      for (const frame of frames) expect(readFileSync(join(f.root, blob, frame.name))).toEqual(frame.bytes);
    }
  };
}
async function download(service: PersonalAttachments, id: string) { const out: Buffer[] = []; for await (const bytes of service.download("unified", id, 1).body) out.push(bytes); return Buffer.concat(out); }
it("UPGRADE.T02.801 real multichunk encrypted disk upload/download is immutable and filename stays encrypted", async () => {
  const f = await fixture(); expect(existsSync(f.root)).toBe(false);
  const bytes = Buffer.alloc(2 * 1024 * 1024 + 57, 123), pending = prepare(f.service, bytes.length);
  const ready = await f.service.upload("unified", pending.id, 1, chunks(bytes));
  expect(ready).toMatchObject({ state: "ready", sha256: sha(bytes) }); expect(await download(f.service, ready.id)).toEqual(bytes);
  expect(prepare(f.service, bytes.length)).toEqual(ready);
  expect(() => prepare(f.service, 3)).toThrow("不同");
  await expect(f.service.upload("unified", pending.id, 1, chunks(bytes))).rejects.toThrow("已上传");
  expect(readFileSync(join(f.directory, "vault.sqlite")).includes(Buffer.from("private-filename.txt"))).toBe(false);
  const blob = readdirSync(f.root)[0]!; expect(readdirSync(join(f.root, blob))).toHaveLength(3);
  expect(f.service.diagnostics().reservedBufferBytes).toBe(0);
});
it("UPGRADE.T02.802 corrupted first chunk never releases unauthenticated plaintext", async () => {
  const f = await fixture(), bytes = Buffer.from("attachment-sensitive-text"), pending = prepare(f.service, bytes.length);
  await f.service.upload("unified", pending.id, 1, chunks(bytes));
  const path = join(f.root, readdirSync(f.root)[0]!, "0.chunk"), frame = readFileSync(path); frame[20] = frame[20]! ^ 1; writeFileSync(path, frame);
  const iterator = f.service.download("unified", pending.id, 1).body[Symbol.asyncIterator]();
  await expect(iterator.next()).rejects.toThrow("摘要");
});
it("UPGRADE.T02.803 lock aborts blocked upload promptly and subsequent authenticated chunks", async () => {
  const f = await fixture(), pending = prepare(f.service, 1);
  const upload = f.service.upload("unified", pending.id, 1, { [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<Uint8Array>>(() => {}) }) });
  f.vault.lock(); await expect(upload).rejects.toThrow("中止"); expect(f.service.diagnostics().uploads).toBe(0);
  f.advance(); await f.vault.unlock("attachment-test-recovery-phrase");
  const bytes = Buffer.alloc(1024 * 1024 + 4, 3), second = prepare(f.service, bytes.length, "second"); await f.service.upload("unified", second.id, 1, chunks(bytes));
  const iterator = f.service.download("unified", second.id, 1).body[Symbol.asyncIterator](); expect((await iterator.next()).value).toHaveLength(1024 * 1024);
  f.vault.lock(); expect((await iterator.next()).done).toBe(true);
});
it("UPGRADE.T02.804 failed uploads remain pending, retry uses fresh blob, zero bytes are authenticated", async () => {
  const f = await fixture(), pending = prepare(f.service, 12);
  await expect(f.service.upload("unified", pending.id, 1, chunks(Buffer.alloc(11)))).rejects.toThrow("长度");
  expect(f.service.list("unified").attachments[0]!.state).toBe("pending"); const failedBlob = expectFailedAttempt(f, pending.id, 0);
  await f.service.upload("unified", pending.id, 1, chunks(Buffer.alloc(12))); expect(await download(f.service, pending.id)).toHaveLength(12);
  expect(blobId(f.db, pending.id)).not.toBe(failedBlob);
  const empty = prepare(f.service, 0, "empty"); await f.service.upload("unified", empty.id, 1, chunks(Buffer.alloc(0))); expect(await download(f.service, empty.id)).toHaveLength(0);
});
it("UPGRADE.T02.805 snapshot pin survives delete and retains exact ciphertext until explicit release", async () => {
  const f = await fixture(), pending = prepare(f.service, 16); await f.service.upload("unified", pending.id, 1, chunks(Buffer.alloc(16, 9)));
  const expectCollected = captureBlob(f, pending.id);
  f.vault.lock();
  const manifest = f.db.transaction(() => attachmentBackupManifest(f.db, "backup-pin")).immediate();
  expect(attachmentSnapshotInventory(f.db)).toEqual({ checkpoint: manifest.checkpoint, restrictionSequence: manifest.restrictionSequence, vaultGeneration: manifest.vaultGeneration, objects: manifest.objects });
  expect(manifest.objects[0]!.files).toHaveLength(1);
  f.advance(); await f.vault.unlock("attachment-test-recovery-phrase");
  expect(f.service.delete("unified", pending.id, 1)).toMatchObject({ storageDisposition: "retained_by_pin" });
  const file = manifest.objects[0]!.files[0]!; expect(sha(readFileSync(join(f.root, file.relativePath)))).toBe(file.sha256);
  expect(() => f.service.download("unified", pending.id, 1)).toThrow("不存在");
  releaseAttachmentBackupPin(f.db, "backup-pin"); f.service.collectGarbage(); expectCollected();
  expect(f.db.prepare("SELECT * FROM personal_attachment_pins").all()).toEqual([]);
  expect(() => f.service.download("unified", pending.id, 1)).toThrow("不存在");
});
it("UPGRADE.T02.806 record deletion removes linked attachment only after successful final reference deletion", async () => {
  const f = await fixture();
  const record = (id: string) => f.vault.saveRecord({ spaceId: "unified", semanticKey: id, text: id, kind: "fact", purposes: ["reply"], validUntil: null, caseId: null, source: { namespace: "attachment-test", eventId: id, revision: 1, actor: "owner", derivedFrom: [] } });
  const first = record("first"), second = record("second"), pending = prepare(f.service, 2); await f.service.upload("unified", pending.id, 1, chunks(Buffer.alloc(2)));
  const expectCollected = captureBlob(f, pending.id);
  f.service.link("unified", pending.id, 1, first.id, 1); f.service.link("unified", pending.id, 1, second.id, 1);
  f.vault.deleteRecord("unified", first.id, 1); expect(await download(f.service, pending.id)).toHaveLength(2);
  f.db.exec("CREATE TRIGGER fail_attachment_delete BEFORE UPDATE ON personal_attachments BEGIN SELECT RAISE(ABORT,'rollback'); END;");
  expect(() => f.vault.deleteRecord("unified", second.id, 1)).toThrow("rollback"); expect(await download(f.service, pending.id)).toHaveLength(2);
  f.db.exec("DROP TRIGGER fail_attachment_delete"); f.vault.deleteRecord("unified", second.id, 1);
  expectCollected(); expect(() => f.service.download("unified", pending.id, 1)).toThrow("不存在");
});
it("UPGRADE.T02.807 scope, path, cursor, length and concurrency bounds fail closed", async () => {
  const f = await fixture(); const first = prepare(f.service, 1), second = prepare(f.service, 1, "second");
  const page = f.service.list("unified", 1); expect(page.nextCursor).not.toBeNull();
  expect(() => f.service.list("unified", 1, page.nextCursor!.slice(0, -1) + "x")).toThrow("游标");
  expect(() => f.service.prepareUpload({ spaceId: "unified", fileName: "../escape", mimeType: "text/plain", byteLength: 1, uploadId: "bad" })).toThrow("名称");
  expect(() => f.service.prepareUpload({ spaceId: "unified", fileName: "broken\ud800.txt", mimeType: "text/plain", byteLength: 1, uploadId: "surrogate" })).toThrow("名称");
  const third = prepare(f.service, 1, "third"), wait = { [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<Uint8Array>>(() => {}) }) };
  const one = f.service.upload("unified", first.id, 1, wait), two = f.service.upload("unified", second.id, 1, wait);
  await expect(f.service.upload("unified", third.id, 1, chunks(Buffer.alloc(1)))).rejects.toThrow("繁忙");
  const outcomes = Promise.allSettled([one, two]); await f.service.dispose(); expect((await outcomes).every(r => r.status === "rejected")).toBe(true);
});
it("UPGRADE.T02.808 disk restart keeps ready bytes and pending visibility without reusing an interrupted key", async () => {
  const f = await fixture(), bytes = Buffer.alloc(1024 * 1024, 7), pending = prepare(f.service, bytes.length);
  let oldFrame = "", oldBlob = "";
  await expect(f.service.upload("unified", pending.id, 1, (async function* () {
    yield bytes; oldBlob = blobId(f.db, pending.id); oldFrame = readFileSync(join(f.root, oldBlob, "0.chunk"), "utf8"); throw new Error("interrupted");
  })())).rejects.toThrow("interrupted");
  expectFailedAttempt(f, pending.id, 1);
  await f.service.dispose(); f.vault.dispose(); f.db.close();
  const db = new Database(join(f.directory, "vault.sqlite")), vault = new PersonalVault(db, () => 1_900_000_002_000), service = new PersonalAttachments(db, vault, f.root);
  Object.assign(f.resource, { db, vault, service }); await vault.unlock("attachment-test-recovery-phrase");
  expect(service.list("unified").attachments[0]).toMatchObject({ id: pending.id, state: "pending" });
  await expect(service.upload("unified", pending.id, 1, chunks(bytes))).rejects.toThrow("会话已失效");
  const fresh = prepare(service, bytes.length, "new-after-restart");
  await service.upload("unified", fresh.id, 1, chunks(bytes));
  const newBlob = blobId(db, fresh.id); expect(newBlob).not.toBe(oldBlob);
  const newFrame = readFileSync(join(f.root, newBlob, "0.chunk"), "utf8"); expect(newFrame).not.toBe(oldFrame);
  expect(await download(service, fresh.id)).toEqual(bytes);
});
it("UPGRADE.T02.809 incomplete pin manifests fail atomically and commit failure leaves retryable pending", async () => {
  const f = await fixture(), pending = prepare(f.service, 4);
  f.db.exec("CREATE TRIGGER fail_upload_commit BEFORE UPDATE ON personal_objects WHEN NEW.kind='attachment' BEGIN SELECT RAISE(ABORT,'commit failed'); END;");
  await expect(f.service.upload("unified", pending.id, 1, chunks(Buffer.alloc(4)))).rejects.toThrow("commit failed");
  expect(f.service.list("unified").attachments[0]!.state).toBe("pending"); expectFailedAttempt(f, pending.id, 1);
  f.db.exec("DROP TRIGGER fail_upload_commit"); await f.service.upload("unified", pending.id, 1, chunks(Buffer.alloc(4)));
  f.db.prepare("DELETE FROM personal_attachment_files").run();
  expect(() => f.db.transaction(() => attachmentBackupManifest(f.db, "incomplete")).immediate()).toThrow("Incomplete");
  expect(f.db.prepare("SELECT * FROM personal_attachment_pins").all()).toEqual([]);
  await expect(download(f.service, pending.id)).rejects.toThrow("清单");
});
it("UPGRADE.T02.810 updating an untrusted ciphertext hash cannot bypass chunk AEAD or disclose bytes", async () => {
  const f = await fixture(), pending = prepare(f.service, 16); await f.service.upload("unified", pending.id, 1, chunks(Buffer.alloc(16, 17)));
  const blob = readdirSync(f.root)[0]!, path = join(f.root, blob, "0.chunk"), original = JSON.parse(readFileSync(path, "utf8")) as { ciphertext: string };
  const cipher = Buffer.from(original.ciphertext, "base64"); cipher[0] = cipher[0]! ^ 1; original.ciphertext = cipher.toString("base64");
  const changed = Buffer.from(JSON.stringify(original)); writeFileSync(path, changed);
  f.db.prepare("UPDATE personal_attachment_files SET sha256=?,byte_length=? WHERE blob_id=?").run(sha(changed), changed.length, blob);
  const stream = f.service.download("unified", pending.id, 1).body[Symbol.asyncIterator](); await expect(stream.next()).rejects.toThrow();
  expect(f.service.diagnostics().downloads).toBe(0);
});
it("UPGRADE.T02.811 attachment links paginate current labels without body disclosure and reject stale cursors", async () => {
  const f = await fixture(), pending = prepare(f.service, 0);
  const records = Array.from({ length: 25 }, (_, index) => f.vault.saveRecord({ spaceId: "unified", semanticKey: `title-${index}`, text: `private-body-${index}`, kind: "fact", purposes: ["reply"], validUntil: null, caseId: null,
    source: { namespace: "attachment-links", eventId: String(index), revision: 1, actor: "owner", derivedFrom: [] } }));
  for (const record of records) f.service.link("unified", pending.id, 1, record.id, record.revision);
  const before = f.db.prepare("SELECT total_changes() AS n").get();
  const first = f.service.getLinks("unified", pending.id, 1), second = f.service.getLinks("unified", pending.id, 1, 20, first.nextCursor!);
  expect(first.links).toHaveLength(20); expect(second.links).toHaveLength(5);
  expect(new Set([...first.links, ...second.links].map(link => link.recordId)).size).toBe(25);
  expect(first.links[0]).toEqual({ recordId: expect.any(String), recordRevision: 1, semanticKey: expect.stringContaining("title-"), kind: "fact", state: "confirmed" });
  expect(JSON.stringify(first)).not.toContain("private-body"); expect(f.db.prepare("SELECT total_changes() AS n").get()).toEqual(before);
  const record = records[0]!;
  f.vault.saveRecord({ spaceId: record.spaceId, semanticKey: "edited-title", text: record.text, kind: record.kind, purposes: record.purposes, source: record.source, validUntil: null, caseId: null }, { id: record.id, revision: 1 });
  expect(() => f.service.getLinks("unified", pending.id, 1, 20, first.nextCursor!)).toThrow("失效");
  expect(f.service.getLinks("unified", pending.id, 1, 50).links.find(link => link.recordId === record.id)).toMatchObject({ recordRevision: 2, semanticKey: "edited-title" });
  expect(() => f.service.unlink("unified", pending.id, 1, record.id, 1)).toThrow("变化");
  f.vault.lock(); expect(() => f.service.getLinks("unified", pending.id, 1)).toThrow("解锁");
});
it("UPGRADE.T02.812 unlink expired final reference under rollback preserves the independent attachment", async () => {
  const f = await fixture(), pending = prepare(f.service, 2); await f.service.upload("unified", pending.id, 1, chunks(Buffer.from("ok")));
  const record = f.vault.saveRecord({ spaceId: "unified", semanticKey: "temporary", text: "private temporary note", kind: "context", purposes: ["reply"], validUntil: 1_900_000_001_000, caseId: null,
    source: { namespace: "attachment-links", eventId: "expired", revision: 1, actor: "owner", derivedFrom: [] } });
  f.service.link("unified", pending.id, 1, record.id, 1); f.advance(); f.vault.records("unified"); f.advance(-1500);
  expect(f.service.getLinks("unified", pending.id, 1).links).toHaveLength(1);
  f.service.unlink("unified", pending.id, 1, record.id, 1);
  expect(f.service.getLinks("unified", pending.id, 1).links).toEqual([]);
  f.vault.deleteRecord("unified", record.id, 1); expect(await download(f.service, pending.id)).toEqual(Buffer.from("ok"));
  expect(f.service.list("unified").attachments[0]!.state).toBe("ready");
});
it("UPGRADE.T02.813 link scope and rollback boundaries preserve actual references and cursor sequence", async () => {
  const f = await fixture(), pending = prepare(f.service, 0), foreign = f.vault.createSpace("foreign");
  const record = (id: string, spaceId: string) => f.vault.saveRecord({ spaceId, semanticKey: id, text: "private body", kind: "fact", purposes: ["reply"], validUntil: null, caseId: null,
    source: { namespace: "attachment-links", eventId: id, revision: 1, actor: "owner", derivedFrom: [] } });
  const local = record("local", "unified"), other = record("other", foreign.id);
  expect(() => f.service.link("unified", pending.id, 1, other.id, 1)).toThrow("不存在");
  expect(() => f.service.getLinks(foreign.id, pending.id, 1)).toThrow("不存在");
  const sequence = f.db.prepare("SELECT sequence FROM personal_attachment_state").get();
  f.db.exec("CREATE TRIGGER fail_link BEFORE INSERT ON personal_attachment_refs BEGIN SELECT RAISE(ABORT,'link rollback'); END;");
  expect(() => f.service.link("unified", pending.id, 1, local.id, 1)).toThrow("link rollback");
  expect(f.db.prepare("SELECT sequence FROM personal_attachment_state").get()).toEqual(sequence);
  expect(f.service.getLinks("unified", pending.id, 1).links).toEqual([]);
  f.db.exec("DROP TRIGGER fail_link"); f.service.link("unified", pending.id, 1, local.id, 1);
  const after = f.db.prepare("SELECT sequence FROM personal_attachment_state").get(); f.service.link("unified", pending.id, 1, local.id, 1);
  expect(f.db.prepare("SELECT sequence FROM personal_attachment_state").get()).toEqual(after);
  // Even a malformed foreign reference inserted outside the service cannot disclose another scope's label.
  f.db.prepare("INSERT INTO personal_attachment_refs VALUES(?,?)").run(other.id, pending.id);
  expect(f.service.getLinks("unified", pending.id, 1).links.map(link => link.recordId)).toEqual([local.id]);
});
it("UPGRADE.T02.814 lock requests source cancellation without waiting forever for next or return", async () => {
  const f = await fixture(), pending = prepare(f.service, 1), external = new AbortController(); let started = 0, returned = 0;
  const upload = f.service.upload("unified", pending.id, 1, { [Symbol.asyncIterator]: () => ({
    next: () => { started++; return new Promise<IteratorResult<Uint8Array>>(() => {}); },
    return: () => { returned++; return new Promise<IteratorResult<Uint8Array>>(() => {}); },
  }) }, external.signal);
  const outcome = upload.catch(error => error as Error);
  await new Promise(resolve => setImmediate(resolve)); expect(started).toBe(1); f.vault.lock();
  expect(String(await outcome)).toContain("中止"); expect(returned).toBe(1);
  expect(getEventListeners(external.signal, "abort")).toHaveLength(0);
  await f.service.dispose(); expect(f.service.diagnostics().uploads).toBe(0);
});
it("UPGRADE.T02.815 failed uploads close a rejecting source and preserve the original size error", async () => {
  const f = await fixture(), pending = prepare(f.service, 1); let returned = 0;
  const source = { [Symbol.asyncIterator]: () => ({
    next: async () => ({ done: false as const, value: Buffer.alloc(2 * 1024 * 1024 + 1) }),
    return: async (): Promise<IteratorResult<Uint8Array>> => { returned++; throw new Error("source cleanup rejected"); },
  }) };
  await expect(f.service.upload("unified", pending.id, 1, source)).rejects.toThrow("上传块过大");
  expect(returned).toBe(1); await new Promise(resolve => setImmediate(resolve)); expect(f.service.list("unified").attachments[0]!.state).toBe("pending");
});
it("UPGRADE.T02.816 two held authenticated streams reject a third download before HTTP headers", async () => {
  const f = await fixture(), pending = prepare(f.service, 2 * 1024 * 1024);
  await f.service.upload("unified", pending.id, 1, chunks(Buffer.alloc(2 * 1024 * 1024, 4)));
  const first = f.service.download("unified", pending.id, 1).body[Symbol.asyncIterator](), second = f.service.download("unified", pending.id, 1).body[Symbol.asyncIterator]();
  try {
    expect((await first.next()).value).toHaveLength(1024 * 1024); expect((await second.next()).value).toHaveLength(1024 * 1024);
    expect(() => f.service.download("unified", pending.id, 1)).toThrow("繁忙");
    expect(f.service.diagnostics().downloads).toBe(2);
  } finally { await first.return?.(); await second.return?.(); }
  expect(f.service.diagnostics().downloads).toBe(0);
  expect(await download(f.service, pending.id)).toHaveLength(2 * 1024 * 1024);
});
it("UPGRADE.T02.817 cryptographic setup failure reserves no upload slot, listener, file or disposal promise", async () => {
  const f = await fixture(), pending = prepare(f.service, 1), signal = new AbortController();
  const failure = vi.spyOn(f.vault, "attachmentKey").mockImplementation(() => { throw new Error("injected crypto setup failure"); });
  try {
    await expect(f.service.upload("unified", pending.id, 1, chunks(Buffer.alloc(1)), signal.signal)).rejects.toThrow("crypto setup failure");
    expect(f.service.diagnostics().uploads).toBe(0); expect(getEventListeners(signal.signal, "abort")).toHaveLength(0);
    expect(readdirSync(f.root)).toEqual([]);
    expect(f.db.prepare("SELECT blob_id FROM personal_attachments WHERE id=?").get(pending.id)).toEqual({ blob_id: null });
  } finally { failure.mockRestore(); }
  await f.service.dispose();
});

it("UPGRADE.T02.818 attachment state and bounded audit commit atomically, retries do not duplicate", async () => {
  const f = await fixture();
  const fail = (operation: string) => f.db.exec(`CREATE TRIGGER reject_attachment_audit BEFORE INSERT ON personal_audit WHEN NEW.operation='${operation}' BEGIN SELECT RAISE(ABORT,'audit unavailable'); END`);
  const resume = () => f.db.exec("DROP TRIGGER reject_attachment_audit");
  fail("attachment.prepared"); expect(() => prepare(f.service, 2)).toThrow("audit unavailable");
  expect(f.service.list("unified").attachments).toEqual([]); expect(f.db.prepare("SELECT id FROM personal_objects WHERE kind='attachment'").all()).toEqual([]); resume();
  const pending = prepare(f.service, 2); prepare(f.service, 2);
  fail("attachment.stored"); await expect(f.service.upload("unified", pending.id, 1, chunks(Buffer.from("ok")))).rejects.toThrow("audit unavailable");
  expect(f.service.list("unified").attachments[0]!.state).toBe("pending"); expectFailedAttempt(f, pending.id, 1);
  expect(f.db.prepare("SELECT * FROM personal_attachment_files").all()).toEqual([]); resume();
  await f.service.upload("unified", pending.id, 1, chunks(Buffer.from("ok")));
  const record = f.vault.saveRecord({ spaceId: "unified", semanticKey: "private label", text: "private body", kind: "fact", purposes: ["reply"], validUntil: null, caseId: null,
    source: { namespace: "attachment-audit", eventId: "one", revision: 1, actor: "owner", derivedFrom: [] } });
  fail("attachment.linked"); expect(() => f.service.link("unified", pending.id, 1, record.id, 1)).toThrow("audit unavailable");
  expect(f.service.getLinks("unified", pending.id, 1).links).toEqual([]); resume();
  f.service.link("unified", pending.id, 1, record.id, 1); f.service.link("unified", pending.id, 1, record.id, 1);
  fail("attachment.unlinked"); expect(() => f.service.unlink("unified", pending.id, 1, record.id, 1)).toThrow("audit unavailable");
  expect(f.service.getLinks("unified", pending.id, 1).links).toHaveLength(1); expect(await download(f.service, pending.id)).toEqual(Buffer.from("ok")); resume();
  f.service.unlink("unified", pending.id, 1, record.id, 1); f.service.unlink("unified", pending.id, 1, record.id, 1);
  const audit = f.db.prepare("SELECT operation,object_id,revision,created_at FROM personal_audit WHERE operation LIKE 'attachment.%' ORDER BY rowid").all();
  expect(audit).toEqual(["prepared", "stored", "linked", "unlinked"].map(operation => ({ operation: `attachment.${operation}`, object_id: pending.id, revision: 1, created_at: 1_900_000_000_000 })));
  expect(await download(f.service, pending.id)).toEqual(Buffer.from("ok"));
});
it("UPGRADE.T02.819 lock and deletion abort held download signals and release slots without another pull", async () => {
  const f = await fixture(), pending = prepare(f.service, 2 * 1024 * 1024);
  await f.service.upload("unified", pending.id, 1, chunks(Buffer.alloc(2 * 1024 * 1024, 5)));
  const first = f.service.download("unified", pending.id, 1), second = f.service.download("unified", pending.id, 1);
  await first.body[Symbol.asyncIterator]().next(); await second.body[Symbol.asyncIterator]().next();
  f.vault.lock(); expect(first.signal.aborted).toBe(true); expect(second.signal.aborted).toBe(true);
  await new Promise(resolve => setImmediate(resolve)); expect(f.service.diagnostics().downloads).toBe(0);
  f.advance(); await f.vault.unlock("attachment-test-recovery-phrase");
  const third = f.service.download("unified", pending.id, 1); await third.body[Symbol.asyncIterator]().next();
  f.service.delete("unified", pending.id, 1); expect(third.signal.aborted).toBe(true);
  await new Promise(resolve => setImmediate(resolve)); expect(f.service.diagnostics().downloads).toBe(0);
});
