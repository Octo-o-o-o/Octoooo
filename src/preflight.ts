import { accessSync } from "./windows-private-fs.js";
import { mkdtempSync, lstatSync } from "./windows-private-fs.js";
import { pathToFileURL } from "node:url";
import {
  chmodSync,
  constants,
  readdirSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import Database from "better-sqlite3";
import { loadConfig, type GatewayConfig } from "./config.js";
import { gatewayOrigin, parsePersistentPort } from "./endpoint.js";
import {
  SQLITE_SIDECAR_SUFFIXES,
  assertOwnedCleanupRetained,
  copyRegularFileNoFollow,
  finalizeNewPrivateFile,
  inspectPersistentPath,
  lstatOptional,
  nearestWalkableAncestor,
  PrivateCreationTracker,
  rethrowAfterOwnedCleanup,
  type PrivateCleanupHooks,
  type PrivateCopyOptions,
} from "./private-fs.js";
import { redactErrorMessage, redactPaths } from "./redact.js";
import { loadRuntimeEnvFile } from "./runtime-env.js";

export interface PreflightCheck {
  name: string;
  status: "ok" | "failed" | "skipped";
  detail?: string;
}

export interface PreflightResult {
  ok: boolean;
  checks: PreflightCheck[];
}

export interface PreflightOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  repositoryRoot?: string;
  requireBuild?: boolean;
  envFile?: string;
  sqliteCopy?: Omit<PrivateCopyOptions, "tracker">;
  ownedCleanup?: PrivateCleanupHooks;
}

export interface PreflightCliOptions {
  envFile?: string;
  requireBuild: boolean;
}

export function parsePreflightArgs(args: string[]): PreflightCliOptions {
  const result: PreflightCliOptions = { requireBuild: false };
  const seen = new Set<string>();

  for (let index = 0; index < args.length; ) {
    const token = args[index];
    if (token === undefined) break;
    if (token === "--") {
      index += 1;
      continue;
    }

    const equals = token.indexOf("=");
    if (token.startsWith("--") && equals >= 2) {
      const flag = token.slice(0, equals);
      const value = token.slice(equals + 1);
      if (flag === "--require-build") {
        throw new Error(`${flag} 不接受值`);
      }
      if (flag !== "--env-file") {
        throw new Error(`未知参数 ${flag}`);
      }
      if (seen.has(flag)) {
        throw new Error(`重复参数 ${flag}`);
      }
      if (value.length === 0) {
        throw new Error(`${flag} 缺少参数值`);
      }
      seen.add(flag);
      result.envFile = value;
      index += 1;
      continue;
    }

    if (token === "--require-build") {
      if (seen.has(token)) {
        throw new Error(`重复参数 ${token}`);
      }
      seen.add(token);
      result.requireBuild = true;
      index += 1;
      continue;
    }

    if (token === "--env-file") {
      if (seen.has(token)) {
        throw new Error(`重复参数 ${token}`);
      }
      const value = args[index + 1];
      if (value === undefined || value.startsWith("-")) {
        throw new Error(`${token} 缺少参数值`);
      }
      seen.add(token);
      result.envFile = value;
      index += 2;
      continue;
    }

    throw new Error(`未知参数 ${token}`);
  }

  return result;
}

function failed(name: string, detail: string): PreflightCheck {
  return { name, status: "failed", detail: redactPaths(detail) };
}

function ok(name: string, detail?: string): PreflightCheck {
  return detail === undefined
    ? { name, status: "ok" }
    : { name, status: "ok", detail: redactPaths(detail) };
}

function skipped(name: string, detail: string): PreflightCheck {
  return { name, status: "skipped", detail: redactPaths(detail) };
}

function runCheck(name: string, execute: () => void): PreflightCheck {
  try {
    execute();
    return ok(name);
  } catch (error) {
    return failed(name, redactErrorMessage(error, "检查失败"));
  }
}

export function buildIsolatedEnv(
  envFile: string | undefined,
  inherited: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const isolated: NodeJS.ProcessEnv = { ...inherited };
  for (const key of Object.keys(isolated)) {
    if (key.startsWith("OCTO_")) delete isolated[key];
  }
  if (envFile !== undefined) {
    const parsed = loadRuntimeEnvFile(envFile);
    if (parsed !== null) {
      Object.assign(isolated, parsed);
    }
  }
  return isolated;
}

