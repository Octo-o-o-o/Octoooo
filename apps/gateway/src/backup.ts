#!/usr/bin/env node
import { isEntrypoint } from "./entrypoint.js";
import { quarantineRestoredWork } from "./adapters/sqlite/restore.js";
import { attachmentBackupManifest, attachmentSnapshotInventory, type AttachmentBackupPin } from "./adapters/sqlite/personal-attachments.js";
import { releaseAttachmentPinAndCollect } from "./adapters/sqlite/personal-attachment-gc.js";
import { mkdtempSync, lstatSync } from "./windows-private-fs.js";

import { randomBytes } from "node:crypto";
import { chmodSync,  readdirSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import Database from "better-sqlite3";
import { parse as parseYaml } from "yaml";
import {
  SQLITE_SIDECAR_SUFFIXES,
  assertExistingDedicatedDirectory,
  assertOwnedCleanupRetained,
  assertPersistentPathCollisions,
  assertSafeWritableFile,
  copyRegularFileNoFollow,
  ensurePrivateDirectory,
  existingSqliteSidecars,
  finalizeNewPrivateFile,
  inspectPersistentPath,
  PrivateCreationTracker,
  readRegularFileBuffer,
  hashRegularFileNoFollow,
  readRegularFileSync,
  rethrowAfterOwnedCleanup,
  writePrivateFileExclusive,
  type PrivateCleanupHooks,
  type PrivateCopyOptions,
  type PrivateWriteSync,
} from "./private-fs.js";
import { redactErrorMessage } from "./redact.js";
import { applyRuntimeEnv, assertRuntimeEnvFile, resolveRuntimeEnvFile } from "./runtime-env.js";

const backupNamePattern = /^\d{8}T\d{6}(?:\d{3})?Z-[0-9a-f]{8}$/;

const ROLLBACK_CANONICAL_FILES = [
  "docs/contracts/activity.schema.json",
  "docs/contracts/event-envelope.schema.json",
  "docs/contracts/provider-inventory.schema.json",
  "devices.yaml",
] as const;

const BACKUP_PAYLOAD_FILES = [
  "octoooo.sqlite",
  "events.jsonl",
  ...ROLLBACK_CANONICAL_FILES,
] as const;

const ONE_OH_SCHEMA_IDS = {
  "docs/contracts/activity.schema.json": "urn:octoooo:schema:activity:1.0.0",
  "docs/contracts/event-envelope.schema.json": "urn:octoooo:schema:event-envelope:1.0.0",
  "docs/contracts/provider-inventory.schema.json": "urn:octoooo:schema:provider-inventory:1.0.0",
} as const;

function fileEvidence(path: string): { bytes: number; sha256: string } {
  assertSafeWritableFile(path);
  return hashRegularFileNoFollow(path);
}

function assertSafeChild(parent: string, child: string): void {
  const relation = relative(resolve(parent), resolve(child));
  if (relation === "" || relation.startsWith("..") || relation.startsWith("/")) {
    throw new Error("备份目标越出备份根目录");
  }
}

function attachmentFiles(manifest: AttachmentBackupPin): Array<{ relativePath: string; byteLength: number; sha256: string }> {
  const files = manifest.objects.flatMap(object => object.files);
  const names = new Set<string>();
  for (const file of files) {
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/(0|[1-9][0-9]{0,3})\.chunk$/.test(file.relativePath) || names.has(file.relativePath)) throw new Error("附件备份路径或重复清单无效");
    names.add(file.relativePath);
  }
  return files;
}

function copyAttachmentFiles(manifest: AttachmentBackupPin, source: string, destination: string, tracker: PrivateCreationTracker): void {
  for (const file of attachmentFiles(manifest)) {
    const from = join(source, file.relativePath), to = join(destination, file.relativePath);
    assertSafeChild(source, from); assertSafeChild(destination, to);
    ensurePrivateDirectory(dirname(to), tracker);
    copyRegularFileNoFollow(from, to, { tracker }); finalizeNewPrivateFile(to);
    const copied = fileEvidence(to);
    if (copied.bytes !== file.byteLength || copied.sha256 !== file.sha256) throw new Error("附件备份副本校验失败");
  }
}

