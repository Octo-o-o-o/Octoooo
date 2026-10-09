import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  namedPipeFixture,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
  writeSync,
} from "../src/test-support/fs-fixtures.js";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";
import {
  install,
  summarizeLaunchdStatus,
  writeValidatedPlist,
} from "../scripts/launchd.mjs";
import { createBackup, prepareRestore, verifyBackup, verifyOneOhRollbackBundle } from "../src/backup.js";
import { SQLITE_SIDECAR_SUFFIXES, lstatOptional } from "../src/private-fs.js";

import { Store } from "../src/store.js";
import { QueryAuthorization, parseQueryGrant } from "../src/authorization.js";
import type { RoutingService } from "../src/routing.js";
import { InputRepository } from "../apps/gateway/src/adapters/sqlite/agent-input.js";
import { InputDispatcher } from "../apps/gateway/src/modules/agent-input/application/dispatcher.js";
import { SourceObservations } from "../src/source-observations.js";
import { UsageFacts } from "../src/usage-facts.js";
import { ConsistentSync } from "../src/sync.js";
import { ChannelStore } from "../src/channels/feishu/store.js";

interface BackupResult {
  status: string;
  backup: string;
  event_records: number;
  removed: string[];
  retention_warnings: string[];
}

function runBackup(environment: NodeJS.ProcessEnv, cwd: string, ...args: string[]): BackupResult {
  const output = execFileSync(
    process.execPath,
    [join(process.cwd(), "scripts/backup.mjs"), ...args],
    { cwd, env: environment, encoding: "utf8" },
  );
  return JSON.parse(output) as BackupResult;
}

function fingerprint(path: string): {
  exists: boolean;
  mode?: number;
  size?: number;
  ino?: number | bigint;
  mtimeMs?: number;
  nlink?: number;
  isSymbolicLink?: boolean;
  content?: string;
} {
  const stats = lstatOptional(path);
  if (stats === null) return { exists: false };
  const snapshot: {
    exists: boolean;
    mode?: number;
    size?: number;
    ino?: number | bigint;
    mtimeMs?: number;
    nlink?: number;
    isSymbolicLink?: boolean;
    content?: string;
  } = {
    exists: true,
    mode: stats.mode,
    size: stats.size,
    ino: stats.ino,
    mtimeMs: stats.mtimeMs,
    nlink: stats.nlink,
    isSymbolicLink: stats.isSymbolicLink(),
  };
  if (stats.isFile() && !stats.isSymbolicLink()) {
    snapshot.content = readFileSync(path, "utf8");
  }
  return snapshot;
}

function isolatedBackupEnv(
  directory: string,
  extra: NodeJS.ProcessEnv = {},
): NodeJS.ProcessEnv {
  const envFile = join(directory, ".env");
  if (!existsSync(envFile)) {
    writeFileSync(envFile, "\n", { mode: 0o600 });
    chmodSync(envFile, 0o600);
  }
  const isolated: NodeJS.ProcessEnv = { ...process.env };
  delete isolated.DOTENV_CONFIG_PATH;
  for (const key of Object.keys(isolated)) {
    if (key.startsWith("OCTO_")) delete isolated[key];
  }
  isolated.DOTENV_CONFIG_PATH = envFile;
  return { ...isolated, ...extra };
}

function chmodPrivateFile(path: string): void {
  if (existsSync(path) && lstatSync(path).isFile()) {
    chmodSync(path, 0o600);
  }
}

const CANONICAL_ROLLBACK_FILES = [
  "docs/contracts/activity.schema.json",
  "docs/contracts/event-envelope.schema.json",
  "docs/contracts/provider-inventory.schema.json",
  "devices.yaml",
] as const;

const BACKUP_TREE_FILES = [
  "octoooo.sqlite",
  "events.jsonl",
  "manifest.json",
  ...CANONICAL_ROLLBACK_FILES,
] as const;

function seedCanonicalRollbackFiles(cwd: string): void {
  for (const relative of CANONICAL_ROLLBACK_FILES) {
    const dest = join(cwd, relative);
    mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
    copyFileSync(join(process.cwd(), relative), dest);
  }
}

function seedOneOhRollbackFiles(cwd: string): void {
  const mapping = {
    "docs/contracts/activity.schema.json": "docs/contracts/history/activity.1.0.0.schema.json",
    "docs/contracts/event-envelope.schema.json":
      "docs/contracts/history/event-envelope.1.0.0.schema.json",
    "docs/contracts/provider-inventory.schema.json":
      "docs/contracts/history/provider-inventory.1.0.0.schema.json",
  } as const;
  for (const [destRel, sourceRel] of Object.entries(mapping)) {
    const dest = join(cwd, destRel);
    mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
    copyFileSync(join(process.cwd(), sourceRel), dest);
  }
  const devicesDest = join(cwd, "devices.yaml");
  writeFileSync(
    devicesDest,
    readFileSync(join(process.cwd(), "devices.yaml"), "utf8").replace(
      /^schema_version:\s*1\.1\.0\s*$/m,
      "schema_version: 1.0.0",
    ),
    { mode: 0o600 },
  );
  chmodSync(devicesDest, 0o600);
}

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function writePrivateCopy(dest: string, data: Buffer | string): void {
  mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
  writeFileSync(dest, data, { mode: 0o600 });
  chmodSync(dest, 0o600);
}

function copyBackupTree(from: string, to: string): void {
  mkdirSync(to, { recursive: true, mode: 0o700 });
  chmodSync(to, 0o700);
  for (const name of BACKUP_TREE_FILES) {
    writePrivateCopy(join(to, name), readFileSync(join(from, name)));
  }
}

