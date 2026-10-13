import koffi from "koffi";
import { closeSync, fstatSync, readSync, lstatSync, realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isAbsolute, resolve } from "node:path";
import { HostError, identifier } from "@anyvia/contracts/host";

const exec = promisify(execFile);
export function safeRelativePath(path: string): string[] {
  if (typeof path !== "string" || path.length < 1 || path.length > 1024 || path.includes("\0") || path.includes("%") || path.includes(":") || path.includes("\\") || isAbsolute(path)) throw new HostError("WORKSPACE_CHANGED");
  const segments = path.split("/"); if (segments.some(p => !p || p === "." || p === ".." || [...p].some(c => c.charCodeAt(0) < 32))) throw new HostError("WORKSPACE_CHANGED"); return segments;
}
/** openat walks already opened directory descriptors, preventing symlink replacement between check and read. */
export class ProtectedWorkspace {
  private readonly root: number;
  private readonly rootDevice: number;
  private readonly openAt: (directory: number, path: string, flags: number, mode: number) => number;
  private readonly directoryFlag: number;
  private readonly noFollow: number;
  constructor(root: string) {
    if (!["darwin", "linux"].includes(process.platform) || !isAbsolute(root) || lstatSync(root).isSymbolicLink() || realpathSync(root) !== resolve(root)) throw new HostError("CAPABILITY_UNVERIFIED");
    const library = koffi.load(process.platform === "darwin" ? "/usr/lib/libSystem.B.dylib" : "libc.so.6");
    this.openAt = library.func("int openat(int dirfd, const char *pathname, int flags, unsigned int mode)") as typeof this.openAt;
    this.directoryFlag = process.platform === "darwin" ? 0x100000 : 0x10000; this.noFollow = process.platform === "darwin" ? 0x100 : 0x20000;
    this.root = this.openAt(-100, root, this.directoryFlag | this.noFollow, 0); if (this.root < 0) throw new HostError("WORKSPACE_CHANGED"); this.rootDevice = fstatSync(this.root).dev;
  }
  read(path: string, maxBytes = 1073741824): { bytes: Buffer; digest: string; inode: string } {
    const parts = safeRelativePath(path); const handles: number[] = []; let parent = this.root;
    try {
      for (let i = 0; i < parts.length; i++) {
        const fd = this.openAt(parent, parts[i]!, this.noFollow | (i < parts.length - 1 ? this.directoryFlag : 0), 0); if (fd < 0) throw new HostError("WORKSPACE_CHANGED"); handles.push(fd); const stat = fstatSync(fd);
        if (stat.dev !== this.rootDevice || i < parts.length - 1 && !stat.isDirectory()) throw new HostError("WORKSPACE_CHANGED"); parent = fd;
      }
      const stat = fstatSync(parent); if (!stat.isFile() || stat.nlink !== 1 || stat.size > maxBytes || !Number.isSafeInteger(stat.size)) throw new HostError("WORKSPACE_CHANGED");
      const bytes = Buffer.alloc(stat.size); let read = 0; while (read < bytes.length) { const n = readSync(parent, bytes, read, bytes.length - read, read); if (!n) throw new HostError("WORKSPACE_CHANGED"); read += n; }
      const after = fstatSync(parent); if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs) throw new HostError("WORKSPACE_CHANGED"); return { bytes, digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`, inode: `${stat.dev}:${stat.ino}` };
    } finally { for (const fd of handles.reverse()) closeSync(fd); }
  }
  close(): void { closeSync(this.root); }
}
export async function createIsolatedCheckout(repo: string, destination: string, commit: string, id: string): Promise<{ checkout_id: string; base_commit: string; mode: "isolated" }> {
  identifier(id); if (!isAbsolute(repo) || !isAbsolute(destination) || !/^[a-f0-9]{40,64}$/.test(commit)) throw new HostError("WORKSPACE_CHANGED");
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null", GIT_LFS_SKIP_SMUDGE: "1", LANG: "C" };
  const filters = await exec("git", ["-C", repo, "config", "--name-only", "--get-regexp", "^filter\\."], { env, timeout: 10000 }).catch((error: { code: number; stdout: string }) => { if (error.code === 1) return { stdout: "" }; throw new HostError("WORKSPACE_CHANGED"); });
  const override = filters.stdout.trim().split("\n").filter(Boolean).flatMap(name => { if (!/^filter\.[a-zA-Z0-9_-]+\.(smudge|clean|process|required)$/.test(name)) throw new HostError("WORKSPACE_CHANGED"); return ["-c", `${name}=${name.endsWith("required") ? "false" : ""}`]; });
  await exec("git", ["-C", repo, "-c", `core.hooksPath=${process.platform === "win32" ? "NUL" : "/dev/null"}`, "-c", "core.fsmonitor=false", "-c", "diff.external=", "-c", "submodule.recurse=false", ...override, "worktree", "add", "--detach", destination, commit], { env, timeout: 30000, maxBuffer: 1048576 }); return { checkout_id: id, base_commit: commit, mode: "isolated" };
}
/** Shared originals have no universally enforceable writer exclusion; the product returns a patch. */
export function workspaceReturnPolicy(mode: "isolated" | "shared", requiresLosslessConcurrentPreservation: boolean): { output: "patch"; automatic_writeback: false } { if (mode === "shared" && requiresLosslessConcurrentPreservation) throw new HostError("CAPABILITY_UNVERIFIED"); return { output: "patch", automatic_writeback: false }; }
