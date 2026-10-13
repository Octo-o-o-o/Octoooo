import { createHash } from "node:crypto";
import { readFileSync, lstatSync, realpathSync, readdirSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { HostError, decimal, type ResourceVector, type ExecutionTicket } from "@anyvia/contracts/host";
import { minimalRuntimeEnvironment } from "./broker.js";

export interface LinuxWorkerPolicy { format: "anyvia.linux-worker/1"; launcher: string; launcher_digest: string; task_uid: number; task_gid: number; task_root: string; cgroup: string; limits: ResourceVector; readonly_roots: string[]; controller_evidence_home: string; network_bridge?: { broker_socket: string; listen_port: number } }
const inside = (root: string, path: string) => { const p = relative(root, path); return !p || p !== ".." && !p.startsWith(`..${sep}`) && !isAbsolute(p); };
export function validateLinuxWorker(policy: LinuxWorkerPolicy, cwd: string, home: string): void {
  if (process.platform !== "linux" || process.getuid?.() !== 0 || policy.format !== "anyvia.linux-worker/1" || !Number.isSafeInteger(policy.task_uid) || policy.task_uid < 1000 || policy.task_uid > 2147483647 || !Number.isSafeInteger(policy.task_gid) || policy.task_gid < 1000 || policy.task_gid > 2147483647 || !policy.readonly_roots.length || policy.readonly_roots.length > 16) throw new HostError("CAPABILITY_UNVERIFIED");
  for (const path of [policy.launcher, policy.task_root, policy.cgroup, policy.controller_evidence_home, cwd, home, ...policy.readonly_roots]) if (!isAbsolute(path) || realpathSync(path) !== path || lstatSync(path).isSymbolicLink()) throw new HostError("AUTH_REVOKED");
  Object.values(policy.limits).forEach(decimal); if (policy.limits.gpu_slots !== "0" || policy.limits.bandwidth_bytes !== "0" || [policy.limits.cpu_millis, policy.limits.memory_bytes, policy.limits.processes, policy.limits.disk_bytes].some(value => BigInt(value) <= 0n || BigInt(value) > 18446744073709551615n)) throw new HostError("CAPABILITY_UNVERIFIED");
  const launcher = lstatSync(policy.launcher), task = lstatSync(policy.task_root), evidence = lstatSync(policy.controller_evidence_home);
  if (!launcher.isFile() || launcher.uid !== 0 || launcher.mode & 0o022 || policy.launcher_digest !== "sha256:" + createHash("sha256").update(readFileSync(policy.launcher)).digest("hex") || !task.isDirectory() || task.uid !== policy.task_uid || task.mode & 0o022 || !evidence.isDirectory() || evidence.uid !== 0 || evidence.mode & 0o077 || inside(policy.task_root, policy.controller_evidence_home) || !inside(policy.task_root, cwd) || !inside(policy.task_root, home) || policy.readonly_roots.some(path => inside(path, policy.controller_evidence_home) || inside(path, policy.task_root))) throw new HostError("AUTH_REVOKED");
  for (const path of [policy.launcher, ...policy.readonly_roots]) { let parent = path; for (;;) { const st = lstatSync(parent); if (st.uid !== 0 || (st.isDirectory() || st.isFile()) && st.mode & 0o022) throw new HostError("AUTH_REVOKED"); const next = parent.slice(0, parent.lastIndexOf("/")) || "/"; if (parent === "/") break; parent = next; } }
  if (policy.network_bridge) { const bridge = policy.network_bridge; if (!Number.isSafeInteger(bridge.listen_port) || bridge.listen_port < 1 || bridge.listen_port > 65535 || !isAbsolute(bridge.broker_socket) || !inside(policy.task_root, bridge.broker_socket) || bridge.broker_socket.length >= 100) throw new HostError("AUTH_REVOKED"); const st = lstatSync(bridge.broker_socket); if (!st.isSocket() || st.uid !== 0) throw new HostError("AUTH_REVOKED"); }
}
export function linuxWorkerFits(policy: LinuxWorkerPolicy, ticket: ExecutionTicket): void {
  const bound = ticket.execution_limits; if (!bound || Object.entries(policy.limits).some(([key, value]) => BigInt(value) > BigInt(bound.resources[key as keyof ResourceVector]))) throw new HostError("CAPABILITY_UNVERIFIED");
}
export function spawnLinuxWorker(policy: LinuxWorkerPolicy, executable: string, args: string[], cwd: string, home: string, capability?: string): ChildProcessWithoutNullStreams {
  validateLinuxWorker(policy, cwd, home);
  for (const pid of readdirSync("/proc").filter(name => /^[0-9]+$/.test(name))) { let status: string; try { status = readFileSync(`/proc/${pid}/status`, "utf8"); } catch (error) { if (["ENOENT", "ESRCH"].includes(String((error as NodeJS.ErrnoException).code))) continue; throw new HostError("CAPABILITY_UNVERIFIED"); } const uid = /^Uid:\s+([0-9]+)/m.exec(status); if (uid && Number(uid[1]) === policy.task_uid) throw new HostError("DELIVERY_UNKNOWN"); }
  const bounds = policy.limits;
  const env = minimalRuntimeEnvironment(home, "/usr/local/bin:/usr/bin:/bin"); if (capability) { if (!/^[a-f0-9]{64}$/.test(capability)) throw new HostError("AUTH_REVOKED"); env.ANYVIA_MODEL_CAPABILITY = capability; }
  return spawn(policy.launcher, [String(policy.task_uid), String(policy.task_gid), policy.cgroup, policy.task_root, bounds.cpu_millis, bounds.memory_bytes, bounds.processes, bounds.disk_bytes, String(policy.readonly_roots.length), ...policy.readonly_roots, ...(policy.network_bridge ? ["--bridge", String(policy.network_bridge.listen_port), policy.network_bridge.broker_socket] : []), "--", executable, ...args], { cwd, env, stdio: "pipe" });
}
