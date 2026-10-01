#!/usr/bin/env node
import { pathToFileURL } from "node:url";

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { redactErrorMessage } from "./redact-paths.mjs";

export const DEVICE_EVIDENCE_SCHEMA_VERSION = "1.0.0";

const ROOT_KEYS = new Set(["schema_version", "devices"]);
const DEVICE_KEYS = new Set([
  "class",
  "kind",
  "device_id",
  "browser",
  "pairing",
  "visible",
  "read",
  "reply",
  "offline_sync",
  "ntfy_ack",
  "observed_at",
  "evidence_path",
]);
const SECRET_KEYS = new Set([
  "token",
  "token_hash",
  "topic",
  "secret",
  "password",
  "access_token",
  "callback_secret",
]);
const CHECK_FIELDS = [
  "pairing",
  "visible",
  "read",
  "reply",
  "offline_sync",
  "ntfy_ack",
];
const CLASSES = new Set(["automated", "physical"]);
const KINDS = new Set([
  "web-surface",
  "mac-notification",
  "ntfy-mobile",
  "tab5",
  "other",
]);
const BROWSERS = new Set(["chromium", "firefox", "safari", "webkit", "none"]);
const STATUSES = new Set(["pass", "fail", "warning", "skipped"]);
const DEVICE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}$/;
const OBSERVED_AT_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const IPV4 =
  /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/;
const IPV6 = /\b(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{0,4}\b|\b(?:[0-9a-f]{1,4}:){1,7}:/i;
const TAILNET = /\.ts\.net\b|tailscale|tailnet/i;
const ABSOLUTE_HOME = /(?:^|[\s"'=])(?:\/(?:Users|home|root)\/|[A-Za-z]:\\)/;
const CREDENTIAL_LIKE = /[A-Za-z0-9_-]{32,}/;
const PROVIDER_PREFIX =
  /(?:glpat-|github_pat_|ghp_|gho_|ghu_|ghs_|ghr_|xox[a-z]-|sk-live-|sk-test-|sk-proj-|ntfy-)[A-Za-z0-9_-]+/i;
const TOKEN_TOPIC_SENTINEL = /token|topic|secret|passwd|password|hash/i;
const EVIDENCE_PATH_PATTERN =
  /^docs\/review\/[a-zA-Z0-9][a-zA-Z0-9._/-]*\.(md|json|txt)$/;
const MARKDOWN_STATUS = {
  pass: "✅",
  fail: "❌",
  warning: "⚠️",
  skipped: "⏭",
};

function fail(message) {
  throw new Error(message);
}

function unknownKeys(value, allowed) {
  return Object.keys(value).filter((key) => !allowed.has(key));
}

function assertNoSecretKeys(value, path) {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertNoSecretKeys(entry, `${path}/${String(index)}`));
    return;
  }
  if (typeof value !== "object" || value === null) return;
  for (const [key, nested] of Object.entries(value)) {
    if (SECRET_KEYS.has(key)) {
      fail("输入含未知或敏感字段");
    }
    assertNoSecretKeys(nested, `${path}/${key}`);
  }
}

function assertSafeText(value, label) {
  if (typeof value !== "string") return;
  if (IPV4.test(value) || IPV6.test(value) || TAILNET.test(value) || ABSOLUTE_HOME.test(value)) {
    fail(`${label} 含禁止出现的地址或路径`);
  }
  if (value.includes("://") && !value.startsWith("urn:")) {
    fail(`${label} 含禁止出现的 URL`);
  }
  if (
    CREDENTIAL_LIKE.test(value) ||
    TOKEN_TOPIC_SENTINEL.test(value) ||
    (label !== "kind" && PROVIDER_PREFIX.test(value))
  ) {
    fail(`${label} 含禁止出现的敏感值`);
  }
}

function assertSafeEvidenceValue(value) {
  if (typeof value !== "string") return;
  if (IPV4.test(value) || IPV6.test(value) || TAILNET.test(value)) {
    fail("evidence_path 含禁止出现的地址或路径");
  }
  if (
    EVIDENCE_PATH_PATTERN.test(value) &&
    (CREDENTIAL_LIKE.test(value) || TOKEN_TOPIC_SENTINEL.test(value) || PROVIDER_PREFIX.test(value))
  ) {
    fail("evidence_path 含禁止出现的敏感值");
  }
}

function assertSafeEvidencePath(value) {
  if (typeof value !== "string" || value.length === 0) {
    fail("evidence_path 必须是仓库相对路径");
  }
  if (
    isAbsolute(value) ||
    value.startsWith("~") ||
    value.includes("\\") ||
    value.split("/").some((part) => part === ".." || part === "") ||
    value.startsWith("/") ||
    !EVIDENCE_PATH_PATTERN.test(value)
  ) {
    fail("evidence_path 必须是安全的仓库相对路径");
  }
}

function escapeMarkdownCell(value) {
  return value.replaceAll("\\", "\\\\").replaceAll("|", "\\|").replaceAll("\n", " ");
}

function statusMark(status) {
  return MARKDOWN_STATUS[status] ?? status;
}

function normalizeDevice(raw) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    fail("devices 项必须是对象");
  }
  const extra = unknownKeys(raw, DEVICE_KEYS);
  if (extra.length > 0) {
    fail("输入含未知或敏感字段");
  }
  const record = {
    class: raw.class,
    kind: raw.kind,
    device_id: raw.device_id,
    browser: raw.browser,
    pairing: raw.pairing,
    visible: raw.visible,
    read: raw.read,
    reply: raw.reply,
    offline_sync: raw.offline_sync,
    ntfy_ack: raw.ntfy_ack,
    observed_at: raw.observed_at,
    evidence_path: raw.evidence_path,
  };
  if (!CLASSES.has(record.class)) fail("class 无效");
  if (!KINDS.has(record.kind)) fail("kind 无效");
  if (typeof record.device_id !== "string" || !DEVICE_ID_PATTERN.test(record.device_id)) {
    fail("device_id 无效");
  }
  if (!BROWSERS.has(record.browser)) fail("browser 无效");
  for (const field of CHECK_FIELDS) {
    if (!STATUSES.has(record[field])) fail(`${field} 状态无效`);
  }
  if (typeof record.observed_at !== "string" || !OBSERVED_AT_PATTERN.test(record.observed_at)) {
    fail("observed_at 无效");
  }
  assertSafeEvidenceValue(record.evidence_path);
  assertSafeEvidencePath(record.evidence_path);
  for (const [key, value] of Object.entries(record)) {
    if (key === "observed_at" || key === "evidence_path") continue;
    assertSafeText(value, key);
  }
  let physicalPassForced = false;
  if (record.class === "physical") {
    const next = { ...record };
    for (const field of CHECK_FIELDS) {
      if (next[field] === "pass") {
        next[field] = "warning";
        physicalPassForced = true;
      }
    }
    if (physicalPassForced) {
      next.physical_pass_forced_warning = true;
    }
    return next;
  }
  return record;
}

