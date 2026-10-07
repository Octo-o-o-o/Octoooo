import { execFileSync, spawn } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, realpathSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { createServer, type AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync } from "../windows-private-fs.js";
import { copyRegularFileNoFollow } from "../private-fs.js";
import { ClientError } from "../client-error.js";
import type { SpriteVariant } from "./inspect-pack.js";

export interface IsolatedPack {
  variants: SpriteVariant[];
}

export function isolationWorkerOptions(): { env: Record<string, never>; resourceLimits: { maxOldGenerationSizeMb: number } } {
  return { env: {}, resourceLimits: { maxOldGenerationSizeMb: 64 } };
}

export { AVATAR_STORAGE_CAP } from "../modules/avatar/domain/pack.js";

let pendingDecodes = 0;
let decodeQueue: Promise<unknown> = Promise.resolve();
let sandboxReady: Promise<void> | null = null;
export let lastDecoderRssBytes = 0;

function noteDecoderRss(pid: number): void {
  if (process.platform === "win32") return; // The Windows Job enforces committed memory.
  try {
    const text = execFileSync("ps", ["-o", "rss=", "-p", String(pid)], { encoding: "utf8" }).trim();
    const kb = Number(text);
    if (Number.isFinite(kb) && kb > 0) lastDecoderRssBytes = Math.max(lastDecoderRssBytes, kb * 1024);
  } catch {
    // 子进程可能已经退出。RSS 采样不是堆上限。
  }
}

export function inspectIsolated(bytes: Buffer): Promise<IsolatedPack> {
  if (pendingDecodes >= 2) return Promise.reject(new ClientError("解码繁忙，请稍后重试", 429));
  pendingDecodes += 1;
  const run = decodeQueue.then(() => decodeIsolated(bytes), () => decodeIsolated(bytes));
  decodeQueue = run.then(() => undefined, () => undefined);
  return run.finally(() => { pendingDecodes -= 1; });
}

function stageDecoder(): { script: string; directory: string; node: string } {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "anyvia-avatar-decode-")));
  for (const name of ["decode-pack.mjs", "inspect-pack.mjs", "avatar-limits.mjs"]) {
    const source = fileURLToPath(new URL(`./${name}`, import.meta.url));
    if (process.platform === "win32") copyRegularFileNoFollow(source, join(directory, name));
    else copyFileSync(source, join(directory, name));
  }
  return { script: join(directory, "decode-pack.mjs"), directory, node: realpathSync(process.execPath) };
}

function permissionFlag(): string | null {
  const major = Number(process.versions.node.split(".")[0] ?? "0");
  if (major >= 22) return "--permission";
  if (major >= 20) return "--experimental-permission";
  return null;
}

function sandboxLaunch(extraArgs: string[]): { command: string; args: string[]; cwd: string; container?: string; stdioJson?: boolean } | null {
  const permission = permissionFlag();
  if (permission === null) return null;
  const { script, directory, node } = stageDecoder();
  const nodeArgs = [permission, `--allow-fs-read=${directory}`, "--max-old-space-size=64", script, ...extraArgs];
  if (process.platform === "win32") {
    const adjacent = fileURLToPath(new URL("./anyvia-decoder.exe", import.meta.url));
    const development = fileURLToPath(new URL("../../../../artifacts/windows-native/anyvia-decoder.exe", import.meta.url));
    const command = existsSync(adjacent) ? adjacent : development;
    if (!existsSync(command)) { rmSync(directory, { recursive: true, force: true }); return null; }
    copyRegularFileNoFollow(node, join(directory, "node.exe"));
    return { command, args: [directory, ...extraArgs], cwd: directory, stdioJson: true };
  }
  if (process.platform === "darwin" || process.env.ANYVIA_AVATAR_DECODER_IMAGE) {
    // A VM-backed cgroup supplies the hard total-memory limit unavailable through macOS ulimit.
    try {
      const selected = process.env.ANYVIA_AVATAR_DECODER_IMAGE ?? "anyvia-avatar-decoder:1";
      const digest = execFileSync("docker", ["image", "inspect", "--format", "{{.Id}}", selected], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 2000 }).trim();
      if (!/^sha256:[0-9a-f]{64}$/.test(digest)) throw new Error("Invalid image");
      chmodSync(directory, 0o755);
      const container = `anyvia-avatar-${randomUUID()}`;
      return { command: "docker", container, cwd: directory, args: ["run", "--rm", "--pull=never", "--name", container,
        "--network=none", "--memory=256m", "--memory-swap=256m", "--cpus=1", "--pids-limit=16", "--read-only",
        "--cap-drop=ALL", "--security-opt=no-new-privileges", "--user=65534:65534", "-i",
        "--mount", `type=bind,source=${directory},target=/decoder,readonly`, "--workdir=/decoder", digest,
        "node", "--permission", "--allow-fs-read=/decoder", "--max-old-space-size=64", "/decoder/decode-pack.mjs", "--stdio-json", ...extraArgs] };
    } catch {
      rmSync(directory, { recursive: true, force: true });
      return null;
    }
  }
  if (existsSync("/usr/bin/bwrap") && existsSync("/usr/bin/prlimit")) {
      return {
      command: "/usr/bin/bwrap",
      args: ["--unshare-net", "--die-with-parent", "--ro-bind", directory, directory, "--ro-bind", "/usr", "/usr", "--ro-bind", node, node, "--ro-bind-try", "/lib", "/lib", "--ro-bind-try", "/lib64", "/lib64", "--dev", "/dev", "--proc", "/proc", "/usr/bin/prlimit", "--as=1073741824", "--", node, "--disable-wasm-trap-handler", ...nodeArgs],
      cwd: directory,
    };
  }
  rmSync(directory, { recursive: true, force: true });
  return null;
}

