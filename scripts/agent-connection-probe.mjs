#!/usr/bin/env node

import {
  chmodSync,
  closeSync,
  fchmodSync,
  fsyncSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "./windows-private-io.mjs";
import { spawnSync } from "node:child_process";
import { isIP } from "node:net";
import { basename, dirname, isAbsolute, join, relative, resolve, win32 as windowsPath } from "node:path";
import { fileURLToPath, URLSearchParams } from "node:url";

export const MATRIX_SCHEMA_VERSION = "1.0.0";
export const INSPECT_SCHEMA_VERSION = "1.0.0";
export const PRIVATE_DIR = "docs/private/2026-08-31-agent-connection-t0";

const COMMAND_TIMEOUT_MS = 2_000;
const SCHEMA_TIMEOUT_MS = 10_000;
const MAX_COMMAND_OUTPUT_BYTES = 128 * 1024;
const AGENTS = new Set(["codex", "claude"]);
const REQUIRED_COMMAND_TYPES = new Map([
  ["codex", ["version", "help", "app-server-help", "app-server-schema-help", "app-server-schema"]],
  ["claude", ["version", "help"]],
]);
const COMMAND_TYPES = new Set([...REQUIRED_COMMAND_TYPES.values()].flat());
const COMMAND_STATUSES = new Set(["passed", "unavailable", "unverified"]);
const CAPABILITIES = new Set([
  "observe",
  "official-handoff",
  "resume-idle",
  "live-control",
  "unavailable",
]);
const EVIDENCE_TIERS = new Set([
  "exists",
  "upstream-declared-support",
  "project-integration-build-passed",
  "end-to-end-passed",
]);
const EVIDENCE_TIER_RANK = new Map([
  ["exists", 0],
  ["upstream-declared-support", 1],
  ["project-integration-build-passed", 2],
  ["end-to-end-passed", 3],
]);
const ROW_STATUSES = new Set(["unverified", "blocked", "verified"]);
const ACCOUNT_ACCESS = new Set([
  "not-checked",
  "official-subscription",
  "sdk-api-key",
  "mixed",
  "unknown",
]);
const CONTINUITY_KINDS = new Set(["none", "fixture", "probe-session", "user-session"]);
const INSPECT_STATUSES = new Set(["passed", "unavailable", "unverified"]);
const PRODUCTS = new Set(["codex", "claude"]);
const OFFICIAL_DOCUMENTATION_HOSTS = new Map([
  ["codex", new Set(["developers.openai.com", "learn.chatgpt.com"])],
  ["claude", new Set(["code.claude.com"])],
]);
const MODES = new Set([
  "codex-cli-exec",
  "codex-tui",
  "codex-app-server",
  "codex-desktop",
  "claude-cli-hooks",
  "claude-agent-sdk",
  "claude-remote-control",
]);

const REQUIRED_MODES = new Set(MODES);
const PRIVATE_IPV4 =
  /\b(?:127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[0-1])(?:\.\d{1,3}){2}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])(?:\.\d{1,3}){2})\b/;