function assertAttachmentSnapshot(database: Database.Database, manifest: AttachmentBackupPin | undefined): void {
  const expected = attachmentSnapshotInventory(database);
  if (!manifest) {
    if (expected.objects.length) throw new Error("备份缺少加密附件清单");
    return;
  }
  const { pinId, ...actual } = manifest;
  if (typeof pinId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(pinId) || JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error("附件清单不对应SQLite精确快照");
}

function validateJsonl(path: string): number {
  const content = readRegularFileSync(path);
  if (content.length === 0) return 0;
  if (!content.endsWith("\n")) {
    throw new Error("JSONL 末尾不是完整 JSONL 记录");
  }
  const lines = content.slice(0, -1).split("\n");
  for (const [index, line] of lines.entries()) {
    if (line.length === 0) throw new Error(`JSONL 第 ${String(index + 1)} 行为空`);
    const value = JSON.parse(line) as unknown;
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error(`JSONL 第 ${String(index + 1)} 行不是对象`);
    }
  }
  return lines.length;
}

export interface BackupIoOptions {
  temporaryTracker?: PrivateCreationTracker;
  verificationRoot?: string;
  onRename?: (from: string, to: string) => void;
  exclusiveWrite?: {
    writeSync?: PrivateWriteSync;
    fsyncSync?: (fd: number) => void;
    cleanupHooks?: PrivateCleanupHooks;
  };
  sqliteCopy?: Omit<PrivateCopyOptions, "tracker">;
  ownedCleanup?: PrivateCleanupHooks;
}

function withCopiedSqlite<T>(
  path: string,
  options: BackupIoOptions,
  fn: (database: Database.Database) => T,
): T {
  const before = existingSqliteSidecars(path);
  inspectPersistentPath(path);
  assertSafeWritableFile(path);
  const tracker = new PrivateCreationTracker(options.ownedCleanup ?? {});
  let operationError: unknown;
  let value: T | undefined;
  try {
    const tempDirectory = mkdtempSync(join(options.verificationRoot ?? tmpdir(), "octoooo-verify-sqlite-"));
    tracker.recordDirectory(tempDirectory, lstatSync(tempDirectory));
    chmodSync(tempDirectory, 0o700);
    const copied = join(tempDirectory, "octoooo.sqlite");
    copyRegularFileNoFollow(path, copied, { ...options.sqliteCopy, ...(options.temporaryTracker ? {tracker:options.temporaryTracker} : {}) });
    finalizeNewPrivateFile(copied);
    const database = new Database(copied, { readonly: true, fileMustExist: true });
    try {
      value = fn(database);
    } finally {
      database.close();
    }
  } catch (error) {
    operationError = error;
  }
  if (operationError !== undefined) {
    rethrowAfterOwnedCleanup(tracker, operationError, "SQLite 检查清理失败");
  }
  assertOwnedCleanupRetained(tracker);
  const after = existingSqliteSidecars(path);
  if (before.size !== after.size || [...before].some((entry) => !after.has(entry))) {
    throw new Error("SQLite 检查对路径产生了写入");
  }
  return value as T;
}

function verifySqlite(path: string, options: BackupIoOptions = {}): void {
  withCopiedSqlite(path, options, (database) => {
    const result = database.pragma("integrity_check", { simple: true });
    if (result !== "ok") throw new Error("SQLite integrity_check 失败");
  });
}

