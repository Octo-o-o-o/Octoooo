import { stdioProfile } from "./codex-stdio.js";
import { realpathSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { ClientError } from "../client-error.js";
import { hash, controlObject, controlText } from "../modules/agent-input/domain/commands.js";
import type { ControlProject } from "../modules/agent-input/domain/records.js";

export function workspace(cwd: string): string {
  const path = realpathSync(cwd);
  const info = statSync(path);
  if (!info.isDirectory()) throw new ClientError("工作区不是目录");
  let branch = "non-git";
  try { branch = execFileSync("git", ["-C", path, "symbolic-ref", "--quiet", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 2000 }).trim(); }
  catch {
    try { branch = execFileSync("git", ["-C", path, "rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 2000 }).trim(); } catch { /* A folder is a valid workspace. */ }
  }
  return hash([path, info.dev, info.ino, branch]);
}

export function registerCodexTarget(value: unknown): ControlProject {
  const r = controlObject(value, ["name", "cwd", "endpoint", "exclusive_runtime"]);
  if (r.exclusive_runtime !== true) throw new ClientError("必须确认这是专用于 Anyvia 的控制实例，不能使用正在工作的外部实例");
  const cwd = realpathSync(controlText(r.cwd, 4096));
  const endpoint = new URL(controlText(r.endpoint));
  if (endpoint.protocol !== "stdio:" && (endpoint.protocol !== "ws:" || !["127.0.0.1", "[::1]"].includes(endpoint.hostname) || endpoint.pathname !== "/" || endpoint.search || endpoint.hash || endpoint.username || endpoint.password)) throw new ClientError("只允许本机控制实例根地址");
  if (endpoint.protocol === "stdio:" && stdioProfile(endpoint.href).profile.cwd !== cwd) throw new ClientError("私有实例工作区不匹配");
  return { id: randomUUID(), name: controlText(r.name), cwd, endpoint: endpoint.href, workspace: workspace(cwd) };
}