const PRIVATE_IPV6 = /\b(?:fe80|fc[0-9a-f]{2}|fd[0-9a-f]{2}):/i;
const ABSOLUTE_PATH_CANDIDATE = /(?<![\p{L}\p{N}_])(?:\/(?=[^\s"'<>`])[\s\S]*?|[A-Za-z]:[\\/][\s\S]*?|\\\\[\s\S]*?)(?=$|[\s"'<>`])/gu;
const WINDOWS_DRIVE_PATH = /(?<![\p{L}\p{N}_])[A-Za-z]:[\\/]{1,2}/u;
const IPV4_CANDIDATE = /(?<![\p{L}\p{N}_])(?:\d{1,3}\.){3}\d{1,3}(?![\p{L}\p{N}_])/gu;
const IPV6_CANDIDATE = /(?<![\p{L}\p{N}_])\[?[0-9A-Fa-f:]{2,}(?:%[A-Za-z0-9_.-]+)?\]?(?![\p{L}\p{N}_])/gu;
const URL_WITH_SCHEME = /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]*/gi;
const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
const UUID =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/i;
const SENSITIVE_TOKEN_RULE = Object.freeze({
  aliases: new Map([
    ["sess", "session"],
    ["sessions", "session"],
    ["threads", "thread"],
    ["turns", "turn"],
    ["conversations", "conversation"],
    ["requests", "request"],
    ["runs", "run"],
    ["ids", "id"],
  ]),
  identity: new Set(["session", "thread", "turn", "conversation", "request", "run"]),
  credential: new Set([
    "access",
    "api",
    "auth",
    "authentication",
    "authorization",
    "bearer",
    "code",
    "credential",
    "key",
    "password",
    "passwd",
    "refresh",
    "secret",
    "sig",
    "signature",
    "token",
  ]),
});
const DOCUMENTATION_PATH_SLUGS = new Set([
  "api",
  "cli",
  "compliance",
  "configuration",
  "docs",
  "endpoints",
  "example",
  "examples",
  "guide",
  "hooks",
  "index",
  "installation",
  "introduction",
  "legal",
  "overview",
  "reference",
  "remote",
  "resume",
  "sdk",
  "sessions",
  "usage",
  "versions",
]);
const SENSITIVE_TOKEN_LITERAL =
  /(?:\bbearer\s+[A-Za-z0-9._~-]+|(?:sk[-_](?:live|test|proj)[-_]|gh[pousr]_|glpat-|xox[baprs]-|ntfy-)[A-Za-z0-9._~-]+|\b[A-Za-z0-9_-]{40,}\b)/i;
const STRUCTURED_KEY_PATTERN =
  /(?:^|[{"'\s,&?\x5b])(?:"([^"]+)"|'([^']+)'|([^"'{}\s,:=]+))\s*[:=]/gu;
const MAX_TEXT_NORMALIZATION_PASSES = 3;
const PERCENT_ESCAPE = /%[0-9a-f]{2}/i;
const JSON_UNICODE_ESCAPE = /\\u[0-9a-f]{4}/i;
const JSON_UNICODE_ESCAPE_GLOBAL = /\\u([0-9a-f]{4})/gi;
const MALFORMED_JSON_UNICODE_ESCAPE = /\\u(?![0-9a-f]{4})/i;
const HOST_ALIAS = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const STRUCTURED_PUBLIC_KEYS = new Set([
  "schema_version",
  "preparation_gate",
  "readiness_gate",
  "t0_connection_status",
  "product",
  "mode",
  "account_access",
  "candidate_capabilities",
  "confirmed_capability",
  "evidence_tier",
  "status",
  "kind",
  "type",
]);

const ROOT_KEYS = new Set([
  "schema_version",
  "generated_at",
  "preparation_gate",
  "readiness_gate",
  "t0_connection_status",
  "rows",
]);
const ROW_KEYS = new Set([
  "product",
  "mode",
  "version",
  "host_alias",
  "account_access",
  "official_sources",
  "checked_at",
  "candidate_capabilities",
  "confirmed_capability",
  "evidence_tier",
  "status",
  "blocking_reasons",
  "next_verification",
  "continuity_evidence",
  "inspect_evidence",
  "inspect_not_run_reason",
]);
const CONTINUITY_KEYS = new Set([
  "kind",
  "named_evidence",
  "original_process_active",
  "process_exited_before_resume",
  "same_persistent_id",
  "official_interface",
  "evidence_ref",
]);
const INSPECT_KEYS = new Set(["ref", "status", "commands"]);
const COMMAND_KEYS = new Set(["type", "status", "exit_code", "reason"]);

function fail(message) {
  throw new Error(message);
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function unknownKeys(value, allowed) {
  return Object.keys(value).filter((key) => !allowed.has(key));
}

function assertString(value, label) {
  if (typeof value !== "string" || value.length === 0) fail(`${label} 必须是非空文本`);
}

function hasAbsolutePath(value) {
  const pathSearchText = value.replace(URL_WITH_SCHEME, (match) =>
    WINDOWS_DRIVE_PATH.test(match) ? match : "",
  );
  const pathCandidates = pathSearchText.match(ABSOLUTE_PATH_CANDIDATE) ?? [];
  return pathCandidates.some((candidate) => isAbsolute(candidate) || windowsPath.isAbsolute(candidate));
}

function normalizeIpCandidate(value) {
  return value
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .replace(/%(?:25)?[A-Za-z0-9_.-]+$/i, "");
}

function hasIpLiteral(value) {
  if ((value.match(IPV4_CANDIDATE) ?? []).some((candidate) => isIP(candidate) === 4)) return true;
  return (value.match(IPV6_CANDIDATE) ?? []).some((candidate) => isIP(normalizeIpCandidate(candidate)) === 6);
}

function decodePercentLayer(value, label) {
  const protectedLiterals = value.replace(/%(?![0-9a-f]{2})/gi, "%25");
  try {
    return decodeURIComponent(protectedLiterals);
  } catch {
    fail(`${label} 含无效 URL 编码`);
  }
}

function decodeJsonUnicodeLayer(value) {
  return value.replace(JSON_UNICODE_ESCAPE_GLOBAL, (_match, hex) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
}

function normalizePublicText(value, label) {
  const original = value;
  let normalized = value;
  for (let pass = 0; pass < MAX_TEXT_NORMALIZATION_PASSES; pass += 1) {
    if (MALFORMED_JSON_UNICODE_ESCAPE.test(normalized)) {
      fail(`${label} 含无效 JSON Unicode 转义`);
    }
    const percentDecoded = decodePercentLayer(normalized, label);
    const next = decodeJsonUnicodeLayer(percentDecoded);
    if (next === normalized) return { original, normalized };
    normalized = next;
  }
  if (PERCENT_ESCAPE.test(normalized) || JSON_UNICODE_ESCAPE.test(normalized)) {
    fail(`${label} 编码或转义层数超过上限`);
  }
  return { original, normalized };
}

function canonicalToken(value) {
  const lower = value.toLowerCase();
  return SENSITIVE_TOKEN_RULE.aliases.get(lower) ?? lower;
}

function canonicalTokenSpans(value) {
  const spans = [];
  for (const match of value.matchAll(/[A-Za-z0-9]+/g)) {
    const raw = match[0];
    const chunkStart = match.index ?? 0;
    let tokenStart = 0;
    for (let index = 1; index < raw.length; index += 1) {
      const previous = raw[index - 1];
      const current = raw[index];
      const next = raw[index + 1];
      const lowerToUpper = /[a-z0-9]/.test(previous) && /[A-Z]/.test(current);
      const acronymToWord =
        /[A-Z]/.test(previous) && /[A-Z]/.test(current) && /[a-z]/.test(next ?? "");
      if (lowerToUpper || acronymToWord) {
        spans.push({
          token: canonicalToken(raw.slice(tokenStart, index)),
          start: chunkStart + tokenStart,
          end: chunkStart + index,
        });
        tokenStart = index;
      }
    }
    spans.push({
      token: canonicalToken(raw.slice(tokenStart)),
      start: chunkStart + tokenStart,
      end: chunkStart + raw.length,
    });
  }
  return spans;
}

function isSensitiveCanonicalKey(value, label) {
  const normalized = normalizePublicText(value, label).normalized;
  const tokens = canonicalTokenSpans(normalized).map(({ token }) => token);
  return tokens.some(
    (token) =>
      SENSITIVE_TOKEN_RULE.identity.has(token) || SENSITIVE_TOKEN_RULE.credential.has(token),
  );
}

function hasSensitiveStructuredKey(value, label) {
  const normalized = normalizePublicText(value, label).normalized;
  for (const match of normalized.matchAll(STRUCTURED_KEY_PATTERN)) {
    const key = match[1] ?? match[2] ?? match[3] ?? "";
    if (isSensitiveCanonicalKey(key, label + ".key")) return true;
  }
  return false;
}

function hasSensitiveIdentity(value, label, allowDocumentationSlug) {
  const normalized = normalizePublicText(value, label).normalized;
  const tokens = canonicalTokenSpans(normalized);
  for (let index = 0; index < tokens.length; index += 1) {
    const identityToken = tokens[index];
    if (!SENSITIVE_TOKEN_RULE.identity.has(identityToken.token)) continue;
    const next = tokens[index + 1];
    if (next === undefined) continue;

    let valueToken = next;
    if (
      next.token === "id" &&
      tokens[index + 2] !== undefined &&
      !normalized.slice(identityToken.end, next.start).includes("/")
    ) {
      valueToken = tokens[index + 2];
    }
    const valueSeparator = normalized.slice(
      next.token === "id" && valueToken !== next ? next.end : identityToken.end,
      valueToken.start,
    );
    const identitySyntax =
      /[-=:/_.\x5b\x5d()'"&?]/.test(valueSeparator) ||
      (next.token === "id" && valueSeparator.trim() === "");
    if (!identitySyntax) continue;

    const isDocumentationSlug =
      allowDocumentationSlug &&
      next.token !== "id" &&
      valueSeparator.includes("/") &&
      (identityToken.token === "session" ||
        identityToken.token === "thread" ||
        identityToken.token === "turn") &&
      DOCUMENTATION_PATH_SLUGS.has(valueToken.token);
    if (!isDocumentationSlug) return true;
  }
  return false;
}

function hasSensitiveCredentialPath(value, label) {
  const normalized = normalizePublicText(value, label).normalized;
  const tokens = canonicalTokenSpans(normalized);
  for (let index = 0; index + 1 < tokens.length; index += 1) {
    if (!SENSITIVE_TOKEN_RULE.credential.has(tokens[index].token)) continue;
    const separator = normalized.slice(tokens[index].end, tokens[index + 1].start);
    if (/^\s*[/:=]\s*$/.test(separator)) return true;
  }
  return false;
}

function hasSensitiveSemantics(value, label, allowDocumentationSlug = false) {
  const normalized = normalizePublicText(value, label).normalized;
  return (
    hasSensitiveStructuredKey(normalized, label) ||
    hasSensitiveIdentity(normalized, label, allowDocumentationSlug) ||
    hasSensitiveCredentialPath(normalized, label) ||
    SENSITIVE_TOKEN_LITERAL.test(normalized)
  );
}

function isSensitiveQueryParameter(value, label) {
  return isSensitiveCanonicalKey(value, label);
}

function assertSafeUrlComponent(value, label, component) {
  const decoded = normalizePublicText(value, label).normalized;
  if (
    hasIpLiteral(decoded) ||
    EMAIL.test(decoded) ||
    UUID.test(decoded) ||
    hasSensitiveSemantics(decoded, label, component === "pathname")
  ) {
    fail(`${label} 含禁止公开的 URL 路径、查询凭据或会话标识`);
  }
  return decoded;
}

function assertSafeEmbeddedUrls(value, label) {
  if (WINDOWS_DRIVE_PATH.test(value)) fail(`${label} 含禁止公开的 Windows 绝对路径`);
  for (const rawUrl of value.match(URL_WITH_SCHEME) ?? []) {
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      fail(`${label} 含无效 URL`);
    }
    const hostname = parsed.hostname.replace(/^\[/, "").replace(/\]$/, "");
    if (
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.protocol === "file:" ||
      parsed.protocol === "unix:" ||
      isIP(hostname) !== 0
    ) {
      fail(`${label} 含禁止公开的 URL 用户信息、IP 主机或本地协议`);
    }
    assertSafeUrlComponent(parsed.pathname, `${label}.pathname`, "pathname");
    const decodedQuery = assertSafeUrlComponent(parsed.search, `${label}.query`, "query");
    assertSafeUrlComponent(parsed.hash, `${label}.fragment`, "fragment");
    const queryVariants = [parsed.search];
    if (decodedQuery !== parsed.search) queryVariants.push(decodedQuery);
    for (const query of queryVariants) {
      const search = query.startsWith("?") ? query.slice(1) : query;
      let parameters;
      try {
        parameters = new URLSearchParams(search).keys();
      } catch {
        fail(`${label} 含无效 URL 查询`);
      }
      for (const parameter of parameters) {
        if (isSensitiveQueryParameter(parameter, `${label}.query-key`)) {
          fail(`${label} 含敏感 URL 查询参数`);
        }
      }
    }
  }
  if (/\b(?:file|unix):(?:\/\/|\/)/i.test(value)) fail(`${label} 含禁止公开的本地协议`);
}

function assertSafePublicText(value, label) {
  if (typeof value !== "string") return;
  const text = normalizePublicText(value, label);
  for (const view of [text.original, text.normalized]) {
    assertSafeEmbeddedUrls(view, label);
    const textWithoutUrls = view.replace(URL_WITH_SCHEME, "");
    if (
      hasAbsolutePath(view) ||
      hasIpLiteral(view) ||
      PRIVATE_IPV4.test(view) ||
      PRIVATE_IPV6.test(view) ||
      /\b(?:localhost|tailnet|tailscale)\b/i.test(view) ||
      EMAIL.test(view) ||
      UUID.test(view) ||
      hasSensitiveSemantics(textWithoutUrls, label)
    ) {
      fail(`${label} 含禁止公开的路径、地址、会话标识或凭据`);
    }
  }
  return text.normalized;
}

function assertSafePublicValue(value, label) {
  if (typeof value === "string") {
    assertSafePublicText(value, label);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertSafePublicValue(entry, `${label}[${String(index)}]`));
    return;
  }
  if (isObject(value)) {
    for (const [key, entry] of Object.entries(value)) {
      if (key === "official_sources" || STRUCTURED_PUBLIC_KEYS.has(key)) continue;
      assertSafePublicValue(entry, `${label}.${key}`);
    }
  }
}

function assertSafeReference(value, label) {
  assertString(value, label);
  const normalized = assertSafePublicText(value, label);
  if (isAbsolute(normalized) || normalized.startsWith("~") || normalized.includes("\\")) {
    fail(`${label} 必须是脱敏的相对引用`);
  }
}

function assertHostAlias(value, label) {
  assertString(value, label);
  const normalized = assertSafePublicText(value, label);
  if (!HOST_ALIAS.test(normalized) || isIP(normalized) !== 0) fail(`${label} 必须是脱敏别名而非真实地址`);
}

function assertOfficialSource(value, label, product) {
  const normalized = assertSafePublicText(value, label);
  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    fail(`${label} 必须是合法官方 URL`);
  }
  if (parsed.protocol !== "https:" || parsed.username !== "" || parsed.password !== "") {
    fail(`${label} 必须是不带凭据的 HTTPS URL`);
  }
  if (
    isIP(parsed.hostname.replace(/^\[/, "").replace(/\]$/, "")) !== 0 ||
    PRIVATE_IPV4.test(parsed.hostname) ||
    PRIVATE_IPV6.test(parsed.hostname) ||
    /^(?:localhost|127\.0\.0\.1|::1)$/i.test(parsed.hostname)
  ) {
    fail(`${label} 不能指向本机或私网地址`);
  }
  const allowedHosts = OFFICIAL_DOCUMENTATION_HOSTS.get(product);
  if (
    parsed.port !== "" ||
    allowedHosts === undefined ||
    !allowedHosts.has(parsed.hostname.toLowerCase())
  ) {
    fail(`${label} 必须使用对应产品的官方文档 host 和默认 HTTPS 端口`);
  }
}

function safeEnvironment() {
  const environment = {};
  for (const name of ["PATH", "PATHEXT", "SystemRoot", "LANG", "LC_ALL", "TMPDIR", "TERM"]) {
    const value = process.env[name];
    if (typeof value === "string" && value.length > 0) environment[name] = value;
  }
  return environment;
}

function resultReason(result, fallback) {
  if (result.error?.code === "ENOENT") return "CLI 不存在或不在 PATH";
  if (result.error?.code === "ETIMEDOUT" || result.signal === "SIGTERM") {
    return "timeout";
  }
  if (result.error?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
    return "固定命令输出超过上限";
  }
  if (result.status !== 0) {
    return `固定只读命令失败（退出码 ${String(result.status ?? "unknown")}）`;
  }
  return fallback;
}

function runCommand(command, args, timeoutMs, cwd = process.cwd()) {
  const result = spawnSync(command, args, {
    cwd,
    env: safeEnvironment(),
    encoding: "utf8",
    maxBuffer: MAX_COMMAND_OUTPUT_BYTES,
    shell: false,
    timeout: timeoutMs,
    windowsHide: true,
  });
  const exitCode = typeof result.status === "number" ? result.status : null;
  if (result.error !== undefined || exitCode !== 0 || result.signal !== null) {
    return {
      status: result.error?.code === "ENOENT" ? "unavailable" : "unverified",
      exit_code: exitCode,
      reason: resultReason(result, "固定只读命令未完成"),
      stdout: "",
    };
  }
  return { status: "passed", exit_code: 0, reason: null, stdout: result.stdout ?? "" };
}

function parseVersion(agent, output) {
  const pattern =
    agent === "codex"
      ? /\bcodex-cli\s+(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/i
      : /(?:^|\n)\s*(\d+\.\d+\.\d+)(?:\s+\(Claude Code\))?/i;
  const match = output.match(pattern);
  return match?.[1] ?? null;
}

function semanticHelpStatus(result, predicate, failureReason) {
  if (result.status !== "passed") return result;
  if (!predicate(result.stdout)) {
    return { status: "unverified", exit_code: 0, reason: failureReason, stdout: "" };
  }
  return { status: "passed", exit_code: 0, reason: null, stdout: "" };
}

function commandRecord(type, result, evidenceRef) {
  return {
    command_type: type,
    status: result.status,
    exit_code: result.exit_code,
    reason: result.reason,
    evidence_ref: evidenceRef,
  };
}

function listRelativeFiles(directory) {
  const files = [];
  const visit = (current, prefix) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const name = entry.name;
      const nextPrefix = prefix.length === 0 ? name : `${prefix}/${name}`;
      const nextPath = join(current, name);
      if (entry.isDirectory()) {
        visit(nextPath, nextPrefix);
      } else if (entry.isFile()) {
        files.push(nextPrefix);
      } else {
        fail("schema 输出含不支持的文件类型");
      }
    }
  };
  visit(directory, "");
  return files.sort();
}

function protectPrivateTree(directory) {
  const visit = (current) => {
    const stats = lstatSync(current);
    if (stats.isSymbolicLink()) fail("私有输出目录不能含符号链接");
    if (stats.isDirectory()) {
      chmodSync(current, 0o700);
      for (const entry of readdirSync(current, { withFileTypes: true })) {
        visit(join(current, entry.name));
      }
      return;
    }
    if (!stats.isFile()) fail("私有输出目录含不支持的文件类型");
    const fd = openSync(current, "r+");
    try {
      fchmodSync(fd, 0o600);
    } finally {
      closeSync(fd);
    }
  };
  visit(directory);
}

function privateDirectory(cwd) {
  const directory = resolve(cwd, PRIVATE_DIR);
  let stats;
  try {
    stats = lstatSync(directory);
  } catch {
    fail("T0 私有目录不存在");
  }
  if (stats.isSymbolicLink()) fail("T0 私有目录不能是符号链接");
  if (!stats.isDirectory()) fail("T0 私有路径不是目录");
  return directory;
}

function inspectOutputPath(cwd, agent, outputArg) {
  assertString(outputArg, "--output");
  const directory = privateDirectory(cwd);
  const output = resolve(cwd, outputArg);
  let canonicalDirectory;
  let canonicalOutput;
  try {
    canonicalDirectory = realpathSync(directory);
    canonicalOutput = join(realpathSync(dirname(output)), basename(output));
  } catch {
    fail("--output 必须是 T0 私有目录内该产品的独占 .local.json 文件");
  }
  const relativePath = relative(canonicalDirectory, canonicalOutput);
  const expectedName = new RegExp(`^${agent}-inspect(?:-[A-Za-z0-9][A-Za-z0-9.-]*)?\\.local\\.json$`);
  if (
    relativePath.length === 0 ||
    relativePath.startsWith("..") ||
    isAbsolute(relativePath) ||
    dirname(canonicalOutput) !== canonicalDirectory ||
    !expectedName.test(basename(output))
  ) {
    fail("--output 必须是 T0 私有目录内该产品的独占 .local.json 文件");
  }
  return { directory, output };
}

function reservePrivateFile(filePath) {
  try {
    const fd = openSync(filePath, "wx", 0o600);
    fchmodSync(fd, 0o600);
    return fd;
  } catch (error) {
    if (error?.code === "EEXIST") fail("输出文件已存在，拒绝覆盖");
    fail("无法创建私有输出文件");
  }
}

function writeReservedJson(fd, value) {
  const content = `${JSON.stringify(value, null, 2)}\n`;
  try {
    writeFileSync(fd, content, "utf8");
    fsyncSync(fd);
    fchmodSync(fd, 0o600);
  } finally {
    closeSync(fd);
  }
}

function unavailableChecks(agent, commandTypes, reason) {
  return commandTypes.map((type) => ({
    command_type: type,
    status: "unavailable",
    exit_code: null,
    reason,
    evidence_ref: `command:${agent}-${type}`,
  }));
}

function inspectAgent(agent, privateDir, cwd) {
  const commandTypes = REQUIRED_COMMAND_TYPES.get(agent);
  const checks = [];
  const versionResult = runCommand(agent, ["--version"], COMMAND_TIMEOUT_MS, cwd);
  const version = versionResult.status === "passed" ? parseVersion(agent, versionResult.stdout) : null;
  const versionCheck =
    versionResult.status === "passed" && version === null
      ? { ...versionResult, status: "unverified", reason: "版本输出无法识别", stdout: "" }
      : versionResult;
  checks.push(commandRecord("version", versionCheck, `command:${agent} --version`));

  if (versionResult.status === "unavailable") {
    return {
      schema_version: INSPECT_SCHEMA_VERSION,
      record_type: "agent-connection-inspect",
      agent,
      inspected_at: new Date().toISOString(),
      conclusion: "unavailable",
      version: null,
      checks: unavailableChecks(agent, commandTypes, versionResult.reason),
      schema: agent === "codex" ? { status: "unavailable", reason: versionResult.reason, evidence_ref: "private-schema:not-generated" } : null,
      safety: {
        prompt_sent: false,
        session_started: false,
        remote_service_started: false,
        resume_or_fork_used: false,
        hooks_changed: false,
        sensitive_files_read: false,
      },
    };
  }

  const helpResult = semanticHelpStatus(
    runCommand(agent, ["--help"], COMMAND_TIMEOUT_MS, cwd),
    (output) =>
      agent === "codex"
        ? /\bexec\b/.test(output) && /\bapp-server\b/.test(output)
        : /SessionEnd|--resume|--remote-control|Commands:/i.test(output),
    "固定帮助输出未包含预期的只读能力标记",
  );
  checks.push(commandRecord("help", helpResult, `command:${agent} --help`));

  let schema = null;
  if (agent === "codex") {
    const appServerHelp = semanticHelpStatus(
      runCommand(agent, ["app-server", "--help"], COMMAND_TIMEOUT_MS, cwd),
      (output) => /generate-json-schema/.test(output),
      "当前 app-server help 未确认 generate-json-schema",
    );
    checks.push(commandRecord("app-server-help", appServerHelp, "command:codex app-server --help"));

    const schemaHelp =
      appServerHelp.status === "passed"
        ? semanticHelpStatus(
            runCommand(
              agent,
              ["app-server", "generate-json-schema", "--help"],
              COMMAND_TIMEOUT_MS,
              cwd,
            ),
            (output) => /--out/.test(output),
            "当前 generate-json-schema help 未确认 --out",
          )
        : {
            status: "unverified",
            exit_code: null,
            reason: "未执行 schema help：当前 app-server help 未确认安全命令",
            stdout: "",
          };
    checks.push(commandRecord("app-server-schema-help", schemaHelp, "command:codex app-server generate-json-schema --help"));

    if (schemaHelp.status === "passed") {
      const schemaDirectory = mkdtempSync(join(privateDir, "codex-schema-"));
      try {
        const schemaResult = runCommand(
          agent,
          ["app-server", "generate-json-schema", "--out", schemaDirectory, "--experimental"],
          SCHEMA_TIMEOUT_MS,
          cwd,
        );
        if (schemaResult.status === "passed") {
          const files = listRelativeFiles(schemaDirectory);
          if (files.length === 0) {
            schema = {
              status: "unverified",
              reason: "schema 命令成功但没有生成文件",
              evidence_ref: "private-schema:generated-empty",
            };
            checks.push(commandRecord("app-server-schema", { ...schemaResult, status: "unverified", reason: schema.reason }, "private-schema:generated-empty"));
          } else {
            protectPrivateTree(schemaDirectory);
            schema = {
              status: "passed",
              evidence_ref: "private-schema:generated",
              file_count: files.length,
            };
            checks.push(commandRecord("app-server-schema", schemaResult, "private-schema:generated"));
          }
        } else {
          schema = { status: schemaResult.status, reason: schemaResult.reason, evidence_ref: "private-schema:generation-failed" };
          checks.push(commandRecord("app-server-schema", schemaResult, "private-schema:generation-failed"));
        }
      } catch {
        schema = { status: "unverified", reason: "schema 输出无法安全读取", evidence_ref: "private-schema:unverified" };
        checks.push(commandRecord("app-server-schema", { status: "unverified", exit_code: null, reason: schema.reason }, "private-schema:unverified"));
      }
    } else {
      schema = { status: "unverified", reason: "未生成 schema：当前 schema help 未确认安全命令", evidence_ref: "private-schema:not-generated" };
      checks.push(commandRecord("app-server-schema", { status: "unverified", exit_code: null, reason: schema.reason }, "private-schema:not-generated"));
    }
  }

  const requiredPassed =
    versionCheck.status === "passed" &&
    helpResult.status === "passed" &&
    (agent !== "codex" || (checks.every((check) => check.status === "passed") && schema?.status === "passed"));
  const hasUnavailable = checks.some((check) => check.status === "unavailable");
  return {
    schema_version: INSPECT_SCHEMA_VERSION,
    record_type: "agent-connection-inspect",
    agent,
    inspected_at: new Date().toISOString(),
    conclusion: requiredPassed ? "readonly_cli_available" : hasUnavailable ? "unavailable" : "unverified",
    version,
    checks,
    schema,
    safety: {
      prompt_sent: false,
      session_started: false,
      remote_service_started: false,
      resume_or_fork_used: false,
      hooks_changed: false,
      sensitive_files_read: false,
    },
  };
}

export function runInspect({ agent, output, cwd = process.cwd() }) {
  if (!AGENTS.has(agent)) fail("--agent 只能是 codex 或 claude");
  const paths = inspectOutputPath(cwd, agent, output);
  const fd = reservePrivateFile(paths.output);
  try {
    const record = inspectAgent(agent, paths.directory, cwd);
    writeReservedJson(fd, record);
    return record;
  } catch (error) {
    try {
      closeSync(fd);
    } catch {
      // 保留独占空文件，后续恢复必须使用新文件名。
    }
    throw error;
  }
}

function assertDate(value, label) {
  assertString(value, label);
  if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)) {
    fail(`${label} 时间格式无效`);
  }
  if (Number.isNaN(Date.parse(value))) fail(`${label} 时间无效`);
}