function runDecoder(extraArgs: string[], stdin?: Buffer): Promise<unknown> {
  const launch = sandboxLaunch(extraArgs);
  if (launch === null) return Promise.reject(new ClientError(permissionFlag() === null ? "解码隔离需要 Node.js 20 或更新版本，已关闭图片包导入" : "图片包导入需要受限解码环境：macOS 请准备本地 anyvia-avatar-decoder:1 Docker 镜像；Linux 需要 bwrap 和 prlimit"));
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const child = spawn(launch.command, launch.args, {
      cwd: launch.cwd,
      stdio: launch.stdioJson ? ["pipe", "pipe", "pipe"] : launch.container ? ["pipe", "pipe", "ignore"] : ["pipe", "ignore", "ignore", "ipc"],
      windowsHide: true,
      serialization: "advanced",
      env: process.platform === "win32"
        ? Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(ALLUSERSPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES|SYSTEMDRIVE|SYSTEMROOT|TEMP|TMP|USERPROFILE|WINDIR)$/i.test(key)))
        : { PATH: process.env.PATH ?? "" },
    });
    let settled = false;
    let stdioResult: string | undefined;
    let outputBytes = 0;
    let diagnosticTail = "";
    let nativePhase = "not-observed";
    let nativeElapsedMs = 0;
    let inputFinished = false;
    let outputEnded = false;
    let helperExited = false;
    let failureReason: string | undefined;
    const phasesAllowed = new Set(["helper-start", "profile-created", "stage-granted", "child-created", "child-resumed", "child-exited", "profile-cleanup-start", "profile-cleanup-end"]);
    const phaseTimes: Record<string, number> = {};
    child.stderr?.on("data", (data: Buffer) => {
      const sample = /Anyvia decoder peakRss=(\d+)/.exec(data.toString("utf8"));
      if (sample) lastDecoderRssBytes = Math.max(lastDecoderRssBytes, Number(sample[1]));
      if (process.platform === "win32") {
        diagnosticTail = (diagnosticTail + data.toString("utf8")).slice(-8192);
        const phases = [...diagnosticTail.matchAll(/^Anyvia decoder phase=([a-z-]{1,40}) elapsedMs=(\d{1,12})\r?\n/gm)];
        for (const sample of phases) if (phasesAllowed.has(sample[1]!)) {
          nativePhase = sample[1]!; nativeElapsedMs = Number(sample[2]);
          phaseTimes[nativePhase] = nativeElapsedMs;
        }
      }
    });
    const diagnose = (event: string, exitCode?: number | null) => {
      if (process.platform === "win32") console.warn(JSON.stringify({ event, reason: failureReason,
        mode: extraArgs.includes("--self-check") ? "self-check" : "pack", elapsedMs: Math.round(performance.now() - started),
        nativePhase, nativeElapsedMs, phaseTimes, inputFinished, outputBytes, outputEnded, helperExited, exitCode }));
    };
    child.stdin?.once("finish", () => { inputFinished = true; });
    child.once("exit", () => { helperExited = true; });
    const cleanupContainer = () => {
      if (launch.container) {
        const cleanup = spawn("docker", ["rm", "-f", launch.container], { stdio: "ignore" });
        cleanup.on("error", () => {});
      }
    };
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      failureReason = message;
      diagnose("avatar.decoder.failed");
      child.kill("SIGKILL");
      cleanupContainer();
      reject(new ClientError(message));
    };
    const timer = setTimeout(() => fail("解码超时"), launch.container || launch.stdioJson ? 8000 : 2000);
    if (child.pid !== undefined) noteDecoderRss(child.pid);
    const receive = (message: unknown) => {
      if (child.pid !== undefined) noteDecoderRss(child.pid);
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (performance.now() - started >= 4000) diagnose("avatar.decoder.slow-complete");
      if (!launch.container && !launch.stdioJson) child.kill("SIGKILL");
      resolve(message);
    };
    child.once("message", receive);
    if (launch.container || launch.stdioJson) {
      const chunks: Buffer[] = []; let bytes = 0;
      child.stdout?.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        outputBytes = bytes;
        if (bytes > 48 * 1024 * 1024) { fail("解码输出过大"); return; }
        chunks.push(chunk);
      });
      child.stdout?.once("end", () => {
        outputEnded = true;
        if (launch.stdioJson) { stdioResult = Buffer.concat(chunks).toString("utf8"); return; }
        try { receive(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch { fail("解码进程未返回有效结果"); }
      });
    }
    child.once("error", () => fail("解码进程失败"));
    child.stdin?.on("error", () => fail("解码输入失败"));
    child.once("close", (code) => {
      if (launch.stdioJson && stdioResult !== undefined) {
        try { receive(JSON.parse(stdioResult)); } catch { fail("解码进程未返回有效结果"); }
      }
      fail("解码进程未返回结果");
      if (failureReason) diagnose("avatar.decoder.closed-after-failure", code);
      // Windows can retain a transient lock on the copied executable after close.
      rmSync(launch.cwd, {
        recursive: true, force: true,
        maxRetries: process.platform === "win32" ? 5 : 0, retryDelay: 100,
      });
    });
    if (stdin !== undefined) {
      child.stdin?.end(stdin);
    } else child.stdin?.end();
  });
}

