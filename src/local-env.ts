import { pathToFileURL } from "node:url";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { renameSync } from "node:fs";
import type {
  chmodSync,
  closeSync,
  fsyncSync,
  openSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import {
  basename,
  dirname,
  isAbsolute,
  relative,
  resolve as resolvePath,
} from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseDotenv } from "dotenv";
import { assertPersistentRuntimeEnv, loadConfig, ntfyConfigRequested } from "./config.js";
import {
  assertPersistentPathCollisions,
  inspectPersistentPath,
  lstatOptional,
  readPrivateFileSnapshotSync,
  writePrivateFileExclusive,
  type PrivateFileSnapshot,
} from "./private-fs.js";
import {
  DEFAULT_LISTEN_HOST,
  DEFAULT_LISTEN_PORT,
  gatewayOrigin,
  gatewayWebSocketUrl,
  listenPartsFromUrl,
  listenUrl,
  parsePersistentPort,
  urlMatchesListen,
} from "./endpoint.js";
import { redactErrorMessage, redactPaths } from "./redact.js";

export {
  DEFAULT_LISTEN_HOST,
  DEFAULT_LISTEN_PORT,
  gatewayOrigin,
  gatewayWebSocketUrl,
  listenUrl,
  parsePersistentPort,
  redactErrorMessage,
  redactPaths,
  urlMatchesListen,
};

const SECRET_KEYS = [
  "OCTO_SOURCE_TOKEN",
  "OCTO_OWNER_TOKEN",
  "OCTO_CALLBACK_SECRET",
] as const;

const DEFAULTS: Record<string, string> = {
  OCTO_HOST: DEFAULT_LISTEN_HOST,
  OCTO_PORT: DEFAULT_LISTEN_PORT,
  OCTO_URL: listenUrl(DEFAULT_LISTEN_HOST, DEFAULT_LISTEN_PORT),
  OCTO_DB_PATH: "data/octoooo.sqlite",
  OCTO_EVENT_LOG: "logs/events.jsonl",
  OCTO_DEVICES_PATH: "devices.yaml",
};

export interface LocalEnvFileOps {
  writeFileSync?: typeof writeFileSync;
  chmodSync?: typeof chmodSync;
  openSync?: typeof openSync;
  fsyncSync?: typeof fsyncSync;
  closeSync?: typeof closeSync;
  statSync?: typeof statSync;
  renameSync?: typeof renameSync;
  rmSync?: typeof rmSync;
  beforeCommit?: () => void;
}

export interface LocalEnvOptions {
  envFile: string;
  replace?: boolean;
  host?: string;
  port?: number;
  url?: string;
  databasePath?: string;
  eventLogPath?: string;
  devicesPath?: string;
  callbackBaseUrl?: string;
  fileOps?: LocalEnvFileOps;
  repositoryRoot?: string;
  isIgnored?: (relativePath: string) => boolean;
  isTracked?: (relativePath: string) => boolean;
}

export interface LocalEnvResult {
  status: "created" | "updated";
  mode: number;
  wrote: string[];
  kept: string[];
  recovery: "none" | "retained";
}

interface EnvLine {
  raw: string;
  key?: string;
}

function generateSecret(): string {
  return randomBytes(32).toString("hex");
}

function detectNewline(content: string): "\n" | "\r\n" {
  return content.includes("\r\n") ? "\r\n" : "\n";
}

function splitLines(content: string): string[] {
  if (content.length === 0) return [];
  const newline = detectNewline(content);
  const trimmed =
    content.endsWith("\r\n") || content.endsWith("\n")
      ? content.slice(0, content.endsWith("\r\n") ? -2 : -1)
      : content;
  return trimmed.split(newline);
}

function pairKey(raw: string): string | undefined {
  if (raw.trimStart().startsWith("#")) return undefined;
  const match = /^\s*(?:export\s+)?([\w.-]+)\s*=/.exec(raw);
  if (match === null) return undefined;
  return match[1];
}

