import * as windowsFs from "../apps/gateway/src/windows-private-fs.js";
import { writePrivateFileExclusive } from "../apps/gateway/src/private-fs.js";
import { Store } from "../apps/gateway/src/store.js";
import { createBackup, prepareRestore, verifyBackup } from "../apps/gateway/src/backup.js";
import Database from "better-sqlite3";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it, vi } from "vitest";
import { protectLocal, unprotectLocal } from "../apps/gateway/src/windows-private-fs.js";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalLocalUnlock } from "../apps/gateway/src/adapters/sqlite/personal-local-unlock.js";
it.skipIf(process.platform !== "win32")("UPGRADE.T02.990 real current-user DPAPI roundtrip rejects wrong binding and damaged data", () => {
  const input = randomBytes(32), entropy = Buffer.from("synthetic-node-owner-registration"), sealed = protectLocal(input, entropy);
  expect(sealed.includes(input)).toBe(false); expect(unprotectLocal(sealed, entropy)).toEqual(input);
  expect(() => unprotectLocal(sealed, Buffer.from("wrong-registration"))).toThrow();
  const broken = Buffer.from(sealed); broken.fill(0); expect(() => unprotectLocal(broken, entropy)).toThrow();
  input.fill(0);
});
it.skipIf(process.platform !== "win32")("UPGRADE.T02.991 explicit local enable/use/revoke never auto-unlocks a restart and restore stays quarantined", async () => {
  const dir = mkdtempSync(join(tmpdir(), "anyvia-local-unlock-")), db = new Database(join(dir, "node.sqlite")); let now = 1_900_000_000_000;
  let vault = new PersonalVault(db, () => now);
  try {
    await vault.initialize("synthetic-local-unlock-recovery-phrase");
    const disabled = new PersonalLocalUnlock(db, vault, join(dir, "local"));
    expect(() => disabled.enable(0, vault.status().vaultGeneration, vault.status().nodeId!)).toThrow("未启用");
    let service = new PersonalLocalUnlock(db, vault, join(dir, "local"), true);
    service.enable(0, vault.status().vaultGeneration, vault.status().nodeId!); vault.dispose(); vault = new PersonalVault(db, () => now);
    service = new PersonalLocalUnlock(db, vault, join(dir, "local"), true); expect(vault.status().state).toBe("locked");
    now += 2000; service.use(1, vault.status().vaultGeneration, vault.status().nodeId!); expect(vault.status().state).toBe("unlocked");
    service.revoke(1, vault.status().vaultGeneration, vault.status().nodeId!); expect(vault.status().state).toBe("locked");
    expect(() => service.use(2, vault.status().vaultGeneration, vault.status().nodeId!)).toThrow("未启用");
    now += 2000; await vault.unlock("synthetic-local-unlock-recovery-phrase");
    service.enable(2, vault.status().vaultGeneration, vault.status().nodeId!); vault.lock(); db.prepare("UPDATE personal_vault SET restore_quarantined=1").run();
    now += 2000; expect(() => service.use(3, vault.status().vaultGeneration, vault.status().nodeId!)).toThrow("恢复节点");
  } finally { vault.dispose(); db.close(); rmSync(dir, { recursive: true, force: true }); }
});
it.skipIf(process.platform !== "win32")("UPGRADE.T02.992 failed activation and unlock audits cannot grant local authority", async () => {
  const dir = mkdtempSync(join(tmpdir(), "anyvia-local-audit-")), db = new Database(join(dir, "node.sqlite")); let now = 1_900_000_000_000;
  const vault = new PersonalVault(db, () => now), service = new PersonalLocalUnlock(db, vault, join(dir, "local"), true);
  try {
    await vault.initialize("synthetic-local-unlock-recovery-phrase");
    db.exec("CREATE TRIGGER reject_local BEFORE INSERT ON personal_audit WHEN NEW.operation LIKE 'vault.local_%' BEGIN SELECT RAISE(ABORT,'audit failed'); END");
    expect(() => service.enable(0, vault.status().vaultGeneration, vault.status().nodeId!)).toThrow("audit failed"); expect(service.status().enabled).toBe(false);
    db.exec("DROP TRIGGER reject_local"); service.enable(0, vault.status().vaultGeneration, vault.status().nodeId!); vault.lock(); now += 2000;
    db.exec("CREATE TRIGGER reject_local BEFORE INSERT ON personal_audit WHEN NEW.operation='vault.local_unlocked' BEGIN SELECT RAISE(ABORT,'audit failed'); END");
    expect(() => service.use(1, vault.status().vaultGeneration, vault.status().nodeId!)).toThrow(); expect(vault.status().state).toBe("locked");
  } finally { db.exec("DROP TRIGGER IF EXISTS reject_local"); vault.dispose(); db.close(); rmSync(dir, { recursive: true, force: true }); }
});