async function checkDecoderSandbox(): Promise<void> {
  // A refused connection is meaningful only while the parent is listening.
  const probe = createServer((socket) => socket.destroy());
  await new Promise<void>((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  try {
    const port = (probe.address() as AddressInfo).port;
    const outside = realpathSync(fileURLToPath(import.meta.url));
    const probes = process.platform === "win32" ? [`--probe=${outside}`] : ["--probe=/etc/hosts", `--probe=${outside}`];
    const message = await runDecoder(["--self-check", `--probe-port=${port}`, ...probes]);
    const report = message as { fsDenied?: boolean; netDenied?: boolean };
    if (report.fsDenied !== true || report.netDenied !== true) throw new ClientError("解码隔离没有同时挡住文件和网络");
  } finally {
    await new Promise<void>((resolve) => probe.close(() => resolve()));
  }
}

export function assertDecoderSandbox(): Promise<void> {
  sandboxReady ??= checkDecoderSandbox().catch((error: unknown) => {
    sandboxReady = null;
    throw error;
  });
  return sandboxReady;
}

function imageBytes(value: unknown): Buffer {
  if (typeof value === "object" && value !== null && typeof (value as { base64?: unknown }).base64 === "string") return Buffer.from((value as { base64: string }).base64, "base64");
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (typeof value === "object" && value !== null && (value as { type?: unknown }).type === "Buffer" && Array.isArray((value as { data?: unknown }).data)) {
    return Buffer.from((value as { data: number[] }).data);
  }
  throw new ClientError("形象素材无效");
}

async function decodeIsolated(bytes: Buffer): Promise<IsolatedPack> {
  await assertDecoderSandbox();
  const message = await runDecoder([], bytes) as { ok?: boolean; variants?: SpriteVariant[]; message?: string };
  if (message.ok && message.variants) {
    return {
      variants: message.variants.map((variant) => ({
        ...variant,
        files: variant.files.map((file) => ({ ...file, data: imageBytes(file.data) })),
      })),
    };
  }
  throw new ClientError(message.message ?? "解码失败");
}