function renderMarkdown(summary) {
  const rows = (devices) =>
    devices
      .map(
        (device) =>
          `| ${escapeMarkdownCell(device.device_id)} | ${escapeMarkdownCell(device.kind)} | ${escapeMarkdownCell(device.browser)} | ${statusMark(device.pairing)} | ${statusMark(device.visible)} | ${statusMark(device.read)} | ${statusMark(device.reply)} | ${statusMark(device.offline_sync)} | ${statusMark(device.ntfy_ack)} | ${escapeMarkdownCell(device.observed_at)} | ${escapeMarkdownCell(device.evidence_path)} |`,
      )
      .join("\n");
  return [
    "# 跨设备验收摘要",
    "",
    "自动化证据与物理设备证据分开记录。物理项默认且必须保持 ⚠️，helper 不会写成 ✅。",
    "",
    "## 自动证据",
    "",
    "| device_id | kind | browser | pairing | visible | read | reply | offline_sync | ntfy_ack | observed_at | evidence_path |",
    "|---|---|---|---|---|---|---|---|---|---|---|",
    rows(summary.automated) || "| （无） | | | | | | | | | | |",
    "",
    "## 物理证据",
    "",
    "| device_id | kind | browser | pairing | visible | read | reply | offline_sync | ntfy_ack | observed_at | evidence_path |",
    "|---|---|---|---|---|---|---|---|---|---|---|",
    rows(summary.physical) || "| （无） | | | | | | | | | | |",
    "",
  ].join("\n");
}

export function parseDeviceEvidenceArgs(args) {
  const result = {};
  for (let index = 0; index < args.length; ) {
    const token = args[index];
    if (token === "--") {
      index += 1;
      continue;
    }
    const equals = token.indexOf("=");
    if (token.startsWith("--") && equals >= 2) {
      const flag = token.slice(0, equals);
      const value = token.slice(equals + 1);
      if (flag !== "--input" && flag !== "--output") fail(`未知参数 ${flag}`);
      if (value.length === 0) fail(`${flag} 缺少参数值`);
      if (flag === "--input") result.input = value;
      else result.output = value;
      index += 1;
      continue;
    }
    if (token === "--input" || token === "--output") {
      const value = args[index + 1];
      if (value === undefined || value.startsWith("-")) fail(`${token} 缺少参数值`);
      if (token === "--input") result.input = value;
      else result.output = value;
      index += 2;
      continue;
    }
    fail(`未知参数 ${token}`);
  }
  if (result.input === undefined || result.output === undefined) {
    fail("用法: pnpm evidence:devices -- --input <json> --output <dir>");
  }
  return { input: result.input, output: result.output };
}

export function runDeviceEvidence(options) {
  const cwd = options.cwd ?? process.cwd();
  const inputPath = resolve(cwd, options.input);
  const outputDir = resolve(cwd, options.output);
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(inputPath, "utf8"));
  } catch (error) {
    fail(redactErrorMessage(error, "无法读取证据输入"));
  }
  assertNoSecretKeys(parsed, "");
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    fail("输入必须是对象");
  }
  if (unknownKeys(parsed, ROOT_KEYS).length > 0) fail("输入含未知或敏感字段");
  if (parsed.schema_version !== DEVICE_EVIDENCE_SCHEMA_VERSION) {
    fail("schema_version 无效");
  }
  if (!Array.isArray(parsed.devices) || parsed.devices.length === 0) {
    fail("devices 必须是非空数组");
  }
  const devices = parsed.devices.map((device) => normalizeDevice(device));
  const summary = {
    schema_version: DEVICE_EVIDENCE_SCHEMA_VERSION,
    automated: devices.filter((device) => device.class === "automated"),
    physical: devices.filter((device) => device.class === "physical"),
  };
  mkdirSync(outputDir, { recursive: true, mode: 0o700 });
  const jsonName = "summary.json";
  const mdName = "summary.md";
  writeFileSync(resolve(outputDir, jsonName), `${JSON.stringify(summary, null, 2)}\n`, {
    mode: 0o600,
  });
  writeFileSync(resolve(outputDir, mdName), renderMarkdown(summary), { mode: 0o600 });
  return summary;
}

function main() {
  const parsed = parseDeviceEvidenceArgs(process.argv.slice(2));
  runDeviceEvidence(parsed);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${redactErrorMessage(error, "证据生成失败")}\n`);
    process.exitCode = 1;
  }
}