function assertOneOhSchema(path: string, expectedId: string): void {
  const value = JSON.parse(readRegularFileSync(path)) as unknown;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${basename(path)} 不是对象`);
  }
  const schema = value as {
    $id?: unknown;
    properties?: { schema_version?: { const?: unknown } };
  };
  if (schema.$id !== expectedId) {
    throw new Error(`${basename(path)} $id 不是 1.0.0`);
  }
  if (schema.properties?.schema_version?.const !== "1.0.0") {
    throw new Error(`${basename(path)} schema_version const 不是 1.0.0`);
  }
}

function assertOneOhDevicesYaml(path: string): void {
  const value = parseYaml(readRegularFileSync(path)) as unknown;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("devices.yaml 不是对象");
  }
  if ((value as { schema_version?: unknown }).schema_version !== "1.0.0") {
    throw new Error("devices.yaml schema_version 不是 1.0.0");
  }
}

function assertOneOhActivitiesTable(database: Database.Database): void {
  const result = database.pragma("integrity_check", { simple: true });
  if (result !== "ok") throw new Error("SQLite integrity_check 失败");
  const exists = database
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'activities'")
    .get();
  if (exists === undefined) {
    throw new Error("activities 表不存在");
  }
  const columns = database.pragma("table_info(activities)") as Array<{ name: string }>;
  if (columns.some((column) => column.name === "source_id")) {
    throw new Error("activities 含有 source_id");
  }
}

function assertSourceDatabase(databasePath: string): void {
  const inspected = inspectPersistentPath(databasePath);
  if (!inspected.exists) {
    throw new Error("SQLite 文件不存在");
  }
  assertSafeWritableFile(databasePath);
  for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
    const sidecar = `${resolve(databasePath)}${suffix}`;
    const sidecarInspected = inspectPersistentPath(sidecar);
    if (!sidecarInspected.exists) continue;
    assertSafeWritableFile(sidecar);
  }
}

export function verifyBackup(
  directory: string,
  options: BackupIoOptions = {},
): {
  status: "verified";
  backup: string;
  event_records: number;
} {
  const root = resolve(directory);
  inspectPersistentPath(root);
  assertExistingDedicatedDirectory(root);
  const manifestPath = join(root, "manifest.json");
  const databasePath = join(root, "octoooo.sqlite");
  const eventLogPath = join(root, "events.jsonl");
  assertPersistentPathCollisions({
    backupDirectory: root,
    backupDatabasePath: databasePath,
    backupEventLogPath: eventLogPath,
    backupManifestPath: manifestPath,
  });
  assertSafeWritableFile(manifestPath);
  const manifest = JSON.parse(readRegularFileSync(manifestPath)) as {
    schema_version?: unknown;
    files?: Record<string, { bytes?: unknown; sha256?: unknown }>;
    event_records?: unknown;
    attachments?: AttachmentBackupPin;
  };
  if (manifest.schema_version !== "1.0.0" || typeof manifest.files !== "object" || manifest.files === null) {
    throw new Error("备份 manifest 格式无效");
  }
  for (const name of BACKUP_PAYLOAD_FILES) {
    const expected = manifest.files[name];
    const path = join(root, name);
    assertSafeChild(root, path);
    inspectPersistentPath(path);
    const evidence = fileEvidence(path);
    if (
      typeof expected !== "object" ||
      expected === null ||
      expected.bytes !== evidence.bytes ||
      expected.sha256 !== evidence.sha256
    ) {
      throw new Error(`${name} 校验和不匹配`);
    }
  }
  withCopiedSqlite(databasePath, options, database => {
    if (database.pragma("integrity_check", { simple: true }) !== "ok") throw new Error("SQLite integrity_check 失败");
    if (!database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_attachments'").get()) {
      if (manifest.attachments !== undefined) throw new Error("附件清单与快照不匹配");
      return;
    }
    assertAttachmentSnapshot(database, manifest.attachments);
    if (!manifest.attachments) return;
    for (const file of attachmentFiles(manifest.attachments)) {
      const path = join(root, "attachments", file.relativePath); assertSafeChild(root, path);
      const evidence = fileEvidence(path);
      if (evidence.bytes !== file.byteLength || evidence.sha256 !== file.sha256) throw new Error("附件备份内容校验失败");
    }
  });
  const events = validateJsonl(eventLogPath);
  if (events !== manifest.event_records) {
    throw new Error("JSONL 记录数与 manifest 不一致");
  }
  return { status: "verified", backup: root, event_records: events };
}

export function verifyOneOhRollbackBundle(
  directory: string,
  options: BackupIoOptions = {},
): {
  status: "verified";
  backup: string;
  event_records: number;
} {
  const verified = verifyBackup(directory, options);
  const root = resolve(directory);
  for (const [relative, expectedId] of Object.entries(ONE_OH_SCHEMA_IDS)) {
    assertOneOhSchema(join(root, relative), expectedId);
  }
  assertOneOhDevicesYaml(join(root, "devices.yaml"));
  withCopiedSqlite(join(root, "octoooo.sqlite"), options, (database) => {
    assertOneOhActivitiesTable(database);
  });
  validateJsonl(join(root, "events.jsonl"));
  return verified;
}

function isoName(date: Date): string {
  const compact = date.toISOString().replaceAll(/[-:.]/g, "");
  return `${compact}-${randomBytes(4).toString("hex")}`;
}

export async function createBackup(
  env: NodeJS.ProcessEnv = process.env,
  cwd = process.cwd(),
  options: BackupIoOptions = {},
): Promise<{
  status: "verified";
  backup: string;
  dataSnapshotAt: number;
  event_records: number;
  retention: number;
  removed: string[];
  retention_warnings: string[];
}> {
  const envFile = resolveRuntimeEnvFile(cwd, env);
  assertRuntimeEnvFile(envFile);
  const databasePath = resolve(cwd, env.OCTO_DB_PATH ?? "data/octoooo.sqlite");
  const eventLogPath = resolve(cwd, env.OCTO_EVENT_LOG ?? "logs/events.jsonl");
  const providerInventoryPath = resolve(cwd, env.OCTO_DEVICES_PATH ?? "devices.yaml");
  const backupRoot = resolve(cwd, env.OCTO_BACKUP_DIR ?? "backups");
  const retention = Number.parseInt(env.OCTO_BACKUP_KEEP ?? "14", 10);
  if (!Number.isInteger(retention) || retention < 1 || retention > 365) {
    throw new Error("OCTO_BACKUP_KEEP 必须是 1-365 的整数");
  }

  assertPersistentPathCollisions({
    databasePath,
    eventLogPath,
    providerInventoryPath,
    envFile,
    backupRoot,
  });
  assertSourceDatabase(databasePath);
  const eventLogInspected = inspectPersistentPath(eventLogPath);
  if (eventLogInspected.exists) {
    assertSafeWritableFile(eventLogPath);
  }
  inspectPersistentPath(backupRoot);
  ensurePrivateDirectory(backupRoot);

  const name = isoName(new Date());
  const partial = join(backupRoot, `.partial-${name}`);
  const destination = join(backupRoot, name);
  assertSafeChild(backupRoot, partial);
  assertSafeChild(backupRoot, destination);
  const databaseBackup = join(partial, "octoooo.sqlite");
  const eventBackup = join(partial, "events.jsonl");
  const manifestPath = join(partial, "manifest.json");
  assertPersistentPathCollisions({
    databasePath,
    eventLogPath,
    providerInventoryPath,
    envFile,
    backupRoot,
    backupDirectory: destination,
    backupDatabasePath: databaseBackup,
    backupEventLogPath: eventBackup,
    backupManifestPath: manifestPath,
  });
  inspectPersistentPath(partial);
  inspectPersistentPath(destination);
  if (inspectPersistentPath(destination).exists) {
    throw new Error("备份目标已存在");
  }
  const tracker = new PrivateCreationTracker(options.ownedCleanup ?? {});
  const exclusiveWrite = {...options.exclusiveWrite,...(options.temporaryTracker ? {tracker:options.temporaryTracker} : {})};
  let pinnedDatabase: Database.Database | undefined;
  let attachmentPin: AttachmentBackupPin | undefined;

  try {
    ensurePrivateDirectory(partial, tracker);
    const sourceDatabase = new Database(databasePath, {
      readonly: true,
      fileMustExist: true,
    });
    let snapshot: Buffer;let dataSnapshotAt=0;
    try {
      if (sourceDatabase.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_attachments'").get()) {
        sourceDatabase.close();
        pinnedDatabase = new Database(databasePath, { fileMustExist: true });
        snapshot = pinnedDatabase.transaction(() => {
          attachmentPin = attachmentBackupManifest(pinnedDatabase!, `backup_${randomBytes(16).toString("hex")}`);
          dataSnapshotAt=Date.now();return pinnedDatabase!.serialize();
        }).immediate();
      } else snapshot = sourceDatabase.transaction(()=>{dataSnapshotAt=Date.now();return sourceDatabase.serialize();})();
    } finally {
      if (sourceDatabase.open) sourceDatabase.close();
    }
    if (!Buffer.isBuffer(snapshot) || snapshot.byteLength === 0) {
      throw new Error("SQLite 备份序列化失败");
    }
    try { writePrivateFileExclusive(databaseBackup, snapshot, exclusiveWrite); } finally { snapshot.fill(0); }
    finalizeNewPrivateFile(databaseBackup);
    verifySqlite(databaseBackup, options);

    let eventContent: Buffer = Buffer.alloc(0);
    let omittedPartialRecord = false;
    if (eventLogInspected.exists) {
      eventContent = readRegularFileBuffer(eventLogPath);
      if (eventContent.length > 0 && eventContent.at(-1) !== 0x0a) {
        const newline = eventContent.lastIndexOf(0x0a);
        eventContent =
          newline < 0 ? Buffer.alloc(0) : Buffer.from(eventContent.subarray(0, newline + 1));
        omittedPartialRecord = true;
      }
    }
    writePrivateFileExclusive(eventBackup, eventContent, exclusiveWrite);
    const eventRecords = validateJsonl(eventBackup);

    const files: Record<string, { bytes: number; sha256: string }> = {
      "octoooo.sqlite": fileEvidence(databaseBackup),
      "events.jsonl": fileEvidence(eventBackup),
    };
    for (const relative of ROLLBACK_CANONICAL_FILES) {
      const source =
        relative === "devices.yaml" ? providerInventoryPath : resolve(cwd, relative);
      const copied = join(partial, relative);
      assertSafeChild(partial, copied);
      inspectPersistentPath(source);
      inspectPersistentPath(copied);
      const parent = dirname(copied);
      if (parent !== partial) {
        ensurePrivateDirectory(parent, tracker);
      }
      writePrivateFileExclusive(copied, readRegularFileBuffer(source), exclusiveWrite);
      finalizeNewPrivateFile(copied);
      files[relative] = fileEvidence(copied);
    }
    if (attachmentPin) copyAttachmentFiles(attachmentPin, `${databasePath}.attachments`, join(partial, "attachments"), options.temporaryTracker ?? tracker);

    const manifest = {
      schema_version: "1.0.0",
      created_at: new Date().toISOString(),
      data_snapshot_at: dataSnapshotAt,
      source: {
        database: basename(databasePath),
        event_log: basename(eventLogPath),
        event_log_present: eventLogInspected.exists,
      },
      event_records: eventRecords,
      omitted_partial_event_record: omittedPartialRecord,
      files,
      ...(attachmentPin ? { attachments: attachmentPin } : {}),
    };
    writePrivateFileExclusive(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, exclusiveWrite);
    const verified = verifyBackup(partial, options);
    inspectPersistentPath(destination);
    options.onRename?.(partial,destination);
    renameSync(partial, destination);

    const backups = readdirSync(backupRoot, { withFileTypes: true })
      .filter(
        (entry) =>
          !entry.isSymbolicLink() && entry.isDirectory() && backupNamePattern.test(entry.name),
      )
      .map((entry) => {
        const oldPath = join(backupRoot, entry.name);
        inspectPersistentPath(oldPath);
        assertExistingDedicatedDirectory(oldPath);
        const stats = inspectPersistentPath(oldPath).stats;
        if (stats === null) throw new Error("持久化目录不存在");
        return { name: entry.name, modified_at_ms: stats.mtimeMs };
      })
      .sort(
        (left, right) =>
          right.modified_at_ms - left.modified_at_ms || right.name.localeCompare(left.name),
      );
    const removed: string[] = [];
    const retentionWarnings: string[] = [];
    const expired = backups
      .filter((backup) => backup.name !== name)
      .slice(Math.max(0, retention - 1));
    for (const { name: oldName } of expired) {
      const oldPath = join(backupRoot, oldName);
      assertSafeChild(backupRoot, oldPath);
      try {
        inspectPersistentPath(oldPath);
        assertExistingDedicatedDirectory(oldPath);
        rmSync(oldPath, { recursive: true, force: false });
        removed.push(oldName);
      } catch (error) {
        retentionWarnings.push(`${oldName}: ${redactErrorMessage(error, "删除失败")}`);
      }
    }
    return {
      ...verified,
      backup: destination,
      dataSnapshotAt,
      retention,
      removed,
      retention_warnings: retentionWarnings,
    };
  } catch (error) {
    rethrowAfterOwnedCleanup(tracker, error, "备份失败清理失败");
    throw error;
  } finally {
    if (pinnedDatabase) {
      try { if (attachmentPin) releaseAttachmentPinAndCollect(pinnedDatabase, attachmentPin.pinId, `${databasePath}.attachments`); }
      finally { pinnedDatabase.close(); }
    }
  }
}

/** Prepare an offline restore without trusting credentials from a rollbackable backup. */
export function prepareRestore(directory: string, destination: string, expectedRestrictionSequence?: number): {
  status: "prepared"; directory: string; revoked_devices: number;
} {
  verifyBackup(directory);
  const output = resolve(destination);
  const withinBackup = relative(resolve(directory), output);
  if (!withinBackup || (!isAbsolute(withinBackup) && withinBackup !== ".." && !withinBackup.startsWith(".."+sep))) {
    throw new Error("恢复目标不能位于原备份内");
  }
  inspectPersistentPath(output);
  if (inspectPersistentPath(output).exists) throw new Error("恢复目标必须是尚不存在的新目录");
  const tracker = new PrivateCreationTracker();
  let revokedDevices = 0;
  let quarantined: Record<string, number> = {};
  try {
    ensurePrivateDirectory(output, tracker);
    const copied = join(output, "octoooo.sqlite");
    copyRegularFileNoFollow(join(resolve(directory), "octoooo.sqlite"), copied, { tracker });
    const restoreManifest = JSON.parse(readRegularFileSync(join(resolve(directory), "manifest.json"))) as { attachments?: AttachmentBackupPin; files?: Record<string, { bytes: number; sha256: string }> };
    const expectedDatabase = restoreManifest.files?.["octoooo.sqlite"], copiedDatabase = fileEvidence(copied);
    if (!expectedDatabase || expectedDatabase.bytes !== copiedDatabase.bytes || expectedDatabase.sha256 !== copiedDatabase.sha256) throw new Error("实际恢复副本与备份清单不一致");
    const database = new Database(copied, { fileMustExist: true });
    try {
      // 在已验证的恢复副本上核对限制水位，避免只读打开原 WAL 快照产生 sidecar。
      if (expectedRestrictionSequence !== undefined) {
        const sourceRestriction = database.prepare("SELECT restriction_sequence AS sequence FROM personal_vault WHERE singleton=1").get() as { sequence: number } | undefined;
        if (!Number.isSafeInteger(expectedRestrictionSequence) || expectedRestrictionSequence < 0 ||
          (sourceRestriction?.sequence ?? 0) !== expectedRestrictionSequence) {
          throw new Error("外部限制水位不匹配已认证的快照");
        }
      }
      // Verify the bytes actually copied, after all source reads; the earlier verification is not a lease.
      assertAttachmentSnapshot(database, restoreManifest.attachments);
      if (restoreManifest.attachments) copyAttachmentFiles(restoreManifest.attachments, join(resolve(directory), "attachments"), `${copied}.attachments`, tracker);
      database.pragma("journal_mode = DELETE");
      database.transaction(() => {
        quarantined = quarantineRestoredWork(database);
        // Snapshot pins belong to the old backup jobs, never to jobs on the restored node.
        if (database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_attachment_pins'").get()) database.exec("DELETE FROM personal_attachment_pins");
        revokedDevices = database.prepare("UPDATE devices SET revoked_at = ?, token_hash = lower(hex(randomblob(32)))")
          .run(new Date().toISOString()).changes;
        for (const table of ["pairings", "legacy_object_grants", "query_authorizations",
          "sync_snapshots", "sync_cursors", "sync_timed_projections", "native_push_registrations"]) {
          if (database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) {
            database.exec(`DELETE FROM ${table}`);
          }
        }
      })();
      if (database.pragma("integrity_check", { simple: true }) !== "ok") throw new Error("恢复副本完整性检查失败");
    } finally { database.close(); }
    finalizeNewPrivateFile(copied);
    const restoredDatabaseEvidence = fileEvidence(copied);
    const restoredEvents = join(output, "events.jsonl");
    copyRegularFileNoFollow(join(resolve(directory), "events.jsonl"), restoredEvents, { tracker }); finalizeNewPrivateFile(restoredEvents);
    const expectedEvents = restoreManifest.files?.["events.jsonl"], copiedEvents = fileEvidence(restoredEvents);
    if (!expectedEvents || expectedEvents.bytes !== copiedEvents.bytes || expectedEvents.sha256 !== copiedEvents.sha256) throw new Error("实际恢复事件与备份清单不一致");
    writePrivateFileExclusive(join(output, "restore.json"), JSON.stringify({
      version: 2,
      created_at: new Date().toISOString(), revoked_devices: revokedDevices,
      requires_pairing: true, requires_native_reconciliation: true, quarantined,
      database_sha256: restoredDatabaseEvidence.sha256,
      source_database_sha256: copiedDatabase.sha256,
      source_manifest_sha256: fileEvidence(join(resolve(directory), "manifest.json")).sha256,
      files: {
        "octoooo.sqlite": restoredDatabaseEvidence,
        "events.jsonl": copiedEvents,
        ...Object.fromEntries((restoreManifest.attachments ? attachmentFiles(restoreManifest.attachments) : []).map(file =>
          [`octoooo.sqlite.attachments/${file.relativePath}`, {bytes: file.byteLength, sha256: file.sha256}])),
      },
    }, null, 2) + "\n");
    return { status: "prepared", directory: output, revoked_devices: revokedDevices };
  } catch (error) {
    rethrowAfterOwnedCleanup(tracker, error, "恢复副本准备失败");
  }
}

/** Upgrade staging only; caller must first persist the destination reservation
 * and prove the original writer stopped. Unlike backup recovery this preserves
 * domain rows for target-runtime migration; it never starts a Gateway. */
export function prepareUpgradeCopy(directory: string, destination: string): {
  directory: string; databaseSha256: string; eventLogSha256: string;
} {
  const input = resolve(directory), output = resolve(destination);
  const manifestEvidence = fileEvidence(join(input, "manifest.json"));
  verifyBackup(directory);
  const withinBackup = relative(input, output);
  if (!withinBackup || (!isAbsolute(withinBackup) && withinBackup !== ".." && !withinBackup.startsWith(".." + sep))) throw new Error("升级副本不能位于原快照内");
  if (inspectPersistentPath(output).exists) throw new Error("升级副本必须使用尚不存在的新目录");
  const tracker = new PrivateCreationTracker();
  try {
    ensurePrivateDirectory(output, tracker);
    const manifest = JSON.parse(readRegularFileSync(join(input, "manifest.json"))) as { attachments?: AttachmentBackupPin; files: Record<string, { bytes: number; sha256: string }> };
    for (const name of ["octoooo.sqlite", "events.jsonl"] as const) {
      const target = join(output, name);
      copyRegularFileNoFollow(join(input, name), target, { tracker });
      finalizeNewPrivateFile(target);
      const actual = fileEvidence(target), expected = manifest.files[name];
      if (!expected || actual.bytes !== expected.bytes || actual.sha256 !== expected.sha256) throw new Error("升级实际副本与原快照不一致");
    }
    const databasePath = join(output, "octoooo.sqlite");
    // verifyBackup authenticated the copied SQLite inventory; exact database
    // and manifest hashes bind the bytes without opening a new WAL reader.
    if (manifest.attachments) copyAttachmentFiles(manifest.attachments, join(input, "attachments"), `${databasePath}.attachments`, tracker);
    if (fileEvidence(join(input, "manifest.json")).sha256 !== manifestEvidence.sha256) throw new Error("升级复制期间快照清单变化");
    return { directory: output, databaseSha256: fileEvidence(databasePath).sha256, eventLogSha256: fileEvidence(join(output, "events.jsonl")).sha256 };
  } catch (error) {
    rethrowAfterOwnedCleanup(tracker, error, "升级副本准备失败");
  }
}

async function main(): Promise<void> {
  applyRuntimeEnv();
  const [command = "create", path, destination] = process.argv.slice(2);
  const result =
    command === "create"
      ? await createBackup()
      : command === "verify" && path !== undefined
        ? verifyBackup(path)
        : command === "prepare-restore" && path !== undefined && destination !== undefined
          ? prepareRestore(path, destination)
          : (() => {
            throw new Error("用法: pnpm backup [create] | pnpm backup verify <backup-directory> | pnpm backup prepare-restore <backup-directory> <new-directory>");
          })();
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

if (
  process.argv[1] !== undefined &&
  // A consumer bundle changes import.meta.url to its own entry URL.
  // Only the named backup CLI may run this command dispatcher.
  /^backup\.(?:ts|js|mjs)$/u.test(basename(process.argv[1])) &&
  isEntrypoint(import.meta.url)
) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(`${redactErrorMessage(error, "未知备份错误")}\n`);
    process.exitCode = 1;
  }
}