function assertFile(path: string, label: string): void {
  const inspected = inspectPersistentPath(path);
  if (!inspected.exists || inspected.stats === null) throw new Error(`缺少 ${label}`);
  if (inspected.stats.isSymbolicLink() || !inspected.stats.isFile()) {
    throw new Error(`${label} 不是普通文件`);
  }
}

function assertDirectory(path: string, label: string): void {
  const inspected = inspectPersistentPath(path);
  if (!inspected.exists || inspected.stats === null) throw new Error(`缺少 ${label}`);
  if (inspected.stats.isSymbolicLink() || !inspected.stats.isDirectory()) {
    throw new Error(`${label} 不是目录`);
  }
}

function assertOwnerAccess(path: string, label: string, access: number): void {
  try {
    accessSync(path, access);
  } catch {
    throw new Error(`${label} 的 owner 权限不足`);
  }
}

function assertNotWorldAccessible(path: string, label: string): void {
  const inspected = inspectPersistentPath(path);
  if (!inspected.exists || inspected.stats === null || inspected.stats.isSymbolicLink()) {
    throw new Error(`${label} 不是普通文件`);
  }
  if ((inspected.stats.mode & 0o077) !== 0) throw new Error(`${label} 权限过宽`);
}

function assertPrivateFile(
  path: string,
  label: string,
  access: number,
  options: { exactMode?: number; nlink?: number } = {},
): void {
  assertFile(path, label);
  const inspected = inspectPersistentPath(path);
  if (!inspected.exists || inspected.stats === null || inspected.stats.isSymbolicLink() || !inspected.stats.isFile()) {
    throw new Error(`${label} 不是普通文件`);
  }
  if (options.exactMode !== undefined && (inspected.stats.mode & 0o777) !== options.exactMode) {
    throw new Error(`${label} 权限过宽`);
  } else if (options.exactMode === undefined) {
    assertNotWorldAccessible(path, label);
  }
  if (options.nlink !== undefined && inspected.stats.nlink !== options.nlink) {
    throw new Error(`${label} 不安全`);
  }
  assertOwnerAccess(inspected.canonical, label, access);
}

function assertPrivateDirectory(path: string, label: string): void {
  assertDirectory(path, label);
  const inspected = inspectPersistentPath(path);
  if (
    !inspected.exists ||
    inspected.stats === null ||
    inspected.stats.isSymbolicLink() ||
    !inspected.stats.isDirectory()
  ) {
    throw new Error(`${label} 不是目录`);
  }
  if ((inspected.stats.mode & 0o777) !== 0o700) throw new Error(`${label} 权限过宽`);
  assertOwnerAccess(
    inspected.canonical,
    label,
    constants.R_OK | constants.W_OK | constants.X_OK,
  );
}

function assertOwnerCanCreate(path: string, label: string): void {
  let ancestor: string;
  try {
    ancestor = nearestWalkableAncestor(path);
  } catch (error) {
    if (error instanceof Error && error.message.includes("祖先")) {
      throw new Error(`${label} 的最近已有祖先不可访问`, { cause: error });
    }
    throw new Error(`${label} 的最近已有祖先不安全`, { cause: error });
  }
  const ancestorInspected = inspectPersistentPath(ancestor);
  if (
    !ancestorInspected.exists ||
    ancestorInspected.stats === null ||
    ancestorInspected.stats.isSymbolicLink() ||
    !ancestorInspected.stats.isDirectory()
  ) {
    throw new Error(`${label} 的最近已有祖先不是目录`);
  }
  assertOwnerAccess(
    ancestorInspected.canonical,
    `${label} 的最近已有祖先`,
    constants.R_OK | constants.W_OK | constants.X_OK,
  );
}

function assertPrivateOrCreatable(
  path: string,
  label: string,
  kind: "file" | "directory",
  access: number,
): void {
  const inspected = inspectPersistentPath(path);
  if (!inspected.exists) {
    assertOwnerCanCreate(path, label);
    return;
  }
  if (inspected.stats === null || inspected.stats.isSymbolicLink()) {
    throw new Error(`${label} 不安全`);
  }
  if (kind === "file") {
    assertPrivateFile(path, label, access, { exactMode: 0o600, nlink: 1 });
    return;
  }
  assertPrivateDirectory(path, label);
}

