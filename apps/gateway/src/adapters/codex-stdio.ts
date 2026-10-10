import { EventEmitter } from "node:events";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { constants, realpathSync, unlinkSync, writeSync, readFileSync } from "node:fs";
import { closeSync, fstatSync, lstatSync, openSync } from "../windows-private-fs.js";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { readPrivateFileSync } from "../private-fs.js";
import { ClientError } from "../client-error.js";

import {controlledSessionProfile,claimControlledSession} from "./controlled-session-registry.js";

interface Profile { executable: string; home: string; cwd: string; nativeHumanRequests?: boolean; nativeLocalTools?:boolean; nativeHumanSchemaProfile?:"codex-0.162.1-user-input" }
export interface OwnedRuntime { pid: number; generation: string; profile_digest: string; cwd: string }
const live = new Map<string, CodexStdio>();
function privatePath(path: string, directory: boolean): void {
  const st = lstatSync(path);
  if (st.isSymbolicLink() || (process.platform !== "win32" && st.uid !== process.getuid?.()) || (st.mode & 0o077) !== 0 ||
      (directory ? !st.isDirectory() : !st.isFile() || st.nlink !== 1)) throw new ClientError("控制配置必须为当前用户的私有路径");
}
export function stdioProfile(endpoint: string): { profile: Profile; digest: string; path: string } {
  const managed=controlledSessionProfile(endpoint);if(managed)return managed;
  if(endpoint.startsWith("stdio:/__anyvia_owned_session__/"))throw new ClientError("受管实例已失效",409);
  const url = new URL(endpoint);
  if (url.protocol !== "stdio:" || url.host || url.search || url.hash || !url.pathname.startsWith("/")) throw new ClientError("无效的私有控制配置地址");
  const path = fileURLToPath(new URL("file:" + url.pathname));
  privatePath(dirname(path), true); privatePath(path, false);
  const content = readPrivateFileSync(path);
  if (Buffer.byteLength(content) > 16384) throw new ClientError("控制配置过大");
  const p = JSON.parse(content) as Profile;
  if (!p || typeof p !== "object" || Array.isArray(p) || Object.keys(p).some(k=>!["cwd","executable","home","nativeHumanRequests","nativeLocalTools","nativeHumanSchemaProfile"].includes(k)) || (p.nativeHumanRequests!==undefined&&typeof p.nativeHumanRequests!=="boolean") || (p.nativeLocalTools!==undefined&&typeof p.nativeLocalTools!=="boolean") || (p.nativeHumanSchemaProfile!==undefined&&p.nativeHumanSchemaProfile!=="codex-0.162.1-user-input") ||
      ![p.cwd, p.home, p.executable].every(v => typeof v === "string" && isAbsolute(v))) throw new ClientError("控制配置字段无效");
  privatePath(p.home, true); privatePath(p.cwd, true);
  if (realpathSync(p.home) !== p.home || realpathSync(p.cwd) !== p.cwd || p.home === p.cwd) throw new ClientError("控制目录必须独立且使用真实路径");
  const config = join(p.home, "config.toml"); privatePath(config, false);
  const binary = realpathSync(p.executable), st = lstatSync(binary);
  if (!st.isFile() || (st.mode & 0o022) !== 0 || (process.platform === "win32" && !binary.toLowerCase().endsWith(".exe"))) throw new ClientError("控制程序路径不安全");
  if(p.nativeHumanSchemaProfile!==undefined&&(p.nativeHumanRequests!==true||p.nativeLocalTools!==false||process.platform!=="win32"||process.arch!=="x64"||createHash("sha256").update(readFileSync(binary)).digest("hex")!=="dd13bdb162a184fa04039488b234a8258ef9b76f84e926c505d5742b19249a6a"))throw new ClientError("稳定本人输入 profile 必须匹配已核验二进制与保守工具配置；完整工具隔离仍待验证",409);
  if(p.nativeLocalTools===false&&p.nativeHumanRequests===true&&p.nativeHumanSchemaProfile===undefined)throw new ClientError("本人输入工具策略必须绑定明确的稳定 schema profile",409);
  const digest = createHash("sha256").update(content).update(readPrivateFileSync(config)).update(JSON.stringify([binary,st.dev,String(st.ino),st.size,st.mtimeMs])).digest("hex");
  return { profile: p, digest, path };
}
export function ownedRuntime(endpoint: string): OwnedRuntime | null {
  return live.get(endpoint)?.identity() ?? null;
}