function assertContinuity(value, label) {
  if (!isObject(value)) fail(`${label} 必须是对象`);
  if (unknownKeys(value, CONTINUITY_KEYS).length > 0) fail(`${label} 含未知字段`);
  if (!CONTINUITY_KINDS.has(value.kind)) fail(`${label}.kind 无效`);
  for (const key of [
    "named_evidence",
    "original_process_active",
    "process_exited_before_resume",
    "same_persistent_id",
    "official_interface",
  ]) {
    if (typeof value[key] !== "boolean") fail(`${label}.${key} 必须是布尔值`);
  }
  if (value.evidence_ref !== null) assertSafeReference(value.evidence_ref, `${label}.evidence_ref`);
  if (value.kind === "none") {
    if (value.named_evidence || value.original_process_active || value.process_exited_before_resume || value.same_persistent_id || value.official_interface || value.evidence_ref !== null) {
      fail(`${label}.none 不能带会话证据`);
    }
  }
  if (value.kind === "fixture" && value.named_evidence) fail("fixture 不能是具名会话证据");
  if (value.original_process_active && value.process_exited_before_resume) {
    fail(`${label} 不能同时表示原进程活跃和已退出`);
  }
}

function assertInspectEvidence(value, label, product) {
  if (value === null) return;
  if (!isObject(value)) fail(`${label} 必须是对象或 null`);
  if (unknownKeys(value, INSPECT_KEYS).length > 0) fail(`${label} 含未知字段`);
  assertSafeReference(value.ref, `${label}.ref`);
  if (!INSPECT_STATUSES.has(value.status)) fail(`${label}.status 无效`);
  if (!Array.isArray(value.commands) || value.commands.length === 0) fail(`${label}.commands 必须是非空数组`);
  const statuses = [];
  for (const [index, command] of value.commands.entries()) {
    const commandLabel = `${label}.commands[${String(index)}]`;
    if (!isObject(command) || unknownKeys(command, COMMAND_KEYS).length > 0) fail(`${commandLabel} 无效`);
    if (!COMMAND_TYPES.has(command.type)) fail(`${commandLabel}.type 无效`);
    if (!COMMAND_STATUSES.has(command.status)) fail(`${commandLabel}.status 无效`);
    if (command.exit_code !== null && (!Number.isInteger(command.exit_code) || command.exit_code < 0)) fail(`${commandLabel}.exit_code 无效`);
    if (command.status === "passed") {
      if (command.exit_code !== 0 || command.reason !== null) fail(`${commandLabel} 成功状态与退出码/原因矛盾`);
    } else {
      if (command.status === "unavailable" && command.exit_code === 0) {
        fail(`${commandLabel} unavailable 状态不能使用 0 退出码`);
      }
      assertString(command.reason, `${commandLabel}.reason`);
      assertSafePublicText(command.reason, `${commandLabel}.reason`);
    }
    statuses.push(command.status);
  }
  const expectedCommandTypes = REQUIRED_COMMAND_TYPES.get(product);
  const actualCommandTypes = value.commands.map((command) => command.type);
  if (
    expectedCommandTypes === undefined ||
    actualCommandTypes.length !== expectedCommandTypes.length ||
    new Set(actualCommandTypes).size !== actualCommandTypes.length ||
    expectedCommandTypes.some((type) => !actualCommandTypes.includes(type))
  ) {
    fail(`${label}.commands 必须与 ${product} 的必需命令集合精确匹配且无重复`);
  }
  const expectedStatus = statuses.every((status) => status === "passed")
    ? "passed"
    : statuses.some((status) => status === "unavailable")
      ? "unavailable"
      : "unverified";
  if (value.status !== expectedStatus) fail(`${label}.status 与命令结果矛盾`);
}

