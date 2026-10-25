import { testChildStopper } from "../src/test-support/stop-child.js";
import { pathToFileURL } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  fstatSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
  writeSync,
  namedPipeFixture,
} from "../src/test-support/fs-fixtures.js";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ActivityService } from "../src/activity-service.js";
import { loadConfig, type GatewayConfig } from "../src/config.js";
import { EventJournal } from "../src/events.js";
import { Gateway } from "../src/gateway.js";
import {
  initLocalEnv,
  type LocalEnvOptions,
} from "../src/local-env.js";
import {
  PrivateCreationTracker,
  SQLITE_SIDECAR_SUFFIXES,
  appendPrivateFile,
  assertOwnedCleanupRetained,
  copyRegularFileNoFollow,
  createPrivateFileIfAbsent,
  ensurePrivateDirectory,
  inspectPersistentPath,
  lstatOptional,
  rethrowAfterOwnedCleanup,
  truncatePrivateFile,
  writePrivateFileExclusive,
} from "../src/private-fs.js";
import { buildIsolatedEnv, runPreflight } from "../src/preflight.js";
import { ProviderRegistry } from "../src/providers.js";
import { loadRuntimeEnvFile } from "../src/runtime-env.js";
import { Store } from "../src/store.js";

function testProviders(): ProviderRegistry {
  return ProviderRegistry.fromFile(join(process.cwd(), "devices.yaml"));
}

const sourceToken = "p0b-source-token-0123456789";
const ownerToken = "p0b-owner-token-0123456789ab";
const inventoryPath = join(process.cwd(), "devices.yaml");

function allowTempEnv(
  directory: string,
): Pick<LocalEnvOptions, "repositoryRoot" | "isIgnored" | "isTracked"> {
  return {
    repositoryRoot: directory,
    isIgnored: (relativePath) => {
      const name = relativePath.split("/").pop() ?? relativePath;
      return name === ".env" || (name.startsWith(".env.") && name !== ".env.example");
    },
    isTracked: () => false,
  };
}

const silentIo = { out(): void {} };

function initTestEnv(options: LocalEnvOptions): void {
  initLocalEnv({ ...allowTempEnv(dirname(options.envFile)), ...options }, silentIo);
}

function fingerprint(path: string): {
  exists: boolean;
  mode?: number;
  size?: number;
  ino?: number | bigint;
  mtimeMs?: number;
  nlink?: number;
  isSymbolicLink?: boolean;
  isFile?: boolean;
  isDirectory?: boolean;
  content?: string;
} {
  const stats = (() => { try { return lstatSync(path); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; } })();
  if (stats === null) return { exists: false };
  const snapshot: {
    exists: boolean;
    mode?: number;
    size?: number;
    ino?: number | bigint;
    mtimeMs?: number;
    nlink?: number;
    isSymbolicLink?: boolean;
    isFile?: boolean;
    isDirectory?: boolean;
    content?: string;
  } = {
    exists: true,
    mode: stats.mode,
    size: stats.size,
    ino: stats.ino,
    mtimeMs: stats.mtimeMs,
    nlink: stats.nlink,
    isSymbolicLink: stats.isSymbolicLink(),
    isFile: stats.isFile(),
    isDirectory: stats.isDirectory(),
  };
  if (stats.isFile() && !stats.isSymbolicLink()) {
    snapshot.content = readFileSync(path, "utf8");
  }
  return snapshot;
}

function expectSafeError(error: unknown, extras: string[] = []): Error {
  expect(error).toBeInstanceOf(Error);
  const err = error as Error;
  expect(err.message).not.toContain("/Users/");
  expect(err.message).not.toContain(sourceToken);
  expect(err.message).not.toContain(ownerToken);
  for (const extra of extras) {
    expect(err.message).not.toContain(extra);
  }
  return err;
}

function expectThrow(run: () => unknown, extras: string[] = []): Error {
  try {
    run();
  } catch (error) {
    return expectSafeError(error, extras);
  }
  throw new Error("应当拒绝");
}

function nestedErrorMessages(error: AggregateError): string[] {
  return error.errors.map((item) =>
    item instanceof Error ? item.message : String(item),
  );
}

function makeFifo(path: string): void {
  // Win32 has named-pipe namespaces rather than POSIX FIFO inodes. Exercise a
  // real local named pipe behind a filesystem reparse link; no I/O may reach it.
  if (process.platform === "win32") { namedPipeFixture(path); return; }
  const result = spawnSync("mkfifo", [path], { encoding: "utf8" });
  expect(result.status).toBe(0);
}

type PersistKind = "database" | "wal" | "shm" | "journal" | "jsonl" | "provider" | "env";
type PersistDefect = "symlink" | "broken-symlink" | "directory" | "fifo" | "mode-0644" | "hardlink";

const PERSIST_KINDS: PersistKind[] = [
  "database",
  "wal",
  "shm",
  "journal",
  "jsonl",
  "provider",
  "env",
];
const TYPE_DEFECTS: PersistDefect[] = ["symlink", "broken-symlink", "directory", "fifo"];
const WRITABLE_DEFECTS: PersistDefect[] = ["mode-0644", "hardlink"];

function persistPath(parent: string, kind: PersistKind): string {
  switch (kind) {
    case "database":
      return join(parent, "state.sqlite");
    case "wal":
      return join(parent, "state.sqlite-wal");
    case "shm":
      return join(parent, "state.sqlite-shm");
    case "journal":
      return join(parent, "state.sqlite-journal");
    case "jsonl":
      return join(parent, "events.jsonl");
    case "provider":
      return join(parent, "devices.yaml");
    case "env":
      return join(parent, ".env");
  }
}

function isWritableKind(kind: PersistKind): boolean {
  return kind !== "provider";
}

function persistCases(defects: PersistDefect[], kinds: PersistKind[] = PERSIST_KINDS): Array<[PersistKind, PersistDefect]> {
  const cases: Array<[PersistKind, PersistDefect]> = [];
  for (const kind of kinds) {
    for (const defect of defects) {
      if ((defect === "mode-0644" || defect === "hardlink") && !isWritableKind(kind)) {
        continue;
      }
      cases.push([kind, defect]);
    }
  }
  return cases;
}

function applyDefect(
  target: string,
  defect: PersistDefect,
  parent: string,
): { watched: string[] } {
  const watched = [target];
  switch (defect) {
    case "symlink": {
      const victim = join(parent, "victim");
      writeFileSync(victim, "untouched", { mode: 0o600 });
      chmodSync(victim, 0o600);
      symlinkSync(victim, target);
      watched.push(victim);
      break;
    }
    case "broken-symlink":
      symlinkSync(join(parent, "no-such-target"), target);
      break;
    case "directory":
      mkdirSync(target, { mode: 0o700 });
      break;
    case "fifo":
      makeFifo(target);
      break;
    case "mode-0644":
      writeFileSync(target, "payload", { mode: 0o644 });
      chmodSync(target, 0o644);
      break;
    case "hardlink": {
      const other = join(parent, "hardlink-other");
      writeFileSync(target, "shared", { mode: 0o600 });
      chmodSync(target, 0o600);
      linkSync(target, other);
      watched.push(other);
      break;
    }
  }
  return { watched };
}

function invokePersist(parent: string, kind: PersistKind): void {
  const databasePath = persistPath(parent, "database");
  const target = persistPath(parent, kind);
  if (kind === "database" || kind === "wal" || kind === "shm" || kind === "journal") {
    let parentSafe = false;
    try {
      const inspected = inspectPersistentPath(parent);
      parentSafe =
        inspected.exists &&
        inspected.stats !== null &&
        !inspected.stats.isSymbolicLink() &&
        inspected.stats.isDirectory();
    } catch {
      /* keep false */
    }
    if (kind !== "database" && parentSafe && lstatOptional(databasePath) === null) {
      writeFileSync(databasePath, "", { mode: 0o600 });
      chmodSync(databasePath, 0o600);
    }
    new Store(databasePath).close();
    return;
  }
  if (kind === "jsonl") {
    const store = new Store(":memory:");
    try {
      new EventJournal(store, target);
    } finally {
      store.close();
    }
    return;
  }
  if (kind === "provider") {
    ProviderRegistry.fromFile(target);
    return;
  }
  initTestEnv({ envFile: target });
}

function gatewayConfig(
  directory: string,
  overrides: Partial<GatewayConfig> = {},
): GatewayConfig {
  return {
    host: "127.0.0.1",
    port: 0,
    databasePath: join(directory, "data", "octoooo.sqlite"),
    eventLogPath: join(directory, "logs", "events.jsonl"),
    providerInventoryPath: inventoryPath,
    sourceToken,
    ownerToken,
    pairingTtlMs: 60_000,
    maxBodyBytes: 32 * 1024,
    callback: null,
    ntfy: null,
    ...overrides,
  };
}

function configEnv(
  directory: string,
  overrides: Record<string, string> = {},
): NodeJS.ProcessEnv {
  return {
    OCTO_SOURCE_TOKEN: sourceToken,
    OCTO_OWNER_TOKEN: ownerToken,
    OCTO_HOST: "127.0.0.1",
    OCTO_PORT: "18787",
    OCTO_DB_PATH: join(directory, "data", "octoooo.sqlite"),
    OCTO_EVENT_LOG: join(directory, "logs", "events.jsonl"),
    OCTO_DEVICES_PATH: inventoryPath,
    ...overrides,
  };
}

