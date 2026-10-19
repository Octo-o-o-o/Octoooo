import { spawn } from "node:child_process";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isAbsolute, resolve, join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, lstatSync, realpathSync, writeFileSync, openSync, fsyncSync, closeSync, fstatSync, writeSync, constants, unlinkSync } from "node:fs";
import { HostError, type ExecutionTicket } from "@anyvia/contracts/host";
import { hostDigest } from "@anyvia/contracts/host-ticket";
import type { ExecutionConnector, NativeEvidence, PreparedNativeWrite } from "@anyvia/connector-api/execution";
import { safeRelativePath, workspaceReturnPolicy } from "./workspace.js";
const exec = promisify(execFile);
export interface WorkspaceConfiguration { root_id: string; repository_id: string; checkout_id: string; repository: string; checkout_parent: string; checkout: string; commit: string; home: string; git_executable: string; git_digest: string }
/** Built-in bounded operations; checkout creation never resets/cleans the source, and return is patch-only. */
export class WorkspaceConnector implements ExecutionConnector {
  readonly id = "anyvia-workspace";
  readonly capabilities = { protocol: "anyvia.connector.execution/1" as const, durable_effects: true, native_evidence: true, approvals: false, transparent_side_effect_retries: false as const, operations: ["checkout_create", "patch_export"] as const };
  private readonly outcomes = new Map<string, NativeEvidence>();
  constructor(private readonly config: WorkspaceConfiguration, private readonly upload?: (ticket: ExecutionTicket, path: string, id: string) => Promise<{ id: string; digest: string; bytes: string }>) { if (![config.repository, config.checkout_parent, config.checkout, config.home, config.git_executable].every(isAbsolute) || !/^[a-f0-9]{40,64}$/.test(config.commit)) throw new HostError("WORKSPACE_CHANGED"); }
  async prepare(ticket: ExecutionTicket): Promise<PreparedNativeWrite> {
    const target = ticket.target; if (target.target_kind !== "workspace" || target.root_id !== this.config.root_id || target.repository_id !== this.config.repository_id || target.checkout_id !== this.config.checkout_id || !this.capabilities.operations.includes(ticket.operation as "checkout_create" | "patch_export")) throw new HostError("TARGET_CHANGED");
    const parts = safeRelativePath(target.relative_path); if (resolve(this.config.checkout_parent, ...parts) !== this.config.checkout || realpathSync(this.config.checkout_parent) !== resolve(this.config.checkout_parent) || lstatSync(this.config.checkout_parent).isSymbolicLink()) throw new HostError("WORKSPACE_CHANGED");
    if (ticket.operation === "checkout_create" && existsSync(this.config.checkout) || ticket.operation === "patch_export" && (!existsSync(this.config.checkout) || realpathSync(this.config.checkout) !== resolve(this.config.checkout))) throw new HostError("WORKSPACE_CHANGED");
    if (`sha256:${createHash("sha256").update(readFileSync(this.config.git_executable)).digest("hex")}` !== this.config.git_digest) throw new HostError("TARGET_CHANGED");
    const env = { PATH: process.env.PATH, HOME: this.config.home, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null", GIT_LFS_SKIP_SMUDGE: "1", LANG: "C" };
    const filters = await exec(this.config.git_executable, ["-C", this.config.repository, "config", "--name-only", "--get-regexp", "^filter\\."], { env, timeout: 10000 }).catch((error: { code: number }) => { if (error.code === 1) return { stdout: "" }; throw new HostError("WORKSPACE_CHANGED"); });
    const overrides = filters.stdout.trim().split("\n").filter(Boolean).flatMap(name => { if (!/^filter\.[a-zA-Z0-9_-]+\.(smudge|clean|process|required)$/.test(name)) throw new HostError("WORKSPACE_CHANGED"); return ["-c", `${name}=${name.endsWith("required") ? "false" : ""}`]; });
    const args = ticket.operation === "checkout_create" ? ["-C", this.config.repository, "-c", `core.hooksPath=${process.platform === "win32" ? "NUL" : "/dev/null"}`, "-c", "core.fsmonitor=false", "-c", "diff.external=", "-c", "submodule.recurse=false", ...overrides, "worktree", "add", "--detach", this.config.checkout, this.config.commit] : ["-C", this.config.checkout, "-c", `core.hooksPath=${process.platform === "win32" ? "NUL" : "/dev/null"}`, "-c", "core.fsmonitor=false", "-c", "diff.external=", ...overrides, "diff", "--binary", "--no-ext-diff", "--no-textconv", this.config.commit, "--"];
    if (ticket.operation === "patch_export" && !this.upload) throw new HostError("CAPABILITY_UNVERIFIED");
    const patchFile = join(this.config.home, `${randomUUID()}.patch-staging`);
    const patchFd = ticket.operation === "patch_export" ? openSync(patchFile, "wx", 0o600) : null;
    let consumed = false;
    return { targetDigest: hostDigest(target), discard: () => { if (!consumed && patchFd !== null) { consumed = true; closeSync(patchFd); unlinkSync(patchFile); } }, writeNow: (authorized, _payload, finalCheck) => {
      if (consumed || authorized.operation !== ticket.operation || hostDigest(authorized.target) !== hostDigest(target)) throw new HostError("TARGET_CHANGED"); workspaceReturnPolicy("isolated", true); consumed = true;
      if (`sha256:${createHash("sha256").update(readFileSync(this.config.git_executable)).digest("hex")}` !== this.config.git_digest || realpathSync(this.config.checkout_parent) !== resolve(this.config.checkout_parent) || ticket.operation === "checkout_create" && existsSync(this.config.checkout)) throw new HostError("WORKSPACE_CHANGED");
      finalCheck?.();
      const child = spawn(this.config.git_executable, args, { env, stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
      return new Promise<NativeEvidence>((resolve, reject) => {
        let bytes = 0, failed = false;
        const timer = setTimeout(() => { failed = true; child.kill("SIGKILL"); }, 30000);
        child.stdout.on("data", (data: Buffer) => { bytes += data.length; if (bytes > (patchFd === null ? 65536 : 1073741824)) { failed = true; child.kill("SIGKILL"); return; } if (patchFd !== null) { try { let offset = 0; while (offset < data.length) { const count = writeSync(patchFd, data, offset); if (!count) throw new HostError("CAPACITY_EXHAUSTED"); offset += count; } } catch { failed = true; child.kill("SIGKILL"); } } });
        child.once("error", () => { failed = true; });
        child.once("close", code => {
          clearTimeout(timer); if (patchFd !== null) { try { fsyncSync(patchFd); } catch { failed = true; } finally { closeSync(patchFd); } }
          if (code !== 0 || failed) { reject(new HostError("DELIVERY_UNKNOWN")); return; }
          void (async () => {
            const hash = createHash("sha256").update(`${authorized.effect_id}:patch`).digest("hex").slice(0,32), id = `${hash.slice(0,8)}-${hash.slice(8,12)}-${hash.slice(12,16)}-${hash.slice(16,20)}-${hash.slice(20)}`;
            const result = ticket.operation === "patch_export" ? JSON.stringify({ artifact: await this.upload!(authorized, patchFile, id), automatic_writeback: false }) : JSON.stringify({ checkout_id: this.config.checkout_id, base_commit: this.config.commit, mode: "isolated" });
            const evidence: NativeEvidence = { phase: "terminal", outcome: "completed", native_session_id: null, native_turn_id: null, native_request_id: null, cost: { state: "confirmed", unit: "microusd", amount: "0" }, evidence_digest: hostDigest({ operation: ticket.operation, checkout: this.config.checkout_id, commit: this.config.commit, result }), result };
            const record = join(this.config.home, `${authorized.effect_id}.workspace-evidence.json`); writeFileSync(record, JSON.stringify({ binding_digest: authorized.binding_digest, evidence }) + "\n", { mode: 0o600, flag: "wx" }); const fd = openSync(record, "r+"); try { fsyncSync(fd); } finally { closeSync(fd); } if (process.platform !== "win32") { const parent = openSync(this.config.home, "r"); try { fsyncSync(parent); } finally { closeSync(parent); } } this.outcomes.set(authorized.effect_id, evidence); if (patchFd !== null) unlinkSync(patchFile); resolve(evidence);
          })().catch(reject);
        });
      });
    } };
  }
  async query(ticket: ExecutionTicket): Promise<NativeEvidence | null> {
    const recorded = this.outcomes.get(ticket.effect_id); if (recorded) return recorded;
    const path = join(this.config.home, `${ticket.effect_id}.workspace-evidence.json`); if (!existsSync(path)) return null;
    const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)); try { const stat = fstatSync(fd); if (!stat.isFile() || stat.nlink !== 1 || stat.size > 65536) throw new HostError("WORKSPACE_CHANGED"); const saved = JSON.parse(readFileSync(fd, "utf8")) as { binding_digest: string; evidence: NativeEvidence }; if (saved.binding_digest !== ticket.binding_digest) throw new HostError("RECEIPT_CONFLICT"); return saved.evidence; } finally { closeSync(fd); }
  }
  async close(): Promise<void> { this.outcomes.clear(); }
}