function assertRow(row, index) {
  const label = `rows[${String(index)}]`;
  if (!isObject(row)) fail(`${label} 必须是对象`);
  if (unknownKeys(row, ROW_KEYS).length > 0) fail(`${label} 含未知字段`);
  if (!PRODUCTS.has(row.product)) fail(`${label}.product 无效`);
  if (!MODES.has(row.mode)) fail(`${label}.mode 无效`);
  const expectedProduct = row.mode.startsWith("codex-") ? "codex" : "claude";
  if (row.product !== expectedProduct) fail(`${label}.product 与 mode 矛盾`);
  if (row.version !== null) assertString(row.version, `${label}.version`);
  assertHostAlias(row.host_alias, `${label}.host_alias`);
  if (!ACCOUNT_ACCESS.has(row.account_access)) fail(`${label}.account_access 无效`);
  if (!Array.isArray(row.official_sources) || row.official_sources.length === 0) fail(`${label}.official_sources 必须是非空数组`);
  row.official_sources.forEach((source, sourceIndex) => assertOfficialSource(source, `${label}.official_sources[${String(sourceIndex)}]`, row.product));
  assertDate(row.checked_at, `${label}.checked_at`);
  if (!Array.isArray(row.candidate_capabilities) || row.candidate_capabilities.length === 0) fail(`${label}.candidate_capabilities 必须是非空数组`);
  if (new Set(row.candidate_capabilities).size !== row.candidate_capabilities.length || row.candidate_capabilities.some((capability) => !CAPABILITIES.has(capability))) {
    fail(`${label}.candidate_capabilities 含未知或重复能力`);
  }
  if (row.confirmed_capability !== null && !CAPABILITIES.has(row.confirmed_capability)) fail(`${label}.confirmed_capability 无效`);
  if (row.confirmed_capability !== null && !row.candidate_capabilities.includes(row.confirmed_capability)) {
    fail(`${label}.confirmed_capability 必须属于 candidate_capabilities`);
  }
  if (!EVIDENCE_TIERS.has(row.evidence_tier)) fail(`${label}.evidence_tier 无效`);
  if (!ROW_STATUSES.has(row.status)) fail(`${label}.status 无效`);
  if (!Array.isArray(row.blocking_reasons)) fail(`${label}.blocking_reasons 必须是数组`);
  row.blocking_reasons.forEach((reason, reasonIndex) => {
    assertString(reason, `${label}.blocking_reasons[${String(reasonIndex)}]`);
    assertSafePublicText(reason, `${label}.blocking_reasons[${String(reasonIndex)}]`);
  });
  assertString(row.next_verification, `${label}.next_verification`);
  assertSafePublicText(row.next_verification, `${label}.next_verification`);
  assertContinuity(row.continuity_evidence, `${label}.continuity_evidence`);
  assertInspectEvidence(row.inspect_evidence, label + ".inspect_evidence", row.product);
  if (row.inspect_evidence === null) {
    assertString(row.inspect_not_run_reason, `${label}.inspect_not_run_reason`);
    assertSafePublicText(row.inspect_not_run_reason, `${label}.inspect_not_run_reason`);
  } else if (row.inspect_not_run_reason !== null) {
    fail(`${label}.inspect_not_run_reason 必须为 null`);
  }
  for (const [key, value] of Object.entries(row)) {
    if (key === "official_sources") {
      continue;
    }
    if (typeof value === "string") assertSafePublicText(value, `${label}.${key}`);
  }

  if (row.status === "verified") {
    if (row.confirmed_capability === null || row.blocking_reasons.length > 0) fail(`${label} verified 状态必须有确认能力且不能有阻塞`);
    if (
      !["probe-session", "user-session"].includes(row.continuity_evidence.kind) ||
      !row.continuity_evidence.named_evidence ||
      row.continuity_evidence.evidence_ref === null
    ) {
      fail(`${label} verified 必须有具名真实连续性和非空 evidence_ref`);
    }
    if ((EVIDENCE_TIER_RANK.get(row.evidence_tier) ?? -1) < EVIDENCE_TIER_RANK.get("project-integration-build-passed")) {
      fail(`${label} verified 必须至少有项目集成构建证据`);
    }
    if (row.inspect_evidence !== null && row.inspect_evidence.status !== "passed") fail(`${label} 不能把失败 inspect 记为 verified`);
  } else {
    if (row.confirmed_capability !== null) fail(`${label} 未验证/阻塞状态的 confirmed_capability 必须为 null`);
    if (row.blocking_reasons.length === 0) fail(`${label} 未验证/阻塞状态必须写明阻塞`);
  }

  const continuity = row.continuity_evidence;
  if (row.confirmed_capability === "official-handoff") {
    if (!continuity.official_interface || !continuity.same_persistent_id) {
      fail(`${label} official-handoff 必须证明官方接口和同一持久 ID`);
    }
  }
  if (row.confirmed_capability === "resume-idle") {
    if (
      !continuity.named_evidence ||
      !continuity.official_interface ||
      !continuity.process_exited_before_resume ||
      continuity.original_process_active ||
      !continuity.same_persistent_id ||
      continuity.evidence_ref === null
    ) fail(`${label} resume-idle 必须证明原进程退出且续同一持久 ID`);
  }
  if (row.confirmed_capability === "live-control") {
    if (
      continuity.kind !== "user-session" ||
      !continuity.named_evidence ||
      !continuity.original_process_active ||
      continuity.process_exited_before_resume ||
      !continuity.same_persistent_id ||
      !continuity.official_interface
    ) {
      fail(`${label} live-control 必须有具名用户会话、活跃原进程、同一身份和官方接口证据`);
    }
  }
  if (continuity.kind === "fixture" && (row.status === "verified" || row.evidence_tier === "end-to-end-passed")) {
    fail(`${label} fixture 不能冒充端到端通过`);
  }
  if (row.evidence_tier === "end-to-end-passed" && (row.status !== "verified" || row.confirmed_capability === null || continuity.kind === "none" || continuity.kind === "fixture")) {
    fail(`${label} 端到端证据必须与 verified、确认能力和非 fixture 连续性证据一致`);
  }
  if (row.confirmed_capability === "live-control" && row.evidence_tier !== "end-to-end-passed") {
    fail(`${label} live-control 必须达到端到端证据档位`);
  }
}

