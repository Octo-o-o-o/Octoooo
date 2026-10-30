import { StringDecoder } from "node:string_decoder";
import { accessSync } from "./windows-private-fs.js";
import { createHash } from "node:crypto";
import {
  constants,
  fsyncSync,
  ftruncateSync,
  readFileSync,
  readSync,
  realpathSync,
  writeSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { closeSync, fchmodSync, fstatSync, lstatSync, mkdirSync, openSync, openNewSqliteSidecar, inspectWindowsPath, type PrivateStats as Stats } from "./windows-private-fs.js";

export const SQLITE_SIDECAR_SUFFIXES = ["-wal", "-shm", "-journal"] as const;
type SqliteSidecarSuffix = (typeof SQLITE_SIDECAR_SUFFIXES)[number];

const PRIVATE_DIR_MODE = 0o700;
const PRIVATE_FILE_MODE = 0o600;
const OWNER_DIR_ACCESS = constants.R_OK | constants.W_OK | constants.X_OK;
const OWNER_FILE_ACCESS = constants.R_OK | constants.W_OK;
const NOFOLLOW_DIRECTORY_FLAGS =
  constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;
const CREATE_EXCL_NOFOLLOW_FLAGS =
  constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW;
const APPEND_NOFOLLOW_FLAGS =
  constants.O_APPEND | constants.O_WRONLY | constants.O_NOFOLLOW;
const READ_NOFOLLOW_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW;

export interface PersistentPathSet {
  databasePath?: string;
  eventLogPath?: string;
  providerInventoryPath?: string;
  envFile?: string;
  backupRoot?: string;
  backupDirectory?: string;
  backupDatabasePath?: string;
  backupEventLogPath?: string;
  backupManifestPath?: string;
}

export interface InspectedPath {
  lexical: string;
  canonical: string;
  existingParent: string;
  stats: Stats | null;
  exists: boolean;
  realpath?: string;
}

interface PrivateCreationIdentity {
  path: string;
  kind: "file" | "directory";
  dev: number;
  ino: number | bigint;
}

export interface PrivateCleanupHooks {
  afterIdentityCheck?(originalPath: string): void;
}

export type PrivateCleanupResult = "retained" | "absent" | "changed" | "indeterminate";

function compareOwnedIdentities(
  left: PrivateCreationIdentity,
  right: PrivateCreationIdentity,
): number {
  if (left.kind !== right.kind) return left.kind === "file" ? -1 : 1;
  return right.path.length - left.path.length || right.path.localeCompare(left.path);
}

function privateIdentityMatches(stats: Stats, identity: PrivateCreationIdentity): boolean {
  const typeMatches = identity.kind === "file" ? stats.isFile() : stats.isDirectory();
  return (
    !stats.isSymbolicLink() &&
    typeMatches &&
    stats.dev === identity.dev &&
    stats.ino === identity.ino
  );
}

function captureOwnedPathFailClosed(
  identity: PrivateCreationIdentity,
  hooks: PrivateCleanupHooks,
  message: string,
): PrivateCleanupResult {
  let current: Stats | null;
  try {
    current = lstatOptional(identity.path);
  } catch (error) {
    if (isErrno(error, "ENOENT")) return "absent";
    throw new Error(message, { cause: error });
  }
  if (current === null) return "absent";
  if (!privateIdentityMatches(current, identity)) return "changed";

  try {
    hooks.afterIdentityCheck?.(identity.path);
  } catch (error) {
    throw new Error(message, { cause: error });
  }

  return "retained";
}

export class PrivateCreationTracker {
  private readonly identities = new Map<string, PrivateCreationIdentity>();

  constructor(private readonly cleanupHooks: PrivateCleanupHooks = {}) {}

  recordFile(path: string, stats: Stats): void {
    this.record(path, "file", stats);
  }

  recordDirectory(path: string, stats: Stats): void {
    this.record(path, "directory", stats);
  }

  private record(path: string, kind: PrivateCreationIdentity["kind"], stats: Stats): void {
    const abs = resolve(path);
    const previous = this.identities.get(abs);
    if (previous !== undefined) {
      if (previous.kind === kind && previous.dev === stats.dev && previous.ino === stats.ino) {
        return;
      }
      throw new Error("持久化回滚身份冲突");
    }
    this.identities.set(abs, { path: abs, kind, dev: stats.dev, ino: stats.ino });
  }

  rollback(): void {
    const identities = [...this.identities.values()].sort(compareOwnedIdentities);
    const failures: Error[] = [];
    for (const identity of identities) {
      try {
        const result = captureOwnedPathFailClosed(
          identity,
          this.cleanupHooks,
          "持久化回滚失败",
        );
        failures.push(new Error(`持久化回滚失败（${result}）`));
      } catch (error) {
        failures.push(
          error instanceof Error
            ? error
            : new Error("持久化回滚失败", { cause: error }),
        );
      }
    }
    this.identities.clear();
    if (failures.length > 0) {
      throw new AggregateError(failures, "持久化回滚失败", { cause: failures[0] });
    }
  }

  // 原路径保留，不做 pathname rename/unlink/rmdir/rm。
  cleanupOwnedFailClosed(): PrivateCleanupResult[] {
    const identities = [...this.identities.values()].sort(compareOwnedIdentities);
    const results: PrivateCleanupResult[] = [];
    const failures: Error[] = [];
    for (const identity of identities) {
      try {
        results.push(
          captureOwnedPathFailClosed(identity, this.cleanupHooks, "持久化清理失败"),
        );
      } catch (error) {
        failures.push(
          error instanceof Error
            ? error
            : new Error("持久化清理失败", { cause: error }),
        );
      }
    }
    this.identities.clear();
    if (failures.length > 0) {
      throw new AggregateError(failures, "持久化清理失败", { cause: failures[0] });
    }
    return results;
  }
}

function collectOwnedCleanupReports(
  tracker: PrivateCreationTracker,
  reportRetained = false,
): unknown[] {
  const reports: unknown[] = [];
  try {
    const outcomes = tracker.cleanupOwnedFailClosed();
    for (const outcome of outcomes) {
      if (reportRetained || outcome !== "retained") {
        reports.push(new Error(`持久化清理失败（${outcome}）`));
      }
    }
  } catch (cleanupError) {
    reports.push(cleanupError);
  }
  return reports;
}

export function assertOwnedCleanupRetained(tracker: PrivateCreationTracker): void {
  const reports = collectOwnedCleanupReports(tracker);
  if (reports.length === 0) return;
  if (reports.length === 1) {
    const only = reports[0];
    throw only instanceof Error ? only : new Error("持久化清理失败", { cause: only });
  }
  throw new AggregateError(reports, "持久化清理失败", { cause: reports[0] });
}

export function rethrowAfterOwnedCleanup(
  tracker: PrivateCreationTracker,
  originalError: unknown,
  message: string,
): never {
  const reports = collectOwnedCleanupReports(tracker, true);
  if (reports.length > 0) {
    throw new AggregateError([originalError, ...reports], message, {
      cause: originalError,
    });
  }
  throw originalError;
}

function isErrno(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}

function wrapFs<T>(fallback: string, fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof Error && !("code" in error)) {
      throw error;
    }
    throw new Error(fallback, { cause: error });
  }
}

