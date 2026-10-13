#!/usr/bin/env node

import {
  closeSync,
  chmodSync,
  constants as fsConstants,
  copyFileSync,
  existsSync,
  fchmodSync,
  fstatSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "./windows-private-io.mjs";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { redactErrorMessage, redactPaths } from "./redact-paths.mjs";

const label = "com.octoooo.gateway";
const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDirectory, "..");
const templatePath = join(
  repositoryRoot,
  "deploy",
  "launchd",
  `${label}.plist.template`,
);
const agentPath = join(homedir(), "Library", "LaunchAgents", `${label}.plist`);
const domain = `gui/${String(process.getuid?.() ?? "")}`;

function nodeExecutable() {
  const explicit = process.env.OCTO_NODE_PATH;
  const candidates = [
    ...(explicit === undefined ? [] : [explicit]),
    ...(process.env.PATH ?? "")
      .split(delimiter)
      .filter((entry) => entry.length > 0)
      .map((entry) => join(entry, "node")),
    process.execPath,
  ];
  const selected = candidates.find((candidate) => isAbsolute(candidate) && existsSync(candidate));
  if (selected === undefined) throw new Error("找不到可供 launchd 使用的绝对 Node 路径");
  return selected;
}

function fail(message) {
  process.stderr.write(`${redactPaths(message)}\n`);
  process.exitCode = 1;
}