export function checkMatrix(value) {
  if (!isObject(value)) fail("矩阵根必须是对象");
  if (unknownKeys(value, ROOT_KEYS).length > 0) fail("矩阵根含未知字段");
  if (value.schema_version !== MATRIX_SCHEMA_VERSION) fail("矩阵 schema_version 无效");
  assertDate(value.generated_at, "generated_at");
  if (value.preparation_gate !== "PASS") fail("preparation_gate 必须明确为 PASS 或在施工完成后重写矩阵");
  if (value.readiness_gate !== "A0_BROWSER_MATRIX_GREEN_FINAL_SOFTWARE_GATE_PENDING") fail("readiness_gate 不能伪造为最终软件收口");
  if (value.t0_connection_status !== "NOT_VERIFIED") fail("t0_connection_status 必须保持 NOT_VERIFIED");
  if (!Array.isArray(value.rows) || value.rows.length < REQUIRED_MODES.size) fail("矩阵缺少必需模式");
  assertSafePublicValue(value, "matrix");
  const seenModes = new Set();
  for (const [index, row] of value.rows.entries()) {
    assertRow(row, index);
    if (seenModes.has(row.mode)) fail("矩阵含重复模式");
    seenModes.add(row.mode);
  }
  for (const mode of REQUIRED_MODES) {
    if (!seenModes.has(mode)) fail(`矩阵缺少模式 ${mode}`);
  }
  return {
    status: "valid",
    schema_version: MATRIX_SCHEMA_VERSION,
    rows: value.rows.length,
    modes: [...seenModes].sort(),
    t0_connection_status: value.t0_connection_status,
  };
}