function fileMode(stats: Stats): number {
  return stats.mode & 0o777;
}

export function lstatOptional(path: string): Stats | null {
  try {
    return lstatSync(path);
  } catch (error) {
    if (isErrno(error, "ENOENT")) return null;
    throw new Error("持久化路径不安全", { cause: error });
  }
}

function systemAliasTarget(absPath: string): string | null {
  const normalized = absPath === "/" ? "/" : absPath.replace(/\/+$/u, "");
  const expected =
    normalized === "/tmp" ? "/private/tmp" : normalized === "/var" ? "/private/var" : null;
  if (expected === null) return null;
  const stats = lstatOptional(normalized);
  if (stats === null || !stats.isSymbolicLink()) return null;
  try {
    if (realpathSync(normalized) === expected) return expected;
  } catch {
    return null;
  }
  return null;
}

function pathNames(absPath: string): string[] {
  if (absPath === "/") return [];
  return absPath.replace(/^\/+/u, "").split("/");
}

export function inspectPersistentPath(path: string): InspectedPath {
  if (process.platform === "win32") return inspectWindowsPath(path);
  const lexical = resolve(path);
  if (!lexical.startsWith("/")) {
    throw new Error("持久化路径不安全");
  }
  const names = pathNames(lexical);
  const rootStats = lstatOptional("/");
  if (rootStats === null || rootStats.isSymbolicLink() || !rootStats.isDirectory()) {
    throw new Error("持久化路径不安全");
  }
  if (names.length === 0) {
    return {
      lexical,
      canonical: "/",
      existingParent: "/",
      stats: rootStats,
      exists: true,
      realpath: "/",
    };
  }

  let canonical = "/";
  let existingParent = "/";
  for (let index = 0; index < names.length; index += 1) {
    const name = names[index];
    if (name === undefined || name.length === 0 || name === "." || name === "..") {
      throw new Error("持久化路径不安全");
    }
    const candidate = join(canonical, name);
    const stats = lstatOptional(candidate);
    const isLast = index === names.length - 1;
    if (stats === null) {
      const rest = names.slice(index).join("/");
      const missingCanonical = join(canonical, rest);
      return {
        lexical,
        canonical: missingCanonical,
        existingParent,
        stats: null,
        exists: false,
        realpath: missingCanonical,
      };
    }
    if (stats.isSymbolicLink()) {
      const alias = systemAliasTarget(candidate);
      if (alias !== null) {
        canonical = alias;
        existingParent = alias;
        if (!isLast) continue;
        const realStats = lstatOptional(alias);
        if (realStats === null || realStats.isSymbolicLink() || !realStats.isDirectory()) {
          throw new Error("持久化路径不安全");
        }
        return {
          lexical,
          canonical: alias,
          existingParent: dirname(alias),
          stats: realStats,
          exists: true,
          realpath: alias,
        };
      }
      if (!isLast) {
        throw new Error("持久化路径不安全");
      }
      let realpath: string | undefined;
      try {
        realpath = realpathSync(candidate);
      } catch {
        realpath = undefined;
      }
      return {
        lexical,
        canonical: candidate,
        existingParent,
        stats,
        exists: true,
        ...(realpath === undefined ? {} : { realpath }),
      };
    }
    if (!isLast && !stats.isDirectory()) {
      throw new Error("持久化路径不是目录");
    }
    canonical = candidate;
    if (stats.isDirectory()) {
      existingParent = candidate;
    }
    if (isLast) {
      let realpath: string;
      try {
        realpath = realpathSync(candidate);
      } catch {
        realpath = candidate;
      }
      return {
        lexical,
        canonical: candidate,
        existingParent: stats.isDirectory() ? candidate : existingParent,
        stats,
        exists: true,
        realpath,
      };
    }
  }
  throw new Error("持久化路径不安全");
}

function walkableDirectory(path: string): string {
  const inspected = inspectPersistentPath(path);
  if (!inspected.exists || inspected.stats === null) {
    throw new Error("持久化目录不存在");
  }
  if (inspected.stats.isSymbolicLink() || !inspected.stats.isDirectory()) {
    throw new Error("持久化路径不是目录");
  }
  return inspected.canonical;
}

function assertOwnerAccess(path: string, access: number, message: string): void {
  wrapFs(message, () => {
    accessSync(path, access);
  });
}