function parseLines(content: string): EnvLine[] {
  return splitLines(content).map((raw) => {
    const key = pairKey(raw);
    return key === undefined ? { raw } : { raw, key };
  });
}

function serializeValue(value: string): string {
  if (/^[A-Za-z0-9_./:+=-]*$/.test(value)) return value;
  return JSON.stringify(value);
}

function serialize(lines: EnvLine[], newline: "\n" | "\r\n"): string {
  if (lines.length === 0) return "";
  return `${lines.map((line) => line.raw).join(newline)}${newline}`;
}

function formatPair(key: string, value: string, previousRaw?: string): string {
  const exportPrefix =
    previousRaw !== undefined && /^\s*export\s+/.test(previousRaw) ? "export " : "";
  return `${exportPrefix}${key}=${serializeValue(value)}`;
}

function setEffectivePair(lines: EnvLine[], key: string, value: string): void {
  const indexes: number[] = [];
  for (const [index, line] of lines.entries()) {
    if (line.key === key) indexes.push(index);
  }
  const last = indexes[indexes.length - 1];
  if (last === undefined) {
    lines.push({ raw: formatPair(key, value), key });
    return;
  }
  lines[last] = {
    raw: formatPair(key, value, lines[last]?.raw),
    key,
  };
  for (const index of indexes.slice(0, -1).reverse()) {
    lines.splice(index, 1);
  }
}

function defaultRepositoryRoot(): string {
  return resolvePath(dirname(fileURLToPath(import.meta.url)), "..");
}

function posixRelative(repoRoot: string, target: string): string | undefined {
  const rel = relative(resolvePath(repoRoot), resolvePath(target));
  if (rel.startsWith("..") || isAbsolute(rel)) return undefined;
  return rel.split("\\").join("/");
}

function isAllowedEnvBasename(name: string): boolean {
  if (name === ".env.example") return false;
  return name === ".env" || name.startsWith(".env.");
}