it.skipIf(process.platform !== "win32")("UPGRADE.T02.993 managed orphan and previous failed removal remain visible after registration replacement", async () => {
  const dir = mkdtempSync(join(tmpdir(), "anyvia-local-retained-")), db = new Database(join(dir, "node.sqlite")); let now = 1_900_000_000_000;
  const vault = new PersonalVault(db, () => now), service = new PersonalLocalUnlock(db, vault, join(dir, "local"), true);
  try {
    await vault.initialize("synthetic-local-unlock-recovery-phrase");
    db.exec("CREATE TRIGGER reject_local BEFORE INSERT ON personal_audit WHEN NEW.operation='vault.local_enabled' BEGIN SELECT RAISE(ABORT,'audit failed'); END");
    expect(() => service.enable(0, vault.status().vaultGeneration, vault.status().nodeId!)).toThrow();
    expect(service.status()).toMatchObject({ enabled: false, materialRetained: true, retentionState: "retained", retainedMaterialCount: 1 });
    db.exec("DROP TRIGGER reject_local"); service.enable(0, vault.status().vaultGeneration, vault.status().nodeId!);
    const stopRemove = vi.spyOn(windowsFs, "removePrivateSync").mockImplementation(() => { throw new Error("injected removal failure"); });
    try { service.revoke(1, vault.status().vaultGeneration, vault.status().nodeId!); } finally { stopRemove.mockRestore(); }
    expect(service.status()).toMatchObject({ enabled: false, retainedMaterialCount: 2 });
    now += 2000; await vault.unlock("synthetic-local-unlock-recovery-phrase"); service.enable(2, vault.status().vaultGeneration, vault.status().nodeId!);
    expect(service.status()).toMatchObject({ enabled: true, retainedMaterialCount: 2 });
    expect(readdirSync(join(dir, "local"))).toHaveLength(3);
    const registration = db.prepare("SELECT registration_id FROM personal_local_unlock").get() as { registration_id: string };
    writeFileSync(join(dir, "local", registration.registration_id + ".json"), "broken JSON"); vault.lock(); now += 2000;
    let failure: unknown; try { service.use(3, vault.status().vaultGeneration, vault.status().nodeId!); } catch (error) { failure = error; }
    expect(failure).toMatchObject({ status: 422 }); expect(vault.status().state).toBe("locked");
  } finally { db.exec("DROP TRIGGER IF EXISTS reject_local"); vault.dispose(); db.close(); rmSync(dir, { recursive: true, force: true }); }
});
it.skipIf(process.platform !== "win32")("UPGRADE.T02.994 real backup excludes OS material and real restore disables registration even on same Windows account", async () => {
  const root = windowsFs.mkdtempSync(join(tmpdir(), "anyvia-local-backup-")), path = join(root, "node.sqlite"), store = new Store(path);
  const vault = new PersonalVault(store.database), service = new PersonalLocalUnlock(store.database, vault, path + ".local-unlock", true);
  try {
    writePrivateFileExclusive(join(root, ".env"), "\n"); writePrivateFileExclusive(join(root, "events.jsonl"), "");
    await vault.initialize("synthetic-local-backup-recovery-phrase"); service.enable(0, vault.status().vaultGeneration, vault.status().nodeId!);
    const registration = store.database.prepare("SELECT registration_id FROM personal_local_unlock").get() as { registration_id: string };
    const material = readFileSync(join(path + ".local-unlock", registration.registration_id + ".json"));
    const backup = await createBackup({ DOTENV_CONFIG_PATH: join(root, ".env"), OCTO_DB_PATH: path, OCTO_EVENT_LOG: join(root, "events.jsonl"), OCTO_BACKUP_DIR: join(root, "backups") }, process.cwd());
    expect(verifyBackup(backup.backup).status).toBe("verified");
    const manifest = readFileSync(join(backup.backup, "manifest.json"), "utf8"); expect(manifest).not.toContain("local-unlock");
    expect(readFileSync(join(backup.backup, "octoooo.sqlite")).includes(material)).toBe(false);
    const destination = join(root, "restored"); expect(prepareRestore(backup.backup, destination).status).toBe("prepared");
    const restored = new Store(join(destination, "octoooo.sqlite")), restoredVault = new PersonalVault(restored.database);
    try {
      const restoredLocal = new PersonalLocalUnlock(restored.database, restoredVault, join(destination, "octoooo.sqlite.local-unlock"), true);
      expect(restoredLocal.status().enabled).toBe(false); expect(restoredVault.status()).toMatchObject({ state: "locked", restoreQuarantined: true });
      expect(existsSync(join(destination, "octoooo.sqlite.local-unlock"))).toBe(false);
      expect(() => restoredLocal.use(restoredLocal.status().revision, restoredVault.status().vaultGeneration, restoredVault.status().nodeId!)).toThrow("恢复节点");
      await restoredVault.unlock("synthetic-local-backup-recovery-phrase"); expect(() => restoredLocal.enable(restoredLocal.status().revision, restoredVault.status().vaultGeneration, restoredVault.status().nodeId!)).toThrow("恢复节点");
    } finally { restoredVault.dispose(); restored.close(); }
  } finally { vault.dispose(); store.close(); rmSync(root, { recursive: true, force: true }); }
});