function chmodNewDirectory(path: string): void {
  wrapFs("持久化目录不安全", () => {
    const fd = openSync(path, NOFOLLOW_DIRECTORY_FLAGS);
    try {
      fchmodSync(fd, PRIVATE_DIR_MODE);
    } finally {
      closeSync(fd);
    }
  });
}

function chmodNewPrivateFile(path: string): void {
  wrapFs("持久化文件不安全", () => {
    const fd = openSync(path, constants.O_WRONLY | constants.O_NOFOLLOW);
    try {
      fchmodSync(fd, PRIVATE_FILE_MODE);
    } finally {
      closeSync(fd);
    }
  });
}

function statsTypeBits(stats: Stats): number {
  return stats.mode & constants.S_IFMT;
}

function chmodNewSqliteSidecar(path: string, inspected: Stats): Stats {
  if (inspected.isSymbolicLink() || !inspected.isFile() || inspected.nlink !== 1) {
    throw new Error("持久化文件不安全");
  }
  return wrapFs("持久化文件不安全", () => {
    const fd = openNewSqliteSidecar(path);
    try {
      const opened = fstatSync(fd);
      if (
        opened.dev !== inspected.dev ||
        opened.ino !== inspected.ino ||
        opened.nlink !== inspected.nlink ||
        statsTypeBits(opened) !== statsTypeBits(inspected)
      ) {
        throw new Error("持久化文件不安全");
      }
      if (fileMode(opened) !== PRIVATE_FILE_MODE) {
        fchmodSync(fd, PRIVATE_FILE_MODE);
      }
      const after = fstatSync(fd);
      if (
        after.dev !== inspected.dev ||
        after.ino !== inspected.ino ||
        after.nlink !== 1 ||
        after.isSymbolicLink() ||
        !after.isFile() ||
        fileMode(after) !== PRIVATE_FILE_MODE
      ) {
        throw new Error("持久化文件不安全");
      }
      return after;
    } finally {
      closeSync(fd);
    }
  });
}

function mkdirPrivate(path: string, tracker?: PrivateCreationTracker): void {
  try {
    mkdirSync(path, { recursive: false, mode: PRIVATE_DIR_MODE });
  } catch (error) {
    if (isErrno(error, "EEXIST")) {
      assertExistingDedicatedDirectory(path);
      return;
    }
    throw new Error("持久化目录不安全", { cause: error });
  }
  const stats = lstatOptional(path);
  if (stats === null || stats.isSymbolicLink() || !stats.isDirectory()) {
    throw new Error("持久化目录不安全");
  }
  if (fileMode(stats) !== PRIVATE_DIR_MODE) {
    chmodNewDirectory(path);
  }
  tracker?.recordDirectory(path, stats);
}

function assertExistingAncestorUsable(path: string): void {
  const directory = walkableDirectory(path);
  assertOwnerAccess(directory, OWNER_DIR_ACCESS, "owner 权限不足");
}

function ensureAncestorForCreate(path: string, tracker?: PrivateCreationTracker): void {
  const abs = resolve(path);
  const inspected = inspectPersistentPath(abs);
  if (inspected.exists) {
    assertExistingAncestorUsable(abs);
    return;
  }
  const parent = dirname(abs);
  if (parent === abs) {
    throw new Error("持久化目录不安全");
  }
  ensureAncestorForCreate(parent, tracker);
  mkdirPrivate(abs, tracker);
}

export function assertExistingDedicatedDirectory(path: string): void {
  const inspected = inspectPersistentPath(path);
  if (!inspected.exists || inspected.stats === null) {
    throw new Error("持久化目录不存在");
  }
  if (inspected.stats.isSymbolicLink() || !inspected.stats.isDirectory()) {
    throw new Error("持久化目录不安全");
  }
  if (fileMode(inspected.stats) !== PRIVATE_DIR_MODE) {
    throw new Error("持久化目录权限过宽");
  }
  assertOwnerAccess(inspected.canonical, OWNER_DIR_ACCESS, "owner 权限不足");
}

export function assertDedicatedDirectoryOrCreatable(path: string): void {
  const abs = resolve(path);
  const inspected = inspectPersistentPath(abs);
  if (inspected.exists) {
    assertExistingDedicatedDirectory(abs);
    return;
  }
  const parent = dirname(abs);
  if (parent === abs) {
    throw new Error("持久化目录不安全");
  }
  assertExistingAncestorUsable(inspected.existingParent);
}

export function ensurePrivateDirectory(
  path: string,
  tracker?: PrivateCreationTracker,
): void {
  const abs = resolve(path);
  const inspected = inspectPersistentPath(abs);
  if (inspected.exists) {
    assertExistingDedicatedDirectory(abs);
    return;
  }
  const parent = dirname(abs);
  if (parent === abs) {
    throw new Error("持久化目录不安全");
  }
  ensureAncestorForCreate(parent, tracker);
  mkdirPrivate(abs, tracker);
}

export function assertWritablePersistentFileOrAbsent(path: string): void {
  if (!inspectPersistentPath(path).exists) return;
  assertSafeWritableFile(path);
}

export function assertSafeReadableFile(path: string): Stats {
  const inspected = inspectPersistentPath(path);
  if (!inspected.exists || inspected.stats === null) {
    throw new Error("持久化文件不存在");
  }
  if (inspected.stats.isSymbolicLink() || !inspected.stats.isFile()) {
    throw new Error("持久化文件不是普通文件");
  }
  return inspected.stats;
}

export function assertSafeWritableFile(path: string): Stats {
  const stats = assertSafeReadableFile(path);
  if (fileMode(stats) !== PRIVATE_FILE_MODE) {
    throw new Error("持久化文件权限过宽");
  }
  if (stats.nlink !== 1) {
    throw new Error("持久化文件不安全");
  }
  assertOwnerAccess(resolve(path), OWNER_FILE_ACCESS, "owner 权限不足");
  return stats;
}

