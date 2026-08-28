#!/usr/bin/env node

import "dotenv/config";
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import Database from "better-sqlite3";

const backupNamePattern = /^\d{8}T\d{6}(?:\d{3})?Z-[0-9a-f]{8}$/;

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function fileEvidence(path) {
  return { bytes: statSync(path).size, sha256: sha256(path) };
}

function assertSafeChild(parent, child) {
  const relation = relative(resolve(parent), resolve(child));
  if (relation === "" || relation.startsWith("..") || relation.startsWith("/")) {
    throw new Error("备份目标越出备份根目录");
  }
}

function validateJsonl(path) {
  const content = readFileSync(path, "utf8");
  if (content.length === 0) return 0;
  if (!content.endsWith("\n")) {
    throw new Error(`${basename(path)} 末尾不是完整 JSONL 记录`);
  }
  const lines = content.slice(0, -1).split("\n");
  for (const [index, line] of lines.entries()) {
    if (line.length === 0) throw new Error(`JSONL 第 ${String(index + 1)} 行为空`);
    const value = JSON.parse(line);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error(`JSONL 第 ${String(index + 1)} 行不是对象`);
    }
  }
  return lines.length;
}

function verifySqlite(path) {
  const database = new Database(path, { readonly: true, fileMustExist: true });
  try {
    const result = database.pragma("integrity_check", { simple: true });
    if (result !== "ok") throw new Error(`SQLite integrity_check 失败：${String(result)}`);
  } finally {
    database.close();
  }
}

function verifyBackup(directory) {
  const root = resolve(directory);
  const manifestPath = join(root, "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (manifest.schema_version !== "1.0.0" || typeof manifest.files !== "object") {
    throw new Error("备份 manifest 格式无效");
  }
  for (const name of ["octoooo.sqlite", "events.jsonl"]) {
    const expected = manifest.files[name];
    const path = join(root, name);
    assertSafeChild(root, path);
    if (
      typeof expected !== "object" ||
      expected === null ||
      expected.bytes !== statSync(path).size ||
      expected.sha256 !== sha256(path)
    ) {
      throw new Error(`${name} 校验和不匹配`);
    }
  }
  verifySqlite(join(root, "octoooo.sqlite"));
  const events = validateJsonl(join(root, "events.jsonl"));
  if (events !== manifest.event_records) {
    throw new Error("JSONL 记录数与 manifest 不一致");
  }
  return { status: "verified", backup: root, event_records: events };
}

function isoName(date) {
  const compact = date.toISOString().replaceAll(/[-:.]/g, "");
  return `${compact}-${randomBytes(4).toString("hex")}`;
}

async function createBackup() {
  const databasePath = resolve(process.env.OCTO_DB_PATH ?? "data/octoooo.sqlite");
  const eventLogPath = resolve(process.env.OCTO_EVENT_LOG ?? "logs/events.jsonl");
  const backupRoot = resolve(process.env.OCTO_BACKUP_DIR ?? "backups");
  const retention = Number.parseInt(process.env.OCTO_BACKUP_KEEP ?? "14", 10);
  if (!Number.isInteger(retention) || retention < 1 || retention > 365) {
    throw new Error("OCTO_BACKUP_KEEP 必须是 1-365 的整数");
  }
  if (!existsSync(databasePath)) throw new Error(`SQLite 文件不存在：${databasePath}`);

  mkdirSync(backupRoot, { recursive: true, mode: 0o700 });
  chmodSync(backupRoot, 0o700);
  const name = isoName(new Date());
  const partial = join(backupRoot, `.partial-${name}`);
  const destination = join(backupRoot, name);
  assertSafeChild(backupRoot, partial);
  assertSafeChild(backupRoot, destination);
  mkdirSync(partial, { mode: 0o700 });

  try {
    const databaseBackup = join(partial, "octoooo.sqlite");
    const sourceDatabase = new Database(databasePath, {
      readonly: true,
      fileMustExist: true,
    });
    try {
      await sourceDatabase.backup(databaseBackup);
    } finally {
      sourceDatabase.close();
    }
    chmodSync(databaseBackup, 0o600);
    verifySqlite(databaseBackup);

    const eventBackup = join(partial, "events.jsonl");
    let eventContent = existsSync(eventLogPath) ? readFileSync(eventLogPath) : Buffer.alloc(0);
    let omittedPartialRecord = false;
    if (eventContent.length > 0 && eventContent.at(-1) !== 0x0a) {
      const newline = eventContent.lastIndexOf(0x0a);
      eventContent = newline < 0 ? Buffer.alloc(0) : eventContent.subarray(0, newline + 1);
      omittedPartialRecord = true;
    }
    writeFileSync(eventBackup, eventContent, { mode: 0o600 });
    const eventRecords = validateJsonl(eventBackup);

    const manifest = {
      schema_version: "1.0.0",
      created_at: new Date().toISOString(),
      source: {
        database: basename(databasePath),
        event_log: basename(eventLogPath),
        event_log_present: existsSync(eventLogPath),
      },
      event_records: eventRecords,
      omitted_partial_event_record: omittedPartialRecord,
      files: {
        "octoooo.sqlite": fileEvidence(databaseBackup),
        "events.jsonl": fileEvidence(eventBackup),
      },
    };
    const manifestPath = join(partial, "manifest.json");
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    const verified = verifyBackup(partial);
    renameSync(partial, destination);

    const backups = readdirSync(backupRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && backupNamePattern.test(entry.name))
      .map((entry) => ({
        name: entry.name,
        modified_at_ms: statSync(join(backupRoot, entry.name)).mtimeMs,
      }))
      .sort(
        (left, right) =>
          right.modified_at_ms - left.modified_at_ms || right.name.localeCompare(left.name),
      );
    const removed = [];
    const retentionWarnings = [];
    const expired = backups
      .filter((backup) => backup.name !== name)
      .slice(Math.max(0, retention - 1));
    for (const { name: oldName } of expired) {
      const oldPath = join(backupRoot, oldName);
      assertSafeChild(backupRoot, oldPath);
      try {
        rmSync(oldPath, { recursive: true, force: false });
        removed.push(oldName);
      } catch (error) {
        retentionWarnings.push(
          `${oldName}: ${error instanceof Error ? error.message : "删除失败"}`,
        );
      }
    }
    return {
      ...verified,
      backup: destination,
      retention,
      removed,
      retention_warnings: retentionWarnings,
    };
  } catch (error) {
    rmSync(partial, { recursive: true, force: true });
    throw error;
  }
}

try {
  const [command = "create", path] = process.argv.slice(2);
  const result =
    command === "create"
      ? await createBackup()
      : command === "verify" && path !== undefined
        ? verifyBackup(path)
        : (() => {
            throw new Error("用法: pnpm backup [create] | pnpm backup verify <backup-directory>");
          })();
  process.stdout.write(`${JSON.stringify(result)}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : "未知备份错误"}\n`);
  process.exitCode = 1;
}