function xmlEscape(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function validatePath(value, name) {
  if (value.includes("\0") || value.includes("\n") || value.includes("\r")) {
    throw new Error(`${name} 含非法字符`);
  }
}

function renderPlist() {
  const nodePath = nodeExecutable();
  validatePath(repositoryRoot, "仓库路径");
  validatePath(nodePath, "Node 路径");
  const template = readFileSync(templatePath, "utf8");
  const rendered = template
    .replaceAll("__OCTOOOO_ROOT__", xmlEscape(repositoryRoot))
    .replaceAll("__NODE_PATH__", xmlEscape(nodePath));
  if (rendered.includes("__OCTOOOO_ROOT__") || rendered.includes("__NODE_PATH__")) {
    throw new Error("launchd 模板仍有未替换占位符");
  }
  return rendered;
}

function run(command, args, allowFailure = false) {
  const result = spawnSync(command, args, { encoding: "utf8" });
  if (result.status !== 0 && !allowFailure) {
    const detail = redactPaths((result.stderr || result.stdout || "未知错误").trim());
    throw new Error(`${command} 执行失败：${detail}`);
  }
  return result;
}

export function writeValidatedPlist(destination, replace, hooks = {}) {
  const {
    runCommand = run,
    randomSuffix = () => randomBytes(8).toString("hex"),
  } = hooks;
  const resolvedDestination = resolve(destination);
  validatePath(resolvedDestination, "plist 输出路径");
  if (existsSync(resolvedDestination) && !replace) {
    throw new Error("目标 plist 已存在；确认覆盖时追加 --replace");
  }
  mkdirSync(dirname(resolvedDestination), { recursive: true, mode: 0o700 });
  const temporary = `${resolvedDestination}.tmp-${String(process.pid)}-${randomSuffix()}`;
  let descriptor;
  try {
    descriptor = openSync(
      temporary,
      fsConstants.O_CREAT |
        fsConstants.O_EXCL |
        fsConstants.O_WRONLY |
        fsConstants.O_NOFOLLOW,
      0o600,
    );
    writeFileSync(descriptor, renderPlist(), { encoding: "utf8" });
    fchmodSync(descriptor, 0o600);
    const metadata = fstatSync(descriptor);
    if (
      !metadata.isFile() ||
      metadata.nlink !== 1 ||
      (metadata.mode & 0o777) !== 0o600
    ) {
      throw new Error("临时 plist 文件不安全");
    }
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = undefined;
    runCommand("/usr/bin/plutil", ["-lint", temporary]);
    renameSync(temporary, resolvedDestination);
  } catch (error) {
    if (descriptor !== undefined) {
      let closeError;
      try {
        closeSync(descriptor);
      } catch (caught) {
        closeError = caught;
      }
      if (closeError !== undefined) {
        throw new AggregateError(
          [error, new Error("临时 plist 关闭失败", { cause: closeError })],
          "plist 写入失败",
          { cause: error },
        );
      }
    }
    throw error;
  }
  return resolvedDestination;
}

function requireInstallInputs() {
  const required = [".env", "dist/index.js", "devices.yaml", "node_modules"];
  for (const relative of required) {
    if (!existsSync(join(repositoryRoot, relative))) {
      throw new Error(`缺少 ${relative}；先按 runbook 完成依赖安装、配置与构建`);
    }
  }
  for (const relative of [
    ".env",
    "data",
    "data/octoooo.sqlite",
    "logs",
    "logs/events.jsonl",
    "backups",
  ]) {
    const localPath = join(repositoryRoot, relative);
    if (existsSync(localPath) && (statSync(localPath).mode & 0o077) !== 0) {
      throw new Error(`${relative} 权限过宽；文件应为 600，目录应为 700`);
    }
  }
}

function defaultPreflight() {
  const preflightPath = join(repositoryRoot, "dist/preflight.js");
  if (!existsSync(preflightPath)) {
    throw new Error("缺少 dist/preflight.js；先 pnpm build 再安装 launchd");
  }
  const args = [
    preflightPath,
    "--require-build",
    "--env-file",
    join(repositoryRoot, ".env"),
  ];
  const result = spawnSync(process.execPath, args, {
    cwd: repositoryRoot,
    env: process.env,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    const detail = redactPaths((result.stderr || result.stdout || "preflight 失败").trim());
    throw new Error(`preflight 未通过，已中止 launchd 安装：${detail}`);
  }
}

export function install(replace, hooks = {}) {
  const {
    platform = process.platform,
    preflight = defaultPreflight,
    ensureInputs = requireInstallInputs,
    mkdir = mkdirSync,
    chmod = chmodSync,
    exists = existsSync,
    copyFile = copyFileSync,
    writePlist = writeValidatedPlist,
    runCommand = run,
    destination = agentPath,
    launchdDomain = domain,
    stdout = process.stdout,
  } = hooks;
  if (platform !== "darwin") {
    throw new Error("launchd 安装只支持 macOS");
  }
  preflight(replace);
  ensureInputs();
  const logDirectory = join(repositoryRoot, "logs");
  mkdir(logDirectory, { recursive: true, mode: 0o700 });
  chmod(logDirectory, 0o700);
  if (exists(destination) && replace) {
    const suffix = new Date().toISOString().replaceAll(/[-:.]/g, "");
    copyFile(destination, `${destination}.backup-${suffix}`);
  }
  writePlist(destination, replace);
  runCommand("/bin/launchctl", ["bootout", launchdDomain, destination], true);
  runCommand("/bin/launchctl", ["bootstrap", launchdDomain, destination]);
  runCommand("/bin/launchctl", ["kickstart", "-k", `${launchdDomain}/${label}`]);
  stdout.write(`${JSON.stringify({ status: "installed", label })}\n`);
}

function uninstall() {
  if (process.platform !== "darwin") {
    throw new Error("launchd 卸载只支持 macOS");
  }
  run("/bin/launchctl", ["bootout", domain, agentPath], true);
  rmSync(agentPath, { force: true });
  process.stdout.write(`${JSON.stringify({ status: "uninstalled", label })}\n`);
}

function start() {
  if (process.platform !== "darwin") {
    throw new Error("launchd 启动只支持 macOS");
  }
  if (!existsSync(agentPath)) throw new Error("缺少 LaunchAgent plist；先执行 install");
  run("/bin/launchctl", ["bootstrap", domain, agentPath]);
  run("/bin/launchctl", ["kickstart", "-k", `${domain}/${label}`]);
  process.stdout.write(`${JSON.stringify({ status: "started", label })}\n`);
}

function stop() {
  if (process.platform !== "darwin") {
    throw new Error("launchd 停止只支持 macOS");
  }
  run("/bin/launchctl", ["bootout", domain, agentPath]);
  process.stdout.write(`${JSON.stringify({ status: "stopped", label })}\n`);
}

function restart() {
  if (process.platform !== "darwin") {
    throw new Error("launchd 重启只支持 macOS");
  }
  run("/bin/launchctl", ["kickstart", "-k", `${domain}/${label}`]);
  process.stdout.write(`${JSON.stringify({ status: "restarted", label })}\n`);
}

export function summarizeLaunchdStatus(stdout, exitStatus) {
  if (exitStatus !== 0) {
    return { status: "missing", label };
  }
  const pidMatch = /\bpid\s*=\s*(\d+)/.exec(stdout);
  const stateMatch = /\bstate\s*=\s*([A-Za-z0-9_-]+)/.exec(stdout);
  const pid = pidMatch === null ? undefined : Number(pidMatch[1]);
  return {
    status: "loaded",
    label,
    running: pid !== undefined && pid > 0,
    ...(pid === undefined ? {} : { pid }),
    ...(stateMatch === null ? {} : { state: stateMatch[1] }),
  };
}

function status() {
  if (process.platform !== "darwin") {
    throw new Error("launchd 状态查询只支持 macOS");
  }
  const result = run("/bin/launchctl", ["print", `${domain}/${label}`], true);
  if (result.status !== 0) {
    throw new Error("launchd 中未找到 Octoooo gateway");
  }
  process.stdout.write(`${JSON.stringify(summarizeLaunchdStatus(result.stdout, 0))}\n`);
}

function isCli() {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  return import.meta.url === pathToFileURL(resolve(entry)).href;
}

if (isCli()) {
  try {
    const [command, destination, flag] = process.argv.slice(2);
    const replace = destination === "--replace" || flag === "--replace";
    if (command === "render" && destination !== undefined && destination !== "--replace") {
      writeValidatedPlist(destination, replace);
      process.stdout.write(`${JSON.stringify({ status: "rendered" })}\n`);
    } else if (command === "install") {
      install(replace);
    } else if (command === "uninstall") {
      uninstall();
    } else if (command === "start") {
      start();
    } else if (command === "stop") {
      stop();
    } else if (command === "restart") {
      restart();
    } else if (command === "status") {
      status();
    } else {
      throw new Error(
        "用法: pnpm launchd render <output> [--replace] | install [--replace] | start | stop | restart | status | uninstall",
      );
    }
  } catch (error) {
    fail(redactErrorMessage(error, "未知 launchd 错误"));
  }
}