function createPrivateFileExclusive(path: string, tracker?: PrivateCreationTracker): void {
  const abs = resolve(path);
  const fd = wrapFs("持久化文件不安全", () =>
    openSync(abs, CREATE_EXCL_NOFOLLOW_FLAGS, PRIVATE_FILE_MODE),
  );
  try {
    const stats = wrapFs("持久化文件不安全", () => fstatSync(fd));
    if (!stats.isFile() || stats.nlink !== 1) {
      throw new Error("持久化文件不安全");
    }
    if (fileMode(stats) !== PRIVATE_FILE_MODE) {
      wrapFs("持久化文件不安全", () => fchmodSync(fd, PRIVATE_FILE_MODE));
    }
    tracker?.recordFile(abs, stats);
  } finally {
    closeSync(fd);
  }
}

export function createPrivateFileIfAbsent(
  path: string,
  tracker?: PrivateCreationTracker,
): void {
  const abs = resolve(path);
  const inspected = inspectPersistentPath(abs);
  if (!inspected.exists) {
    createPrivateFileExclusive(abs, tracker);
    return;
  }
  assertSafeWritableFile(abs);
}

export interface PrivateSqliteSidecarIdentity {
  readonly path: string;
  readonly dev: number;
  readonly ino: number | bigint;
}

export function existingSqliteSidecarIdentities(
  databasePath: string,
): Map<string, PrivateSqliteSidecarIdentity> {
  const existing = new Map<string, PrivateSqliteSidecarIdentity>();
  for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
    const sidecar = `${resolve(databasePath)}${suffix}`;
    if (!inspectPersistentPath(sidecar).exists) continue;
    const stats = assertSafeWritableFile(sidecar);
    existing.set(sidecar, { path: sidecar, dev: stats.dev, ino: stats.ino });
  }
  return existing;
}

export function existingSqliteSidecars(databasePath: string): Set<string> {
  return new Set(existingSqliteSidecarIdentities(databasePath).keys());
}

export function ensurePrivateSqlite(
  databasePath: string,
  tracker?: PrivateCreationTracker,
): void {
  if (databasePath === ":memory:") return;
  const abs = resolve(databasePath);
  ensurePrivateDirectory(dirname(abs), tracker);
  createPrivateFileIfAbsent(abs, tracker);
  for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
    const sidecar = `${abs}${suffix}`;
    if (lstatOptional(sidecar) === null) continue;
    assertSafeWritableFile(sidecar);
  }
}

export function finalizePrivateSqlite(
  databasePath: string,
  previouslyExisting: ReadonlyMap<string, PrivateSqliteSidecarIdentity>,
  tracker?: PrivateCreationTracker,
  requiredSuffixes: readonly SqliteSidecarSuffix[] = [],
): PrivateSqliteSidecarIdentity[] {
  const abs = resolve(databasePath);
  assertSafeWritableFile(abs);
  const verified: PrivateSqliteSidecarIdentity[] = [];
  for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
    const sidecar = `${abs}${suffix}`;
    const inspected = inspectPersistentPath(sidecar);
    if (!inspected.exists || inspected.stats === null) {
      if (requiredSuffixes.includes(suffix)) {
        throw new Error("SQLite 辅助文件缺失");
      }
      continue;
    }
    const previous = previouslyExisting.get(sidecar);
    if (previous !== undefined) {
      const current = assertSafeWritableFile(sidecar);
      if (current.dev !== previous.dev || current.ino !== previous.ino) {
        throw new Error("持久化文件不安全");
      }
      verified.push({ path: sidecar, dev: current.dev, ino: current.ino });
      continue;
    }
    const authoritative = chmodNewSqliteSidecar(sidecar, inspected.stats);
    tracker?.recordFile(sidecar, authoritative);
    verified.push({ path: sidecar, dev: authoritative.dev, ino: authoritative.ino });
  }
  return verified;
}

export function verifyPrivateSqliteSidecars(
  databasePath: string,
  snapshots: readonly PrivateSqliteSidecarIdentity[],
): void {
  assertSafeWritableFile(resolve(databasePath));
  for (const snapshot of snapshots) {
    let stats: Stats;
    try {
      stats = lstatSync(snapshot.path);
    } catch (error) {
      throw new Error("持久化文件不安全", { cause: error });
    }
    if (
      stats.isSymbolicLink() ||
      !stats.isFile() ||
      stats.nlink !== 1 ||
      fileMode(stats) !== PRIVATE_FILE_MODE ||
      stats.dev !== snapshot.dev ||
      stats.ino !== snapshot.ino
    ) {
      throw new Error("持久化文件不安全");
    }
  }
}

interface PathIdentity {
  role: string;
  lexical: string;
  realpath?: string;
  dev?: number;
  ino?: number | bigint;
}

function identityFor(role: string, path: string): PathIdentity {
  const inspected = inspectPersistentPath(path);
  if (!inspected.exists || inspected.stats === null) {
    return { role, lexical: inspected.lexical, realpath: inspected.canonical };
  }
  const identity: PathIdentity = {
    role,
    lexical: inspected.lexical,
    realpath: inspected.realpath ?? inspected.canonical,
  };
  if (!inspected.stats.isSymbolicLink()) {
    identity.dev = inspected.stats.dev;
    identity.ino = inspected.stats.ino;
  }
  return identity;
}