it.skipIf(process.platform !== "win32")("UPGRADE.T02.995 cross-database construction rejects and lock audit failure does not undo committed revoke", async () => {
  const dir = mkdtempSync(join(tmpdir(), "anyvia-local-boundary-")), db = new Database(join(dir, "node.sqlite")), other = new Database(":memory:");
  const vault = new PersonalVault(db), service = new PersonalLocalUnlock(db, vault, join(dir, "local"), true);
  try {
    expect(() => new PersonalLocalUnlock(other, vault, join(dir, "other"), true)).toThrow("share vault database");
    await vault.initialize("synthetic-local-unlock-recovery-phrase"); service.enable(0, vault.status().vaultGeneration, vault.status().nodeId!);
    db.exec("CREATE TRIGGER reject_lock BEFORE INSERT ON personal_audit WHEN NEW.operation='vault.locked' BEGIN SELECT RAISE(ABORT,'lock audit failed'); END");
    expect(service.revoke(1, vault.status().vaultGeneration, vault.status().nodeId!)).toMatchObject({ enabled: false, revision: 2 });
    expect(vault.status().state).toBe("locked"); expect(service.status().enabled).toBe(false);
    expect(() => service.use(2, vault.status().vaultGeneration, vault.status().nodeId!)).toThrow("未启用");
    writePrivateFileExclusive(join(dir, "local", "unexpected-material"), "synthetic");
    expect(service.status()).toMatchObject({ materialRetained: true, retentionState: "unknown", retainedMaterialCount: null });
  } finally { db.exec("DROP TRIGGER IF EXISTS reject_lock"); vault.dispose(); db.close(); other.close(); rmSync(dir, { recursive: true, force: true }); }
});
it.skipIf(process.platform !== "win32")("UPGRADE.T02.996 local material binding and lock during unprotect never release a key", async () => {
  const dir = mkdtempSync(join(tmpdir(), "anyvia-local-race-")), db = new Database(join(dir, "node.sqlite")); let now = 1_900_000_000_000;
  const vault = new PersonalVault(db, () => now), service = new PersonalLocalUnlock(db, vault, join(dir, "local"), true);
  try {
    await vault.initialize("synthetic-local-unlock-recovery-phrase"); service.enable(0, vault.status().vaultGeneration, vault.status().nodeId!);
    const registration = db.prepare("SELECT registration_id FROM personal_local_unlock").get() as { registration_id: string };
    const path = join(dir, "local", registration.registration_id + ".json"), original = readFileSync(path), material = JSON.parse(original.toString()) as { envelope: string };
    const envelope = JSON.parse(material.envelope) as { tag: string }; envelope.tag = Buffer.alloc(16).toString("base64"); material.envelope = JSON.stringify(envelope);
    writeFileSync(path, JSON.stringify(material)); vault.lock(); now += 2000;
    expect(() => service.use(1, vault.status().vaultGeneration, vault.status().nodeId!)).toThrow(); expect(vault.status().state).toBe("locked");
    writeFileSync(path, original); now += 2000;
    const unprotect = windowsFs.unprotectLocal, intercepted = vi.spyOn(windowsFs, "unprotectLocal").mockImplementation((bytes, entropy) => { const key = unprotect(bytes, entropy); vault.lock(); return key; });
    try { expect(() => service.use(1, vault.status().vaultGeneration, vault.status().nodeId!)).toThrow("变化"); } finally { intercepted.mockRestore(); }
    expect(vault.status().state).toBe("locked");
    now += 2000; expect(service.use(1, vault.status().vaultGeneration, vault.status().nodeId!).state).toBe("unlocked");
    // Another node's registration binding cannot decrypt the same OS-protected material.
    vault.lock(); db.prepare("UPDATE personal_local_unlock SET node_id='other-node'").run(); now += 2000;
    expect(() => service.use(1, vault.status().vaultGeneration, vault.status().nodeId!)).toThrow("未启用"); expect(vault.status().state).toBe("locked");
  } finally { vault.dispose(); db.close(); rmSync(dir, { recursive: true, force: true }); }
});
it.skipIf(process.platform !== "win32")("UPGRADE.T02.997 retained inventory fails closed after its bounded scan", async () => {
  const dir = mkdtempSync(join(tmpdir(), "anyvia-local-inventory-")), db = new Database(join(dir, "node.sqlite")), vault = new PersonalVault(db);
  const local = join(dir, "local"), service = new PersonalLocalUnlock(db, vault, local, true);
  try {
    await vault.initialize("synthetic-local-unlock-recovery-phrase"); service.enable(0, vault.status().vaultGeneration, vault.status().nodeId!);
    // Zero-length synthetic files exercise directory metadata only; never secrets or arbitrary roots.
    for (let i = 0; i < 1024; i++) writeFileSync(join(local, `${i.toString(16).padStart(8, "0")}-0000-0000-0000-000000000000.json`), "");
    expect(service.status()).toMatchObject({ materialRetained: true, retentionState: "unknown", retainedMaterialCount: null });
  } finally { vault.dispose(); db.close(); rmSync(dir, { recursive: true, force: true }); }
});