async function assertPortBindable(host: string, port: number): Promise<void> {
  const server = createServer();
  try {
    await new Promise<void>((resolveListen, reject) => {
      const onError = (error: Error): void => reject(error);
      server.once("error", onError);
      server.listen(port, host, () => {
        server.off("error", onError);
        resolveListen();
      });
    });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EADDRINUSE") {
      throw new Error("目标端口已被占用", { cause: error });
    }
    throw error instanceof Error ? error : new Error("无法绑定目标端口", { cause: error });
  } finally {
    await new Promise<void>((resolveClose) => {
      if (server.listening) {
        server.close(() => resolveClose());
      } else {
        resolveClose();
      }
    });
  }
}

interface ArtifactSnapshot {
  label: string;
  exists: boolean;
  isFile: boolean;
  size: number;
  mtimeMs: number;
  mode: number;
  ino: number | bigint;
}

const SQLITE_ARTIFACT_LABELS: Record<(typeof SQLITE_SIDECAR_SUFFIXES)[number], string> = {
  "-wal": "SQLite WAL",
  "-shm": "SQLite SHM",
  "-journal": "SQLite journal",
};

function sqliteArtifactSpecs(
  databasePath: string,
): Array<{ label: string; path: string }> {
  return [
    { label: "SQLite 主文件", path: databasePath },
    ...SQLITE_SIDECAR_SUFFIXES.map((suffix) => ({
      label: SQLITE_ARTIFACT_LABELS[suffix],
      path: `${databasePath}${suffix}`,
    })),
  ];
}

function snapshotSqliteArtifacts(databasePath: string): ArtifactSnapshot[] {
  return sqliteArtifactSpecs(databasePath).map(({ label, path }) => {
    const inspected = inspectPersistentPath(path);
    if (!inspected.exists || inspected.stats === null) {
      return {
        label,
        exists: false,
        isFile: false,
        size: 0,
        mtimeMs: 0,
        mode: 0,
        ino: 0,
      };
    }
    if (inspected.stats.isSymbolicLink() || !inspected.stats.isFile()) {
      throw new Error(`${label} 不是普通文件`);
    }
    if ((inspected.stats.mode & 0o777) !== 0o600) {
      throw new Error(`${label} 权限过宽`);
    }
    if (inspected.stats.nlink !== 1) {
      throw new Error(`${label} 不安全`);
    }
    return {
      label,
      exists: true,
      isFile: true,
      size: inspected.stats.size,
      mtimeMs: inspected.stats.mtimeMs,
      mode: inspected.stats.mode,
      ino: inspected.stats.ino,
    };
  });
}

function listSqliteDirectoryArtifacts(databasePath: string): string[] {
  const directory = dirname(databasePath);
  const base = basename(databasePath);
  const inspected = inspectPersistentPath(directory);
  if (!inspected.exists) return [];
  if (inspected.stats === null || inspected.stats.isSymbolicLink() || !inspected.stats.isDirectory()) {
    throw new Error("数据库目录不是目录");
  }
  return readdirSync(inspected.canonical)
    .filter((name) => name === base || name.startsWith(`${base}-`))
    .sort();
}

function artifactsUnchanged(
  before: ArtifactSnapshot[],
  after: ArtifactSnapshot[],
): boolean {
  if (before.length !== after.length) return false;
  return before.every((entry, index) => {
    const next = after[index];
    return (
      next !== undefined &&
      entry.label === next.label &&
      entry.exists === next.exists &&
      entry.isFile === next.isFile &&
      entry.size === next.size &&
      entry.mtimeMs === next.mtimeMs &&
      entry.mode === next.mode &&
      entry.ino === next.ino
    );
  });
}