function collectNamedPaths(paths: PersistentPathSet): Array<{ role: string; path: string }> {
  const entries: Array<{ role: string; path: string }> = [];
  if (paths.databasePath !== undefined) {
    entries.push({ role: "database", path: paths.databasePath });
    for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
      const role = suffix.slice(1);
      entries.push({ role, path: `${paths.databasePath}${suffix}` });
    }
  }
  if (paths.eventLogPath !== undefined) {
    entries.push({ role: "eventLog", path: paths.eventLogPath });
  }
  if (paths.providerInventoryPath !== undefined) {
    entries.push({ role: "provider", path: paths.providerInventoryPath });
  }
  if (paths.envFile !== undefined) {
    entries.push({ role: "envFile", path: paths.envFile });
  }
  if (paths.backupRoot !== undefined) {
    entries.push({ role: "backupRoot", path: paths.backupRoot });
  }
  if (paths.backupDirectory !== undefined) {
    entries.push({ role: "backupDirectory", path: paths.backupDirectory });
  }
  if (paths.backupDatabasePath !== undefined) {
    entries.push({ role: "backupDatabase", path: paths.backupDatabasePath });
    for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
      entries.push({ role: `backup-${suffix.slice(1)}`, path: `${paths.backupDatabasePath}${suffix}` });
    }
  }
  if (paths.backupEventLogPath !== undefined) {
    entries.push({ role: "backupEventLog", path: paths.backupEventLogPath });
  }
  if (paths.backupManifestPath !== undefined) {
    entries.push({ role: "backupManifest", path: paths.backupManifestPath });
  }
  return entries;
}

export function assertPersistentRuntimePaths(paths: {
  databasePath: string;
  eventLogPath: string;
  providerInventoryPath: string;
  envFile?: string;
}): void {
  const databasePath = resolve(paths.databasePath);
  const eventLogPath = resolve(paths.eventLogPath);
  const providerInventoryPath = resolve(paths.providerInventoryPath);
  const collisions: PersistentPathSet = {
    databasePath,
    eventLogPath,
    providerInventoryPath,
  };
  if (paths.envFile !== undefined) {
    collisions.envFile = resolve(paths.envFile);
  }
  assertPersistentPathCollisions(collisions);
  assertDedicatedDirectoryOrCreatable(dirname(databasePath));
  assertWritablePersistentFileOrAbsent(databasePath);
  for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
    assertWritablePersistentFileOrAbsent(`${databasePath}${suffix}`);
  }
  assertDedicatedDirectoryOrCreatable(dirname(eventLogPath));
  assertWritablePersistentFileOrAbsent(eventLogPath);
  assertSafeReadableFile(providerInventoryPath);
}

export function assertPersistentPathCollisions(paths: PersistentPathSet): void {
  const identities = collectNamedPaths(paths).map((entry) => identityFor(entry.role, entry.path));
  const lexical = new Map<string, string>();
  const realpaths = new Map<string, string>();
  const inodes = new Map<string, string>();
  for (const identity of identities) {
    const previousLexical = lexical.get(identity.lexical);
    if (previousLexical !== undefined) {
      throw new Error("持久化路径发生碰撞");
    }
    lexical.set(identity.lexical, identity.role);
    if (identity.realpath !== undefined) {
      const previousReal = realpaths.get(identity.realpath);
      if (previousReal !== undefined) {
        throw new Error("持久化路径发生碰撞");
      }
      realpaths.set(identity.realpath, identity.role);
    }
    if (identity.dev !== undefined && identity.ino !== undefined) {
      const key = `${String(identity.dev)}:${String(identity.ino)}`;
      const previousInode = inodes.get(key);
      if (previousInode !== undefined) {
        throw new Error("持久化路径发生碰撞");
      }
      inodes.set(key, identity.role);
    }
  }
}

export function nearestWalkableAncestor(path: string): string {
  const inspected = inspectPersistentPath(path);
  if (
    inspected.exists &&
    inspected.stats !== null &&
    !inspected.stats.isSymbolicLink() &&
    inspected.stats.isDirectory()
  ) {
    return inspected.canonical;
  }
  const parent = inspectPersistentPath(inspected.existingParent);
  if (
    !parent.exists ||
    parent.stats === null ||
    parent.stats.isSymbolicLink() ||
    !parent.stats.isDirectory()
  ) {
    throw new Error("缺少可访问的祖先目录");
  }
  return parent.canonical;
}

export type PrivateWriteSync = (
  fd: number,
  buffer: NodeJS.ArrayBufferView,
  offset: number,
  length: number,
) => number;

export type PrivateFtruncateSync = (fd: number, size: number) => void;

export interface PrivateAppendOptions {
  writeSync?: PrivateWriteSync;
  ftruncateSync?: PrivateFtruncateSync;
  fsync?: boolean;
}

function writeFully(
  fd: number,
  buffer: Buffer,
  start: number,
  length: number,
  write: PrivateWriteSync = (file, buf, off, len) => writeSync(file, buf, off, len),
  message = "持久化文件不安全",
): void {
  let offset = 0;
  while (offset < length) {
    const remaining = length - offset;
    const written = wrapFs(message, () => write(fd, buffer, start + offset, remaining));
    if (!Number.isInteger(written) || written <= 0 || written > remaining) {
      throw new Error(message);
    }
    offset += written;
  }
}

export function appendPrivateFile(
  path: string,
  data: string,
  options: PrivateAppendOptions = {},
): void {
  const abs = resolve(path);
  assertSafeWritableFile(abs);
  const fd = wrapFs("持久化文件不安全", () => openSync(abs, APPEND_NOFOLLOW_FLAGS));
  try {
    const stats = wrapFs("持久化文件不安全", () => fstatSync(fd));
    if (!stats.isFile() || fileMode(stats) !== PRIVATE_FILE_MODE || stats.nlink !== 1) {
      throw new Error("持久化文件不安全");
    }
    const originalSize = stats.size;
    const buffer = Buffer.from(data, "utf8");
    const write =
      options.writeSync === undefined
        ? (file: number, value: NodeJS.ArrayBufferView, offset: number, length: number) =>
            writeSync(file, value, offset, length)
        : options.writeSync;
    const truncate = options.ftruncateSync ?? ftruncateSync;
    try {
      writeFully(fd, buffer, 0, buffer.length, write);
      if(options.fsync)fsyncSync(fd);
    } catch (error) {
      let truncateError: unknown;
      try {
        wrapFs("持久化文件不安全", () => truncate(fd, originalSize));
      } catch (caught) {
        truncateError = caught;
      }
      if (truncateError !== undefined) {
        throw new AggregateError([error, truncateError], "持久化文件不安全", {
          cause: error,
        });
      }
      throw error;
    }
  } finally {
    closeSync(fd);
  }
}