function gitIgnored(repoRoot: string, relativePath: string): boolean {
  const result = spawnSync("git", ["-C", repoRoot, "check-ignore", "-q", "--", relativePath], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return result.status === 0;
}

function gitTracked(repoRoot: string, relativePath: string): boolean {
  const result = spawnSync(
    "git",
    ["-C", repoRoot, "ls-files", "--error-unmatch", "--", relativePath],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  return result.status === 0;
}

function assertSafeEnvTarget(options: LocalEnvOptions): void {
  const repoRoot = resolvePath(options.repositoryRoot ?? defaultRepositoryRoot());
  const target = resolvePath(options.envFile);
  const relativePath = posixRelative(repoRoot, target);
  if (relativePath === undefined) {
    throw new Error("环境文件目标不在仓库内");
  }
  if (!isAllowedEnvBasename(basename(target))) {
    throw new Error("环境文件名无效");
  }
  const inspected = inspectPersistentPath(target);
  if (inspected.exists) {
    if (inspected.stats === null || inspected.stats.isSymbolicLink() || !inspected.stats.isFile()) {
      throw new Error("环境文件不是普通文件");
    }
    if ((inspected.stats.mode & 0o777) !== 0o600 || inspected.stats.nlink !== 1) {
      throw new Error("环境文件目标不安全");
    }
  }
  const ignored = options.isIgnored ?? ((path) => gitIgnored(repoRoot, path));
  const tracked = options.isTracked ?? ((path) => gitTracked(repoRoot, path));
  if (tracked(relativePath)) {
    throw new Error("环境文件已被跟踪");
  }
  if (!ignored(relativePath)) {
    throw new Error("环境文件未被 gitignore");
  }
}

function privateFileSnapshotsEqual(left: PrivateFileSnapshot, right: PrivateFileSnapshot): boolean {
  return (
    left.dev === right.dev &&
    left.ino === right.ino &&
    left.mode === right.mode &&
    left.nlink === right.nlink &&
    left.size === right.size &&
    left.mtimeMs === right.mtimeMs &&
    left.ctimeMs === right.ctimeMs &&
    left.content.equals(right.content)
  );
}

function assertExpectedPrivateFile(
  destination: string,
  expected: PrivateFileSnapshot | null,
): void {
  try {
    if (expected === null) {
      if (lstatOptional(destination) !== null) {
        throw new Error("环境文件已被并发修改");
      }
      return;
    }
    const actual = readPrivateFileSnapshotSync(destination);
    if (!privateFileSnapshotsEqual(actual, expected)) {
      throw new Error("环境文件已被并发修改");
    }
  } catch {
    throw new Error("环境文件已被并发修改");
  }
}

function privateFileSnapshotsEqualAfterRename(left: PrivateFileSnapshot, right: PrivateFileSnapshot): boolean {
  return (
    left.dev === right.dev &&
    left.ino === right.ino &&
    left.mode === right.mode &&
    left.nlink === right.nlink &&
    left.size === right.size &&
    left.mtimeMs === right.mtimeMs &&
    left.content.equals(right.content)
  );
}

function writeLocalEnvExclusive(
  destination: string,
  content: string | Uint8Array,
  overrides: LocalEnvFileOps,
): number {
  const writeOptions = overrides.fsyncSync === undefined ? {} : { fsyncSync: overrides.fsyncSync };
  writePrivateFileExclusive(destination, content, writeOptions);
  return readPrivateFileSnapshotSync(destination).mode & 0o777;
}

function replacePrivateFile(
  destination: string,
  content: string,
  expected: PrivateFileSnapshot | null,
  overrides: LocalEnvFileOps = {},
): { mode: number; recovery: "none" | "retained" } {
  overrides.beforeCommit?.();
  assertExpectedPrivateFile(destination, expected);
  if (expected === null) {
    const mode = writeLocalEnvExclusive(destination, content, overrides);
    return { mode, recovery: "none" };
  }

  const recovery = `${destination}.octoooo-recovery-${String(process.pid)}-${randomBytes(16).toString("hex")}`;
  const rename = overrides.renameSync ?? renameSync;
  try {
    rename(destination, recovery);
  } catch (error) {
    throw new Error("环境文件提交失败", { cause: error });
  }

  let captured: PrivateFileSnapshot;
  try {
    captured = readPrivateFileSnapshotSync(recovery);
  } catch (error) {
    throw new Error("环境文件恢复记录不安全", { cause: error });
  }

  if (!privateFileSnapshotsEqualAfterRename(captured, expected)) {
    const concurrentError = new Error("环境文件已被并发修改");
    let restoreError: Error | undefined;
    if (lstatOptional(destination) === null) {
      try {
        const latest = readPrivateFileSnapshotSync(recovery);
        writeLocalEnvExclusive(destination, latest.content, overrides);
      } catch (error) {
        restoreError = normalizeLocalEnvError(error, "环境文件恢复失败");
      }
    }
    if (restoreError !== undefined) {
      throw new AggregateError(
        [concurrentError, restoreError],
        "环境文件恢复失败",
        { cause: concurrentError },
      );
    }
    throw concurrentError;
  }

  try {
    const mode = writeLocalEnvExclusive(destination, content, overrides);
    return { mode, recovery: "retained" };
  } catch (error) {
    const writeError = normalizeLocalEnvError(error, "环境文件写入失败，旧内容已保留");
    throw new AggregateError(
      [writeError],
      "环境文件写入失败，旧内容已保留",
      { cause: error },
    );
  }
}

function nextManagedValue(
  effective: Record<string, string>,
  key: string,
  requested: string | undefined,
  fallback: string,
  replace: boolean,
): { value: string; write: boolean } {
  const current = effective[key];
  if (current !== undefined && current.length > 0 && !replace) {
    return { value: current, write: false };
  }
  const value = requested ?? current ?? fallback;
  return { value, write: current !== value || current === undefined };
}

function recordKey(wrote: string[], kept: string[], key: string, write: boolean): void {
  if (write) {
    if (!wrote.includes(key)) wrote.push(key);
    return;
  }
  if (!kept.includes(key) && !wrote.includes(key)) kept.push(key);
}

function normalizeLocalEnvError(error: unknown, message: string): Error {
  return error instanceof Error ? error : new Error(message, { cause: error });
}

function buildAndWriteLocalEnv(options: LocalEnvOptions): LocalEnvResult {
  assertSafeEnvTarget(options);
  const envFile = options.envFile;
  const initialStats = lstatOptional(envFile);
  const expected = initialStats === null ? null : readPrivateFileSnapshotSync(envFile);
  const existed = expected !== null;
  const original = expected === null ? "" : expected.content.toString("utf8");
  const replace = options.replace === true;
  const newline = detectNewline(original.length > 0 ? original : "\n");
  const lines = parseLines(original);
  const effective = parseDotenv(original);
  const wrote: string[] = [];
  const kept: string[] = [];

  const requested: Record<string, string | undefined> = {
    OCTO_HOST: options.host,
    OCTO_PORT: options.port === undefined ? undefined : String(options.port),
    OCTO_DB_PATH: options.databasePath,
    OCTO_EVENT_LOG: options.eventLogPath,
    OCTO_DEVICES_PATH: options.devicesPath,
  };

  const currentUrl = effective.OCTO_URL;
  const existingUrlParts =
    currentUrl !== undefined && currentUrl.length > 0 ? listenPartsFromUrl(currentUrl) : null;
  if (currentUrl !== undefined && currentUrl.length > 0 && existingUrlParts === null && !replace) {
    throw new Error("OCTO_URL 必须与 OCTO_HOST/OCTO_PORT 指向同一监听端点");
  }
  const hostFallback =
    !replace && existingUrlParts !== null && requested.OCTO_HOST === undefined
      ? existingUrlParts.host
      : (DEFAULTS.OCTO_HOST ?? DEFAULT_LISTEN_HOST);
  const portFallback =
    !replace && existingUrlParts !== null && requested.OCTO_PORT === undefined
      ? existingUrlParts.port
      : (DEFAULTS.OCTO_PORT ?? DEFAULT_LISTEN_PORT);

  const hostDecision = nextManagedValue(
    effective,
    "OCTO_HOST",
    requested.OCTO_HOST,
    hostFallback,
    replace,
  );
  const portDecision = nextManagedValue(
    effective,
    "OCTO_PORT",
    requested.OCTO_PORT,
    portFallback,
    replace,
  );
  parsePersistentPort(portDecision.value);

  for (const key of ["OCTO_HOST", "OCTO_PORT", "OCTO_DB_PATH", "OCTO_EVENT_LOG", "OCTO_DEVICES_PATH"]) {
    const fallback =
      key === "OCTO_HOST" ? hostFallback : key === "OCTO_PORT" ? portFallback : DEFAULTS[key];
    if (fallback === undefined) continue;
    const decision =
      key === "OCTO_HOST"
        ? hostDecision
        : key === "OCTO_PORT"
          ? portDecision
          : nextManagedValue(effective, key, requested[key], fallback, replace);
    if (decision.write) setEffectivePair(lines, key, decision.value);
    recordKey(wrote, kept, key, decision.write);
    effective[key] = decision.value;
  }

  parsePersistentPort(effective.OCTO_PORT ?? DEFAULT_LISTEN_PORT);
  const listen = listenUrl(
    effective.OCTO_HOST ?? DEFAULTS.OCTO_HOST ?? DEFAULT_LISTEN_HOST,
    effective.OCTO_PORT ?? DEFAULTS.OCTO_PORT ?? DEFAULT_LISTEN_PORT,
  );
  const host = effective.OCTO_HOST ?? DEFAULT_LISTEN_HOST;
  const port = effective.OCTO_PORT ?? DEFAULT_LISTEN_PORT;

  if (options.url !== undefined) {
    if (!urlMatchesListen(options.url, host, port)) {
      throw new Error("OCTO_URL 必须与 OCTO_HOST/OCTO_PORT 指向同一监听端点");
    }
    const urlDecision = nextManagedValue(effective, "OCTO_URL", options.url, listen, replace);
    if (urlDecision.write) setEffectivePair(lines, "OCTO_URL", urlDecision.value);
    recordKey(wrote, kept, "OCTO_URL", urlDecision.write);
    effective.OCTO_URL = urlDecision.value;
  } else if (currentUrl !== undefined && currentUrl.length > 0 && !replace) {
    if (!urlMatchesListen(currentUrl, host, port)) {
      throw new Error("OCTO_URL 必须与 OCTO_HOST/OCTO_PORT 指向同一监听端点");
    }
    recordKey(wrote, kept, "OCTO_URL", false);
  } else if (currentUrl !== listen) {
    setEffectivePair(lines, "OCTO_URL", listen);
    recordKey(wrote, kept, "OCTO_URL", true);
    effective.OCTO_URL = listen;
  } else {
    recordKey(wrote, kept, "OCTO_URL", false);
  }

  const finalHost = effective.OCTO_HOST ?? host;
  const finalPort = effective.OCTO_PORT ?? port;
  const canonicalUrl = listenUrl(finalHost, finalPort);
  const finalUrl = effective.OCTO_URL;
  if (finalUrl === undefined || finalUrl.length === 0) {
    setEffectivePair(lines, "OCTO_URL", canonicalUrl);
    recordKey(wrote, kept, "OCTO_URL", true);
    effective.OCTO_URL = canonicalUrl;
  } else if (!urlMatchesListen(finalUrl, finalHost, finalPort)) {
    throw new Error("OCTO_URL 必须与 OCTO_HOST/OCTO_PORT 指向同一监听端点");
  }

  if (options.callbackBaseUrl !== undefined) {
    const current = effective.OCTO_CALLBACK_BASE_URL;
    if (current !== undefined && current.length > 0 && !replace) {
      recordKey(wrote, kept, "OCTO_CALLBACK_BASE_URL", false);
    } else if (current !== options.callbackBaseUrl) {
      setEffectivePair(lines, "OCTO_CALLBACK_BASE_URL", options.callbackBaseUrl);
      recordKey(wrote, kept, "OCTO_CALLBACK_BASE_URL", true);
      effective.OCTO_CALLBACK_BASE_URL = options.callbackBaseUrl;
    } else {
      recordKey(wrote, kept, "OCTO_CALLBACK_BASE_URL", false);
    }
  } else if (effective.OCTO_CALLBACK_BASE_URL !== undefined) {
    recordKey(wrote, kept, "OCTO_CALLBACK_BASE_URL", false);
  }

  const callbackBase = effective.OCTO_CALLBACK_BASE_URL;
  if (ntfyConfigRequested(effective) && (callbackBase === undefined || callbackBase.length === 0)) {
    throw new Error("已启用 ntfy 须提供 --callback-base");
  }
  assertPersistentRuntimeEnv(effective);
  assertPersistentPathCollisions({
    databasePath: resolvePath(
      process.cwd(),
      effective.OCTO_DB_PATH ?? DEFAULTS.OCTO_DB_PATH ?? "data/octoooo.sqlite",
    ),
    eventLogPath: resolvePath(
      process.cwd(),
      effective.OCTO_EVENT_LOG ?? DEFAULTS.OCTO_EVENT_LOG ?? "logs/events.jsonl",
    ),
    providerInventoryPath: resolvePath(
      process.cwd(),
      effective.OCTO_DEVICES_PATH ?? DEFAULTS.OCTO_DEVICES_PATH ?? "devices.yaml",
    ),
    envFile: resolvePath(envFile),
  });

  for (const key of SECRET_KEYS) {
    if (key === "OCTO_CALLBACK_SECRET" && (callbackBase === undefined || callbackBase.length === 0)) {
      continue;
    }
    const current = effective[key];
    if (current !== undefined && current.length > 0 && !replace) {
      recordKey(wrote, kept, key, false);
      continue;
    }
    const secret = generateSecret();
    setEffectivePair(lines, key, secret);
    recordKey(wrote, kept, key, true);
    effective[key] = secret;
  }

  for (const line of lines) {
    if (line.key !== undefined) recordKey(wrote, kept, line.key, false);
  }

  loadConfig(effective, process.cwd(), { envFile });
  const content = serialize(lines, newline);
  const { mode, recovery } = replacePrivateFile(
    envFile,
    content,
    expected,
    options.fileOps ?? {},
  );

  const result: LocalEnvResult = {
    status: existed ? "updated" : "created",
    mode,
    wrote,
    kept,
    recovery,
  };
  return result;
}

export function initLocalEnv(
  options: LocalEnvOptions,
  io: { out(value: string): void } = {
    out: (value) => process.stdout.write(`${value}\n`),
  },
): LocalEnvResult {
  if (options.port !== undefined) {
    parsePersistentPort(String(options.port));
  }
  assertSafeEnvTarget(options);
  const result = buildAndWriteLocalEnv(options);
  io.out(JSON.stringify(result));
  return result;
}

const VALUE_FLAGS = {
  "--env-file": "envFile",
  "--host": "host",
  "--port": "port",
  "--url": "url",
  "--db-path": "databasePath",
  "--event-log": "eventLogPath",
  "--devices-path": "devicesPath",
  "--callback-base": "callbackBaseUrl",
} as const;

type ValueFlag = keyof typeof VALUE_FLAGS;

function isValueFlag(token: string): token is ValueFlag {
  return Object.hasOwn(VALUE_FLAGS, token);
}

function assignValueFlag(result: LocalEnvOptions, flag: ValueFlag, value: string): void {
  switch (flag) {
    case "--env-file":
      result.envFile = value;
      return;
    case "--host":
      result.host = value;
      return;
    case "--port":
      result.port = parsePersistentPort(value, "--port");
      return;
    case "--url":
      result.url = value;
      return;
    case "--db-path":
      result.databasePath = value;
      return;
    case "--event-log":
      result.eventLogPath = value;
      return;
    case "--devices-path":
      result.devicesPath = value;
      return;
    case "--callback-base":
      result.callbackBaseUrl = value;
  }
}

export function parseEnvInitArgs(args: string[]): LocalEnvOptions {
  const result: LocalEnvOptions = { envFile: ".env" };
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
      if (flag === "--replace") {
        throw new Error(`${flag} 不接受值`);
      }
      if (!isValueFlag(flag)) {
        throw new Error(`未知参数 ${flag}`);
      }
      if (seen.has(flag)) {
        throw new Error(`重复参数 ${flag}`);
      }
      if (value.length === 0) {
        throw new Error(`${flag} 缺少参数值`);
      }
      seen.add(flag);
      assignValueFlag(result, flag, value);
      index += 1;
      continue;
    }

    if (token === "--replace") {
      if (seen.has(token)) {
        throw new Error(`重复参数 ${token}`);
      }
      seen.add(token);
      result.replace = true;
      index += 1;
      continue;
    }

    if (isValueFlag(token)) {
      if (seen.has(token)) {
        throw new Error(`重复参数 ${token}`);
      }
      const value = args[index + 1];
      if (value === undefined || value.startsWith("-")) {
        throw new Error(`${token} 缺少参数值`);
      }
      seen.add(token);
      assignValueFlag(result, token, value);
      index += 2;
      continue;
    }

    throw new Error(`未知参数 ${token}`);
  }

  return result;
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    initLocalEnv(parseEnvInitArgs(process.argv.slice(2)));
  } catch (error) {
    process.stderr.write(`${redactErrorMessage(error, "本地配置生成失败")}\n`);
    process.exitCode = 1;
  }
}