function integrityCheckCopiedDatabase(
  databasePath: string,
  copyOptions: Omit<PrivateCopyOptions, "tracker"> = {},
  ownedCleanup: PrivateCleanupHooks = {},
): void {
  const tracker = new PrivateCreationTracker(ownedCleanup);
  let operationError: unknown;
  try {
    const tempDirectory = mkdtempSync(join(tmpdir(), "octoooo-preflight-sqlite-"));
    tracker.recordDirectory(tempDirectory, lstatSync(tempDirectory));
    chmodSync(tempDirectory, 0o700);
    const copied = join(tempDirectory, basename(databasePath));
    const mainInspected = inspectPersistentPath(databasePath);
    if (
      !mainInspected.exists ||
      mainInspected.stats === null ||
      mainInspected.stats.isSymbolicLink() ||
      !mainInspected.stats.isFile() ||
      (mainInspected.stats.mode & 0o777) !== 0o600 ||
      mainInspected.stats.nlink !== 1
    ) {
      throw new Error("SQLite 主文件不安全");
    }
    copyRegularFileNoFollow(databasePath, copied, copyOptions);
    finalizeNewPrivateFile(copied);
    for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
      const source = `${databasePath}${suffix}`;
      const sourceInspected = inspectPersistentPath(source);
      if (!sourceInspected.exists || sourceInspected.stats === null) continue;
      if (sourceInspected.stats.isSymbolicLink() || !sourceInspected.stats.isFile()) {
        throw new Error("SQLite 辅助文件不是普通文件");
      }
      if ((sourceInspected.stats.mode & 0o777) !== 0o600 || sourceInspected.stats.nlink !== 1) {
        throw new Error("SQLite 辅助文件不安全");
      }
      const destination = `${copied}${suffix}`;
      copyRegularFileNoFollow(source, destination, copyOptions);
      finalizeNewPrivateFile(destination);
    }
    const database = new Database(copied, { readonly: true, fileMustExist: true });
    try {
      const result = database.pragma("integrity_check", { simple: true });
      if (result !== "ok") throw new Error("SQLite integrity_check 失败");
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
}

function assertSqlite(
  path: string,
  copyOptions: Omit<PrivateCopyOptions, "tracker"> = {},
  ownedCleanup: PrivateCleanupHooks = {},
): void {
  const before = snapshotSqliteArtifacts(path);
  const namesBefore = listSqliteDirectoryArtifacts(path);
  let checkError: unknown;
  try {
    integrityCheckCopiedDatabase(path, copyOptions, ownedCleanup);
  } catch (error) {
    checkError = error;
  }
  const after = snapshotSqliteArtifacts(path);
  const namesAfter = listSqliteDirectoryArtifacts(path);
  if (
    !artifactsUnchanged(before, after) ||
    namesBefore.join("\0") !== namesAfter.join("\0")
  ) {
    throw new Error("SQLite 检查对生产路径产生了写入");
  }
  if (checkError !== undefined) {
    throw checkError instanceof Error ? checkError : new Error("SQLite 检查失败");
  }
}

function assertRawEndpoint(env: NodeJS.ProcessEnv): void {
  if (env.OCTO_PORT !== undefined) {
    parsePersistentPort(env.OCTO_PORT);
  }
  gatewayOrigin(env);
}

export async function runPreflight(
  options: PreflightOptions = {},
): Promise<PreflightResult> {
  const cwd = options.cwd ?? process.cwd();
  const repositoryRoot = options.repositoryRoot ?? cwd;
  const env = options.env ?? process.env;
  const checks: PreflightCheck[] = [];
  const envFile = resolve(cwd, options.envFile ?? ".env");

  try {
    const envInspected = inspectPersistentPath(envFile);
    if (!envInspected.exists) {
      checks.push(skipped("env_file", "未找到环境文件"));
    } else {
      checks.push(
        runCheck("env_file", () => {
          assertPrivateFile(envFile, "环境文件", constants.R_OK, {
            exactMode: 0o600,
            nlink: 1,
          });
        }),
      );
    }
  } catch (error) {
    checks.push(failed("env_file", redactErrorMessage(error, "环境文件不可用")));
  }

  let config: GatewayConfig | undefined;
  const configCheck = runCheck("config", () => {
    if (env.OCTO_PORT !== undefined) {
      parsePersistentPort(env.OCTO_PORT);
    }
    config = loadConfig(env, cwd, { envFile });
  });
  checks.push(configCheck);

  if (config === undefined) {
    checks.push(
      skipped("url", "配置无效，跳过"),
      skipped("port", "配置无效，跳过"),
      skipped("devices", "配置无效，跳过"),
      skipped("permissions", "配置无效，跳过"),
      skipped("sqlite", "配置无效，跳过"),
      skipped("backup_prereq", "配置无效，跳过"),
    );
  } else {
    const loaded = config;
    checks.push(
      runCheck("url", () => {
        assertRawEndpoint(env);
      }),
    );
    try {
      await assertPortBindable(loaded.host, loaded.port);
      checks.push(ok("port"));
    } catch (error) {
      checks.push(failed("port", redactErrorMessage(error, "无法绑定目标端口")));
    }

    checks.push(
      runCheck("devices", () => {
        assertFile(loaded.providerInventoryPath, "devices 清单");
        assertOwnerAccess(loaded.providerInventoryPath, "devices 清单", constants.R_OK);
      }),
    );
    checks.push(
      runCheck("permissions", () => {
        const dbDir = dirname(loaded.databasePath);
        const logDir = dirname(loaded.eventLogPath);
        assertPrivateOrCreatable(
          loaded.databasePath,
          "OCTO_DB_PATH",
          "file",
          constants.R_OK | constants.W_OK,
        );
        for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
          assertPrivateOrCreatable(
            `${loaded.databasePath}${suffix}`,
            `SQLite ${suffix.slice(1)}`,
            "file",
            constants.R_OK | constants.W_OK,
          );
        }
        assertPrivateOrCreatable(
          dbDir,
          "数据库目录",
          "directory",
          constants.R_OK | constants.W_OK | constants.X_OK,
        );
        assertPrivateOrCreatable(
          loaded.eventLogPath,
          "OCTO_EVENT_LOG",
          "file",
          constants.R_OK | constants.W_OK,
        );
        assertPrivateOrCreatable(
          logDir,
          "事件日志目录",
          "directory",
          constants.R_OK | constants.W_OK | constants.X_OK,
        );
      }),
    );

    const databaseInspected = inspectPersistentPath(loaded.databasePath);
    if (databaseInspected.exists) {
      checks.push(
        runCheck("sqlite", () => {
          assertSqlite(loaded.databasePath, options.sqliteCopy, options.ownedCleanup);
        }),
      );
    } else {
      checks.push(skipped("sqlite", "数据库尚不存在"));
    }

    const backupDir = resolve(cwd, env.OCTO_BACKUP_DIR ?? "backups");
    checks.push(
      runCheck("backup_prereq", () => {
        const backupScript = join(repositoryRoot, "scripts/backup.mjs");
        assertFile(backupScript, "备份脚本");
        assertOwnerAccess(backupScript, "备份脚本", constants.R_OK);
        const backupInspected = inspectPersistentPath(backupDir);
        if (backupInspected.exists) {
          assertPrivateDirectory(backupDir, "备份目录");
        } else {
          const parent = dirname(backupDir);
          assertDirectory(parent, "备份目录的父目录");
          assertOwnerAccess(
            parent,
            "备份目录的父目录",
            constants.R_OK | constants.W_OK | constants.X_OK,
          );
        }
      }),
    );
  }

  checks.push(
    runCheck("dev_entry", () => {
      assertFile(join(repositoryRoot, "src/index.ts"), "dev 入口");
      assertOwnerAccess(join(repositoryRoot, "src/index.ts"), "dev 入口", constants.R_OK);
    }),
  );

  const buildEntry = join(repositoryRoot, "dist/index.js");
  if (options.requireBuild === true) {
    checks.push(
      runCheck("build_entry", () => {
        assertFile(buildEntry, "build 入口");
        assertFile(join(repositoryRoot, "dist/preflight.js"), "preflight 构建物");
      }),
    );
  } else if (lstatOptional(buildEntry) !== null) {
    checks.push(ok("build_entry"));
  } else {
    checks.push(skipped("build_entry", "尚未构建"));
  }

  return {
    ok: checks.every((check) => check.status !== "failed"),
    checks,
  };
}

