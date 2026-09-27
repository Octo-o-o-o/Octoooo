#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  closeSync,
  fchmodSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from "./windows-private-io.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MANIFEST_NAME = "octoooo-build-manifest.json";
const SCHEMA_VERSION = "1.0.0";
const USAGE =
  "用法: node scripts/firmware-manifest.mjs --stage <p4-stage1|p4-stage2|c6> --build-dir <repo-relative-dir> [--evidence]";

const STAGE_SPECS = Object.freeze({
  "p4-stage1": Object.freeze({
    projectName: "octoooo_tab5",
    target: "esp32p4",
    binaryName: "octoooo_tab5.bin",
    lockPath: "firmware/tab5/dependencies.lock",
    profile: "minimal",
  }),
  "p4-stage2": Object.freeze({
    projectName: "octoooo_tab5",
    target: "esp32p4",
    binaryName: "octoooo_tab5.bin",
    lockPath: "firmware/tab5/dependencies.lock",
    profile: "full",
  }),
  c6: Object.freeze({
    projectName: "octoooo_tab5_c6",
    target: "esp32c6",
    binaryName: "octoooo_tab5_c6.bin",
    lockPath: "firmware/tab5/coprocessor/dependencies.lock",
    profile: "coprocessor",
  }),
});

const SENSITIVE_KEY =
  /ssid|password|passphrase|secret|token|topic|callback|url|tailnet|hostname|sdkconfig/i;
const IPV4 =
  /\b(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}\b/g;

class SafeManifestError extends Error {}

function fail(message) {
  throw new SafeManifestError(message);
}

export function parseFirmwareManifestArgs(argv) {
  if (!Array.isArray(argv)) {
    fail(USAGE);
  }

  let stage;
  let buildDir;
  let evidence = false;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--stage") {
      if (stage !== undefined) {
        fail("重复参数: --stage");
      }
      const value = argv[index + 1];
      if (typeof value !== "string" || value.startsWith("--")) {
        fail("缺少参数: --stage");
      }
      if (!(value in STAGE_SPECS)) {
        fail("无效参数: --stage");
      }
      stage = value;
      index += 1;
      continue;
    }
    if (argument === "--build-dir") {
      if (buildDir !== undefined) {
        fail("重复参数: --build-dir");
      }
      const value = argv[index + 1];
      if (typeof value !== "string" || value.startsWith("--")) {
        fail("缺少参数: --build-dir");
      }
      if (value.length === 0) {
        fail("无效参数: --build-dir");
      }
      buildDir = value;
      index += 1;
      continue;
    }
    if (argument === "--evidence") {
      if (evidence) {
        fail("重复参数: --evidence");
      }
      evidence = true;
      continue;
    }
    if (typeof argument === "string" && argument.startsWith("--")) {
      fail("未知参数");
    }
    fail("多余参数");
  }

  if (stage === undefined || buildDir === undefined) {
    fail(USAGE);
  }
  return { stage, buildDir, evidence };
}

function isSensitiveString(value) {
  if (/(?:https?|wss?):\/\//i.test(value) || /file:\/\//i.test(value)) {
    return true;
  }
  if (/(?:^|[\s"'(=])\/(?!\/)/.test(value)) {
    return true;
  }
  if (/(?:^|[^A-Za-z0-9])[A-Za-z]:[\\/]/.test(value)) {
    return true;
  }
  if (/(?:^|[^\\])\\\\[^\\\s]+[\\/]/.test(value)) {
    return true;
  }
  if (/\b(?:[A-Za-z0-9-]+\.)+ts\.net\b/i.test(value)) {
    return true;
  }
  for (const match of value.matchAll(IPV4)) {
    const firstOctet = Number(match[0].split(".")[0]);
    if (firstOctet !== 127) {
      return true;
    }
  }
  return false;
}

export function assertSafeEvidence(value) {
  const seen = new WeakSet();

  function visit(node) {
    if (typeof node === "string") {
      if (isSensitiveString(node)) {
        fail("evidence 含敏感值");
      }
      return;
    }
    if (node === null || typeof node !== "object") {
      return;
    }
    if (seen.has(node)) {
      return;
    }
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) {
        visit(item);
      }
      return;
    }
    for (const [key, child] of Object.entries(node)) {
      if (SENSITIVE_KEY.test(key)) {
        fail("evidence 含敏感字段");
      }
      visit(child);
    }
  }

  visit(value);
}

