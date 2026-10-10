import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync, readdirSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { mkdtempSync } from "../apps/gateway/src/windows-private-fs.js";
import { writePrivateFileExclusive } from "../apps/gateway/src/private-fs.js";
import * as privateFs from "../apps/gateway/src/private-fs.js";
import { Store } from "../apps/gateway/src/store.js";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalAttachments } from "../apps/gateway/src/adapters/sqlite/personal-attachments.js";
import { createBackup, prepareRestore, verifyBackup } from "../apps/gateway/src/backup.js";

it("UPGRADE.T11.301 backup pins survive concurrent deletion and restore exact authenticated file bytes in quarantine", { timeout: 60_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "anyvia-attachment-backup-")), dbPath = join(root, "state.sqlite");
  const store = new Store(dbPath), vault = new PersonalVault(store.database), files = new PersonalAttachments(store.database, vault, dbPath + ".attachments");
  const passphrase = "attachment-backup-public-fixture-phrase", bytes = randomBytes(1024 * 1024 + 73);
  writePrivateFileExclusive(join(root, ".env"), "\n"); writePrivateFileExclusive(join(root, "events.jsonl"), "");
  try {
    await vault.initialize(passphrase);
    const pending = files.prepareUpload({ spaceId: "unified", fileName: "private-origin.bin", mimeType: "application/octet-stream", byteLength: bytes.length, uploadId: randomUUID() });
    const ready = await files.upload("unified", pending.id, 1, (async function* () { yield bytes.subarray(0, 1024 * 1024); yield bytes.subarray(1024 * 1024); })());
    const sourceBlob = (store.database.prepare("SELECT blob_id FROM personal_attachments WHERE id=?").get(ready.id) as { blob_id: string }).blob_id;
    const sourceLedger = store.database.prepare("SELECT * FROM personal_attachment_files WHERE blob_id=? ORDER BY chunk_index").all(sourceBlob);
    const sourceFrames = readdirSync(join(dbPath + ".attachments", sourceBlob)).map(name => ({ name, bytes: readFileSync(join(dbPath + ".attachments", sourceBlob, name)) }));
    const env = { DOTENV_CONFIG_PATH: join(root, ".env"), OCTO_DB_PATH: dbPath, OCTO_EVENT_LOG: join(root, "events.jsonl"), OCTO_BACKUP_DIR: join(root, "backups") };
    await expect(createBackup(env, process.cwd(), { exclusiveWrite: { writeSync: () => {
      expect(store.database.prepare("SELECT count(*) AS n FROM personal_attachment_pins").get()).toEqual({ n: 1 });
      throw new Error("injected backup write failure");
    } } })).rejects.toThrow();
    expect(store.database.prepare("SELECT count(*) AS n FROM personal_attachment_pins").get()).toEqual({ n: 0 });
    expect(files.list("unified").attachments[0]?.state).toBe("ready");
    const beforeSnapshot=Date.now();let firstCopyAt=0;
    let deletedDuringSnapshotCopy = false;
    const backup = await createBackup(env, process.cwd(), {
      exclusiveWrite: { writeSync: (fd, data, offset, length) => {
        if (!deletedDuringSnapshotCopy) {
          firstCopyAt=Date.now();deletedDuringSnapshotCopy = true;
          expect(files.delete("unified", ready.id, 1)).toMatchObject({ deleted: true, storageDisposition: "retained_by_pin" });
        }
        return writeSync(fd, data, offset, length);
      } },
    });
    expect(backup.dataSnapshotAt).toBeGreaterThanOrEqual(beforeSnapshot);expect(backup.dataSnapshotAt).toBeLessThanOrEqual(firstCopyAt);
    expect(JSON.parse(readFileSync(join(backup.backup,"manifest.json"),"utf8")).data_snapshot_at).toBe(backup.dataSnapshotAt);
    expect(deletedDuringSnapshotCopy).toBe(true); expect(verifyBackup(backup.backup).status).toBe("verified");
    expect(store.database.prepare("SELECT count(*) AS n FROM personal_attachment_pins").get()).toEqual({ n: 0 });
    // Windows handle-bound deletion reclaims bytes; POSIX fails closed and retains
    // the exact encrypted frames and ledger rather than claiming unsafe removal.
    const remainingLedger = store.database.prepare("SELECT * FROM personal_attachment_files WHERE blob_id=? ORDER BY chunk_index").all(sourceBlob);
    if (process.platform === "win32") { expect(readdirSync(dbPath + ".attachments")).toEqual([]); expect(remainingLedger).toEqual([]); }
    else {
      expect(remainingLedger).toEqual(sourceLedger); expect(sourceLedger.length).toBe(2);
      for (const frame of sourceFrames) expect(readFileSync(join(dbPath + ".attachments", sourceBlob, frame.name))).toEqual(frame.bytes);
    }
    expect(() => files.download("unified", ready.id, 1)).toThrow();
    const destination = join(root, "restored"); expect(prepareRestore(backup.backup, destination).status).toBe("prepared");
    const restored = new Store(join(destination, "octoooo.sqlite")), restoredVault = new PersonalVault(restored.database);
    const restoredFiles = new PersonalAttachments(restored.database, restoredVault, join(destination, "octoooo.sqlite.attachments"));
    try {
      expect(restoredVault.status().restoreQuarantined).toBe(true);
      expect(restored.database.prepare("SELECT count(*) AS n FROM personal_attachment_pins").get()).toEqual({ n: 0 });
      await restoredVault.unlock(passphrase);
      const collected: Buffer[] = []; for await (const chunk of restoredFiles.download("unified", ready.id, 1).body) collected.push(Buffer.from(chunk));
      expect(Buffer.concat(collected)).toEqual(bytes);
      // The archive predates deletion; this proves snapshot consistency, not knowledge of later restrictions.
      expect(restoredVault.status().restoreQuarantined).toBe(true);
    } finally { await restoredFiles.dispose(); restoredVault.dispose(); restored.close(); }
    const manifestPath = join(backup.backup, "manifest.json"), manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const originalManifest = readFileSync(manifestPath), raceDestination = join(root, "race-restored");
    const copy = privateFs.copyRegularFileNoFollow;
    let changedAfterVerification = false;
    const intercepted = vi.spyOn(privateFs, "copyRegularFileNoFollow").mockImplementation((from, to, options) => {
      if (to === join(raceDestination, "octoooo.sqlite")) {
        changedAfterVerification = true;
        const replaced = { ...manifest }; delete replaced.attachments;
        writeFileSync(manifestPath, JSON.stringify(replaced));
      }
      return copy(from, to, options);
    });
    try {
      expect(() => prepareRestore(backup.backup, raceDestination)).toThrow();
      expect(changedAfterVerification).toBe(true);
    } finally { intercepted.mockRestore(); writeFileSync(manifestPath, originalManifest); }
    manifest.attachments.objects = [];
    writeFileSync(manifestPath, JSON.stringify(manifest));
    let rejected: unknown;
    try { verifyBackup(backup.backup); } catch (error) { rejected = error; }
    expect(rejected).toBeInstanceOf(Error);
    const reason = rejected instanceof Error && rejected.cause instanceof Error ? rejected.cause : rejected;
    expect(String(reason)).toContain("精确快照");
  } finally { await files.dispose(); vault.dispose(); store.close(); rmSync(root, { recursive: true, force: true }); }
});
