import { EventEmitter } from "node:events";
import type koffiApi from "koffi";
import { createRequire } from "node:module";
import { HostError } from "@anyvia/contracts/host";

/** CreateProcess argument quoting, independent of cmd.exe or PowerShell. */
export function windowsArgument(value: string): string {
  if (value.includes("\0") || /[\r\n]/u.test(value)) throw new HostError("INVALID_REQUEST");
  return '"' + value.replace(/(\\*)"/gu, '$1$1\\"').replace(/(\\+)$/u, "$1$1") + '"';
}
type Handle = unknown;
type Kernel = ReturnType<typeof kernel>;
let sharedKernel: Kernel | undefined;
const loadFfi = () => createRequire(import.meta.url)("koffi") as typeof koffiApi;
function kernel() {
  const koffi = loadFfi();
  const library = koffi.load("kernel32.dll");
  const security = koffi.struct("AnyviaNativeSecurity", { nLength: "uint32_t", lpSecurityDescriptor: "void *", bInheritHandle: "int" });
  const startup = koffi.struct("AnyviaNativeStartup", { cb: "uint32_t", lpReserved: "void *", lpDesktop: "void *", lpTitle: "void *", dwX: "uint32_t", dwY: "uint32_t", dwXSize: "uint32_t", dwYSize: "uint32_t", dwXCountChars: "uint32_t", dwYCountChars: "uint32_t", dwFillAttribute: "uint32_t", dwFlags: "uint32_t", wShowWindow: "uint16_t", cbReserved2: "uint16_t", lpReserved2: "void *", hStdInput: "void *", hStdOutput: "void *", hStdError: "void *" });
  const extended = koffi.struct("AnyviaNativeStartupEx", { StartupInfo: startup, lpAttributeList: "void *" });
  koffi.struct("AnyviaNativeProcessInfo", { hProcess: "void *", hThread: "void *", dwProcessId: "uint32_t", dwThreadId: "uint32_t" });
  const basic = koffi.struct("AnyviaNativeJobBasic", { PerProcessUserTimeLimit: "int64_t", PerJobUserTimeLimit: "int64_t", LimitFlags: "uint32_t", MinimumWorkingSetSize: "size_t", MaximumWorkingSetSize: "size_t", ActiveProcessLimit: "uint32_t", Affinity: "uintptr_t", PriorityClass: "uint32_t", SchedulingClass: "uint32_t" });
  const counters = koffi.struct("AnyviaNativeIOCounters", { ReadOperationCount: "uint64_t", WriteOperationCount: "uint64_t", OtherOperationCount: "uint64_t", ReadTransferCount: "uint64_t", WriteTransferCount: "uint64_t", OtherTransferCount: "uint64_t" });
  const limits = koffi.struct("AnyviaNativeJobLimits", { BasicLimitInformation: basic, IoInfo: counters, ProcessMemoryLimit: "size_t", JobMemoryLimit: "size_t", PeakProcessMemoryUsed: "size_t", PeakJobMemoryUsed: "size_t" });
  return {
    security, extended, limits,
    pipe: library.func("int CreatePipe(_Out_ void **read,_Out_ void **write,AnyviaNativeSecurity *security,uint32_t size)"),
    inherit: library.func("int SetHandleInformation(void *handle,uint32_t mask,uint32_t flags)"),
    attributes: library.func("int InitializeProcThreadAttributeList(void *list,uint32_t count,uint32_t flags,_Inout_ size_t *bytes)"),
    update: library.func("int UpdateProcThreadAttribute(void *list,uint32_t flags,uintptr_t attribute,void *value,size_t bytes,void *previous,void *returned)"),
    deleteAttributes: library.func("void DeleteProcThreadAttributeList(void *list)"),
    create: library.func("int CreateProcessW(void *application,void *command,void *processSecurity,void *threadSecurity,int inherit,uint32_t flags,void *environment,void *cwd,AnyviaNativeStartupEx *startup,_Out_ AnyviaNativeProcessInfo *info)"),
    job: library.func("void *CreateJobObjectW(void *security,void *name)"),
    jobLimits: library.func("int SetInformationJobObject(void *job,int kind,AnyviaNativeJobLimits *limits,uint32_t bytes)"),
    assign: library.func("int AssignProcessToJobObject(void *job,void *process)"),
    resume: library.func("uint32_t ResumeThread(void *thread)"),
    peek: library.func("int PeekNamedPipe(void *pipe,void *buffer,uint32_t bytes,void *read,_Out_ uint32_t *available,void *left)"),
    read: library.func("int ReadFile(void *file,void *buffer,uint32_t bytes,_Out_ uint32_t *read,void *overlapped)"),
    write: library.func("int WriteFile(void *file,void *buffer,uint32_t bytes,_Out_ uint32_t *written,void *overlapped)"),
    wait: library.func("uint32_t WaitForSingleObject(void *handle,uint32_t timeout)"),
    exit: library.func("int GetExitCodeProcess(void *process,_Out_ uint32_t *code)"),
    terminate: library.func("int TerminateJobObject(void *job,uint32_t code)"),
    terminateProcess: library.func("int TerminateProcess(void *process,uint32_t code)"),
    close: library.func("int CloseHandle(void *handle)"),
    windows: library.func("uint32_t GetWindowsDirectoryW(void *buffer,uint32_t chars)")
  };
}
const wide = (value: string) => Buffer.from(value + "\0", "utf16le");

/** Synchronous WriteFile to the actual native stdin; no stream queue or shell.
 * This is an owned-runtime transport. A Job provides lifecycle exclusion only;
 * it does not claim another user's SID, enforced task quotas, or strong proof. */
export class WindowsNativeProcess extends EventEmitter {
  readonly stdout = new EventEmitter();
  readonly stderr = new EventEmitter();
  readonly stdin = Object.assign(new EventEmitter(), { destroyed: false, writableNeedDrain: false, writableLength: 0, end: () => this.closeInput(), destroy: () => this.closeInput() });
  readonly pid: number;
  exitCode: number | null = null;
  private readonly api: Kernel;
  private input: Handle;
  private output: Handle;
  private errors: Handle;
  private native: Handle;
  private job: Handle;
  private readonly timer: NodeJS.Timeout;
  constructor(executable: string, args: string[], cwd: string, environment: NodeJS.ProcessEnv) {
    super(); if (process.platform !== "win32") throw new HostError("CAPABILITY_UNVERIFIED");
    this.api = sharedKernel ??= kernel(); const api = this.api, koffi = loadFfi(), owned: Handle[] = [];
    const pipe = () => { const read: Handle[] = [null], write: Handle[] = [null]; if (!api.pipe(read, write, { nLength: koffi.sizeof(api.security), lpSecurityDescriptor: null, bInheritHandle: 1 }, 65536)) throw new HostError("NODE_UNAVAILABLE"); owned.push(read[0], write[0]); return [read[0], write[0]]; };
    let inputRead: Handle, inputWrite: Handle, outputRead: Handle, outputWrite: Handle, errorRead: Handle, errorWrite: Handle;
    let attributeList: Buffer | undefined, handles: unknown; const information: Record<string, unknown> = {};
    try {
      [inputRead, inputWrite] = pipe(); [outputRead, outputWrite] = pipe(); [errorRead, errorWrite] = pipe();
      for (const handle of [inputWrite, outputRead, errorRead]) if (!api.inherit(handle, 1, 0)) throw new HostError("NODE_UNAVAILABLE");
      const bytes = [0]; api.attributes(null, 1, 0, bytes); if (!Number.isSafeInteger(Number(bytes[0])) || Number(bytes[0]) <= 0 || Number(bytes[0]) > 65536) throw new HostError("NODE_UNAVAILABLE");
      attributeList = Buffer.alloc(Number(bytes[0])); if (!api.attributes(attributeList, 1, 0, bytes)) throw new HostError("NODE_UNAVAILABLE");
      handles = koffi.alloc(koffi.pointer("void"), 3); koffi.encode(handles, koffi.array(koffi.pointer("void"), 3), [inputRead, outputWrite, errorWrite]); if (!api.update(attributeList, 0, 0x20002, handles, koffi.sizeof("void *") * 3, null, null)) throw new HostError("NODE_UNAVAILABLE");
      const windows = Buffer.alloc(65536), count = Number(api.windows(windows, 32768)); if (!count || count >= 32768) throw new HostError("NODE_UNAVAILABLE");
      const env = { ...environment, SystemRoot: windows.subarray(0, count * 2).toString("utf16le") };
      if (Object.entries(env).some(([key, value]) => key.includes("=") || key.includes("\0") || String(value).includes("\0"))) throw new HostError("INVALID_REQUEST");
      const block = Buffer.from(Object.entries(env).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.toLowerCase().localeCompare(b.toLowerCase())).map(([key, value]) => key + "=" + value).join("\0") + "\0\0", "utf16le");
      const start = { StartupInfo: { cb: koffi.sizeof(api.extended), dwFlags: 0x100, hStdInput: inputRead, hStdOutput: outputWrite, hStdError: errorWrite }, lpAttributeList: attributeList };
      if (!api.create(wide(executable), wide([executable, ...args].map(windowsArgument).join(" ")), null, null, 1, 0x80000 | 0x400 | 0x4 | 0x8000000, block, wide(cwd), start, information)) throw new HostError("NODE_UNAVAILABLE");
      this.native = information.hProcess; owned.push(this.native, information.hThread);
      this.job = api.job(null, null); owned.push(this.job); if (!this.job || !api.jobLimits(this.job, 9, { BasicLimitInformation: { LimitFlags: 0x2000 } }, koffi.sizeof(api.limits)) || !api.assign(this.job, this.native) || Number(api.resume(information.hThread)) === 0xffffffff) throw new HostError("NODE_UNAVAILABLE");
      this.pid = Number(information.dwProcessId); this.input = inputWrite; this.output = outputRead; this.errors = errorRead;
      for (const handle of [inputRead, outputWrite, errorWrite, information.hThread]) api.close(handle);
      owned.length = 0;
    } catch (error) { if (this.job!) api.terminate(this.job, 137); if (this.native!) api.terminateProcess(this.native, 137); for (const handle of owned) if (handle) api.close(handle); throw error; }
    finally { if (attributeList) api.deleteAttributes(attributeList); if (handles) koffi.free(handles); }
    this.timer = setInterval(() => this.poll(), 10); this.timer.unref();
  }
  writeSync(bytes: Buffer, finalCheck?: () => void): void {
    if (this.stdin.destroyed || this.exitCode !== null) throw new HostError("DELIVERY_UNKNOWN");
    let offset = 0;
    while (offset < bytes.length) { const written = [0]; finalCheck?.(); if (!this.api.write(this.input, bytes.subarray(offset), bytes.length - offset, written, null) || Number(written[0]) <= 0) { this.closeInput(); throw new HostError("DELIVERY_UNKNOWN"); } offset += Number(written[0]); }
  }
  private poll(): void {
    for (const [handle, surface] of [[this.output, this.stdout], [this.errors, this.stderr]] as const) {
      const available = [0]; if (!this.api.peek(handle, null, 0, null, available, null) || !available[0]) continue;
      const bytes = Buffer.alloc(Math.min(Number(available[0]), 65536)), read = [0]; if (this.api.read(handle, bytes, bytes.length, read, null) && read[0]) surface.emit("data", bytes.subarray(0, Number(read[0])));
    }
    const code = [259]; if (Number(this.api.wait(this.native, 0)) !== 0 || !this.api.exit(this.native, code)) return;
    this.exitCode = Number(code[0]); clearInterval(this.timer); this.closeInput(); for (const handle of [this.output, this.errors, this.native, this.job]) this.api.close(handle); this.emit("exit", this.exitCode, null);
  }
  private closeInput(): void { if (this.stdin.destroyed) return; this.stdin.destroyed = true; this.api.close(this.input); }
  kill(): boolean { return this.exitCode === null && !!this.api.terminate(this.job, 137); }
}