function statWithoutPath(filePath, label) {
  try {
    return lstatSync(filePath);
  } catch {
    fail(`${label} 不存在`);
  }
}

function realpathWithoutPath(filePath, label) {
  try {
    return realpathSync(filePath);
  } catch {
    fail(`${label} 路径无效`);
  }
}

function assertInside(repoRoot, candidate, label) {
  const relativePath = path.relative(repoRoot, candidate);
  if (
    path.isAbsolute(relativePath) ||
    relativePath.split(path.sep).includes("..")
  ) {
    fail(`${label} 路径越界`);
  }
}

function resolveRepoRoot(repoRoot) {
  const candidate = path.resolve(
    repoRoot ?? path.dirname(fileURLToPath(import.meta.url)),
    repoRoot === undefined ? ".." : ".",
  );
  const metadata = statWithoutPath(candidate, "repo");
  if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
    fail("repo 路径无效");
  }
  return realpathWithoutPath(candidate, "repo");
}

function resolveBuildDirectory(repoRoot, buildDir) {
  if (typeof buildDir !== "string" || buildDir.length === 0) {
    fail("build directory 路径无效");
  }
  const candidate = path.resolve(repoRoot, buildDir);
  const metadata = statWithoutPath(candidate, "build directory");
  if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
    fail("build directory 路径无效");
  }
  const real = realpathWithoutPath(candidate, "build directory");
  assertInside(repoRoot, real, "build directory");
  return real;
}

function resolveInputFile(repoRoot, filePath, label) {
  const metadata = statWithoutPath(filePath, label);
  if (metadata.isSymbolicLink() || !metadata.isFile()) {
    fail(`${label} 文件无效`);
  }
  const real = realpathWithoutPath(filePath, label);
  assertInside(repoRoot, real, label);
  return real;
}

function toRepoRelative(repoRoot, filePath, label) {
  assertInside(repoRoot, filePath, label);
  const relativePath = path.relative(repoRoot, filePath);
  if (relativePath === "") {
    fail(`${label} 路径无效`);
  }
  return relativePath.split(path.sep).join("/");
}

function readJson(filePath, label) {
  let raw;
  try {
    raw = readFileSync(filePath, "utf8");
    return JSON.parse(raw);
  } catch {
    fail(`${label} JSON 无效`);
  }
}