export function truncatePrivateFile(path: string, size: number): void {
  if (!Number.isInteger(size) || size < 0) {
    throw new Error("持久化文件不安全");
  }
  const abs = resolve(path);
  assertSafeWritableFile(abs);
  const fd = wrapFs("持久化文件不安全", () =>
    openSync(abs, constants.O_WRONLY | constants.O_NOFOLLOW),
  );
  try {
    const stats = wrapFs("持久化文件不安全", () => fstatSync(fd));
    if (!stats.isFile() || fileMode(stats) !== PRIVATE_FILE_MODE || stats.nlink !== 1) {
      throw new Error("持久化文件不安全");
    }
    if (size > stats.size) {
      throw new Error("持久化文件不安全");
    }
    wrapFs("持久化文件不安全", () => ftruncateSync(fd, size));
  } finally {
    closeSync(fd);
  }
}

function fileRevision(stats: Stats): string {
  return [stats.dev, stats.ino, stats.size, stats.mtimeMs, stats.ctimeMs].join(":");
}

export function privateFileRevision(path: string): string {
  return fileRevision(assertSafeWritableFile(resolve(path)));
}

/** Single-writer JSONL recovery. Normal append inspects one byte, bad tails
 * use bounded reverse blocks, and truncation uses the verified open handle. */
export function repairPrivateJsonlTail(path: string): { revision: string; truncated: boolean } {
  const abs = resolve(path), expected = assertSafeWritableFile(abs);
  const fd = wrapFs("持久化文件不安全", () => openSync(abs, READ_NOFOLLOW_FLAGS));
  const block = Buffer.alloc(64 * 1024);
  try {
    const before = fstatSync(fd);
    if (!before.isFile() || before.nlink !== 1 || fileMode(before) !== PRIVATE_FILE_MODE || before.dev !== expected.dev || before.ino !== expected.ino) throw new Error("持久化文件身份已变化");
    let boundary = before.size;
    if (boundary > 0) {
      if (readSync(fd, block, 0, 1, boundary - 1) !== 1) throw new Error("持久化文件读取不完整");
      if (block[0] !== 10) {
        let position = boundary; boundary = 0;
        while (position > 0) {
          const length = Math.min(block.length, position); position -= length;
          if (readSync(fd, block, 0, length, position) !== length) throw new Error("持久化文件读取不完整");
          const newline = block.subarray(0, length).lastIndexOf(10);
          if (newline >= 0) { boundary = position + newline + 1; break; }
        }
      }
    }
    const after = fstatSync(fd), current = assertSafeWritableFile(abs);
    if (fileRevision(before) !== fileRevision(after) || current.dev !== before.dev || current.ino !== before.ino || fileRevision(current) !== fileRevision(after)) throw new Error("持久化文件在检查期间发生变化");
    const truncated = boundary !== before.size;
    if (truncated) {
      const writable = openSync(abs, constants.O_RDWR | constants.O_NOFOLLOW);
      try {
        const opened = fstatSync(writable);
        // NTFS updates ChangeTime when a write-capable CRT handle is opened.
        // Retain object/size/write-time checks across that transition; the
        // read-only scan above still compares the complete revision.
        if (opened.dev !== after.dev || opened.ino !== after.ino || opened.size !== after.size || opened.mtimeMs !== after.mtimeMs ||
          process.platform !== "win32" && opened.ctimeMs !== after.ctimeMs || opened.nlink !== 1 || fileMode(opened) !== PRIVATE_FILE_MODE) throw new Error("持久化文件在修复前发生变化");
        ftruncateSync(writable, boundary); fsyncSync(writable);
      } finally { closeSync(writable); }
    }
    const final = fstatSync(fd), selected = assertSafeWritableFile(abs);
    if (final.size !== boundary || final.dev !== selected.dev || final.ino !== selected.ino || final.nlink !== 1 || fileMode(final) !== PRIVATE_FILE_MODE) throw new Error("持久化文件身份已变化");
    return { revision: fileRevision(final), truncated };
  } finally { block.fill(0); closeSync(fd); }
}

export interface PrivateFileSnapshot {
  content: Buffer;
  dev: number;
  ino: number | bigint;
  mode: number;
  nlink: number;
  size: number;
  mtimeMs: number;
  ctimeMs: number;
}

export function readPrivateFileSnapshotSync(path: string): PrivateFileSnapshot {
  const abs = resolve(path);
  const fd = wrapFs("持久化文件不安全", () => openSync(abs, READ_NOFOLLOW_FLAGS));
  try {
    return wrapFs("持久化文件不安全", () => {
      const before = fstatSync(fd);
      if (!before.isFile() || fileMode(before) !== PRIVATE_FILE_MODE || before.nlink !== 1) {
        throw new Error("持久化文件不安全");
      }
      const content = readFileSync(fd);
      const after = fstatSync(fd);
      if (
        !after.isFile() ||
        fileMode(after) !== PRIVATE_FILE_MODE ||
        after.nlink !== 1 ||
        before.dev !== after.dev ||
        before.ino !== after.ino ||
        before.mode !== after.mode ||
        before.nlink !== after.nlink ||
        before.size !== after.size ||
        before.mtimeMs !== after.mtimeMs ||
        before.ctimeMs !== after.ctimeMs ||
        content.byteLength !== after.size
      ) {
        throw new Error("持久化文件不安全");
      }
      return {
        content,
        dev: after.dev,
        ino: after.ino,
        mode: after.mode,
        nlink: after.nlink,
        size: after.size,
        mtimeMs: after.mtimeMs,
        ctimeMs: after.ctimeMs,
      };
    });
  } finally {
    closeSync(fd);
  }
}