describe("运维脚本", () => {
  const directories: string[] = [];

  afterEach(() => {
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("恢复撤销前备份不会复活旧设备凭据或对象授权，且不修改原备份", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-restore-test-"));
    directories.push(directory); seedCanonicalRollbackFiles(directory);
    const databasePath = join(directory, "source.sqlite");
    const source = new Store(databasePath);
    const routing = { why: () => null } as unknown as RoutingService;
    const auth = new QueryAuthorization(source, routing);
    const now = new Date().toISOString();
    source.createPairing({ code: "123456", device_id: "phone", label: "phone", requested_at: now,
      expires_at: new Date(Date.now() + 60000).toISOString(), approved_at: null,
      requested_protocol_version: null, requested_capabilities: null, requested_profile: null });
    source.approvePairing("123456", "surface", "web-surface", ["activity:view", "quota:view"], "old-token-hash", now);
    auth.rebind("phone");
    auth.replace("phone", parseQueryGrant({ source_ids: ["allowed"], activity_ids: [], source_keys: ["account"], include_history: true }));
    const repository = new InputRepository(source.database);
    repository.insertProject({ id: "project", name: "owned test", cwd: directory, endpoint: "unused", workspace: "pinned" });
    repository.insertSession({ id: "session", project_id: "project", native_id: "native-session", source_key: null, title: "task", paused: 0 });
    for (const [position, state] of ["queued", "dispatching", "delivered", "delivery_unknown", "completed"].entries()) {
      source.database.prepare("INSERT INTO agent_messages VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").run(
        state, "phone", "old-identity", "session", "digest", "synthetic", state, position, 1, "native-turn", "retained result", "prior", Date.now() + 60000);
    }
    repository.saveGrant("phone", "project", "old-identity", true, Date.now() + 60000);
    const sourceObservations = new SourceObservations(source, auth);
    const sync = new ConsistentSync(source, auth, sourceObservations, new UsageFacts(source));
    const cursor = sync.snapshot("phone").cursor!;
    const channel = new ChannelStore(source.database, "isolated-installation");
    channel.setEnabled(true);
    channel.receive({ event: "event", message: "message", app: "app", tenant: "tenant", actor: "synthetic", chat: "synthetic",
      created: Date.now(), text: "synthetic pending input", parent: null }, () => "old-fingerprint");
    const binding = channel.bindings()[0]!;
    channel.reply("outgoing", binding, "old-fingerprint", "message", "synthetic pending output");
    source.database.prepare("INSERT INTO attention_intents VALUES (?,?,?,?,?)").run("old-intent", "{}", null, null, "pending");
    const eventLog = join(directory, "events.jsonl"); writePrivateCopy(eventLog, "");
    try {
      const backup = await createBackup(isolatedBackupEnv(directory, {
        OCTO_DB_PATH: databasePath, OCTO_EVENT_LOG: eventLog, OCTO_BACKUP_DIR: join(directory, "backups"),
      }), directory);
      source.revokeDevice("phone", now); expect(auth.active("phone")).toBe(false);
      const original = sha256File(join(backup.backup, "octoooo.sqlite"));
      const output = join(directory, "prepared");
      expect(prepareRestore(backup.backup, output)).toMatchObject({ status: "prepared", revoked_devices: 1 });
      expect(() => prepareRestore(backup.backup, output)).toThrow("新目录");
      expect(() => prepareRestore(backup.backup, join(backup.backup, "nested"))).toThrow("原备份");
      expect(sha256File(join(backup.backup, "octoooo.sqlite"))).toBe(original);
      expect(verifyBackup(backup.backup).status).toBe("verified");
      const restored = new Store(join(output, "octoooo.sqlite"));
      try {
        const restoredAuth = new QueryAuthorization(restored, routing);
        expect(restoredAuth.active("phone")).toBe(false);
        expect(restored.getDevice("phone")?.token_hash).not.toBe("old-token-hash");
        expect(restored.getDevice("phone")?.revoked_at).not.toBeNull();
        expect(restored.getPairing("123456")).toBeNull();
        expect(restoredAuth.description("phone").grant.source_keys).toEqual([]);
        const restoredRepository = new InputRepository(restored.database);
        for (const state of ["queued", "dispatching", "delivered"]) {
          expect(restoredRepository.row(state)).toMatchObject({ state: "delivery_unknown", reason: "backup_restore_requires_reconciliation", native_turn: "native-turn", result: "retained result", revision: 2 });
        }
        expect(restoredRepository.row("delivery_unknown")).toMatchObject({ state: "delivery_unknown", reason: "prior", revision: 1 });
        expect(restoredRepository.row("completed").state).toBe("completed");
        const restoredChannel = new ChannelStore(restored.database, "isolated-installation");
        expect(restoredChannel.enabled()).toBe(false);
        expect(restoredChannel.pending()).toBeUndefined();
        expect(restoredChannel.bindings()[0]).toMatchObject({ state: "revoked", generation: binding.generation + 1 });
        expect(restored.database.prepare("SELECT state,content FROM feishu_outbox WHERE id='outgoing'").get())
          .toEqual({ state: "unknown", content: "synthetic pending output" });
        expect(restored.database.prepare("SELECT state,payload FROM feishu_inbox WHERE event='event'").get())
          .toMatchObject({ state: "restore_quarantined", payload: expect.stringContaining("synthetic pending input") });
        expect(restoredRepository.session("session")).toMatchObject({ paused: 1, native_id: "native-session" });
        expect(restoredRepository.grantRows("phone", "old-identity")).toEqual([]);
        const adapter = vi.fn(() => { throw Error("must not contact native runtime"); });
        const dispatcher = new InputDispatcher({ repository: restoredRepository, valid: () => true, readyToSend: () => true, adapter, checkTarget: () => {}, dropAdapter: () => {} });
        await dispatcher.dispatch(restoredRepository.session("session"));
        expect(adapter).not.toHaveBeenCalled();
        expect(restored.database.prepare("SELECT delivery_state FROM attention_intents WHERE transition_key='old-intent'").get()).toEqual({ delivery_state: "uncertain" });
        const restoredSync = new ConsistentSync(restored, restoredAuth, new SourceObservations(restored, restoredAuth), new UsageFacts(restored));
        expect(() => restoredSync.delta("phone", cursor)).toThrow();
        expect(restored.database.prepare("SELECT count(*) AS n FROM sync_cursors").get()).toEqual({ n: 0 });
        expect(JSON.parse(readFileSync(join(output, "restore.json"), "utf8"))).toMatchObject({ requires_pairing: true, requires_native_reconciliation: true, quarantined: { agent_messages: 3 } });

      } finally { restored.close(); }
      expect(statSync(output).mode & 0o077).toBe(0);
      expect(statSync(join(output, "octoooo.sqlite")).mode & 0o077).toBe(0);
    } finally { source.close(); }
  });

  it("从 WAL 数据库和 JSONL 生成可校验备份并执行受限保留", { timeout: 30_000 }, () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-backup-test-"));
    directories.push(directory);
    seedCanonicalRollbackFiles(directory);
    const databasePath = join(directory, "source.sqlite");
    const eventLogPath = join(directory, "events.jsonl");
    const backupRoot = join(directory, "backups");
    const source = new Database(databasePath);
    source.pragma("journal_mode = WAL");
    source.exec("CREATE TABLE sample (id INTEGER PRIMARY KEY, value TEXT NOT NULL)");
    source.prepare("INSERT INTO sample (value) VALUES (?)").run("persisted-in-wal");
    writeFileSync(eventLogPath, '{"event_id":"one"}\n{"event_id":"two"}\n');

    chmodPrivateFile(databasePath);
    for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
      chmodPrivateFile(`${databasePath}${suffix}`);
    }
    chmodSync(eventLogPath, 0o600);
    const environment = isolatedBackupEnv(directory, {
      OCTO_DB_PATH: databasePath,
      OCTO_EVENT_LOG: eventLogPath,
      OCTO_BACKUP_DIR: backupRoot,
      OCTO_BACKUP_KEEP: "2",
    });
    try {
      runBackup(environment, directory);
      runBackup(environment, directory);
      const created = runBackup(environment, directory);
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

      const verified = runBackup(environment, directory, "verify", created.backup);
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

  it("1.0 rollback bundle 从真实 activities 表恢复 schema、yaml 与 sqlite 内容版本", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-1oh-rollback-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    seedOneOhRollbackFiles(directory);

    const databasePath = join(directory, "state.sqlite");
    const eventLogPath = join(directory, "events.jsonl");
    const backupRoot = join(directory, "backups");
    const activitySchemaPath = join(directory, "docs/contracts/activity.schema.json");
    const envelopePath = join(directory, "docs/contracts/event-envelope.schema.json");
    const inventoryPath = join(directory, "docs/contracts/provider-inventory.schema.json");
    const devicesPath = join(directory, "devices.yaml");

    const activityId = randomUUID();
    const now = new Date().toISOString();
    const title = "one-oh-rollback-row";
    const body = "readable-1.0-activity";
    const legacy = new Database(databasePath);
    try {
      legacy.exec(`
        CREATE TABLE activities (
          id TEXT PRIMARY KEY,
          owner TEXT NOT NULL,
          correlation_id TEXT NOT NULL,
          title TEXT NOT NULL,
          body TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('unread', 'read', 'acknowledged', 'dismissed')),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          read_at TEXT,
          dismissed_at TEXT
        );
      `);
      legacy
        .prepare(
          `INSERT INTO activities
            (id, owner, correlation_id, title, body, status, created_at, updated_at, read_at, dismissed_at)
           VALUES (?, 'owner', ?, ?, ?, 'unread', ?, ?, NULL, NULL)`,
        )
        .run(activityId, randomUUID(), title, body, now, now);
    } finally {
      legacy.close();
    }
    chmodPrivateFile(databasePath);
    for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
      chmodPrivateFile(`${databasePath}${suffix}`);
    }
    writeFileSync(eventLogPath, `{"event_id":${JSON.stringify(activityId)}}\n`, { mode: 0o600 });
    chmodSync(eventLogPath, 0o600);

    const created = await createBackup(
      isolatedBackupEnv(directory, {
        OCTO_DB_PATH: databasePath,
        OCTO_EVENT_LOG: eventLogPath,
        OCTO_BACKUP_DIR: backupRoot,
        OCTO_BACKUP_KEEP: "14",
      }),
      directory,
    );
    expect(verifyOneOhRollbackBundle(created.backup)).toMatchObject({
      status: "verified",
      event_records: 1,
    });

    const bundleFiles = {
      sqlite: join(created.backup, "octoooo.sqlite"),
      jsonl: join(created.backup, "events.jsonl"),
      activity: join(created.backup, "docs/contracts/activity.schema.json"),
      envelope: join(created.backup, "docs/contracts/event-envelope.schema.json"),
      inventory: join(created.backup, "docs/contracts/provider-inventory.schema.json"),
      devices: join(created.backup, "devices.yaml"),
    };
    const bundleHashes = {
      sqlite: sha256File(bundleFiles.sqlite),
      jsonl: sha256File(bundleFiles.jsonl),
      activity: sha256File(bundleFiles.activity),
      envelope: sha256File(bundleFiles.envelope),
      inventory: sha256File(bundleFiles.inventory),
      devices: sha256File(bundleFiles.devices),
    };
    const manifest = JSON.parse(readFileSync(join(created.backup, "manifest.json"), "utf8")) as {
      schema_version: string;
      files: Record<string, { sha256: string }>;
    };
    expect(manifest.schema_version).toBe("1.0.0");
    expect(manifest.files["docs/contracts/activity.schema.json"]?.sha256).toBe(bundleHashes.activity);

    const mutateSchema = (path: string): void => {
      const schema = JSON.parse(readFileSync(path, "utf8")) as {
        $id: string;
        properties: { schema_version: { const: string } };
      };
      schema.$id = schema.$id.replace(":1.0.0", ":1.1.0");
      schema.properties.schema_version.const = "1.1.0";
      writeFileSync(path, `${JSON.stringify(schema, null, 2)}\n`);
    };
    mutateSchema(activitySchemaPath);
    mutateSchema(envelopePath);
    mutateSchema(inventoryPath);
    writeFileSync(
      devicesPath,
      readFileSync(devicesPath, "utf8").replace("schema_version: 1.0.0", "schema_version: 1.1.0"),
    );
    const mutated = new Database(databasePath);
    try {
      mutated.exec("ALTER TABLE activities ADD COLUMN source_id TEXT");
    } finally {
      mutated.close();
    }
    expect(
      (JSON.parse(readFileSync(activitySchemaPath, "utf8")) as { $id: string }).$id,
    ).toContain(":1.1.0");
    const mutatedDb = new Database(databasePath, { readonly: true, fileMustExist: true });
    try {
      const columns = mutatedDb.pragma("table_info(activities)") as Array<{ name: string }>;
      expect(columns.some((column) => column.name === "source_id")).toBe(true);
    } finally {
      mutatedDb.close();
    }

    copyFileSync(bundleFiles.sqlite, databasePath);
    copyFileSync(bundleFiles.jsonl, eventLogPath);
    copyFileSync(bundleFiles.activity, activitySchemaPath);
    copyFileSync(bundleFiles.envelope, envelopePath);
    copyFileSync(bundleFiles.inventory, inventoryPath);
    copyFileSync(bundleFiles.devices, devicesPath);
    for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
      rmSync(`${databasePath}${suffix}`, { force: true });
    }

    expect(sha256File(activitySchemaPath)).toBe(bundleHashes.activity);
    expect(sha256File(envelopePath)).toBe(bundleHashes.envelope);
    expect(sha256File(inventoryPath)).toBe(bundleHashes.inventory);
    expect(sha256File(devicesPath)).toBe(bundleHashes.devices);
    expect(sha256File(databasePath)).toBe(bundleHashes.sqlite);
    expect(sha256File(eventLogPath)).toBe(bundleHashes.jsonl);

    for (const [path, expectedId] of [
      [activitySchemaPath, "urn:octoooo:schema:activity:1.0.0"],
      [envelopePath, "urn:octoooo:schema:event-envelope:1.0.0"],
      [inventoryPath, "urn:octoooo:schema:provider-inventory:1.0.0"],
    ] as const) {
      const schema = JSON.parse(readFileSync(path, "utf8")) as {
        $id: string;
        properties: { schema_version: { const: string } };
      };
      expect(schema.$id).toBe(expectedId);
      expect(schema.properties.schema_version.const).toBe("1.0.0");
    }
    expect(readFileSync(devicesPath, "utf8")).toMatch(/^schema_version:\s*1\.0\.0\s*$/m);

    const restored = new Database(databasePath, { readonly: true, fileMustExist: true });
    try {
      expect(restored.pragma("integrity_check", { simple: true })).toBe("ok");
      const columns = restored.pragma("table_info(activities)") as Array<{ name: string }>;
      expect(columns.some((column) => column.name === "source_id")).toBe(false);
      expect(
        restored.prepare("SELECT title, body, status FROM activities WHERE id = ?").get(activityId),
      ).toEqual({ title, body, status: "unread" });
    } finally {
      restored.close();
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
          OCTO_HOST: "127.0.0.1",
          OCTO_PORT: String(address.port),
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

  it("Claude SessionEnd hook 缺 OCTO_URL 时按共享规则从 HOST/PORT 派生，并拒绝 path/query", async () => {
    const token = "hook-source-token-0123456789abcdef";
    const requests: string[] = [];
    const server = createServer((request, response) => {
      requests.push(request.url ?? "");
      request.resume();
      request.on("end", () => {
        response.statusCode = 201;
        response.setHeader("Content-Type", "application/json");
        response.end('{"status":"accepted"}');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const hookPath = join(process.cwd(), "examples/claude-code/hooks/session-end.mjs");
    const payload = JSON.stringify({ hook_event_name: "SessionEnd", reason: "clear" });

    const runHook = async (env: NodeJS.ProcessEnv): Promise<{
      status: number | null;
      stderr: string;
    }> => {
      const isolated = { ...process.env };
      delete isolated.DOTENV_CONFIG_PATH;
      for (const key of Object.keys(isolated)) {
        if (key.startsWith("OCTO_")) delete isolated[key];
      }
      const child = spawn(process.execPath, [hookPath], {
        cwd: process.cwd(),
        env: { ...isolated, ...env },
        stdio: ["pipe", "pipe", "pipe"],
      });
      let stderr = "";
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk: string) => {
        stderr += chunk;
      });
      child.stdin.end(payload);
      const status = await new Promise<number | null>((resolve) => child.once("close", resolve));
      return { status, stderr };
    };

    try {
      const derived = await runHook({
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: String(address.port),
        OCTO_SOURCE_TOKEN: token,
      });
      expect(derived.status, derived.stderr).toBe(0);
      expect(requests).toEqual(["/v1/events"]);

      const nested = await runHook({
        OCTO_URL: `http://127.0.0.1:${String(address.port)}/gateway?x=1`,
        OCTO_SOURCE_TOKEN: token,
      });
      expect(nested.status).not.toBe(0);
      expect(nested.stderr).not.toContain("/Users/");
      expect(nested.stderr).not.toMatch(/\s+at\s+/);
      expect(requests).toEqual(["/v1/events"]);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error === undefined ? resolve() : reject(error)));
      });
    }
  });

  it("launchd status 摘要不含绝对路径", () => {
    const raw = [
      "com.octoooo.gateway = {",
      "	path = /Users/someone/Library/LaunchAgents/com.octoooo.gateway.plist",
      "	state = running",
      "	pid = 4242",
      "	program = /usr/local/bin/node",
      "	working directory = /Users/someone/WorkSpace/Octoooo",
      "}",
    ].join("\n");
    const summary = summarizeLaunchdStatus(raw, 0);
    const encoded = JSON.stringify(summary);
    expect(summary).toMatchObject({
      status: "loaded",
      label: "com.octoooo.gateway",
      running: true,
      pid: 4242,
      state: "running",
    });
    expect(encoded).not.toContain("/Users/");
    expect(encoded).not.toContain("LaunchAgents");
    expect(encoded).not.toContain("plist");
    expect(encoded).not.toContain("/usr/local");
    expect(JSON.stringify(summarizeLaunchdStatus("not found", 1))).toBe(
      JSON.stringify({ status: "missing", label: "com.octoooo.gateway" }),
    );
  });

  it("launchd plist 校验失败后保留同路径外部替换文件", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-launchd-atomic-"));
    directories.push(directory);
    const destination = join(directory, "gateway.plist");
    const movedOwned = join(directory, "moved-owned.plist");
    let temporary: string | undefined;
    let replacementBefore: ReturnType<typeof fingerprint> | undefined;

    expect(() =>
      writeValidatedPlist(destination, false, {
        randomSuffix: () => "fixed-test-suffix",
        runCommand: (_command, args) => {
          temporary = args[1];
          expect(temporary).toBeDefined();
          renameSync(temporary!, movedOwned);
          writeFileSync(temporary!, "external-replacement", { mode: 0o600 });
          chmodSync(temporary!, 0o600);
          replacementBefore = fingerprint(temporary!);
          throw new Error("injected-plutil-failure");
        },
      }),
    ).toThrow("injected-plutil-failure");

    expect(temporary).toBeDefined();
    expect(fingerprint(temporary!)).toEqual(replacementBefore);
    expect(readFileSync(temporary!, "utf8")).toBe("external-replacement");
    expect(readFileSync(movedOwned, "utf8")).toContain("com.octoooo.gateway");
    expect(lstatSync(movedOwned).mode & 0o777).toBe(0o600);
    expect(existsSync(destination)).toBe(false);
  });

  it("launchd install 在写 plist/bootstrap 前强制 preflight", () => {
    const order: string[] = [];
    expect(() =>
      install(false, {
        platform: "darwin",
        preflight: () => {
          order.push("preflight");
          throw new Error("缺 secret");
        },
        ensureInputs: () => {
          order.push("inputs");
        },
        mkdir: () => {
          order.push("mkdir");
        },
        chmod: () => {
          order.push("chmod");
        },
        exists: () => false,
        copyFile: () => {
          order.push("copy");
        },
        writePlist: () => {
          order.push("write");
          return "should-not-write.plist";
        },
        runCommand: () => {
          order.push("launchctl");
          return { status: 0, stdout: "", stderr: "" };
        },
        stdout: { write: () => undefined },
      }),
    ).toThrow("缺 secret");
    expect(order).toEqual(["preflight"]);

    order.length = 0;
    install(false, {
      platform: "darwin",
      preflight: () => {
        order.push("preflight");
      },
      ensureInputs: () => {
        order.push("inputs");
      },
      mkdir: () => {
        order.push("mkdir");
      },
      chmod: () => {
        order.push("chmod");
      },
      exists: () => false,
      copyFile: () => {
        order.push("copy");
      },
      writePlist: () => {
        order.push("write");
        return "plist";
      },
      runCommand: (_command: string, args: string[]) => {
        order.push(args[0] ?? "launchctl");
        return { status: 0, stdout: "", stderr: "" };
      },
      stdout: { write: () => undefined },
    });
    expect(order[0]).toBe("preflight");
    expect(order.indexOf("write")).toBeGreaterThan(order.indexOf("preflight"));
    expect(order.indexOf("bootstrap")).toBeGreaterThan(order.indexOf("write"));
  });

  it("install --replace 在端口占用时于任何 plist 写入/bootout/bootstrap 前失败", () => {
    const order: string[] = [];
    expect(() =>
      install(true, {
        platform: "darwin",
        preflight: (replace) => {
          order.push(`preflight:${String(replace)}`);
          throw new Error("目标端口已被占用");
        },
        ensureInputs: () => {
          order.push("inputs");
        },
        mkdir: () => {
          order.push("mkdir");
        },
        chmod: () => {
          order.push("chmod");
        },
        exists: () => true,
        copyFile: () => {
          order.push("copy");
        },
        writePlist: () => {
          order.push("write");
          return "should-not-write.plist";
        },
        runCommand: (_command, args) => {
          order.push(args[0] ?? "launchctl");
          return { status: 0, stdout: "", stderr: "" };
        },
        stdout: { write: () => undefined },
      }),
    ).toThrow("占用");
    expect(order).toEqual(["preflight:true"]);

    order.length = 0;
    install(true, {
      platform: "darwin",
      preflight: (replace) => {
        order.push(`preflight:${String(replace)}`);
      },
      ensureInputs: () => {
        order.push("inputs");
      },
      mkdir: () => {
        order.push("mkdir");
      },
      chmod: () => {
        order.push("chmod");
      },
      exists: () => true,
      copyFile: () => {
        order.push("copy");
      },
      writePlist: () => {
        order.push("write");
        return "plist";
      },
      runCommand: (_command, args) => {
        order.push(args[0] ?? "launchctl");
        return { status: 0, stdout: "", stderr: "" };
      },
      stdout: { write: () => undefined },
    });
    expect(order[0]).toBe("preflight:true");
    expect(order.indexOf("copy")).toBeGreaterThan(order.indexOf("preflight:true"));
    expect(order.indexOf("write")).toBeGreaterThan(order.indexOf("preflight:true"));
    expect(order.indexOf("bootstrap")).toBeGreaterThan(order.indexOf("write"));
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

  it("backup 与 e2e 失败出口脱敏且无原生栈", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-ops-redact-"));
    directories.push(directory);
    const dummyEnv = join(directory, ".env");
    writeFileSync(dummyEnv, "\n", { mode: 0o600 });
    const isolated = { ...process.env };
    delete isolated.DOTENV_CONFIG_PATH;
    for (const key of Object.keys(isolated)) {
      if (key.startsWith("OCTO_")) delete isolated[key];
    }
    isolated.DOTENV_CONFIG_PATH = dummyEnv;

    const secretDb = join(directory, "Secret Workspace", "state.sqlite");
    const backup = spawnSync(process.execPath, [join(process.cwd(), "scripts/backup.mjs")], {
      cwd: process.cwd(),
      env: {
        ...isolated,
        OCTO_DB_PATH: secretDb,
        OCTO_EVENT_LOG: join(directory, "events.jsonl"),
        OCTO_BACKUP_DIR: join(directory, "backups"),
      },
      encoding: "utf8",
    });
    const backupOut = `${backup.stdout}\n${backup.stderr}`;
    expect(backup.status).not.toBe(0);
    expect(backupOut).not.toContain("Secret Workspace");
    expect(backupOut).not.toContain(secretDb);
    expect(backupOut).not.toMatch(/\s+at\s+/);
    expect(backupOut).toContain("SQLite");

    const secretCwd = join(directory, "Secret Workspace");
    mkdirSync(secretCwd, { mode: 0o700 });
    const e2e = spawnSync(
      process.execPath,
      [join(process.cwd(), "node_modules/tsx/dist/cli.mjs"), join(process.cwd(), "scripts/e2e.ts")],
      {
        cwd: secretCwd,
        env: isolated,
        encoding: "utf8",
      },
    );
    const e2eOut = `${e2e.stdout}\n${e2e.stderr}`;
    expect(e2e.status).not.toBe(0);
    expect(e2eOut).not.toContain("Secret Workspace");
    expect(e2eOut).not.toMatch(/^\s*at\s+/m);
  });

  it("Mac Surface 同步 JSON 错误只输出单行脱敏信息", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-mac-ws-"));
    directories.push(directory);
    const dummyEnv = join(directory, ".env");
    writeFileSync(dummyEnv, "\n", { mode: 0o600 });
    const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await new Promise<void>((resolve) => wss.once("listening", resolve));
    const port = (wss.address() as AddressInfo).port;
    wss.on("connection", (socket) => {
      socket.send("{not-json");
    });
    const isolated = { ...process.env };
    delete isolated.DOTENV_CONFIG_PATH;
    for (const key of Object.keys(isolated)) {
      if (key.startsWith("OCTO_")) delete isolated[key];
    }
    const child = spawn(
      process.execPath,
      [join(process.cwd(), "node_modules/tsx/dist/cli.mjs"), join(process.cwd(), "src/adapters/mac-surface.ts")],
      {
        cwd: process.cwd(),
        env: {
          ...isolated,
          DOTENV_CONFIG_PATH: dummyEnv,
          OCTO_HOST: "127.0.0.1",
          OCTO_PORT: String(port),
          OCTO_URL: `http://127.0.0.1:${String(port)}`,
          OCTO_CALLBACK_BASE_URL: "http://127.0.0.1:1",
          OCTO_CALLBACK_SECRET: "callback-secret-0123456789abcdef",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    await new Promise<void>((resolve) => {
      const finish = (): void => {
        clearTimeout(timer);
        child.stderr.off("data", onData);
        child.off("close", finish);
        resolve();
      };
      const onData = (): void => {
        if (/JSON|Mac Surface|运行失败|Unexpected|position/u.test(stderr)) finish();
      };
      const timer = setTimeout(finish, 5_000);
      child.stderr.on("data", onData);
      child.once("close", finish);
    });
    if (child.exitCode === null && child.signalCode === null) {
      const closed = new Promise<void>((resolve) => child.once("close", () => resolve()));
      child.kill("SIGTERM");
      await closed;
    }
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    const lines = stderr
      .split("\n")
      .map((line) => line.trim())
      .filter(
        (line) =>
          line.length > 0 &&
          !line.includes("NO_COLOR") &&
          !line.includes("trace-warnings") &&
          !line.includes("Node.js"),
      );
    expect(stderr).not.toMatch(/^\s*at\s+/m);
    expect(stderr).not.toContain("file://");
    expect(stderr).not.toMatch(/mac-surface\.(ts|js)/);
    expect(lines.length).toBeGreaterThanOrEqual(1);
    expect(lines[0]).toMatch(/JSON|Mac Surface|运行失败|Unexpected|position/);
  });

  describe("backup/verify 路径安全", () => {
    function privateDir(): string {
      const directory = mkdtempSync(join(tmpdir(), "octoooo-backup-sec-"));
      directories.push(directory);
      chmodSync(directory, 0o700);
      return directory;
    }

    function makeFifo(path: string): void {
      if(process.platform === "win32"){namedPipeFixture(path);return;}
      const result = spawnSync("mkfifo", [path], { encoding: "utf8" });
      expect(result.status).toBe(0);
    }

    async function prepareSource(directory: string): Promise<{
      databasePath: string;
      eventLogPath: string;
      backupRoot: string;
      env: NodeJS.ProcessEnv;
    }> {
      const databasePath = join(directory, "source.sqlite");
      const eventLogPath = join(directory, "events.jsonl");
      const backupRoot = join(directory, "backups");
      const source = new Database(databasePath);
      source.pragma("journal_mode = WAL");
      source.exec("CREATE TABLE sample (id INTEGER PRIMARY KEY, value TEXT NOT NULL)");
      source.prepare("INSERT INTO sample (value) VALUES (?)").run("persisted-in-wal");
      source.close();
      seedCanonicalRollbackFiles(directory);
      chmodPrivateFile(databasePath);
      for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
        chmodPrivateFile(`${databasePath}${suffix}`);
      }
      writeFileSync(eventLogPath, '{"event_id":"one"}\n', { mode: 0o600 });
      chmodSync(eventLogPath, 0o600);
      const env = isolatedBackupEnv(directory, {
        OCTO_DB_PATH: databasePath,
        OCTO_EVENT_LOG: eventLogPath,
        OCTO_BACKUP_DIR: backupRoot,
        OCTO_BACKUP_KEEP: "14",
      });
      return { databasePath, eventLogPath, backupRoot, env };
    }

    type BackupTarget =
      | "database"
      | "wal"
      | "shm"
      | "journal"
      | "jsonl"
      | "backupRoot"
      | "env";
    type BackupDefect =
      | "symlink"
      | "broken-symlink"
      | "directory"
      | "fifo"
      | "mode-0644"
      | "hardlink";

    const TARGETS: BackupTarget[] = [
      "database",
      "wal",
      "shm",
      "journal",
      "jsonl",
      "backupRoot",
      "env",
    ];
    const DEFECTS: BackupDefect[] = [
      "symlink",
      "broken-symlink",
      "directory",
      "fifo",
      "mode-0644",
      "hardlink",
    ];

    function targetPath(
      prepared: Awaited<ReturnType<typeof prepareSource>>,
      target: BackupTarget,
    ): string {
      switch (target) {
        case "database":
          return prepared.databasePath;
        case "wal":
          return `${prepared.databasePath}-wal`;
        case "shm":
          return `${prepared.databasePath}-shm`;
        case "journal":
          return `${prepared.databasePath}-journal`;
        case "jsonl":
          return prepared.eventLogPath;
        case "backupRoot":
          return prepared.backupRoot;
        case "env":
          return join(prepared.env.DOTENV_CONFIG_PATH ?? prepared.backupRoot);
      }
    }

    function applyDefect(path: string, defect: BackupDefect, parent: string): string[] {
      rmSync(path, { force: true, recursive: true });
      const watched = [path];
      switch (defect) {
        case "symlink": {
          const victim = join(parent, "victim-backup");
          writeFileSync(victim, "untouched", { mode: 0o600 });
          chmodSync(victim, 0o600);
          symlinkSync(victim, path);
          watched.push(victim);
          break;
        }
        case "broken-symlink":
          symlinkSync(join(parent, "no-such-backup-target"), path);
          break;
        case "directory":
          mkdirSync(path, { mode: 0o700 });
          break;
        case "fifo":
          makeFifo(path);
          break;
        case "mode-0644":
          writeFileSync(path, "payload", { mode: 0o644 });
          chmodSync(path, 0o644);
          break;
        case "hardlink": {
          const other = join(parent, "hardlink-other");
          writeFileSync(path, "shared", { mode: 0o600 });
          chmodSync(path, 0o600);
          linkSync(path, other);
          watched.push(other);
          break;
        }
      }
      return watched;
    }

    it.each(
      TARGETS.flatMap((target) =>
        DEFECTS.filter((defect) => !(target === "backupRoot" && defect === "directory")).map(
          (defect) => [target, defect] as const,
        ),
      ),
    )("create 拒绝 %s %s 且指纹/目录不变", async (target, defect) => {
      const directory = privateDir();
      const prepared = await prepareSource(directory);
      const path = targetPath(prepared, target);
      const watched = applyDefect(path, defect, directory);
      const before = new Map(
        [directory, ...watched].map((item) => [item, fingerprint(item)]),
      );
      const listing = readdirSync(directory).sort();
      await expect(createBackup(prepared.env, directory)).rejects.toBeInstanceOf(Error);
      expect(readdirSync(directory).sort()).toEqual(listing);
      for (const item of watched) {
        expect(fingerprint(item), item).toEqual(before.get(item));
      }
      const backupRootStats = lstatOptional(prepared.backupRoot);
      expect(
        backupRootStats !== null &&
          backupRootStats.isDirectory() &&
          !backupRootStats.isSymbolicLink() &&
          readdirSync(prepared.backupRoot).length > 0,
      ).toBe(false);
    });

    it("已有 0755 backup root 拒绝且不 chmod", async () => {
      const directory = privateDir();
      const prepared = await prepareSource(directory);
      mkdirSync(prepared.backupRoot, { mode: 0o755 });
      chmodSync(prepared.backupRoot, 0o755);
      const before = fingerprint(prepared.backupRoot);
      await expect(createBackup(prepared.env, directory)).rejects.toThrow(/权限过宽|不安全/);
      expect(fingerprint(prepared.backupRoot)).toEqual(before);
      expect(readdirSync(prepared.backupRoot)).toEqual([]);
    });

    it("backup root 为 symlink 时拒绝且不改目标", async () => {
      const directory = privateDir();
      const prepared = await prepareSource(directory);
      const real = join(directory, "real-backups");
      mkdirSync(real, { mode: 0o700 });
      chmodSync(real, 0o700);
      symlinkSync(real, prepared.backupRoot);
      const before = fingerprint(real);
      await expect(createBackup(prepared.env, directory)).rejects.toBeInstanceOf(Error);
      expect(fingerprint(real)).toEqual(before);
      expect(readdirSync(real)).toEqual([]);
    });

    function backupTreeSnapshot(root: string): {
      root: ReturnType<typeof fingerprint>;
      listing: string[];
      files: Record<string, ReturnType<typeof fingerprint>>;
    } {
      return {
        root: fingerprint(root),
        listing: readdirSync(root).sort(),
        files: Object.fromEntries(
          BACKUP_TREE_FILES.map((name) => [name, fingerprint(join(root, name))]),
        ),
      };
    }

    it("成功 verifyBackup 不改变 backup 根目录指纹、三产物与 listing", async () => {
      const directory = privateDir();
      const prepared = await prepareSource(directory);
      const setupOwned = captureOwned();
      const verifyOwned = captureOwned();
      try {
        const created = await createBackup(prepared.env, directory, {
          ownedCleanup: { afterIdentityCheck: setupOwned.afterIdentityCheck },
        });
        const before = backupTreeSnapshot(created.backup);
        expect(before.listing.some((name) => name.startsWith(".octoooo-verify-"))).toBe(false);
        expect(recoveryEntries(created.backup)).toEqual([]);
        const verified = verifyBackup(created.backup, {
          ownedCleanup: { afterIdentityCheck: verifyOwned.afterIdentityCheck },
        });
        expect(verified.status).toBe("verified");
        expect(backupTreeSnapshot(created.backup)).toEqual(before);
        expect(verifyOwned.paths).toHaveLength(1);
        const tempDirectory = verifyOwned.paths[0] ?? "";
        expectPrivateRetainedDir(tempDirectory);
        expectPrivateRetainedFile(join(tempDirectory, "octoooo.sqlite"));
        expect(recoveryEntries(tempDirectory)).toEqual([]);
        expect(recoveryEntries(created.backup)).toEqual([]);
        expect(recoveryEntries(directory)).toEqual([]);
      } finally {
        removeCaptured([...setupOwned.paths, ...verifyOwned.paths]);
      }
    });

    it("失败 verifyBackup 也不在 backup 树内创建条目且指纹不变", async () => {
      const directory = privateDir();
      const prepared = await prepareSource(directory);
      const setupOwned = captureOwned();
      const verifyOwned = captureOwned();
      try {
        const created = await createBackup(prepared.env, directory, {
          ownedCleanup: { afterIdentityCheck: setupOwned.afterIdentityCheck },
        });
        const cloneRoot = join(directory, "verify-mtime-fail");
        copyBackupTree(created.backup, cloneRoot);
        writeFileSync(join(cloneRoot, "octoooo.sqlite"), "not-a-database", { mode: 0o600 });
        chmodSync(join(cloneRoot, "octoooo.sqlite"), 0o600);
        const before = backupTreeSnapshot(cloneRoot);
        expect(() =>
          verifyBackup(cloneRoot, {
            ownedCleanup: { afterIdentityCheck: verifyOwned.afterIdentityCheck },
          }),
        ).toThrow();
        expect(backupTreeSnapshot(cloneRoot)).toEqual(before);
        expect(before.listing.some((name) => name.startsWith(".octoooo-verify-"))).toBe(false);
        expect(recoveryEntries(cloneRoot)).toEqual([]);
        expect(verifyOwned.paths).toEqual([]);
        expect(recoveryEntries(directory)).toEqual([]);
      } finally {
        removeCaptured([...setupOwned.paths, ...verifyOwned.paths]);
      }
    });

    it("verify 拒绝跟随 symlink/FIFO/hardlink/过宽权限且目标不变", async () => {
      const directory = privateDir();
      const prepared = await prepareSource(directory);
      const created = await createBackup(prepared.env, directory);
      const names = ["octoooo.sqlite", "events.jsonl", "manifest.json"] as const;
      const defects: BackupDefect[] = [
        "symlink",
        "broken-symlink",
        "directory",
        "fifo",
        "mode-0644",
        "hardlink",
      ];
      for (const name of names) {
        for (const defect of defects) {
          const cloneRoot = join(directory, `verify-${name}-${defect}`);
          copyBackupTree(created.backup, cloneRoot);
          const target = join(cloneRoot, name);
          const watched = applyDefect(target, defect, cloneRoot);
          const before = new Map(watched.map((item) => [item, fingerprint(item)]));
          const listing = readdirSync(cloneRoot).sort();
          expect(() => verifyBackup(cloneRoot)).toThrow();
          expect(readdirSync(cloneRoot).sort()).toEqual(listing);
          for (const item of watched) {
            expect(fingerprint(item), `${name} ${defect}`).toEqual(before.get(item));
          }
        }
      }
    });

    function recoveryEntries(directory: string): string[] {
      if (!existsSync(directory)) return [];
      const stats = lstatSync(directory);
      if (stats.isSymbolicLink() || !stats.isDirectory()) return [];
      return readdirSync(directory)
        .filter((name) => name.startsWith(".octoooo-recovery-"))
        .sort();
    }

    function removeCaptured(paths: Iterable<string | null | undefined>): void {
      const unique = [...new Set([...paths].filter((path): path is string => Boolean(path)))];
      for (const path of unique) {
        rmSync(path, { recursive: true, force: true });
      }
    }

    function captureOwned(extra?: (originalPath: string) => void): {
      paths: string[];
      afterIdentityCheck: (originalPath: string) => void;
    } {
      const paths: string[] = [];
      return {
        paths,
        afterIdentityCheck: (originalPath: string) => {
          paths.push(originalPath);
          extra?.(originalPath);
        },
      };
    }

    function expectPrivateRetainedDir(path: string): void {
      const stats = lstatSync(path);
      expect(stats.isSymbolicLink()).toBe(false);
      expect(stats.isDirectory()).toBe(true);
      expect(stats.mode & 0o777).toBe(0o700);
    }

    function expectPrivateRetainedFile(path: string): void {
      const stats = lstatSync(path);
      expect(stats.isSymbolicLink()).toBe(false);
      expect(stats.isFile()).toBe(true);
      expect(stats.mode & 0o777).toBe(0o600);
    }

    function errorText(error: unknown): string {
      if (!(error instanceof Error)) return String(error);
      const nested =
        error instanceof AggregateError ? error.errors.map(errorText).join("\n") : "";
      const cause = error.cause !== undefined ? errorText(error.cause) : "";
      return `${error.message}\n${nested}\n${cause}`;
    }

    it("createBackup 用 serialize 同 fd 写入且不调用 backup()", async () => {
      const directory = privateDir();
      const prepared = await prepareSource(directory);
      const backupSpy = vi.spyOn(Database.prototype, "backup");
      const serialize = Database.prototype.serialize;
      let expectedSnapshot: Buffer | undefined;
      const serializeSpy = vi.spyOn(Database.prototype, "serialize").mockImplementation(function (this: Database.Database, ...args: Parameters<typeof serialize>) {
        const snapshot = serialize.apply(this, args); expectedSnapshot = Buffer.from(snapshot); return snapshot;
      });
      try {
        const created = await createBackup(prepared.env, directory);
        expect(backupSpy).not.toHaveBeenCalled();
        expect(serializeSpy).toHaveBeenCalled();
        const snapshot = serializeSpy.mock.results.at(-1)?.value as Buffer | undefined;
        expect(Buffer.isBuffer(snapshot)).toBe(true);
        if (!Buffer.isBuffer(snapshot)) throw new Error("serialize 未返回 Buffer");
        expect(snapshot.byteLength).toBeGreaterThan(0);
        expect(expectedSnapshot).toBeDefined();
        expect(readFileSync(join(created.backup, "octoooo.sqlite")).equals(expectedSnapshot!)).toBe(true);
        expect(snapshot.every(byte => byte === 0)).toBe(true);
        const restored = new Database(join(created.backup, "octoooo.sqlite"), {
          readonly: true,
          fileMustExist: true,
        });
        try {
          expect(restored.prepare("SELECT value FROM sample").pluck().get()).toBe(
            "persisted-in-wal",
          );
        } finally {
          restored.close();
        }
      } finally {
        backupSpy.mockRestore();
        serializeSpy.mockRestore();
      }
    });

    it("createBackup 写入中替换为 symlink 时不跟随且不调用 backup()", async () => {
      const directory = privateDir();
      const prepared = await prepareSource(directory);
      const victim = join(directory, "victim-backup.bin");
      writeFileSync(victim, "untouched-victim", { mode: 0o600 });
      chmodSync(victim, 0o600);
      const victimBefore = fingerprint(victim);
      const backupSpy = vi.spyOn(Database.prototype, "backup");
      const owned = captureOwned();
      let replaced = false;
      let movedOwned: string | null = null;
      let partialName: string | undefined;
      try {
        await expect(
          createBackup(prepared.env, directory, {
            exclusiveWrite: {
              writeSync: (fd, buffer, offset, length) => {
                if (!replaced) {
                  partialName = readdirSync(prepared.backupRoot).find((name) =>
                    name.startsWith(".partial-"),
                  );
                  expect(partialName).toBeDefined();
                  const sqlitePath = join(
                    prepared.backupRoot,
                    partialName ?? "missing",
                    "octoooo.sqlite",
                  );
                  movedOwned = `${sqlitePath}.moved-owned`;
                  renameSync(sqlitePath, movedOwned);
                  symlinkSync(victim, sqlitePath);
                  replaced = true;
                }
                const view = buffer as NodeJS.ArrayBufferView;
                return writeSync(fd, view, offset, length);
              },
            },
            ownedCleanup: { afterIdentityCheck: owned.afterIdentityCheck },
          }),
        ).rejects.toBeInstanceOf(Error);
        expect(backupSpy).not.toHaveBeenCalled();
        expect(fingerprint(victim)).toEqual(victimBefore);
        expect(readFileSync(victim, "utf8")).toBe("untouched-victim");
        if(process.platform === "win32") {
          // Windows rejects the attempted rename while the owned fd is pinned.
          expect(replaced).toBe(false);
          expect(movedOwned).not.toBeNull();
          expect(existsSync(movedOwned!)).toBe(false);
          expect(partialName).toBeDefined();
          const retained=join(prepared.backupRoot,partialName!);
          expectPrivateRetainedDir(retained);
          expectPrivateRetainedFile(join(retained,"octoooo.sqlite"));
          expect(readFileSync(join(retained,"octoooo.sqlite"))).toHaveLength(0);
          expect(owned.paths).toContain(retained);
          return;
        }
        expect(movedOwned).not.toBeNull();
        if (movedOwned === null) throw new Error("owned inode was not moved");
        expect(existsSync(movedOwned)).toBe(true);
        expect(readFileSync(movedOwned).subarray(0, 16).toString("utf8")).toContain("SQLite format 3");
        expect(partialName).toBeDefined();
        const partialPath = join(prepared.backupRoot, partialName ?? "missing");
        expectPrivateRetainedDir(partialPath);
        const sqlitePath = join(partialPath, "octoooo.sqlite");
        expect(lstatSync(sqlitePath).isSymbolicLink()).toBe(true);
        expect(readFileSync(sqlitePath, "utf8")).toBe("untouched-victim");
        expect(owned.paths).toContain(partialPath);
        expect(recoveryEntries(prepared.backupRoot)).toEqual([]);
        expect(recoveryEntries(partialPath)).toEqual([]);
        expect(recoveryEntries(directory)).toEqual([]);
      } finally {
        backupSpy.mockRestore();
        removeCaptured(owned.paths);
      }
    });

    it("verifyBackup copy-check write failure 时临时目录与复制文件原路径 retained", async () => {
      const directory = privateDir();
      const prepared = await prepareSource(directory);
      const setupOwned = captureOwned();
      const verifyOwned = captureOwned();
      const created = await createBackup(prepared.env, directory, {
        ownedCleanup: { afterIdentityCheck: setupOwned.afterIdentityCheck },
      });
      const before = backupTreeSnapshot(created.backup);
      try {
        let thrown: unknown;
        try {
          verifyBackup(created.backup, {
            sqliteCopy: {
              writeSync: () => 0,
            },
            ownedCleanup: { afterIdentityCheck: verifyOwned.afterIdentityCheck },
          });
        } catch (error) {
          thrown = error;
        }
        expect(thrown).toBeInstanceOf(AggregateError);
        const aggregate = thrown as AggregateError;
        expect(aggregate.message).toBe("SQLite 检查清理失败");
        expect(aggregate.errors[0]).toBeInstanceOf(Error);
        expect(aggregate.cause).toBe(aggregate.errors[0]);
        expect(errorText(aggregate)).toContain("retained");
        expect(verifyOwned.paths).toHaveLength(1);
        const tempDirectory = verifyOwned.paths[0] ?? "";
        const copied = join(tempDirectory, "octoooo.sqlite");
        expectPrivateRetainedDir(tempDirectory);
        expectPrivateRetainedFile(copied);
        expect(backupTreeSnapshot(created.backup)).toEqual(before);
        expect(recoveryEntries(tempDirectory)).toEqual([]);
        expect(recoveryEntries(created.backup)).toEqual([]);
        expect(recoveryEntries(directory)).toEqual([]);
      } finally {
        removeCaptured([...setupOwned.paths, ...verifyOwned.paths]);
      }
    });

    it("createBackup partial 写失败时 .partial 与 owned 原路径 retained 且外部替换不动", async () => {
      const directory = privateDir();
      const prepared = await prepareSource(directory);
      const owned = captureOwned();
      let writes = 0;
      let partialName: string | undefined;
      let sqlitePath: string | undefined;
      let movedOwned: string | undefined;
      try {
        await expect(
          createBackup(prepared.env, directory, {
            exclusiveWrite: {
              writeSync: (fd, buffer, offset, length) => {
                writes += 1;
                if (writes === 1) {
                  const view = buffer as NodeJS.ArrayBufferView;
                  return writeSync(fd, view, offset, length);
                }
                partialName = readdirSync(prepared.backupRoot).find((name) =>
                  name.startsWith(".partial-"),
                );
                expect(partialName).toBeDefined();
                sqlitePath = join(prepared.backupRoot, partialName ?? "missing", "octoooo.sqlite");
                movedOwned = `${sqlitePath}.moved-owned`;
                renameSync(sqlitePath, movedOwned);
                writeFileSync(sqlitePath, "external-partial-replacement", { mode: 0o600 });
                chmodSync(sqlitePath, 0o600);
                return 0;
              },
            },
            ownedCleanup: { afterIdentityCheck: owned.afterIdentityCheck },
          }),
        ).rejects.toBeInstanceOf(Error);
        expect(partialName).toBeDefined();
        const partialPath = join(prepared.backupRoot, partialName ?? "missing");
        expectPrivateRetainedDir(partialPath);
        expect(movedOwned).toBeDefined();
        expect(sqlitePath).toBeDefined();
        if (movedOwned === undefined || sqlitePath === undefined) {
          throw new Error("partial 写失败未记录 owned 路径");
        }
        expect(existsSync(movedOwned)).toBe(true);
        expect(readFileSync(movedOwned).subarray(0, 16).toString("utf8")).toContain("SQLite format 3");
        expect(readFileSync(sqlitePath, "utf8")).toBe("external-partial-replacement");
        expectPrivateRetainedFile(join(partialPath, "events.jsonl"));
        expect(owned.paths).toContain(partialPath);
        expect(recoveryEntries(prepared.backupRoot)).toEqual([]);
        expect(recoveryEntries(partialPath)).toEqual([]);
        expect(recoveryEntries(directory)).toEqual([]);
      } finally {
        removeCaptured(owned.paths);
      }
    });

    it("verifyBackup 外层 afterIdentityCheck 抛错时保留原异常为 errors[0] 与 cause", async () => {
      const directory = privateDir();
      const prepared = await prepareSource(directory);
      const setupOwned = captureOwned();
      const verifyOwned = captureOwned(() => {
        throw new Error("injected-owned-cleanup");
      });
      const created = await createBackup(prepared.env, directory, {
        ownedCleanup: { afterIdentityCheck: setupOwned.afterIdentityCheck },
      });
      try {
        verifyBackup(created.backup, {
          sqliteCopy: {
            writeSync: () => 0,
          },
          ownedCleanup: { afterIdentityCheck: verifyOwned.afterIdentityCheck },
        });
        throw new Error("应当拒绝");
      } catch (error) {
        expect(error).toBeInstanceOf(AggregateError);
        const aggregate = error as AggregateError;
        expect(aggregate.message).toBe("SQLite 检查清理失败");
        expect(aggregate.errors[0]).toBeInstanceOf(Error);
        expect((aggregate.errors[0] as Error).message).toBe("SQLite 文件清理失败");
        expect(aggregate.cause).toBe(aggregate.errors[0]);
        expect(
          aggregate.errors.some(
            (item) => item instanceof Error && item.message === "持久化清理失败",
          ),
        ).toBe(true);
        expect(verifyOwned.paths).toHaveLength(1);
        const tempDirectory = verifyOwned.paths[0] ?? "";
        expectPrivateRetainedDir(tempDirectory);
        expectPrivateRetainedFile(join(tempDirectory, "octoooo.sqlite"));
        expect(recoveryEntries(tempDirectory)).toEqual([]);
        expect(recoveryEntries(created.backup)).toEqual([]);
        expect(recoveryEntries(directory)).toEqual([]);
      } finally {
        removeCaptured([...setupOwned.paths, ...verifyOwned.paths]);
      }
    });

    it("verifyBackup afterIdentityCheck 竞态仍 retained 且不删除 owned 与外部替换", async () => {
      const directory = privateDir();
      const prepared = await prepareSource(directory);
      const setupOwned = captureOwned();
      const created = await createBackup(prepared.env, directory, {
        ownedCleanup: { afterIdentityCheck: setupOwned.afterIdentityCheck },
      });
      const before = backupTreeSnapshot(created.backup);
      const movedOwned = join(directory, "moved-owned-verify-temp");
      let originalTemp: string | null = null;
      let movedBefore: ReturnType<typeof fingerprint> | null = null;
      let replacementBefore: ReturnType<typeof fingerprint> | null = null;
      const verifyOwned = captureOwned((originalPath) => {
        originalTemp = originalPath;
        renameSync(originalPath, movedOwned);
        movedBefore = fingerprint(movedOwned);
        mkdirSync(originalPath, { mode: 0o700 });
        chmodSync(originalPath, 0o700);
        writeFileSync(join(originalPath, "external.bin"), "external-temp-replacement", {
          mode: 0o600,
        });
        chmodSync(join(originalPath, "external.bin"), 0o600);
        replacementBefore = fingerprint(originalPath);
      });
      try {
        const verified = verifyBackup(created.backup, {
          ownedCleanup: { afterIdentityCheck: verifyOwned.afterIdentityCheck },
        });
        expect(verified.status).toBe("verified");
        expect(originalTemp).not.toBeNull();
        if (originalTemp === null) throw new Error("ownedCleanup 未记录临时目录");
        expect(verifyOwned.paths).toEqual([originalTemp]);
        expect(movedBefore).not.toBeNull();
        expect(replacementBefore).not.toBeNull();
        expect(fingerprint(movedOwned)).toEqual(movedBefore);
        expect(fingerprint(originalTemp)).toEqual(replacementBefore);
        expect(readFileSync(join(originalTemp, "external.bin"), "utf8")).toBe(
          "external-temp-replacement",
        );
        expect(existsSync(join(movedOwned, "octoooo.sqlite"))).toBe(true);
        expectPrivateRetainedDir(movedOwned);
        expectPrivateRetainedFile(join(movedOwned, "octoooo.sqlite"));
        expect(backupTreeSnapshot(created.backup)).toEqual(before);
        expect(recoveryEntries(created.backup)).toEqual([]);
        expect(recoveryEntries(originalTemp)).toEqual([]);
        expect(recoveryEntries(movedOwned)).toEqual([]);
        expect(recoveryEntries(directory)).toEqual([]);
      } finally {
        removeCaptured([...setupOwned.paths, ...verifyOwned.paths, originalTemp, movedOwned]);
      }
    });

    it("createBackup 外层 afterIdentityCheck 抛错时保留原异常为 errors[0] 与 cause", async () => {
      const directory = privateDir();
      const prepared = await prepareSource(directory);
      const owned = captureOwned(() => {
        throw new Error("injected-owned-cleanup");
      });
      try {
        await createBackup(prepared.env, directory, {
          exclusiveWrite: {
            writeSync: () => 0,
          },
          ownedCleanup: { afterIdentityCheck: owned.afterIdentityCheck },
        });
        throw new Error("应当拒绝");
      } catch (error) {
        expect(error).toBeInstanceOf(AggregateError);
        const aggregate = error as AggregateError;
        expect(aggregate.message).toBe("备份失败清理失败");
        expect(aggregate.errors[0]).toBeInstanceOf(Error);
        expect((aggregate.errors[0] as Error).message).toBe("持久化文件清理失败");
        expect(aggregate.cause).toBe(aggregate.errors[0]);
        const partialName = readdirSync(prepared.backupRoot).find((name) =>
          name.startsWith(".partial-"),
        );
        expect(partialName).toBeDefined();
        const partialPath = join(prepared.backupRoot, partialName ?? "missing");
        expectPrivateRetainedDir(partialPath);
        expectPrivateRetainedFile(join(partialPath, "octoooo.sqlite"));
        expect(owned.paths).toContain(partialPath);
        expect(recoveryEntries(prepared.backupRoot)).toEqual([]);
        expect(recoveryEntries(partialPath)).toEqual([]);
        expect(recoveryEntries(directory)).toEqual([]);
      } finally {
        removeCaptured(owned.paths);
      }
    });
  });
});