async function main(): Promise<void> {
  const parsed = parsePreflightArgs(process.argv.slice(2));
  const envFile = resolve(
    process.cwd(),
    parsed.envFile ?? process.env.DOTENV_CONFIG_PATH ?? ".env",
  );
  let isolated: NodeJS.ProcessEnv;
  try {
    isolated = buildIsolatedEnv(envFile, process.env);
  } catch (error) {
    const check = failed("env_file", redactErrorMessage(error, "环境文件不可用"));
    process.stdout.write(
      `${JSON.stringify({ status: "failed", checks: [check] })}\n`,
    );
    process.exitCode = 1;
    return;
  }
  const result = await runPreflight({
    cwd: process.cwd(),
    env: isolated,
    repositoryRoot: process.cwd(),
    requireBuild: parsed.requireBuild,
    envFile,
  });
  process.stdout.write(
    `${JSON.stringify({
      status: result.ok ? "ok" : "failed",
      checks: result.checks,
    })}\n`,
  );
  process.exitCode = result.ok ? 0 : 1;
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await main();
  } catch (error) {
    const check = failed("preflight", redactErrorMessage(error, "preflight 失败"));
    process.stdout.write(
      `${JSON.stringify({ status: "failed", checks: [check] })}\n`,
    );
    process.exitCode = 1;
  }
}