export function readPrivateFileSync(path: string): string {
  return readPrivateFileSnapshotSync(path).content.toString("utf8");
}

export function readRegularFileSync(path: string): string {
  return readRegularFileBuffer(path).toString("utf8");
}

export function readRegularFileBuffer(path: string): Buffer {
  const abs = resolve(path);
  assertSafeReadableFile(abs);
  const fd = wrapFs("持久化文件不是普通文件", () => openSync(abs, READ_NOFOLLOW_FLAGS));
  try {
    return wrapFs("持久化文件不是普通文件", () => readFileSync(fd));
  } finally {
    closeSync(fd);
  }
}

/** Stream complete UTF-8 lines without weakening regular-file/identity checks.
 * Memory follows the chunk and longest line, not the complete journal. */
export function* regularFileLinesSync(path: string): Generator<string> {
  const abs = resolve(path), expected = assertSafeReadableFile(abs);
  const fd = wrapFs("持久化文件不是普通文件", () => openSync(abs, READ_NOFOLLOW_FLAGS));
  const buffer = Buffer.alloc(64 * 1024), decoder = new StringDecoder("utf8");
  try {
    const before = fstatSync(fd);
    if (!before.isFile() || before.nlink !== 1 || before.dev !== expected.dev || before.ino !== expected.ino) throw new Error("文件身份在读取前发生变化");
    let pending = "", total = 0;
    for (;;) {
      const count = readSync(fd, buffer, 0, buffer.length, null);
      if (!count) break;
      total += count; pending += decoder.write(buffer.subarray(0, count));
      let start = 0, end: number;
      while ((end = pending.indexOf("\n", start)) >= 0) { yield pending.slice(start, end); start = end + 1; }
      pending = pending.slice(start);
    }
    pending += decoder.end(); if (pending.length) yield pending;
    const after = fstatSync(fd), current = assertSafeReadableFile(abs);
    if (total !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs ||
        current.dev !== before.dev || current.ino !== before.ino || current.size !== before.size ||
        current.mtimeMs !== before.mtimeMs || current.ctimeMs !== before.ctimeMs) throw new Error("文件在读取期间发生变化");
  } finally { buffer.fill(0); closeSync(fd); }
}

/** Bounded file evidence; the inspected file must remain the opened, unchanged regular file. */
export function hashRegularFileNoFollow(path: string): { bytes: number; sha256: string } {
  const abs = resolve(path), expected = assertSafeReadableFile(abs);
  const fd = wrapFs("持久化文件不是普通文件", () => openSync(abs, READ_NOFOLLOW_FLAGS));
  const buffer = Buffer.alloc(64 * 1024);
  try {
    const before = fstatSync(fd);
    if (!before.isFile() || before.nlink !== 1 || before.dev !== expected.dev || before.ino !== expected.ino) throw new Error("文件身份在读取前发生变化");
    const digest = createHash("sha256"); let total = 0;
    for (;;) {
      const count = readSync(fd, buffer, 0, buffer.length, null);
      if (!count) break;
      digest.update(buffer.subarray(0, count)); total += count;
    }
    const after = fstatSync(fd), current = assertSafeReadableFile(abs);
    if (total !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs ||
      current.dev !== before.dev || current.ino !== before.ino) throw new Error("文件在读取期间发生变化");
    return { bytes: total, sha256: digest.digest("hex") };
  } finally { buffer.fill(0); closeSync(fd); }
}

export function writePrivateFileExclusive(
  path: string,
  data: string | Uint8Array,
  options: {
    writeSync?: PrivateWriteSync;
    fsyncSync?: (fd: number) => void;
    cleanupHooks?: PrivateCleanupHooks;
    tracker?: PrivateCreationTracker;
  } = {},
): void {
  const abs = resolve(path);
  inspectPersistentPath(abs);
  const fd = wrapFs("持久化文件不安全", () =>
    openSync(abs, CREATE_EXCL_NOFOLLOW_FLAGS, PRIVATE_FILE_MODE),
  );
  const buffer = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
  const write =
    options.writeSync === undefined
      ? (file: number, value: NodeJS.ArrayBufferView, offset: number, length: number) =>
          writeSync(file, value, offset, length)
      : options.writeSync;
  let identity: PrivateCreationIdentity | null = null;
  let operationError: unknown;
  try {
    const stats = wrapFs("持久化文件不安全", () => fstatSync(fd));
    identity = { path: abs, kind: "file", dev: stats.dev, ino: stats.ino };
    if (!stats.isFile() || stats.nlink !== 1) {
      throw new Error("持久化文件不安全");
    }
    options.tracker?.recordFile(abs, stats);
    writeFully(fd, buffer, 0, buffer.length, write);
    if (fileMode(stats) !== PRIVATE_FILE_MODE) {
      wrapFs("持久化文件不安全", () => fchmodSync(fd, PRIVATE_FILE_MODE));
    }
    wrapFs("持久化文件不安全", () => (options.fsyncSync ?? fsyncSync)(fd));
  } catch (error) {
    operationError = error;
  }

  let closeError: unknown;
  try {
    closeSync(fd);
  } catch (error) {
    closeError = error;
  }
  if (operationError === undefined && closeError === undefined) return;

  const originalError =
    operationError ?? new Error("持久化文件关闭失败", { cause: closeError });
  const cleanupErrors: unknown[] = [];
  if (operationError !== undefined && closeError !== undefined) {
    cleanupErrors.push(new Error("持久化文件关闭失败", { cause: closeError }));
  }
  if (identity === null) {
    cleanupErrors.push(new Error("持久化文件清理失败"));
  } else {
    try {
      const cleanupResult = captureOwnedPathFailClosed(
        identity,
        options.cleanupHooks ?? {},
        "持久化文件清理失败",
      );
      cleanupErrors.push(new Error(`持久化文件清理失败（${cleanupResult}）`));
    } catch (cleanupError) {
      cleanupErrors.push(
        cleanupError instanceof Error
          ? cleanupError
          : new Error("持久化文件清理失败", { cause: cleanupError }),
      );
    }
  }
  if (cleanupErrors.length > 0) {
    throw new AggregateError(
      [originalError, ...cleanupErrors],
      "持久化文件清理失败",
      { cause: originalError },
    );
  }
  throw originalError;
}