function sha256(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

function expectConfig(config, key, expected) {
  if (config[key] !== expected) {
    fail("config 与 stage 不匹配");
  }
}

function validateProjectDescription(description, spec) {
  if (
    description.project_name !== spec.projectName ||
    description.target !== spec.target ||
    description.app_bin !== spec.binaryName ||
    typeof description.git_revision !== "string"
  ) {
    fail("project description 与 stage 不匹配");
  }
  return description.git_revision.replace(/^v/, "");
}

function summarizeConfig(config, spec, idfVersion) {
  expectConfig(config, "IDF_TARGET", spec.target);
  expectConfig(config, "IDF_INIT_VERSION", idfVersion);
  expectConfig(config, "ESP32P4_TAB5_C6_BOARD", true);
  expectConfig(config, "BT_ENABLED", false);

  if (spec.target === "esp32p4") {
    expectConfig(
      config,
      "OCTO_UI_STAGE_MINIMAL",
      spec.profile === "minimal",
    );
    expectConfig(config, "OCTO_UI_STAGE_FULL", spec.profile === "full");
    expectConfig(config, "ESP_HOSTED_HOST_TRANSPORT_BUS_SDIO", true);
    expectConfig(config, "ESP_HOSTED_HOST_FEAT_RPC", true);
    expectConfig(config, "ESP_HOSTED_HOST_FEAT_RPC_EXT_V2", true);
    expectConfig(config, "ESP_HOSTED_HOST_FEAT_WIFI", true);
    expectConfig(config, "ESP_HOSTED_SDIO_RESET_ACTIVE_LOW", true);
    return {
      profile: spec.profile,
      board: "tab5-p4-c6",
      transport: "sdio",
      rpc: { enabled: true, protocol: "v2" },
      wireless: true,
      bluetooth: false,
      reset: {
        gpio: config.ESP_HOSTED_HOST_RESET_GPIO,
        active_high: false,
      },
      sdio: {
        slot: config.ESP_HOSTED_HOST_SDIO_SLOT,
        bus_width: config.ESP_HOSTED_HOST_SDIO_BUS_WIDTH,
        clock_khz: config.ESP_HOSTED_HOST_SDIO_CLK_KHZ,
        pins: {
          clock: config.ESP_HOSTED_HOST_SDIO_PIN_CLK,
          command: config.ESP_HOSTED_HOST_SDIO_PIN_CMD,
          data: [
            config.ESP_HOSTED_HOST_SDIO_PIN_D0,
            config.ESP_HOSTED_HOST_SDIO_PIN_D1,
            config.ESP_HOSTED_HOST_SDIO_PIN_D2,
            config.ESP_HOSTED_HOST_SDIO_PIN_D3,
          ],
        },
      },
    };
  }

  expectConfig(config, "ESP_HOSTED_CP_FOR_MCU", true);
  expectConfig(config, "EH_TRANSPORT_CP_SDIO", true);
  expectConfig(config, "EH_TRANSPORT_CP_SDIO_MODE_SW_AGGR", true);
  expectConfig(config, "EH_TRANSPORT_CP_SDIO_HIGH_SPEED", true);
  expectConfig(config, "ESP_HOSTED_CP_RPC_V2", true);
  expectConfig(config, "ESP_HOSTED_CP_FEAT_WIFI", true);
  return {
    profile: spec.profile,
    board: "tab5-p4-c6",
    transport: "sdio",
    aggregation: "software",
    high_speed: true,
    rpc: { enabled: true, protocol: "v2" },
    wireless: true,
    bluetooth: false,
  };
}

function normalizeTimestamp(now) {
  let value = typeof now === "function" ? now() : now;
  if (value === undefined) {
    value = new Date();
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    fail("UTC 时间无效");
  }
  return date.toISOString();
}

function resolveGitState(repoRoot, gitState) {
  if (gitState !== undefined) {
    if (
      gitState === null ||
      typeof gitState !== "object" ||
      typeof gitState.commit !== "string" ||
      !/^[0-9a-f]{40}$/i.test(gitState.commit) ||
      typeof gitState.dirty !== "boolean"
    ) {
      fail("git 状态无效");
    }
    return { commit: gitState.commit.toLowerCase(), dirty: gitState.dirty };
  }

  try {
    const commit = execFileSync(
      "git",
      ["-C", repoRoot, "rev-parse", "HEAD"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
    const status = execFileSync(
      "git",
      ["-C", repoRoot, "status", "--porcelain"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    if (!/^[0-9a-f]{40}$/i.test(commit)) {
      fail("git 状态无效");
    }
    return { commit: commit.toLowerCase(), dirty: status.length > 0 };
  } catch (error) {
    if (error instanceof SafeManifestError) {
      throw error;
    }
    fail("git 状态读取失败");
  }
}

function writeManifestAtomically(buildDirectory, manifest, hooks = {}) {
  const rename = hooks.renameSync ?? renameSync;
  const destination = path.join(buildDirectory, MANIFEST_NAME);
  const temporary = path.join(
    buildDirectory,
    `.${MANIFEST_NAME}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`,
  );
  let descriptor;
  try {
    descriptor = openSync(temporary, "wx", 0o600);
    writeFileSync(descriptor, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
    fchmodSync(descriptor, 0o600);
    const metadata = fstatSync(descriptor);
    if (
      !metadata.isFile() ||
      metadata.nlink !== 1 ||
      (metadata.mode & 0o777) !== 0o600
    ) {
      throw new Error("manifest 临时文件不安全");
    }
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = undefined;
    rename(temporary, destination);
  } catch {
    if (descriptor !== undefined) {
      try {
        closeSync(descriptor);
      } catch {
        // Best-effort cleanup after an atomic-write failure.
      }
    }
    fail("manifest 写入失败");
  }
}

export function runFirmwareManifest({
  repoRoot,
  buildDir,
  stage,
  evidence = false,
  now,
  gitState,
  writeHooks,
}) {
  const spec = STAGE_SPECS[stage];
  if (spec === undefined) {
    fail("无效参数: --stage");
  }
  const resolvedRepoRoot = resolveRepoRoot(repoRoot);
  const buildDirectory = resolveBuildDirectory(resolvedRepoRoot, buildDir);
  const descriptionPath = resolveInputFile(
    resolvedRepoRoot,
    path.join(buildDirectory, "project_description.json"),
    "project description",
  );
  const configPath = resolveInputFile(
    resolvedRepoRoot,
    path.join(buildDirectory, "config", "sdkconfig.json"),
    "config",
  );
  const binaryPath = resolveInputFile(
    resolvedRepoRoot,
    path.join(buildDirectory, spec.binaryName),
    "binary",
  );
  const lockPath = resolveInputFile(
    resolvedRepoRoot,
    path.resolve(resolvedRepoRoot, spec.lockPath),
    "dependencies lock",
  );

  const description = readJson(descriptionPath, "project description");
  const idfVersion = validateProjectDescription(description, spec);
  const config = readJson(configPath, "config");
  const configSummary = summarizeConfig(config, spec, idfVersion);
  const binaryMetadata = statSync(binaryPath);
  const manifest = {
    schema_version: SCHEMA_VERSION,
    created_at: normalizeTimestamp(now),
    git: resolveGitState(resolvedRepoRoot, gitState),
    esp_idf: { version: idfVersion },
    target: spec.target,
    stage,
    binary: {
      path: toRepoRelative(resolvedRepoRoot, binaryPath, "binary"),
      size_bytes: binaryMetadata.size,
      sha256: sha256(binaryPath),
    },
    dependencies_lock: {
      path: toRepoRelative(resolvedRepoRoot, lockPath, "dependencies lock"),
      sha256: sha256(lockPath),
    },
    config: configSummary,
  };

  assertSafeEvidence(manifest);
  if (!evidence) {
    writeManifestAtomically(buildDirectory, manifest, writeHooks);
  }
  return manifest;
}

function relativeManifestPath(repoRoot, buildDir) {
  const resolvedRepoRoot = resolveRepoRoot(repoRoot);
  const buildDirectory = resolveBuildDirectory(resolvedRepoRoot, buildDir);
  return path.posix.join(
    toRepoRelative(resolvedRepoRoot, buildDirectory, "build directory"),
    MANIFEST_NAME,
  );
}

function cliErrorMessage(error) {
  return error instanceof SafeManifestError
    ? error.message
    : "firmware manifest 生成失败";
}

function main() {
  try {
    const args = parseFirmwareManifestArgs(process.argv.slice(2));
    const manifest = runFirmwareManifest(args);
    const output = args.evidence
      ? manifest
      : {
          schema_version: manifest.schema_version,
          stage: manifest.stage,
          target: manifest.target,
          manifest_path: relativeManifestPath(undefined, args.buildDir),
        };
    process.stdout.write(`${JSON.stringify(output)}\n`);
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ error: cliErrorMessage(error) })}\n`);
    process.exitCode = 1;
  }
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
