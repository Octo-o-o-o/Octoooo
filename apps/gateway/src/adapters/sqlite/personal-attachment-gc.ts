import { readdirSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type Database from "better-sqlite3";
import { assertExistingDedicatedDirectory, assertSafeReadableFile, inspectPersistentPath } from "../../private-fs.js";
import { lstatSync, removePrivateSync } from "../../windows-private-fs.js";

/** No pathname deletion fallback: unsupported platforms retain encrypted bytes. */
export function removePrivateAttachmentBlob(db: Database.Database, root: string, blob: string): "removed" | "retained_for_safety" {
  if (!isAbsolute(root) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(blob)) throw new Error("Invalid attachment blob path");
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_key_rotation_blob_pins'").get() && db.prepare("SELECT 1 FROM personal_key_rotation_blob_pins WHERE blob_id=?").get(blob)) throw new Error("Attachment blob retained by key rotation");
  const directory = join(root, blob);
  if (inspectPersistentPath(directory).exists) {
    assertExistingDedicatedDirectory(root); assertExistingDedicatedDirectory(directory);
    const directoryIdentity = lstatSync(directory);
    const files = readdirSync(directory).map(name => {
      if (!/^(0|[1-9][0-9]{0,3})\.chunk$/.test(name)) throw new Error("Unexpected attachment file");
      const path = join(directory, name), identity = lstatSync(path);
      assertSafeReadableFile(path);
      if (!identity.isFile() || identity.nlink !== 1) throw new Error("Unsafe attachment chunk");
      return { path, identity };
    });
    if (process.platform !== "win32") return "retained_for_safety";
    for (const file of files) removePrivateSync(file.path, { ino: file.identity.ino, dev: file.identity.dev, type: "file" });
    removePrivateSync(directory, { ino: directoryIdentity.ino, dev: directoryIdentity.dev, type: "directory" });
  }
  db.prepare("DELETE FROM personal_attachment_files WHERE blob_id=?").run(blob);
  return "removed";
}

/** Reclaim only blobs released by this completed backup, without unlocking plaintext. */
export function releaseAttachmentPinAndCollect(db: Database.Database, pinId: string, root: string): void {
  if (!isAbsolute(root)) throw new Error("Attachment directory must be absolute");
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_attachment_pins'").get()) return;
  const released = db.prepare("SELECT blob_id FROM personal_attachment_pins WHERE pin_id=?").all(pinId) as Array<{ blob_id: string }>;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(pinId)) throw new Error("Invalid backup pin ID");
  db.prepare("DELETE FROM personal_attachment_pins WHERE pin_id=?").run(pinId);
  if (!inspectPersistentPath(root).exists) return;
  assertExistingDedicatedDirectory(root);
  for (const { blob_id: blob } of released) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(blob)) throw new Error("Invalid released attachment blob");
    // Serialize eligibility against another backup pin or writer. No live
    // object is removed, including pending uploads and other backup snapshots.
    db.transaction(() => {
      if (db.prepare("SELECT 1 FROM personal_attachments WHERE blob_id=? AND state!='deleted'").get(blob) ||
        db.prepare("SELECT 1 FROM personal_attachment_pins WHERE blob_id=?").get(blob)) return;
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_key_rotation_blob_pins'").get() && db.prepare("SELECT 1 FROM personal_key_rotation_blob_pins WHERE blob_id=?").get(blob)) return;
      removePrivateAttachmentBlob(db, root, blob);
    }).immediate();
  }
}