describe("持久化路径安全", () => {
  const directories: string[] = [];
  const gateways: Gateway[] = [];

  afterEach(async () => {
    for (const gateway of gateways.splice(0)) {
      await gateway.stop();
    }
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  function isolated(): string {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-p0b-"));
    directories.push(directory);
    return directory;
  }

  function privateDir(): string {
    const directory = isolated();
    const nested = join(directory, "private");
    mkdirSync(nested, { mode: 0o700 });
    chmodSync(nested, 0o700);
    return nested;
  }

  describe("目录生命周期", () => {
    it("bare path 拒绝既有 0755 父目录且 inode/mode/mtime 不变", () => {
      const root = isolated();
      const parent = join(root, "repo");
      mkdirSync(parent, { mode: 0o755 });
      chmodSync(parent, 0o755);
      const before = fingerprint(parent);
      const error = expectThrow(() => new Store(join(parent, "state.sqlite")), [parent, root]);
      expect(error.message).toMatch(/权限过宽|不安全/);
      expect(fingerprint(parent)).toEqual(before);
      expect(readdirSync(parent)).toEqual([]);
    });

    it("EventJournal bare path 同样拒绝 0755 父目录且不改父目录", () => {
      const root = isolated();
      const parent = join(root, "repo");
      mkdirSync(parent, { mode: 0o755 });
      chmodSync(parent, 0o755);
      const before = fingerprint(parent);
      const store = new Store(":memory:");
      try {
        expectThrow(() => new EventJournal(store, join(parent, "events.jsonl")), [parent]);
        expect(fingerprint(parent)).toEqual(before);
        expect(readdirSync(parent)).toEqual([]);
      } finally {
        store.close();
      }
    });

    it("既有安全 0700 父目录可复用且不被 chmod", () => {
      const parent = privateDir();
      const before = fingerprint(parent);
      const store = new Store(join(parent, "state.sqlite"));
      try {
        const after = fingerprint(parent);
        expect(after.ino).toBe(before.ino);
        expect(after.mode).toBe(before.mode);
        expect(after.isDirectory).toBe(true);
      } finally {
        store.close();
      }
    });

    it("新建嵌套专用目录为 0700，0755 祖先不被 chmod", () => {
      const root = isolated();
      const ancestor = join(root, "workspace");
      mkdirSync(ancestor, { mode: 0o755 });
      chmodSync(ancestor, 0o755);
      const before = fingerprint(ancestor);
      const store = new Store(join(ancestor, "data", "octoooo.sqlite"));
      try {
        expect(fingerprint(ancestor).mode).toBe(before.mode);
        expect(fingerprint(ancestor).ino).toBe(before.ino);
        expect(statSync(join(ancestor, "data")).mode & 0o777).toBe(0o700);
      } finally {
        store.close();
      }
    });

    it("目录 symlink 作为专用父目录时拒绝且不改目标", () => {
      const root = isolated();
      const real = join(root, "real");
      mkdirSync(real, { mode: 0o700 });
      chmodSync(real, 0o700);
      const link = join(root, "link");
      symlinkSync(real, link);
      const before = fingerprint(real);
      expectThrow(() => new Store(join(link, "state.sqlite")), [real, link]);
      expect(fingerprint(real)).toEqual(before);
      expect(readdirSync(real)).toEqual([]);
    });

    it("可配置路径中的中间 symlink 被拒绝", () => {
      const root = isolated();
      const real = join(root, "real");
      mkdirSync(real, { mode: 0o700 });
      chmodSync(real, 0o700);
      const link = join(root, "link");
      symlinkSync(real, link);
      const before = fingerprint(real);
      expectThrow(() => new Store(join(link, "nested", "state.sqlite")), [real, link]);
      expect(fingerprint(real)).toEqual(before);
    });

    it.each(PERSIST_KINDS)(
      "%s 经已有完整子目录的中间 symlink 被拒绝且目标指纹不变",
      (kind) => {
        const root = isolated();
        const real = join(root, "real");
        mkdirSync(real, { mode: 0o700 });
        chmodSync(real, 0o700);
        const nested = join(real, "nested");
        mkdirSync(nested, { mode: 0o700 });
        chmodSync(nested, 0o700);
        const link = join(root, "link");
        symlinkSync(real, link);
        const parent = join(link, "nested");
        const before = fingerprint(nested);
        expectThrow(() => invokePersist(parent, kind), [real, link, nested, parent]);
        expect(fingerprint(nested)).toEqual(before);
        expect(readdirSync(nested)).toEqual([]);
      },
    );

    it.each(PERSIST_KINDS)("%s 经中间 broken symlink 被拒绝", (kind) => {
      const root = isolated();
      const missing = join(root, "missing-target");
      const link = join(root, "broken-link");
      symlinkSync(missing, link);
      const parent = join(link, "nested");
      const before = fingerprint(link);
      expectThrow(() => invokePersist(parent, kind), [link, missing, parent]);
      expect(fingerprint(link)).toEqual(before);
    });

    it("父目录 broken symlink 不当作缺失", () => {
      const root = isolated();
      const missing = join(root, "missing-target");
      const link = join(root, "broken-parent");
      symlinkSync(missing, link);
      const before = fingerprint(link);
      expectThrow(() => new Store(join(link, "state.sqlite")), [link, missing]);
      expect(fingerprint(link)).toEqual(before);
    });
  });

  describe("文件类型与 no-follow", () => {
    it.each(persistCases(TYPE_DEFECTS))("%s %s 被拒绝且指纹不变", (kind, defect) => {
      const parent = privateDir();
      const target = persistPath(parent, kind);
      const { watched } = applyDefect(target, defect, parent);
      const before = new Map(watched.map((path) => [path, fingerprint(path)]));
      expectThrow(() => invokePersist(parent, kind), [parent, ...watched]);
      for (const path of watched) {
        expect(fingerprint(path), path).toEqual(before.get(path));
      }
    });
  });

  describe("硬链接与不安全 mode", () => {
    it.each(persistCases(WRITABLE_DEFECTS))("%s %s 拒绝且不静默 chmod/替换", (kind, defect) => {
      const parent = privateDir();
      const target = persistPath(parent, kind);
      const { watched } = applyDefect(target, defect, parent);
      const before = new Map(watched.map((path) => [path, fingerprint(path)]));
      expectThrow(() => invokePersist(parent, kind), [parent, ...watched]);
      for (const path of watched) {
        expect(fingerprint(path), path).toEqual(before.get(path));
      }
      if (kind === "env") {
        expect(readdirSync(parent).some((name) => name.includes(".tmp-"))).toBe(false);
      }
    });
  });

  describe("碰撞集合", () => {
    it.each([
      ["DB==JSONL", { OCTO_DB_PATH: "state.bin", OCTO_EVENT_LOG: "state.bin" }],
      ["JSONL==DB-wal", { OCTO_DB_PATH: "state.sqlite", OCTO_EVENT_LOG: "state.sqlite-wal" }],
      ["JSONL==DB-shm", { OCTO_DB_PATH: "state.sqlite", OCTO_EVENT_LOG: "state.sqlite-shm" }],
      ["JSONL==DB-journal", { OCTO_DB_PATH: "state.sqlite", OCTO_EVENT_LOG: "state.sqlite-journal" }],
      ["JSONL==provider", { OCTO_EVENT_LOG: "devices.yaml", OCTO_DEVICES_PATH: "devices.yaml" }],
      ["DB==provider", { OCTO_DB_PATH: "devices.yaml", OCTO_DEVICES_PATH: "devices.yaml" }],
      ["DB-wal==provider", { OCTO_DB_PATH: "devices", OCTO_DEVICES_PATH: "devices-wal" }],
      ["env==DB", { OCTO_DB_PATH: ".env" }],
      ["env==JSONL", { OCTO_EVENT_LOG: ".env" }],
      ["env==provider", { OCTO_DEVICES_PATH: ".env" }],
      [
        "env==wal",
        {
          OCTO_DB_PATH: "keep.sqlite",
          OCTO_EVENT_LOG: "logs/events.jsonl",
          DOTENV_CONFIG_PATH: "keep.sqlite-wal",
        },
      ],
      ["normalized lexical", { OCTO_DB_PATH: "state.bin", OCTO_EVENT_LOG: "./state.bin" }],
    ] as const)("loadConfig 词法碰撞 %s 在文件尚不存在时 fail-closed", (_name, spec) => {
      const directory = isolated();
      const env = configEnv(directory, { ...spec });
      const error = expectThrow(() => loadConfig(env, directory), [directory]);
      expect(error.message).toContain("碰撞");
      expect(readdirSync(directory)).toEqual([]);
    });

    it("realpath 碰撞：JSONL symlink 指向 DB", () => {
      const parent = privateDir();
      const db = join(parent, "state.sqlite");
      const log = join(parent, "events.jsonl");
      writeFileSync(db, "db", { mode: 0o600 });
      chmodSync(db, 0o600);
      symlinkSync(db, log);
      const before = fingerprint(db);
      const error = expectThrow(
        () => loadConfig(configEnv(parent, { OCTO_DB_PATH: db, OCTO_EVENT_LOG: log }), parent),
        [parent, db, log],
      );
      expect(error.message).toContain("碰撞");
      expect(fingerprint(db)).toEqual(before);
    });

    it("inode 碰撞：DB 与 JSONL 硬链接", () => {
      const parent = privateDir();
      const db = join(parent, "state.sqlite");
      const log = join(parent, "events.jsonl");
      writeFileSync(db, "shared", { mode: 0o600 });
      chmodSync(db, 0o600);
      linkSync(db, log);
      const before = fingerprint(db);
      const error = expectThrow(
        () => loadConfig(configEnv(parent, { OCTO_DB_PATH: db, OCTO_EVENT_LOG: log }), parent),
        [parent],
      );
      expect(error.message).toContain("碰撞");
      expect(fingerprint(db)).toEqual(before);
      expect(readFileSync(log, "utf8")).toBe("shared");
    });

    it.runIf(process.platform === "darwin")(
      "缺失叶 /tmp 与 /private/tmp canonical alias 碰撞矩阵",
      () => {
        const id = randomBytes(8).toString("hex");
        const tmpRoot = join("/tmp", `octoooo-h1-${id}`);
        const privateRoot = join("/private/tmp", `octoooo-h1-${id}`);
        const cases: Array<[string, Record<string, string>]> = [
          [
            "DB==JSONL",
            { OCTO_DB_PATH: join(tmpRoot, "state.bin"), OCTO_EVENT_LOG: join(privateRoot, "state.bin") },
          ],
          [
            "JSONL==wal",
            {
              OCTO_DB_PATH: join(tmpRoot, "state.sqlite"),
              OCTO_EVENT_LOG: join(privateRoot, "state.sqlite-wal"),
            },
          ],
          [
            "JSONL==shm",
            {
              OCTO_DB_PATH: join(tmpRoot, "state.sqlite"),
              OCTO_EVENT_LOG: join(privateRoot, "state.sqlite-shm"),
            },
          ],
          [
            "JSONL==journal",
            {
              OCTO_DB_PATH: join(tmpRoot, "state.sqlite"),
              OCTO_EVENT_LOG: join(privateRoot, "state.sqlite-journal"),
            },
          ],
          [
            "DB==provider",
            {
              OCTO_DB_PATH: join(tmpRoot, "devices.yaml"),
              OCTO_DEVICES_PATH: join(privateRoot, "devices.yaml"),
            },
          ],
          [
            "JSONL==provider",
            {
              OCTO_EVENT_LOG: join(tmpRoot, "devices.yaml"),
              OCTO_DEVICES_PATH: join(privateRoot, "devices.yaml"),
            },
          ],
          ["env==DB", { OCTO_DB_PATH: join(privateRoot, ".env"), DOTENV_CONFIG_PATH: join(tmpRoot, ".env") }],
          [
            "env==JSONL",
            { OCTO_EVENT_LOG: join(privateRoot, ".env"), DOTENV_CONFIG_PATH: join(tmpRoot, ".env") },
          ],
          [
            "env==provider",
            {
              OCTO_DEVICES_PATH: join(privateRoot, ".env"),
              DOTENV_CONFIG_PATH: join(tmpRoot, ".env"),
            },
          ],
          [
            "env==wal",
            {
              OCTO_DB_PATH: join(tmpRoot, "keep.sqlite"),
              DOTENV_CONFIG_PATH: join(privateRoot, "keep.sqlite-wal"),
            },
          ],
        ];
        try {
          for (const [name, spec] of cases) {
            const error = expectThrow(
              () => loadConfig(configEnv(tmpRoot, spec), tmpRoot),
              [tmpRoot, privateRoot],
            );
            expect(error.message, name).toContain("碰撞");
            expect(existsSync(tmpRoot), name).toBe(false);
            expect(existsSync(privateRoot), name).toBe(false);
          }
        } finally {
          rmSync(tmpRoot, { recursive: true, force: true });
          rmSync(privateRoot, { recursive: true, force: true });
        }
      },
    );

    it("直接构造 Store/EventJournal 不能绕过 DB/JSONL 自毁保护", () => {
      const parent = privateDir();
      const db = join(parent, "state.sqlite");
      const store = new Store(db);
      try {
        expect(expectThrow(() => new EventJournal(store, db), [parent, db]).message).toContain(
          "碰撞",
        );
        expect(expectThrow(() => new EventJournal(store, `${db}-wal`), [parent]).message).toContain(
          "碰撞",
        );
        expect(expectThrow(() => new EventJournal(store, `${db}-shm`), [parent]).message).toContain(
          "碰撞",
        );
        expect(
          expectThrow(() => new EventJournal(store, `${db}-journal`), [parent]).message,
        ).toContain("碰撞");
      } finally {
        store.close();
      }
    });

    it("env:init 在 secret/临时文件之前拒绝与 DB/JSONL/provider 碰撞", () => {
      const directory = isolated();
      const envFile = join(directory, ".env");
      writeFileSync(envFile, "OCTO_HOST=127.0.0.1\n", { mode: 0o600 });
      chmodSync(envFile, 0o600);
      const cases: LocalEnvOptions[] = [
        { envFile, databasePath: envFile, ...allowTempEnv(directory) },
        { envFile, eventLogPath: envFile, ...allowTempEnv(directory) },
        { envFile, devicesPath: envFile, ...allowTempEnv(directory) },
        {
          envFile,
          databasePath: join(directory, "state.sqlite"),
          eventLogPath: join(directory, "state.sqlite-wal"),
          ...allowTempEnv(directory),
        },
      ];
      for (const options of cases) {
        const before = fingerprint(envFile);
        const error = expectThrow(() => initTestEnv(options), [directory, envFile]);
        expect(error.message).toContain("碰撞");
        expect(fingerprint(envFile)).toEqual(before);
        expect(readdirSync(directory).some((name) => name.includes(".tmp-"))).toBe(false);
      }
    });
  });

  describe("正常生命周期", () => {
    it("Store :memory: 完全不触碰文件系统", () => {
      const directory = isolated();
      chmodSync(directory, 0o755);
      const before = readdirSync(directory);
      const store = new Store(":memory:");
      try {
        expect(store.persistence).toEqual({ kind: "memory" });
        expect(store.getContext().context).toBe("home");
        expect(readdirSync(directory)).toEqual(before);
        expect((fingerprint(directory).mode ?? 0) & 0o777).toBe(0o755);
      } finally {
        store.close();
      }
    });

    it("fresh Gateway 在 umask 022 下目录 0700、文件 0600，HTTP/事件可写", async () => {
      const directory = isolated();
      const previous = process.umask(0o022);
      const databasePath = join(directory, "data", "octoooo.sqlite");
      const eventLogPath = join(directory, "logs", "events.jsonl");
      const gateway = new Gateway({
        host: "127.0.0.1",
        port: 0,
        databasePath,
        eventLogPath,
        providerInventoryPath: inventoryPath,
        sourceToken,
        ownerToken,
        pairingTtlMs: 60_000,
        maxBodyBytes: 32 * 1024,
        callback: null,
        ntfy: null,
      });
      gateways.push(gateway);
      expect(existsSync(databasePath)).toBe(false);
      expect(existsSync(eventLogPath)).toBe(false);
      expect(existsSync(join(directory, "data"))).toBe(false);
      expect(existsSync(join(directory, "logs"))).toBe(false);
      try {
        const address = await gateway.start();
        const created = await fetch(`${address.url}/v1/events`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${sourceToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ title: "p0b", body: "fresh-write" }),
        });
        expect(created.status).toBe(201);
        expect(statSync(join(directory, "data")).mode & 0o777).toBe(0o700);
        expect(statSync(join(directory, "logs")).mode & 0o777).toBe(0o700);
        expect(statSync(databasePath).mode & 0o777).toBe(0o600);
        expect(statSync(eventLogPath).mode & 0o777).toBe(0o600);
        for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
          const sidecar = `${databasePath}${suffix}`;
          if (existsSync(sidecar) && statSync(sidecar).isFile()) {
            expect(statSync(sidecar).mode & 0o777).toBe(0o600);
          }
        }
        expect(readFileSync(eventLogPath, "utf8")).toContain("activity.created");
      } finally {
        process.umask(previous);
      }
    });

    it("既有安全 DB/JSONL 可 reopen/append，Store close/reopen 保持数据", () => {
      const parent = privateDir();
      const db = join(parent, "state.sqlite");
      const log = join(parent, "events.jsonl");
      const store = new Store(db);
      const journal = new EventJournal(store, log);
      new ActivityService(store, journal, testProviders()).create({
        title: "reopen",
        body: "keep",
        sourceId: "webhook",
      });
      store.close();
      const reopened = new Store(db);
      try {
        const again = new EventJournal(reopened, log);
        new ActivityService(reopened, again, testProviders()).create({
          title: "again",
          body: "keep",
          sourceId: "webhook",
        });
        expect(reopened.getContext().context).toBe("home");
        expect(reopened.listEvents()).toHaveLength(2);
        expect(statSync(db).mode & 0o777).toBe(0o600);
        expect(statSync(log).mode & 0o777).toBe(0o600);
      } finally {
        reopened.close();
      }
    });

    it("WAL/SHM 清理后重建为 0600，不把合法 sidecar 生命周期当攻击", () => {
      function expectPrivateSidecar(path: string): void {
        const stats = lstatSync(path);
        expect(stats.isFile()).toBe(true);
        expect(stats.isSymbolicLink()).toBe(false);
        expect(stats.nlink).toBe(1);
        expect(stats.mode & 0o777).toBe(0o600);
      }
      const parent = privateDir();
      const db = join(parent, "state.sqlite");
      const store = new Store(db);
      expect(store.getContext().context).toBe("home");
      expect(store.database.pragma("journal_mode", { simple: true })).toBe("wal");
      const wal = `${db}-wal`;
      const shm = `${db}-shm`;
      expectPrivateSidecar(wal);
      expectPrivateSidecar(shm);
      store.close();
      rmSync(wal, { force: true });
      rmSync(shm, { force: true });
      const reopened = new Store(db);
      try {
        expect(reopened.database.pragma("journal_mode", { simple: true })).toBe("wal");
        expectPrivateSidecar(wal);
        expectPrivateSidecar(shm);
        expect(reopened.getContext().context).toBe("home");
      } finally {
        reopened.close();
      }
    });

    it("EventJournal append 前路径被换成 symlink 时拒绝且目标内容不变", () => {
      const parent = privateDir();
      const db = join(parent, "state.sqlite");
      const log = join(parent, "events.jsonl");
      const victim = join(parent, "victim.log");
      writeFileSync(victim, "keep-victim", { mode: 0o600 });
      chmodSync(victim, 0o600);
      const store = new Store(db);
      try {
        const journal = new EventJournal(store, log);
        const activities = new ActivityService(store, journal, testProviders());
        activities.create({ title: "before-swap", body: "keep", sourceId: "webhook" });
        const originalLog = readFileSync(log, "utf8");
        rmSync(log);
        symlinkSync(victim, log);
        const beforeVictim = fingerprint(victim);
        const error = expectThrow(
          () =>
            activities.create({ title: "after-swap", body: "keep", sourceId: "webhook" }),
          [parent, victim, log],
        );
        expect(error.message).toMatch(/不安全|普通文件/);
        expect(fingerprint(victim)).toEqual(beforeVictim);
        expect(readFileSync(victim, "utf8")).toBe("keep-victim");
        expect(originalLog.length).toBeGreaterThan(0);
      } finally {
        store.close();
      }
    });

    it("长 Unicode JSONL append 整行 round-trip 相等", () => {
      const parent = privateDir();
      const db = join(parent, "state.sqlite");
      const log = join(parent, "events.jsonl");
      const title = `标题𝄞\n\t${"秘密".repeat(80)}`;
      const body = `正文🦄${"回绕".repeat(120)}`;
      const store = new Store(db);
      try {
        new ActivityService(store, new EventJournal(store, log), testProviders()).create({
          title,
          body,
          sourceId: "webhook",
        });
        const lines = readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line) as { type: string; payload: { data: { title: string; body: string } } });
        const created = lines.find((line) => line.type === "activity.created");
        expect(created).toBeDefined();
        expect(created?.payload.data.title).toBe(title);
        expect(created?.payload.data.body).toBe(body);
        expect(lines.some((line) => line.payload.data.title === title && line.payload.data.body === body)).toBe(
          true,
        );
      } finally {
        store.close();
      }
    });

    it("provider inventory 可读普通文件且不被改成 0600", () => {
      const parent = privateDir();
      const provider = join(parent, "devices.yaml");
      const original = readFileSync(inventoryPath);
      writeFileSync(provider, original, { mode: 0o644 });
      chmodSync(provider, 0o644);
      const before = fingerprint(provider);
      const registry = ProviderRegistry.fromFile(provider);
      expect(registry.requireAllowlisted("webhook").id).toBe("webhook");
      expect(fingerprint(provider)).toEqual(before);
      expect(statSync(provider).mode & 0o777).toBe(0o644);
    });
  });

  describe("Gateway 完整校验先于落盘", () => {
    function expectNoGatewayArtifacts(directory: string, config: GatewayConfig): void {
      expect(existsSync(config.databasePath)).toBe(false);
      expect(existsSync(config.eventLogPath)).toBe(false);
      const dbDir = dirname(config.databasePath);
      const logDir = dirname(config.eventLogPath);
      if (dbDir !== directory) expect(existsSync(dbDir)).toBe(false);
      if (logDir !== directory) expect(existsSync(logDir)).toBe(false);
    }

    it("provider symlink 在创建 DB/JSONL 前拒绝", () => {
      const directory = privateDir();
      const provider = join(directory, "devices.yaml");
      symlinkSync(inventoryPath, provider);
      const config = gatewayConfig(directory, { providerInventoryPath: provider });
      const before = fingerprint(provider);
      expectThrow(() => new Gateway(config), [directory, provider]);
      expect(fingerprint(provider)).toEqual(before);
      expectNoGatewayArtifacts(directory, config);
    });

    it("provider broken symlink / 目录 / 缺失 / 非法清单均零落盘", () => {
      const directory = privateDir();
      const cases: Array<{ name: string; setup: (provider: string) => void }> = [
        {
          name: "broken",
          setup: (provider) => {
            symlinkSync(join(directory, "missing.yaml"), provider);
          },
        },
        {
          name: "directory",
          setup: (provider) => {
            mkdirSync(provider, { mode: 0o700 });
          },
        },
        { name: "missing", setup: () => undefined },
        {
          name: "illegal",
          setup: (provider) => {
            writeFileSync(provider, "[]\n", { mode: 0o644 });
            chmodSync(provider, 0o644);
          },
        },
      ];
      for (const entry of cases) {
        const provider = join(directory, `devices.${entry.name}.yaml`);
        entry.setup(provider);
        const before = fingerprint(provider);
        const config = gatewayConfig(directory, {
          providerInventoryPath: provider,
          databasePath: join(directory, `data-${entry.name}`, "octoooo.sqlite"),
          eventLogPath: join(directory, `logs-${entry.name}`, "events.jsonl"),
        });
        expectThrow(() => new Gateway(config), [directory, provider]);
        expect(fingerprint(provider), entry.name).toEqual(before);
        expectNoGatewayArtifacts(directory, config);
      }
    });

    it("bare 0755 event parent 时不创建已可建的 data/DB", () => {
      const root = isolated();
      chmodSync(root, 0o755);
      const before = fingerprint(root);
      const config = gatewayConfig(root, {
        databasePath: join(root, "data", "octoooo.sqlite"),
        eventLogPath: join(root, "events.jsonl"),
      });
      expectThrow(() => new Gateway(config), [root]);
      expect(fingerprint(root)).toEqual(before);
      expect(existsSync(join(root, "data"))).toBe(false);
      expect(existsSync(join(root, "events.jsonl"))).toBe(false);
    });

    it("手写 GatewayConfig 的 DB/JSONL/provider 词法碰撞零落盘", () => {
      const directory = privateDir();
      const shared = join(directory, "shared.bin");
      const config = gatewayConfig(directory, {
        databasePath: shared,
        eventLogPath: shared,
      });
      expect(expectThrow(() => new Gateway(config), [directory, shared]).message).toContain("碰撞");
      expect(existsSync(shared)).toBe(false);
      expectNoGatewayArtifacts(directory, gatewayConfig(directory));
    });

    it("手写 GatewayConfig 的 provider 与 JSONL 词法碰撞零落盘", () => {
      const directory = privateDir();
      const provider = join(directory, "devices.yaml");
      writeFileSync(provider, readFileSync(inventoryPath), { mode: 0o644 });
      chmodSync(provider, 0o644);
      const before = fingerprint(provider);
      const config = gatewayConfig(directory, {
        eventLogPath: provider,
        providerInventoryPath: provider,
      });
      expect(expectThrow(() => new Gateway(config), [directory, provider]).message).toContain("碰撞");
      expect(fingerprint(provider)).toEqual(before);
      expect(existsSync(join(directory, "data"))).toBe(false);
    });

    it("手写 GatewayConfig 的 inode 碰撞零落盘且指纹不变", () => {
      const directory = privateDir();
      const db = join(directory, "state.sqlite");
      const log = join(directory, "events.jsonl");
      writeFileSync(db, "shared", { mode: 0o600 });
      chmodSync(db, 0o600);
      linkSync(db, log);
      const beforeDb = fingerprint(db);
      const beforeLog = fingerprint(log);
      const config = gatewayConfig(directory, {
        databasePath: db,
        eventLogPath: log,
      });
      expect(expectThrow(() => new Gateway(config), [directory]).message).toContain("碰撞");
      expect(fingerprint(db)).toEqual(beforeDb);
      expect(fingerprint(log)).toEqual(beforeLog);
    });
  });

  describe("preflight 只读报告", () => {
    it("碰撞只报告不写入", async () => {
      const directory = isolated();
      const db = join(directory, "state.bin");
      const before = readdirSync(directory);
      const result = await runPreflight({
        cwd: directory,
        repositoryRoot: process.cwd(),
        env: configEnv(directory, {
          OCTO_DB_PATH: db,
          OCTO_EVENT_LOG: db,
        }),
      });
      expect(result.ok).toBe(false);
      expect(result.checks.find((entry) => entry.name === "config")?.status).toBe("failed");
      expect(result.checks.find((entry) => entry.name === "config")?.detail).toContain("碰撞");
      expect(JSON.stringify(result)).not.toContain(directory);
      expect(JSON.stringify(result)).not.toContain(sourceToken);
      expect(readdirSync(directory)).toEqual(before);
    });

    it("buildIsolatedEnv 拒绝 env symlink 与 broken symlink", () => {
      const directory = isolated();
      const real = join(directory, "real.env");
      writeFileSync(real, "OCTO_HOST=127.0.0.1\n", { mode: 0o600 });
      chmodSync(real, 0o600);
      const linked = join(directory, ".env");
      symlinkSync(real, linked);
      expectThrow(() => buildIsolatedEnv(linked), [directory, real, linked]);
      const broken = join(directory, ".env.broken");
      symlinkSync(join(directory, "missing.env"), broken);
      expectThrow(() => buildIsolatedEnv(broken), [directory, broken]);
    });

    it("既有安全 profile 仍通过且零写入", async () => {
      const directory = isolated();
      mkdirSync(join(directory, "data"), { mode: 0o700 });
      chmodSync(join(directory, "data"), 0o700);
      const databasePath = join(directory, "data", "octoooo.sqlite");
      const store = new Store(databasePath);
      store.close();
      const envFile = join(directory, ".env");
      writeFileSync(envFile, "OCTO_HOST=127.0.0.1\n", { mode: 0o600 });
      chmodSync(envFile, 0o600);
      const beforeDb = fingerprint(databasePath);
      const beforeEnv = fingerprint(envFile);
      const result = await runPreflight({
        cwd: directory,
        repositoryRoot: process.cwd(),
        envFile,
        env: configEnv(directory, {
          OCTO_DB_PATH: databasePath,
          OCTO_EVENT_LOG: join(directory, "logs", "events.jsonl"),
        }),
      });
      expect(result.ok, JSON.stringify(result.checks)).toBe(true);
      expect(fingerprint(databasePath)).toEqual(beforeDb);
      expect(fingerprint(envFile)).toEqual(beforeEnv);
      expect(existsSync(join(directory, "logs"))).toBe(false);
    });

    it.each(persistCases(TYPE_DEFECTS, ["wal", "shm", "journal"]))(
      "preflight 拒绝现存 %s %s 且零写入",
      async (kind, defect) => {
        const directory = isolated();
        mkdirSync(join(directory, "data"), { mode: 0o700 });
        chmodSync(join(directory, "data"), 0o700);
        const databasePath = join(directory, "data", "octoooo.sqlite");
        const store = new Store(databasePath);
        store.close();
        const target = `${databasePath}-${kind}`;
        rmSync(target, { force: true, recursive: true });
        const { watched } = applyDefect(target, defect, join(directory, "data"));
        const before = new Map(
          [databasePath, ...watched].map((path) => [path, fingerprint(path)]),
        );
        const result = await runPreflight({
          cwd: directory,
          repositoryRoot: process.cwd(),
          env: configEnv(directory, {
            OCTO_DB_PATH: databasePath,
            OCTO_EVENT_LOG: join(directory, "logs", "events.jsonl"),
          }),
        });
        expect(result.ok).toBe(false);
        expect(result.checks.find((entry) => entry.name === "permissions")?.status).toBe("failed");
        expect(JSON.stringify(result)).not.toContain(directory);
        expect(fingerprint(databasePath)).toEqual(before.get(databasePath));
        for (const path of watched) {
          expect(fingerprint(path)).toEqual(before.get(path));
        }
      },
    );

    it.each(persistCases(WRITABLE_DEFECTS, ["wal", "shm", "journal"]))(
      "preflight 拒绝现存 %s %s 且零写入",
      async (kind, defect) => {
        const directory = isolated();
        mkdirSync(join(directory, "data"), { mode: 0o700 });
        chmodSync(join(directory, "data"), 0o700);
        const databasePath = join(directory, "data", "octoooo.sqlite");
        const store = new Store(databasePath);
        store.close();
        const target = `${databasePath}-${kind}`;
        rmSync(target, { force: true, recursive: true });
        const { watched } = applyDefect(target, defect, join(directory, "data"));
        const before = new Map(
          [databasePath, ...watched].map((path) => [path, fingerprint(path)]),
        );
        const result = await runPreflight({
          cwd: directory,
          repositoryRoot: process.cwd(),
          env: configEnv(directory, {
            OCTO_DB_PATH: databasePath,
            OCTO_EVENT_LOG: join(directory, "logs", "events.jsonl"),
          }),
        });
        expect(result.ok).toBe(false);
        expect(result.checks.find((entry) => entry.name === "permissions")?.status).toBe("failed");
        expect(JSON.stringify(result)).not.toContain(directory);
        expect(fingerprint(databasePath)).toEqual(before.get(databasePath));
        for (const path of watched) {
          expect(fingerprint(path)).toEqual(before.get(path));
        }
      },
    );

    it("permissions 不跟随 DB symlink，目标指纹不变", async () => {
      const directory = isolated();
      mkdirSync(join(directory, "data"), { mode: 0o700 });
      chmodSync(join(directory, "data"), 0o700);
      const victim = join(directory, "data", "real.sqlite");
      writeFileSync(victim, "secret-db", { mode: 0o600 });
      chmodSync(victim, 0o600);
      const linked = join(directory, "data", "octoooo.sqlite");
      symlinkSync(victim, linked);
      const before = fingerprint(victim);
      const result = await runPreflight({
        cwd: directory,
        repositoryRoot: process.cwd(),
        env: configEnv(directory, {
          OCTO_DB_PATH: linked,
          OCTO_EVENT_LOG: join(directory, "logs", "events.jsonl"),
        }),
      });
      expect(result.ok).toBe(false);
      expect(
        [result.checks.find((entry) => entry.name === "permissions")?.status].includes("failed") ||
          result.checks.some((entry) => entry.status === "failed"),
      ).toBe(true);
      expect(fingerprint(victim)).toEqual(before);
      expect(JSON.stringify(result)).not.toContain(directory);
    });
  });

  it("ensurePrivateDirectory 对已存在 0700 目录不 chmod", () => {
    const parent = privateDir();
    const before = fingerprint(parent);
    ensurePrivateDirectory(parent);
    expect(fingerprint(parent)).toEqual(before);
  });

  describe("copyRegularFileNoFollow", () => {
    it("Unicode 与 binary round-trip 相等", () => {
      const parent = privateDir();
      const source = join(parent, "src.bin");
      const destination = join(parent, "dest.bin");
      const payload = Buffer.concat([
        Buffer.from("标题𝄞\n秘密", "utf8"),
        Buffer.from([0x00, 0xff, 0x0a, 0x80]),
      ]);
      writeFileSync(source, payload, { mode: 0o600 });
      chmodSync(source, 0o600);
      copyRegularFileNoFollow(source, destination);
      expect(readFileSync(destination).equals(payload)).toBe(true);
      expect(statSync(destination).mode & 0o777).toBe(0o600);
    });

    it("短写最终仍完整 round-trip", () => {
      const parent = privateDir();
      const source = join(parent, "src.bin");
      const destination = join(parent, "dest.bin");
      const payload = Buffer.from("短写abcdef0123456789标题", "utf8");
      writeFileSync(source, payload, { mode: 0o600 });
      chmodSync(source, 0o600);
      copyRegularFileNoFollow(source, destination, {
        writeSync: (fd, buffer, offset, length) =>
          writeSync(fd, buffer, offset, Math.min(3, length)),
      });
      expect(readFileSync(destination).equals(payload)).toBe(true);
    });

    it("零写入立即 fail-closed、原路径 retained 且无 recovery", { timeout: 2_000 }, () => {
      const parent = privateDir();
      const source = join(parent, "src.bin");
      const destination = join(parent, "dest.bin");
      writeFileSync(source, Buffer.from("payload-to-copy", "utf8"), { mode: 0o600 });
      chmodSync(source, 0o600);
      let ownedBefore: ReturnType<typeof fingerprint> | null = null;
      const error = expectThrow(
        () =>
          copyRegularFileNoFollow(source, destination, {
            writeSync: () => {
              ownedBefore = fingerprint(destination);
              return 0;
            },
          }),
        [parent, destination],
      );
      expect(error).toBeInstanceOf(AggregateError);
      const aggregate = error as AggregateError;
      expect(error.message).toBe("SQLite 文件清理失败");
      expect(nestedErrorMessages(aggregate)).toEqual([
        "SQLite 文件不是普通文件",
        "SQLite 文件清理失败（retained）",
      ]);
      expect(aggregate.cause).toBe(aggregate.errors[0]);
      expect(ownedBefore).not.toBeNull();
      expect(fingerprint(destination)).toEqual(ownedBefore);
      expect(readdirSync(parent).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
    });

    it.each(["negative", "oversized", "fractional"] as const)(
      "拒绝 writeSync 的非法返回值 %s、原路径 retained 且无 recovery",
      (kind) => {
        const parent = privateDir();
        const source = join(parent, "src.bin");
        const destination = join(parent, "dest.bin");
        writeFileSync(source, Buffer.from("invalid-write-result", "utf8"), {
          mode: 0o600,
        });
        chmodSync(source, 0o600);
        let ownedBefore: ReturnType<typeof fingerprint> | null = null;
        const error = expectThrow(
          () =>
            copyRegularFileNoFollow(source, destination, {
              writeSync: (_fd, _buffer, _offset, length) => {
                ownedBefore = fingerprint(destination);
                return kind === "negative" ? -1 : kind === "oversized" ? length + 1 : 1.5;
              },
            }),
          [parent, destination],
        );
        expect(error).toBeInstanceOf(AggregateError);
        const aggregate = error as AggregateError;
        expect(error.message).toBe("SQLite 文件清理失败");
        expect(nestedErrorMessages(aggregate)).toEqual([
          "SQLite 文件不是普通文件",
          "SQLite 文件清理失败（retained）",
        ]);
        expect(aggregate.cause).toBe(aggregate.errors[0]);
        expect(ownedBefore).not.toBeNull();
        expect(fingerprint(destination)).toEqual(ownedBefore);
        expect(readdirSync(parent).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
      },
    );

    it("changed 清理结果会聚合且不删除目标外部文件", () => {
      const parent = privateDir();
      const source = join(parent, "src.bin");
      const destination = join(parent, "dest.bin");
      const movedOwned = join(parent, "moved-owned.bin");
      writeFileSync(source, Buffer.from("payload-to-copy", "utf8"), { mode: 0o600 });
      chmodSync(source, 0o600);
      let replacementBefore: ReturnType<typeof fingerprint> | null = null;
      const error = expectThrow(
        () =>
          copyRegularFileNoFollow(source, destination, {
            writeSync: () => {
              renameSync(destination, movedOwned);
              writeFileSync(destination, "external-replacement", { mode: 0o600 });
              chmodSync(destination, 0o600);
              replacementBefore = fingerprint(destination);
              return 0;
            },
          }),
        [parent, destination, movedOwned],
      );
      expect(error).toBeInstanceOf(AggregateError);
      const aggregate = error as AggregateError;
      expect(aggregate.errors).toHaveLength(2);
      expect(error.message).toBe("SQLite 文件清理失败");
      expect(nestedErrorMessages(aggregate)).toEqual([
        "SQLite 文件不是普通文件",
        process.platform === "win32" ? "SQLite 文件清理失败（retained）" : "SQLite 文件清理失败（changed）",
      ]);
      expect(aggregate.cause).toBe(aggregate.errors[0]);
      if (process.platform === "win32") {
        expect(replacementBefore).toBeNull();
        expect(existsSync(movedOwned)).toBe(false);
        expect(readFileSync(destination).length).toBe(0);
        expect(readFileSync(source,"utf8")).toBe("payload-to-copy");
        return; // The pinned Windows handle prevented the replacement itself.
      }
      expect(replacementBefore).not.toBeNull();
      expect(fingerprint(destination)).toEqual(replacementBefore);
      expect(readFileSync(destination, "utf8")).toBe("external-replacement");
      expect(existsSync(movedOwned)).toBe(true);
      expect(readdirSync(parent).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
    });

    it("absent 清理结果会聚合且目标已不存在", () => {
      const parent = privateDir();
      const source = join(parent, "src.bin");
      const destination = join(parent, "dest.bin");
      writeFileSync(source, Buffer.from("payload-to-copy", "utf8"), { mode: 0o600 });
      chmodSync(source, 0o600);
      const error = expectThrow(
        () =>
          copyRegularFileNoFollow(source, destination, {
            writeSync: () => {
              rmSync(destination);
              return 0;
            },
          }),
        [parent, destination],
      );
      expect(error).toBeInstanceOf(AggregateError);
      const aggregate = error as AggregateError;
      expect(aggregate.errors).toHaveLength(2);
      expect(error.message).toBe("SQLite 文件清理失败");
      expect(nestedErrorMessages(aggregate)).toEqual([
        "SQLite 文件不是普通文件",
        process.platform === "win32" ? "SQLite 文件清理失败（retained）" : "SQLite 文件清理失败（absent）",
      ]);
      expect(aggregate.cause).toBe(aggregate.errors[0]);
      expect(existsSync(destination)).toBe(process.platform === "win32");
      if (process.platform === "win32") expect(readFileSync(destination).length).toBe(0);
      expect(readdirSync(parent).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
    });

    it("首次 fstat 失败导致 identity 缺失时聚合且不泄露路径", () => {
      const parent = privateDir();
      const source = join(parent, "src.bin");
      const destination = join(parent, "dest.bin");
      writeFileSync(source, Buffer.from("payload-to-copy", "utf8"), { mode: 0o600 });
      chmodSync(source, 0o600);
      const error = expectThrow(
        () =>
          copyRegularFileNoFollow(source, destination, {
            fstatSync: () => {
              throw new Error("injected-first-fstat");
            },
          }),
        [parent, destination],
      );
      expect(error).toBeInstanceOf(AggregateError);
      const aggregate = error as AggregateError;
      expect(aggregate.errors).toHaveLength(2);
      expect(error.message).toBe("SQLite 文件清理失败");
      expect(nestedErrorMessages(aggregate)).toEqual([
        "injected-first-fstat",
        "SQLite 文件清理失败（无法确认已创建目标身份）",
      ]);
      expect(aggregate.cause).toBe(aggregate.errors[0]);
      expect(error.message).not.toContain(destination);
      expect((aggregate.errors[1] as Error).message).not.toContain(destination);
      expect((aggregate.errors[1] as Error).message).not.toContain(parent);
      expect(existsSync(destination)).toBe(true);
      expect(readdirSync(parent).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
    });

    it("afterIdentityCheck 竞态仍报告 retained 且不删除 owned 与外部替换", () => {
      const parent = privateDir();
      const source = join(parent, "src.bin");
      const destination = join(parent, "dest.bin");
      const movedOwned = join(parent, "moved-owned.bin");
      writeFileSync(source, Buffer.from("payload-to-copy", "utf8"), { mode: 0o600 });
      chmodSync(source, 0o600);
      let movedBefore: ReturnType<typeof fingerprint> | null = null;
      let replacementBefore: ReturnType<typeof fingerprint> | null = null;
      const error = expectThrow(
        () =>
          copyRegularFileNoFollow(source, destination, {
            writeSync: () => 0,
            cleanupHooks: {
              afterIdentityCheck: (originalPath) => {
                expect(originalPath).toBe(destination);
                renameSync(originalPath, movedOwned);
                movedBefore = fingerprint(movedOwned);
                writeFileSync(originalPath, "external-after-identity", { mode: 0o600 });
                chmodSync(originalPath, 0o600);
                replacementBefore = fingerprint(originalPath);
              },
            },
          }),
        [parent, destination, movedOwned],
      );
      expect(error).toBeInstanceOf(AggregateError);
      const aggregate = error as AggregateError;
      expect(aggregate.errors).toHaveLength(2);
      expect(error.message).toBe("SQLite 文件清理失败");
      expect(nestedErrorMessages(aggregate)).toEqual([
        "SQLite 文件不是普通文件",
        "SQLite 文件清理失败（retained）",
      ]);
      expect(aggregate.cause).toBe(aggregate.errors[0]);
      expect(movedBefore).not.toBeNull();
      expect(replacementBefore).not.toBeNull();
      expect(fingerprint(movedOwned)).toEqual(movedBefore);
      expect(fingerprint(destination)).toEqual(replacementBefore);
      expect(readFileSync(destination, "utf8")).toBe("external-after-identity");
      expect(readdirSync(parent).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
    });

    it("afterIdentityCheck 抛错时外层保留原始写错误且原路径 retained", () => {
      const parent = privateDir();
      const source = join(parent, "src.bin");
      const destination = join(parent, "dest.bin");
      writeFileSync(source, "payload", { mode: 0o600 });
      chmodSync(source, 0o600);
      let ownedBefore: ReturnType<typeof fingerprint> | null = null;
      const error = expectThrow(
        () =>
          copyRegularFileNoFollow(source, destination, {
            writeSync: () => {
              ownedBefore = fingerprint(destination);
              return 0;
            },
            cleanupHooks: {
              afterIdentityCheck: () => {
                throw new Error("injected-cleanup-hook");
              },
            },
          }),
        [parent, destination],
      );
      expect(error).toBeInstanceOf(AggregateError);
      const aggregate = error as AggregateError;
      expect(aggregate.errors).toHaveLength(2);
      expect(error.message).toBe("SQLite 文件清理失败");
      expect((aggregate.errors[0] as Error).message).toBe("SQLite 文件不是普通文件");
      expect(aggregate.cause).toBe(aggregate.errors[0]);
      expect((aggregate.errors[1] as Error).message).toBe("SQLite 文件清理失败");
      expect(((aggregate.errors[1] as Error).cause as Error).message).toBe("injected-cleanup-hook");
      expect(ownedBefore).not.toBeNull();
      expect(fingerprint(destination)).toEqual(ownedBefore);
      expect(readdirSync(parent).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
    });

    it("成功复制后源 fd 关闭失败仍保留 destination 内容与 0600", () => {
      const parent = privateDir();
      const source = join(parent, "src.bin");
      const destination = join(parent, "dest.bin");
      const payload = Buffer.from("copied-before-src-close-fail", "utf8");
      writeFileSync(source, payload, { mode: 0o600 });
      chmodSync(source, 0o600);
      let closeCalls = 0;
      const error = expectThrow(
        () =>
          copyRegularFileNoFollow(source, destination, {
            closeSync: (fd) => {
              closeSync(fd);
              closeCalls += 1;
              if (closeCalls > 1) {
                throw new Error("injected-src-close");
              }
            },
          }),
        [parent, source, destination],
      );
      expect(closeCalls).toBe(2);
      expect(error.message).toBe("SQLite 源文件关闭失败");
      expect((error.cause as Error).message).toBe("injected-src-close");
      expect(readFileSync(destination).equals(payload)).toBe(true);
      expect(statSync(destination).mode & 0o777).toBe(0o600);
    });

    it("零写入后源 fd 关闭失败仍保留原复制错误与 retained 清理结果", {
      timeout: 2_000,
    }, () => {
      const parent = privateDir();
      const source = join(parent, "src.bin");
      const destination = join(parent, "dest.bin");
      writeFileSync(source, Buffer.from("payload-to-copy", "utf8"), { mode: 0o600 });
      chmodSync(source, 0o600);
      let ownedBefore: ReturnType<typeof fingerprint> | null = null;
      let closeCalls = 0;
      const error = expectThrow(
        () =>
          copyRegularFileNoFollow(source, destination, {
            writeSync: () => {
              ownedBefore = fingerprint(destination);
              return 0;
            },
            closeSync: (fd) => {
              closeSync(fd);
              closeCalls += 1;
              if (closeCalls > 1) {
                throw new Error("injected-src-close");
              }
            },
          }),
        [parent, source, destination],
      );
      expect(closeCalls).toBe(2);
      expect(error).toBeInstanceOf(AggregateError);
      const aggregate = error as AggregateError;
      expect(error.message).toBe("SQLite 文件清理失败");
      expect(nestedErrorMessages(aggregate)).toEqual([
        "SQLite 文件不是普通文件",
        "SQLite 文件清理失败（retained）",
        "SQLite 源文件关闭失败",
      ]);
      expect(aggregate.cause).toBe(aggregate.errors[0]);
      expect(((aggregate.errors[2] as Error).cause as Error).message).toBe(
        "injected-src-close",
      );
      expect(ownedBefore).not.toBeNull();
      expect(fingerprint(destination)).toEqual(ownedBefore);
      expect(readdirSync(parent).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
    });

  });


  describe("appendPrivateFile", () => {
    function enospc(): never {
      const error = new Error("ENOSPC: no space left on device") as NodeJS.ErrnoException;
      error.code = "ENOSPC";
      throw error;
    }

    it("短写最终仍完整追加且 inode/mode 不变", () => {
      const parent = privateDir();
      const target = join(parent, "events.jsonl");
      createPrivateFileIfAbsent(target);
      const original = '{"ok":true}\n';
      appendPrivateFile(target, original);
      const before = lstatSync(target);
      const extra = '{"more":true}\n';
      appendPrivateFile(target, extra, {
        writeSync: (fd, buffer, offset, length) =>
          writeSync(fd, buffer, offset, Math.min(3, length)),
      });
      expect(readFileSync(target, "utf8")).toBe(`${original}${extra}`);
      expect(lstatSync(target).ino).toBe(before.ino);
      expect(statSync(target).mode & 0o777).toBe(0o600);
      expect(lstatSync(target).nlink).toBe(1);
      expect(readdirSync(parent).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual(
        [],
      );
    });

    it("部分写入后下一 write 抛错时 truncate 回滚到原内容", () => {
      const parent = privateDir();
      const target = join(parent, "events.jsonl");
      createPrivateFileIfAbsent(target);
      const original = '{"ok":true}\n';
      appendPrivateFile(target, original);
      const before = lstatSync(target);
      let writes = 0;
      const error = expectThrow(
        () =>
          appendPrivateFile(target, '{"more":true}\n', {
            writeSync: (fd, buffer, offset, length) => {
              writes += 1;
              if (writes === 1) {
                return writeSync(fd, buffer, offset, Math.min(4, Math.max(1, length - 1)));
              }
              enospc();
            },
          }),
        [parent, target],
      );
      expect(writes).toBe(2);
      expect(error).not.toBeInstanceOf(AggregateError);
      expect(error.message).toBe("持久化文件不安全");
      expect(readFileSync(target, "utf8")).toBe(original);
      expect(lstatSync(target).ino).toBe(before.ino);
      expect(statSync(target).mode & 0o777).toBe(0o600);
      expect(lstatSync(target).nlink).toBe(1);
      expect(readdirSync(parent).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual(
        [],
      );
    });

    it("部分写入后 truncate 也失败时保留未完成前缀且不改 inode/mode", () => {
      const parent = privateDir();
      const target = join(parent, "events.jsonl");
      createPrivateFileIfAbsent(target);
      const original = '{"ok":true}\n';
      appendPrivateFile(target, original);
      const before = lstatSync(target);
      const extra = '{"more":true}\n';
      let writes = 0;
      const error = expectThrow(
        () =>
          appendPrivateFile(target, extra, {
            writeSync: (fd, buffer, offset, length) => {
              writes += 1;
              if (writes === 1) {
                return writeSync(fd, buffer, offset, Math.min(4, Math.max(1, length - 1)));
              }
              enospc();
            },
            ftruncateSync: () => enospc(),
          }),
        [parent, target],
      );
      expect(writes).toBe(2);
      expect(error).toBeInstanceOf(AggregateError);
      const aggregate = error as AggregateError;
      expect(nestedErrorMessages(aggregate)).toEqual([
        "持久化文件不安全",
        "持久化文件不安全",
      ]);
      expect(aggregate.cause).toBe(aggregate.errors[0]);
      expect(((aggregate.errors[0] as Error).cause as NodeJS.ErrnoException).code).toBe("ENOSPC");
      expect(((aggregate.errors[1] as Error).cause as NodeJS.ErrnoException).code).toBe("ENOSPC");
      const after = readFileSync(target);
      expect(after.subarray(0, Buffer.byteLength(original)).toString("utf8")).toBe(original);
      expect(after.length).toBeGreaterThan(Buffer.byteLength(original));
      expect(after.at(-1)).not.toBe(0x0a);
      expect(lstatSync(target).ino).toBe(before.ino);
      expect(statSync(target).mode & 0o777).toBe(0o600);
      expect(lstatSync(target).nlink).toBe(1);
      expect(readdirSync(parent).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual(
        [],
      );
    });

    it("truncatePrivateFile 只截断未完成尾部、拒绝扩大、不 chmod", () => {
      const parent = privateDir();
      const target = join(parent, "events.jsonl");
      createPrivateFileIfAbsent(target);
      appendPrivateFile(target, '{"ok":true}\npartial');
      const before = lstatSync(target);
      truncatePrivateFile(target, Buffer.byteLength('{"ok":true}\n'));
      expect(readFileSync(target, "utf8")).toBe('{"ok":true}\n');
      expect(lstatSync(target).ino).toBe(before.ino);
      expect(statSync(target).mode & 0o777).toBe(0o600);
      expectThrow(() => truncatePrivateFile(target, before.size + 1), [parent, target]);
      expect(readFileSync(target, "utf8")).toBe('{"ok":true}\n');
      const wide = join(parent, "wide.jsonl");
      writeFileSync(wide, '{"ok":true}\npartial', { mode: 0o644 });
      chmodSync(wide, 0o644);
      expect(expectThrow(() => truncatePrivateFile(wide, 0), [parent, wide]).message).toMatch(
        /权限过宽/,
      );
    });
  });

  describe("writePrivateFileExclusive", () => {
    it("exclusive 创建得到的同一个 fd 完成完整写入", () => {
      const parent = privateDir();
      const destination = join(parent, "exclusive.bin");
      const payload = Buffer.from("same-exclusive-fd-标题", "utf8");
      let observedInode: number | null = null;
      writePrivateFileExclusive(destination, payload, {
        writeSync: (fd, buffer, offset, length) => {
          const fdStats = fstatSync(fd);
          const pathStats = lstatSync(destination);
          expect(fdStats.ino).toBe(pathStats.ino);
          observedInode = fdStats.ino;
          return writeSync(fd, buffer, offset, Math.min(3, length));
        },
      });
      expect(observedInode).toBe(lstatSync(destination).ino);
      expect(readFileSync(destination).equals(payload)).toBe(true);
      expect(statSync(destination).mode & 0o777).toBe(0o600);
    });

    it("写失败时原路径 retained 且无 recovery", () => {
      const parent = privateDir();
      const destination = join(parent, "exclusive.bin");
      let ownedBefore: ReturnType<typeof fingerprint> | null = null;
      const error = expectThrow(
        () =>
          writePrivateFileExclusive(destination, "payload", {
            writeSync: () => {
              ownedBefore = fingerprint(destination);
              return 0;
            },
          }),
        [parent, destination],
      );
      expect(error).toBeInstanceOf(AggregateError);
      const aggregate = error as AggregateError;
      expect(aggregate.errors).toHaveLength(2);
      expect(error.message).toBe("持久化文件清理失败");
      expect(nestedErrorMessages(aggregate)).toEqual([
        "持久化文件不安全",
        "持久化文件清理失败（retained）",
      ]);
      expect(aggregate.cause).toBe(aggregate.errors[0]);
      expect(ownedBefore).not.toBeNull();
      expect(fingerprint(destination)).toEqual(ownedBefore);
      expect(readdirSync(parent).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
    });
  });

  describe("PrivateCreationTracker", () => {
    it("回滚对每个身份报告 retained 且原路径与内容原地保留", () => {
      const root = isolated();
      chmodSync(root, 0o700);
      const directory = join(root, "data", "nested");
      const target = join(directory, "state.bin");
      const tracker = new PrivateCreationTracker();
      ensurePrivateDirectory(directory, tracker);
      createPrivateFileIfAbsent(target, tracker);
      const beforeTarget = fingerprint(target);
      const beforeDirectory = fingerprint(directory);
      const beforeData = fingerprint(join(root, "data"));
      const error = expectThrow(() => tracker.rollback(), [root, target]);
      expect(error).toBeInstanceOf(AggregateError);
      expect((error as AggregateError).errors).toHaveLength(3);
      expect(error.message).toBe("持久化回滚失败");
      expect(nestedErrorMessages(error as AggregateError)).toEqual([
        "持久化回滚失败（retained）",
        "持久化回滚失败（retained）",
        "持久化回滚失败（retained）",
      ]);
      expect(fingerprint(target)).toEqual(beforeTarget);
      expect(fingerprint(directory)).toEqual(beforeDirectory);
      expect(fingerprint(join(root, "data"))).toEqual(beforeData);
      expect(readdirSync(directory).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
      expect(readdirSync(join(root, "data")).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
      expect(readdirSync(root).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
    });

    it("changed 文件与含外部内容的目录保持原路径且回滚显式失败", () => {
      const root = isolated();
      chmodSync(root, 0o700);
      const directory = join(root, "data");
      const target = join(directory, "state.bin");
      const movedOwned = join(directory, "moved-owned.bin");
      const victim = join(directory, "victim.txt");
      const tracker = new PrivateCreationTracker();
      ensurePrivateDirectory(directory, tracker);
      createPrivateFileIfAbsent(target, tracker);
      renameSync(target, movedOwned);
      writeFileSync(target, "external-replacement", { mode: 0o600 });
      chmodSync(target, 0o600);
      writeFileSync(victim, "external-victim", { mode: 0o600 });
      chmodSync(victim, 0o600);
      const replacementBefore = fingerprint(target);
      const error = expectThrow(() => tracker.rollback(), [root, target, movedOwned, victim]);
      expect(error).toBeInstanceOf(AggregateError);
      expect((error as AggregateError).errors).toHaveLength(2);
      expect(nestedErrorMessages(error as AggregateError)).toEqual([
        "持久化回滚失败（changed）",
        "持久化回滚失败（retained）",
      ]);
      expect(fingerprint(target)).toEqual(replacementBefore);
      expect(readFileSync(target, "utf8")).toBe("external-replacement");
      expect(readFileSync(movedOwned, "utf8")).toBe("");
      expect(readFileSync(victim, "utf8")).toBe("external-victim");
      expect(existsSync(directory)).toBe(true);
      expect(readdirSync(directory).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
    });

    it("afterIdentityCheck 竞态回滚仍报告 retained 且不删除 owned 与外部替换", () => {
      const root = isolated();
      chmodSync(root, 0o700);
      const directory = join(root, "data");
      const target = join(directory, "state.bin");
      const movedOwned = join(directory, "moved-owned.bin");
      let movedBefore: ReturnType<typeof fingerprint> | null = null;
      let replacementBefore: ReturnType<typeof fingerprint> | null = null;
      const tracker = new PrivateCreationTracker({
        afterIdentityCheck: (originalPath) => {
          if (originalPath !== target) return;
          renameSync(target, movedOwned);
          movedBefore = fingerprint(movedOwned);
          writeFileSync(target, "tracker-after-identity-external", { mode: 0o600 });
          chmodSync(target, 0o600);
          replacementBefore = fingerprint(target);
        },
      });
      ensurePrivateDirectory(directory, tracker);
      createPrivateFileIfAbsent(target, tracker);
      const error = expectThrow(() => tracker.rollback(), [root, target, movedOwned]);
      expect(error).toBeInstanceOf(AggregateError);
      expect((error as AggregateError).errors).toHaveLength(2);
      expect(nestedErrorMessages(error as AggregateError)).toEqual([
        "持久化回滚失败（retained）",
        "持久化回滚失败（retained）",
      ]);
      expect(movedBefore).not.toBeNull();
      expect(replacementBefore).not.toBeNull();
      expect(fingerprint(movedOwned)).toEqual(movedBefore);
      expect(fingerprint(target)).toEqual(replacementBefore);
      expect(readFileSync(target, "utf8")).toBe("tracker-after-identity-external");
      expect(existsSync(directory)).toBe(true);
      expect(readdirSync(directory).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
    });

    it("同路径第二个 inode 拒绝重新认领且 rollback 保留外部替换", () => {
      const root = isolated();
      chmodSync(root, 0o700);
      const directory = join(root, "data");
      mkdirSync(directory, { mode: 0o700 });
      chmodSync(directory, 0o700);
      const target = join(directory, "state.bin");
      const movedOwned = join(directory, "moved-owned.bin");
      writeFileSync(target, "owned", { mode: 0o600 });
      chmodSync(target, 0o600);
      const ownedStats = lstatSync(target);
      const tracker = new PrivateCreationTracker();
      tracker.recordFile(target, ownedStats);
      renameSync(target, movedOwned);
      writeFileSync(target, "external-replacement", { mode: 0o600 });
      chmodSync(target, 0o600);
      const replacementBefore = fingerprint(target);
      const error = expectThrow(
        () => tracker.recordFile(target, lstatSync(target)),
        [root, target, movedOwned],
      );
      expect(error.message).toBe("持久化回滚身份冲突");
      const rollbackError = expectThrow(() => tracker.rollback(), [root, target, movedOwned]);
      expect(rollbackError).toBeInstanceOf(AggregateError);
      expect(rollbackError.message).toBe("持久化回滚失败");
      expect(fingerprint(target)).toEqual(replacementBefore);
      expect(readFileSync(target, "utf8")).toBe("external-replacement");
      expect(readFileSync(movedOwned, "utf8")).toBe("owned");
      expect(readdirSync(directory).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
    });

    it("cleanupOwnedFailClosed 将目录原地 retained 且不改内部文件", () => {
      const root = isolated();
      chmodSync(root, 0o700);
      const directory = join(root, "temp-owned");
      const child = join(directory, "child.bin");
      const tracker = new PrivateCreationTracker();
      ensurePrivateDirectory(directory, tracker);
      writeFileSync(child, "keep-inside", { mode: 0o600 });
      chmodSync(child, 0o600);
      const directoryBefore = fingerprint(directory);
      const childBefore = fingerprint(child);
      const outcomes = tracker.cleanupOwnedFailClosed();
      expect(outcomes).toEqual(["retained"]);
      expect(fingerprint(directory)).toEqual(directoryBefore);
      expect(fingerprint(child)).toEqual(childBefore);
      expect(readdirSync(root).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
    });

    it("cleanupOwnedFailClosed 不能证明所有权时保留外部替换", () => {
      const root = isolated();
      chmodSync(root, 0o700);
      const directory = join(root, "data");
      mkdirSync(directory, { mode: 0o700 });
      chmodSync(directory, 0o700);
      const target = join(directory, "state.bin");
      const movedOwned = join(directory, "moved-owned.bin");
      writeFileSync(target, "owned", { mode: 0o600 });
      chmodSync(target, 0o600);
      const tracker = new PrivateCreationTracker();
      tracker.recordFile(target, lstatSync(target));
      renameSync(target, movedOwned);
      writeFileSync(target, "external-replacement", { mode: 0o600 });
      chmodSync(target, 0o600);
      const replacementBefore = fingerprint(target);
      const outcomes = tracker.cleanupOwnedFailClosed();
      expect(outcomes).toEqual(["changed"]);
      expect(fingerprint(target)).toEqual(replacementBefore);
      expect(readFileSync(target, "utf8")).toBe("external-replacement");
      expect(readFileSync(movedOwned, "utf8")).toBe("owned");
      expect(readdirSync(directory).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual(
        [],
      );
    });

    it("assertOwnedCleanupRetained 在身份未变时成功且原路径 retained", () => {
      const root = isolated();
      chmodSync(root, 0o700);
      const directory = join(root, "temp-owned");
      const tracker = new PrivateCreationTracker();
      ensurePrivateDirectory(directory, tracker);
      const before = fingerprint(directory);
      assertOwnedCleanupRetained(tracker);
      expect(fingerprint(directory)).toEqual(before);
      expect(readdirSync(root).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
    });

    it("assertOwnedCleanupRetained 在 changed 时失败并保留外部替换", () => {
      const root = isolated();
      chmodSync(root, 0o700);
      const directory = join(root, "temp-owned");
      const movedOwned = join(root, "moved-owned");
      const tracker = new PrivateCreationTracker();
      ensurePrivateDirectory(directory, tracker);
      writeFileSync(join(directory, "child.bin"), "owned-child", { mode: 0o600 });
      chmodSync(join(directory, "child.bin"), 0o600);
      renameSync(directory, movedOwned);
      mkdirSync(directory, { mode: 0o700 });
      chmodSync(directory, 0o700);
      writeFileSync(join(directory, "external.bin"), "external-dir-replacement", {
        mode: 0o600,
      });
      chmodSync(join(directory, "external.bin"), 0o600);
      const error = expectThrow(
        () => assertOwnedCleanupRetained(tracker),
        [root, directory, movedOwned],
      );
      expect(error.message).toBe("持久化清理失败（changed）");
      expect(existsSync(movedOwned)).toBe(true);
      expect(readFileSync(join(movedOwned, "child.bin"), "utf8")).toBe("owned-child");
      expect(readFileSync(join(directory, "external.bin"), "utf8")).toBe("external-dir-replacement");
      expect(readdirSync(root).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
    });

    it("rethrowAfterOwnedCleanup 在 afterIdentityCheck 抛错时保留原异常为 errors[0] 与 cause", () => {
      const root = isolated();
      chmodSync(root, 0o700);
      const directory = join(root, "temp-owned");
      const tracker = new PrivateCreationTracker({
        afterIdentityCheck: () => {
          throw new Error("injected-owned-cleanup");
        },
      });
      ensurePrivateDirectory(directory, tracker);
      const before = fingerprint(directory);
      const original = new Error("injected-original");
      const error = expectThrow(
        () => rethrowAfterOwnedCleanup(tracker, original, "SQLite 检查清理失败"),
        [root, directory],
      );
      expect(error).toBeInstanceOf(AggregateError);
      const aggregate = error as AggregateError;
      expect(aggregate.message).toBe("SQLite 检查清理失败");
      expect(aggregate.errors[0]).toBe(original);
      expect(aggregate.cause).toBe(original);
      expect(aggregate.errors).toHaveLength(2);
      const cleanupReport = aggregate.errors[1] as AggregateError;
      expect(cleanupReport).toBeInstanceOf(AggregateError);
      expect(cleanupReport.message).toBe("持久化清理失败");
      expect((cleanupReport.errors[0] as Error).message).toBe("持久化清理失败");
      expect(((cleanupReport.errors[0] as Error).cause as Error).message).toBe(
        "injected-owned-cleanup",
      );
      expect(fingerprint(directory)).toEqual(before);
      expect(readdirSync(root).filter((name) => name.startsWith(".octoooo-recovery-"))).toEqual([]);
    });
  });

  describe("运行入口先校验再读取 env", () => {
    const secretValue = "runtime-env-secret-0123456789abcdef";

    function isolatedProcessEnv(directory: string): NodeJS.ProcessEnv {
      const env: NodeJS.ProcessEnv = { ...process.env };
      delete env.DOTENV_CONFIG_PATH;
      for (const key of Object.keys(env)) {
        if (key.startsWith("OCTO_")) delete env[key];
      }
      env.OCTO_SOURCE_TOKEN = sourceToken;
      env.OCTO_OWNER_TOKEN = ownerToken;
      env.OCTO_HOST = "127.0.0.1";
      env.OCTO_PORT = "18787";
      env.OCTO_SESSION_SCAN = "false";
      env.OCTO_QUOTA_OFFICIAL = "0";
      env.OCTO_DB_PATH = join(directory, "data", "octoooo.sqlite");
      env.OCTO_EVENT_LOG = join(directory, "logs", "events.jsonl");
      env.OCTO_DEVICES_PATH = inventoryPath;
      return env;
    }

    function runEntry(
      entry: "index" | "cli" | "backup",
      cwd: string,
      env: NodeJS.ProcessEnv,
    ): { status: number | null; out: string } {
      const tsx = join(process.cwd(), "node_modules/tsx/dist/cli.mjs");
      const command =
        entry === "index"
          ? [tsx, join(process.cwd(), "src/index.ts")]
          : entry === "cli"
            ? [tsx, join(process.cwd(), "src/cli.ts"), "inbox"]
            : [join(process.cwd(), "scripts/backup.mjs")];
      const result = spawnSync(process.execPath, command, {
        cwd,
        env,
        encoding: "utf8",
        timeout: 12_000,
      });
      expect(result.error, `${entry} must exit normally, not time out`).toBeUndefined();
      expect(result.signal).toBeNull();
      expect(result.status).toBe(1);
      return { status: result.status, out: `${result.stdout}\n${result.stderr}` };
    }

    function expectRejected(out: string, status: number | null, extras: string[]): void {
      expect(status).toBe(1);
      expect(out).toMatch(/环境文件|持久化路径|Windows private filesystem validation failed/);
      expect(out).not.toContain(secretValue);
      expect(out).not.toContain(sourceToken);
      expect(out).not.toContain(ownerToken);
      for (const extra of extras) {
        expect(out).not.toContain(extra);
      }
    }

    it("缺失 env 文件是合法的，不读取仓库 .env 且可启动", async () => {
      const directory = isolated();
      mkdirSync(join(directory, "data"), { mode: 0o700 });
      chmodSync(join(directory, "data"), 0o700);
      mkdirSync(join(directory, "logs"), { mode: 0o700 });
      chmodSync(join(directory, "logs"), 0o700);
      const env = isolatedProcessEnv(directory);
      const blocker = createServer();
      await new Promise<void>((resolveListen, reject) => {
        blocker.once("error", reject);
        blocker.listen(0, "127.0.0.1", () => resolveListen());
      });
      const port = (blocker.address() as AddressInfo).port;
      await new Promise<void>((resolveClose, reject) => {
        blocker.close((error) => (error === undefined ? resolveClose() : reject(error)));
      });
      env.OCTO_PORT = String(port);
      const child = spawn(
        process.execPath,
        [
          "--import", pathToFileURL(join(process.cwd(), "node_modules/tsx/dist/loader.mjs")).href,
          join(process.cwd(), "src/index.ts"),
        ],
        { cwd: directory, env, stdio: ["ignore", "pipe", "pipe"] },
      );
      const stopChild = testChildStopper(child);
      let stdout = "";
      let stderr = "";
      child.stdout?.setEncoding("utf8");
      child.stderr?.setEncoding("utf8");
      child.stdout?.on("data", (chunk: string) => {
        stdout += chunk;
      });
      child.stderr?.on("data", (chunk: string) => {
        stderr += chunk;
      });
      try {
        await new Promise<void>((resolveWait, reject) => {
          const timer = setTimeout(() => {
            reject(new Error(`gateway 未启动: ${stdout}\n${stderr}`));
          }, process.platform === "win32" ? 20_000 : 10_000);
          child.stdout?.on("data", (chunk: string) => {
            if (`${stdout}${chunk}`.includes("gateway.started")) {
              clearTimeout(timer);
              resolveWait();
            }
          });
          child.once("exit", (code) => {
            clearTimeout(timer);
            reject(new Error(`进程提前退出 ${String(code)}: ${stdout}\n${stderr}`));
          });
        });
        expect(stdout).toContain("gateway.started");
        expect(`${stdout}\n${stderr}`).not.toContain(sourceToken);
        expect(existsSync(join(directory, ".env"))).toBe(false);
      } finally {
        await stopChild();
      }
    });

    it.each(
      (
        [
          ["index", "symlink"],
          ["index", "broken-symlink"],
          ["index", "directory"],
          ["index", "fifo"],
          ["index", "mode-0644"],
          ["index", "hardlink"],
          ["cli", "symlink"],
          ["cli", "broken-symlink"],
          ["cli", "directory"],
          ["cli", "fifo"],
          ["cli", "mode-0644"],
          ["cli", "hardlink"],
          ["backup", "symlink"],
          ["backup", "broken-symlink"],
          ["backup", "directory"],
          ["backup", "fifo"],
          ["backup", "mode-0644"],
          ["backup", "hardlink"],
        ] as const
      ),
    )("%s 拒绝 .env %s 且不跟随读取", (entry, defect) => {
      const directory = isolated();
      const envFile = join(directory, ".env");
      const { watched } = applyDefect(envFile, defect, directory);
      if (defect === "symlink" || defect === "mode-0644" || defect === "hardlink") {
        const payloadPath = defect === "symlink" ? join(directory, "victim") : envFile;
        if (existsSync(payloadPath) && lstatSync(payloadPath).isFile()) {
          writeFileSync(payloadPath, `OCTO_SOURCE_TOKEN=${secretValue}\n`, { mode: 0o600 });
        }
      }
      const before = new Map(watched.map((path) => [path, fingerprint(path)]));
      const env = isolatedProcessEnv(directory);
      const result = runEntry(entry, directory, env);
      expectRejected(result.out, result.status, [directory, ...watched, secretValue]);
      for (const path of watched) {
        expect(fingerprint(path), path).toEqual(before.get(path));
      }
    });

    it("校验后读取前被换成 0644 时拒绝且不读取替换内容", () => {
      const directory = isolated();
      const envFile = join(directory, ".env");
      const saved = join(directory, ".env.saved");
      const originalContent = "OCTO_HOST=127.0.0.1\n";
      const replacementContent = `OCTO_SOURCE_TOKEN=${secretValue}\n`;
      writeFileSync(envFile, originalContent, { mode: 0o600 });
      chmodSync(envFile, 0o600);
      expect(lstatSync(envFile).nlink).toBe(1);
      expect(lstatSync(envFile).mode & 0o777).toBe(0o600);

      let replacementBefore: ReturnType<typeof fingerprint> | null = null;
      const error = expectThrow(
        () =>
          loadRuntimeEnvFile(envFile, {
            afterValidate: () => {
              renameSync(envFile, saved);
              writeFileSync(envFile, replacementContent, { mode: 0o644 });
              chmodSync(envFile, 0o644);
              replacementBefore = fingerprint(envFile);
            },
          }),
        [secretValue, directory, envFile, saved],
      );
      expect(error.message).toBe("持久化文件不安全");
      expect(replacementBefore).not.toBeNull();
      expect(fingerprint(envFile)).toEqual(replacementBefore);
      expect(readFileSync(envFile, "utf8")).toBe(replacementContent);
      expect(readFileSync(saved, "utf8")).toBe(originalContent);
    });
  });

});