export function finalizeNewPrivateFile(path: string): void {
  const abs = resolve(path);
  const stats = assertSafeReadableFile(abs);
  if (stats.nlink !== 1) {
    throw new Error("持久化文件不安全");
  }
  if (fileMode(stats) !== PRIVATE_FILE_MODE) {
    chmodNewPrivateFile(abs);
  }
  assertSafeWritableFile(abs);
}

export type PrivateCloseSync = (fd: number) => void;

export interface PrivateCopyOptions {
  writeSync?: PrivateWriteSync;
  fstatSync?: (fd: number) => Stats;
  closeSync?: PrivateCloseSync;
  cleanupHooks?: PrivateCleanupHooks;
  tracker?: PrivateCreationTracker;
}

function wrapCopyCloseError(message: string, cause: unknown): Error {
  return new Error(message, { cause });
}

function rethrowCopyErrorWithCloseFailures(
  pending: unknown,
  closeErrors: unknown[],
): never {
  if (closeErrors.length === 0) {
    throw pending;
  }
  if (pending instanceof AggregateError) {
    throw new AggregateError([...pending.errors, ...closeErrors], pending.message, {
      cause: pending.errors[0],
    });
  }
  throw new AggregateError([pending, ...closeErrors], "SQLite 文件清理失败", {
    cause: pending,
  });
}

export function copyRegularFileNoFollow(
  source: string,
  destination: string,
  options: PrivateCopyOptions = {},
): void {
  const absSource = resolve(source);
  const absDest = resolve(destination);
  inspectPersistentPath(absDest);
  assertSafeReadableFile(absSource);
  const write =
    options.writeSync === undefined
      ? (fd: number, buf: NodeJS.ArrayBufferView, off: number, len: number) =>
          writeSync(fd, buf, off, len)
      : options.writeSync;
  const destFstat = options.fstatSync ?? fstatSync;
  const closeFd = options.closeSync ?? closeSync;
  const srcFd = wrapFs("SQLite 文件不是普通文件", () =>
    openSync(absSource, READ_NOFOLLOW_FLAGS),
  );
  let destFd: number | null = null;
  let destinationIdentity: { dev: number; ino: number | bigint } | null = null;
  let pendingError: unknown;
  try {
    destFd = wrapFs("SQLite 文件不是普通文件", () =>
      openSync(absDest, CREATE_EXCL_NOFOLLOW_FLAGS, PRIVATE_FILE_MODE),
    );
    const openedDest = destFd;
    const openedStats = wrapFs("SQLite 文件不是普通文件", () => destFstat(openedDest));
    destinationIdentity = { dev: openedStats.dev, ino: openedStats.ino };
    if (!openedStats.isFile() || openedStats.nlink !== 1) {
      throw new Error("SQLite 文件不是普通文件");
    }
    options.tracker?.recordFile(absDest, openedStats);
    const buffer = Buffer.alloc(64 * 1024);
    for (;;) {
      const bytes = wrapFs("SQLite 文件不是普通文件", () =>
        readSync(srcFd, buffer, 0, buffer.length, null),
      );
      if (bytes === 0) break;
      writeFully(openedDest, buffer, 0, bytes, write, "SQLite 文件不是普通文件");
    }
    wrapFs("SQLite 文件不是普通文件", () => fchmodSync(openedDest, PRIVATE_FILE_MODE));
  } catch (error) {
    const cleanupErrors: unknown[] = [];
    if (destFd !== null) {
      try {
        closeFd(destFd);
      } catch (closeError) {
        cleanupErrors.push(wrapCopyCloseError("SQLite 文件清理失败", closeError));
      }
      destFd = null;
    }
    if (destinationIdentity === null) {
      cleanupErrors.push(
        new Error("SQLite 文件清理失败（无法确认已创建目标身份）"),
      );
    } else {
      try {
        const cleanupResult = captureOwnedPathFailClosed(
          {
            path: absDest,
            kind: "file",
            dev: destinationIdentity.dev,
            ino: destinationIdentity.ino,
          },
          options.cleanupHooks ?? {},
          "SQLite 文件清理失败",
        );
        cleanupErrors.push(new Error(`SQLite 文件清理失败（${cleanupResult}）`));
      } catch (cleanupError) {
        cleanupErrors.push(
          cleanupError instanceof Error
            ? cleanupError
            : new Error("SQLite 文件清理失败", { cause: cleanupError }),
        );
      }
    }
    pendingError =
      cleanupErrors.length > 0
        ? new AggregateError(
            [error, ...cleanupErrors],
            "SQLite 文件清理失败",
            { cause: error },
          )
        : error;
  }

  const closeErrors: unknown[] = [];
  if (destFd !== null) {
    try {
      closeFd(destFd);
    } catch (closeError) {
      closeErrors.push(wrapCopyCloseError("SQLite 文件关闭失败", closeError));
    }
  }
  try {
    closeFd(srcFd);
  } catch (closeError) {
    closeErrors.push(wrapCopyCloseError("SQLite 源文件关闭失败", closeError));
  }

  if (pendingError !== undefined) {
    rethrowCopyErrorWithCloseFailures(pendingError, closeErrors);
  }
  if (closeErrors.length === 1) {
    throw closeErrors[0];
  }
  if (closeErrors.length > 1) {
    throw new AggregateError(closeErrors, "SQLite 文件关闭失败", {
      cause: closeErrors[0],
    });
  }
}
