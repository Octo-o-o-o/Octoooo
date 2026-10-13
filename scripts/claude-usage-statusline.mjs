#!/usr/bin/env node
// Claude Code statusLine 命令。读取官方已经送来的 rate_limits，写到本地文件，再交给原来的状态栏命令。
// 不读 OAuth，不读浏览器 cookie，也不主动启动 claude。
import { spawn } from "node:child_process";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const bytes = Buffer.concat(chunks);
let input = {};
try { input = JSON.parse(bytes.toString("utf8")); } catch { input = {}; }
const limits = input.rate_limits;
const target = process.env.OCTO_CLAUDE_USAGE_FILE;
if (target && limits && typeof limits === "object") {
  mkdirSync(dirname(target), { recursive: true });
  const temporary = `${target}.tmp`;
  writeFileSync(temporary, JSON.stringify({
    schema: "claude-statusline-usage/1",
    observed_at: new Date().toISOString(),
    rate_limits: limits,
  }), { mode: 0o600 });
  renameSync(temporary, target);
}
const next = process.env.OCTO_STATUSLINE_NEXT;
if (next) {
  const child = spawn(next, { stdio: ["pipe", "inherit", "inherit"] });
  child.stdin.end(bytes);
  child.on("exit", (code) => process.exit(code ?? 0));
  child.on("error", () => process.exit(0));
} else {
  const five = limits?.five_hour?.used_percentage;
  const week = limits?.seven_day?.used_percentage;
  const parts = [];
  if (typeof five === "number") parts.push(`5h ${Math.round(five)}%`);
  if (typeof week === "number") parts.push(`7d ${Math.round(week)}%`);
  process.stdout.write(parts.join(" · "));
}