/** A child pipe has one writer and no externally connectable control listener. */
export class CodexStdio extends EventEmitter {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly descriptor: OwnedRuntime;
  private readonly lock: string | undefined;
  private readonly managed: ReturnType<typeof claimControlledSession>;
  private readonly lockIdentity: { dev: number; ino: number | bigint } | undefined;
  private readonly digest: string;
  private closing = false;
  private exited = false;
  private buffer = Buffer.alloc(0);
  private killTimer: NodeJS.Timeout | undefined;
  readonly stopped: Promise<void>;
  constructor(private readonly endpoint: string) {
    super();
    const { profile, digest } = stdioProfile(endpoint); this.digest = digest;
    if (live.has(endpoint)) throw new ClientError("私有控制实例已被占用",409);
    this.managed=claimControlledSession(endpoint);
    if(this.managed){
      this.child=this.managed.child;
      this.descriptor={pid:this.child.pid??0,generation:this.managed.generation,profile_digest:digest,cwd:profile.cwd};
    }else{
    this.lock = join(profile.home, "anyvia-writer.lock");
    let fd: number;
    try { fd = openSync(this.lock, constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL, 0o600); } catch { throw new ClientError("控制实例锁已存在；须核对旧进程后人工恢复",409); }
    try { this.lockIdentity = fstatSync(fd); writeSync(fd, JSON.stringify({gateway_pid:process.pid,generation:randomUUID()})); } finally { closeSync(fd); }
    const localTools=profile.nativeHumanRequests===true&&profile.nativeLocalTools!==false;
    const overrides = [`approval_policy="${localTools?"on-request":"never"}"`,"sandbox_mode=\"read-only\"","web_search=\"disabled\"",
      ...["apps","plugins","remote_plugin","shell_tool","unified_exec","hooks","multi_agent","multi_agent_v2","goals","memories","tool_suggest","code_mode","code_mode_host","image_generation"].map(k => "features."+k+"="+(localTools&&["shell_tool","unified_exec"].includes(k)?"true":"false"))];
    this.child = spawn(profile.executable, ["app-server","--strict-config","--listen","stdio://", ...overrides.flatMap(v => ["-c",v])], {
      cwd: profile.cwd, env: { PATH: process.env.PATH, HOME: profile.home, CODEX_HOME: profile.home, LANG:"en_US.UTF-8" }, stdio:["pipe","pipe","pipe"],
    });
    this.descriptor = {pid:this.child.pid ?? 0,generation:randomUUID(),profile_digest:digest,cwd:profile.cwd};
    }
    live.set(endpoint,this);
    this.stopped = new Promise(resolve => {
      const finish = () => {
        if (this.exited) return; this.exited = true; this.closing = true;
        clearTimeout(this.killTimer); if (live.get(endpoint) === this) live.delete(endpoint);
        try { if(this.lock&&this.lockIdentity){const st=lstatSync(this.lock); if (st.dev===this.lockIdentity.dev && st.ino===this.lockIdentity.ino) unlinkSync(this.lock);} } catch { /* Retain changed or unavailable locks. */ }
        this.managed?.close();this.emit("close"); resolve();
      };
      this.child.once("close",finish); this.child.once("error",() => { this.emit("error",new Error("控制子进程启动失败")); finish(); });
    });
    this.child.stderr.resume();
    this.child.stderr.on("error",()=>this.terminate());
    this.child.stdin.on("error",()=>this.terminate());
    this.child.stdout.on("error",()=>this.terminate());
    this.child.stdout.on("end",()=>this.terminate());
    this.child.stdout.on("data",(chunk:Buffer) => {
      this.buffer=Buffer.concat([this.buffer,chunk]);
      let at: number;
      while ((at=this.buffer.indexOf(10))>=0) {
        if(at>4*1024*1024){this.terminate();return;}
        const frame=this.buffer.subarray(0,at);this.buffer=this.buffer.subarray(at+1);
        if(frame.length)this.emit("message",frame);
      }
      if(this.buffer.length>4*1024*1024)this.terminate();
    });
    if(this.managed)queueMicrotask(()=>{if(this.identity())this.emit("open");else this.terminate();});
    else this.child.once("spawn",()=>this.emit("open"));
  }
  identity(): OwnedRuntime | null {
    if (this.closing || this.exited || !this.descriptor.pid) return null;
    try { if (stdioProfile(this.endpoint).digest !== this.digest) return null; } catch { return null; }
    return {...this.descriptor};
  }
  send(data: string, callback?: (error?: Error | null) => void): void {
    if (!this.identity()) { callback?.(new Error("私有控制实例已失效")); this.terminate(); return; }
    try {const encoded=this.managed?this.managed.encode(data):data;this.child.stdin.write(encoded+"\n",callback);}
    catch(error){callback?.(error instanceof Error?error:new Error("无效的受管请求"));this.terminate();}
  }
  terminate(): void {
    if (this.closing) return; this.closing=true;
    if(this.managed){this.managed.close();this.emit("close");return;}
    this.child.stdin.end(); this.child.kill("SIGTERM");
    this.killTimer=setTimeout(()=>{if(!this.exited)this.child.kill("SIGKILL");},3000); this.killTimer.unref();
    this.emit("close");
  }
}