export function runCheck({ matrix, cwd = process.cwd() }) {
  assertString(matrix, "--matrix");
  let parsed;
  try {
    const source = readFileSync(resolve(cwd, matrix), "utf8");
    if (Buffer.byteLength(source, "utf8") > 2 * 1024 * 1024) fail("矩阵文件超过大小上限");
    parsed = JSON.parse(source);
  } catch (error) {
    if (error instanceof Error && error.message.includes("矩阵文件超过大小上限")) throw error;
    fail("无法读取或解析矩阵");
  }
  return checkMatrix(parsed);
}

function parseFlagArgs(args, command) {
  const result = {};
  for (let index = 0; index < args.length; ) {
    const token = args[index];
    const equalsIndex = token.indexOf("=");
    const flag = token.startsWith("--") && equalsIndex >= 2 ? token.slice(0, equalsIndex) : token;
    const inlineValue = token.startsWith("--") && equalsIndex >= 2 ? token.slice(equalsIndex + 1) : null;
    if (flag !== "--agent" && flag !== "--output" && flag !== "--matrix") fail(`未知参数 ${token}`);
    if ((command === "inspect" && flag !== "--agent" && flag !== "--output") || (command === "check" && flag !== "--matrix")) fail(`参数不适用于 ${command}`);
    const value = inlineValue ?? args[index + 1];
    if (value === undefined || value.length === 0 || (inlineValue === null && value.startsWith("-"))) fail(`${flag} 缺少参数值`);
    if (result[flag.slice(2)] !== undefined) fail(`${flag} 重复`);
    result[flag.slice(2)] = value;
    index += inlineValue === null ? 2 : 1;
  }
  return result;
}

function usage() {
  return [
    "用法:",
    "  node scripts/agent-connection-probe.mjs inspect --agent codex|claude --output <private-new-file>",
    "  node scripts/agent-connection-probe.mjs check --matrix <public-matrix>",
  ].join("\n");
}

function main(args) {
  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  const command = args[0];
  if (command !== "inspect" && command !== "check") fail(usage());
  const parsed = parseFlagArgs(args.slice(1), command);
  if (command === "inspect") {
    if (parsed.agent === undefined || parsed.output === undefined) fail(usage());
    const record = runInspect({ agent: parsed.agent, output: parsed.output });
    process.stdout.write(`${JSON.stringify({ status: record.conclusion, agent: record.agent })}\n`);
    return;
  }
  if (parsed.matrix === undefined) fail(usage());
  process.stdout.write(`${JSON.stringify(runCheck({ matrix: parsed.matrix }))}\n`);
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : "探测失败"}\n`);
    process.exitCode = 1;
  }
}
