#!/usr/bin/env node

import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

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
  process.stderr.write(`${message}\n`);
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
    const detail = (result.stderr || result.stdout || "未知错误").trim();
    throw new Error(`${command} 执行失败：${detail}`);
  }
  return result;
}

function writeValidatedPlist(destination, replace) {
  const resolvedDestination = resolve(destination);
  validatePath(resolvedDestination, "plist 输出路径");
  if (existsSync(resolvedDestination) && !replace) {
    throw new Error(`${resolvedDestination} 已存在；确认覆盖时追加 --replace`);
  }
  mkdirSync(dirname(resolvedDestination), { recursive: true, mode: 0o700 });
  const temporary = `${resolvedDestination}.tmp-${String(process.pid)}`;
  writeFileSync(temporary, renderPlist(), { encoding: "utf8", mode: 0o600 });
  try {
    run("/usr/bin/plutil", ["-lint", temporary]);
    renameSync(temporary, resolvedDestination);
    chmodSync(resolvedDestination, 0o600);
  } catch (error) {
    rmSync(temporary, { force: true });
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

function install(replace) {
  if (process.platform !== "darwin") {
    throw new Error("launchd 安装只支持 macOS");
  }
  requireInstallInputs();
  const logDirectory = join(repositoryRoot, "logs");
  mkdirSync(logDirectory, { recursive: true, mode: 0o700 });
  chmodSync(logDirectory, 0o700);
  if (existsSync(agentPath) && replace) {
    const suffix = new Date().toISOString().replaceAll(/[-:.]/g, "");
    copyFileSync(agentPath, `${agentPath}.backup-${suffix}`);
  }
  writeValidatedPlist(agentPath, replace);
  run("/bin/launchctl", ["bootout", domain, agentPath], true);
  run("/bin/launchctl", ["bootstrap", domain, agentPath]);
  run("/bin/launchctl", ["kickstart", "-k", `${domain}/${label}`]);
  process.stdout.write(
    `${JSON.stringify({ status: "installed", label, plist: agentPath })}\n`,
  );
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
  if (!existsSync(agentPath)) throw new Error(`缺少 ${agentPath}；先执行 install`);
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

function status() {
  if (process.platform !== "darwin") {
    throw new Error("launchd 状态查询只支持 macOS");
  }
  const result = run("/bin/launchctl", ["print", `${domain}/${label}`], true);
  process.stdout.write(result.stdout);
  if (result.status !== 0) {
    throw new Error("launchd 中未找到 Octoooo gateway");
  }
}

try {
  const [command, destination, flag] = process.argv.slice(2);
  const replace = destination === "--replace" || flag === "--replace";
  if (command === "render" && destination !== undefined && destination !== "--replace") {
    const output = writeValidatedPlist(destination, replace);
    process.stdout.write(`${JSON.stringify({ status: "rendered", plist: output })}\n`);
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
  fail(error instanceof Error ? error.message : "未知 launchd 错误");
}
