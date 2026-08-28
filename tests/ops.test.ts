import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";

interface BackupResult {
  status: string;
  backup: string;
  event_records: number;
  removed: string[];
  retention_warnings: string[];
}

function runBackup(environment: NodeJS.ProcessEnv, ...args: string[]): BackupResult {
  const output = execFileSync(
    process.execPath,
    [join(process.cwd(), "scripts/backup.mjs"), ...args],
    { cwd: process.cwd(), env: environment, encoding: "utf8" },
  );
  return JSON.parse(output) as BackupResult;
}

describe("运维脚本", () => {
  const directories: string[] = [];

  afterEach(() => {
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("从 WAL 数据库和 JSONL 生成可校验备份并执行受限保留", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-backup-test-"));
    directories.push(directory);
    const databasePath = join(directory, "source.sqlite");
    const eventLogPath = join(directory, "events.jsonl");
    const backupRoot = join(directory, "backups");
    const source = new Database(databasePath);
    source.pragma("journal_mode = WAL");
    source.exec("CREATE TABLE sample (id INTEGER PRIMARY KEY, value TEXT NOT NULL)");
    source.prepare("INSERT INTO sample (value) VALUES (?)").run("persisted-in-wal");
    writeFileSync(eventLogPath, '{"event_id":"one"}\n{"event_id":"two"}\n');

    const environment = {
      ...process.env,
      OCTO_DB_PATH: databasePath,
      OCTO_EVENT_LOG: eventLogPath,
      OCTO_BACKUP_DIR: backupRoot,
      OCTO_BACKUP_KEEP: "2",
    };
    try {
      runBackup(environment);
      runBackup(environment);
      const created = runBackup(environment);
      expect(created).toMatchObject({
        status: "verified",
        event_records: 2,
        retention_warnings: [],
      });
      expect(created.removed).toHaveLength(1);
      expect(
        readdirSync(backupRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory()),
      ).toHaveLength(2);
      expect(statSync(created.backup).mode & 0o077).toBe(0);

      const verified = runBackup(environment, "verify", created.backup);
      expect(verified).toMatchObject({ status: "verified", event_records: 2 });
      const restored = new Database(join(created.backup, "octoooo.sqlite"), {
        readonly: true,
      });
      try {
        expect(restored.prepare("SELECT value FROM sample").pluck().get()).toBe(
          "persisted-in-wal",
        );
      } finally {
        restored.close();
      }
      const manifest = readFileSync(join(created.backup, "manifest.json"), "utf8");
      expect(manifest).not.toContain(directory);
    } finally {
      source.close();
    }
  });

  it("Claude SessionEnd hook 只投递固定摘要，不外发 transcript 或 cwd", async () => {
    const token = "hook-source-token-0123456789abcdef";
    let authorization = "";
    let requestPath = "";
    let requestBody = "";
    const server = createServer((request, response) => {
      authorization = request.headers.authorization ?? "";
      requestPath = request.url ?? "";
      request.setEncoding("utf8");
      request.on("data", (chunk: string) => {
        requestBody += chunk;
      });
      request.on("end", () => {
        response.statusCode = 201;
        response.setHeader("Content-Type", "application/json");
        response.end('{"status":"accepted"}');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const child = spawn(
      process.execPath,
      [join(process.cwd(), "examples/claude-code/hooks/session-end.mjs")],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          OCTO_URL: `http://127.0.0.1:${String(address.port)}`,
          OCTO_SOURCE_TOKEN: token,
          OCTO_HOOK_LABEL: "本地 Claude",
        },
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.stdin.end(
      JSON.stringify({
        hook_event_name: "SessionEnd",
        reason: "clear",
        session_id: "must-not-leak",
        transcript_path: "/private/must-not-leak.jsonl",
        cwd: "/private/must-not-leak-project",
      }),
    );
    const exitCode = await new Promise<number | null>((resolve) => child.once("close", resolve));
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error === undefined ? resolve() : reject(error)));
    });

    expect(exitCode, stderr).toBe(0);
    expect(requestPath).toBe("/v1/events");
    expect(authorization).toBe(`Bearer ${token}`);
    expect(JSON.parse(requestBody)).toEqual({
      title: "本地 Claude 会话已结束",
      body: "退出原因：clear",
    });
    expect(requestBody).not.toContain("must-not-leak");
  });

  it.runIf(process.platform === "darwin")("渲染的 launchd plist 无占位符且通过 plutil", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-launchd-test-"));
    directories.push(directory);
    const outputPath = join(directory, "gateway.plist");
    execFileSync(
      process.execPath,
      [join(process.cwd(), "scripts/launchd.mjs"), "render", outputPath],
      { cwd: process.cwd(), encoding: "utf8" },
    );
    const rendered = readFileSync(outputPath, "utf8");
    expect(rendered).not.toContain("__OCTOOOO_ROOT__");
    expect(rendered).not.toContain("__NODE_PATH__");
    expect(rendered).toContain("com.octoooo.gateway");
  });
});
