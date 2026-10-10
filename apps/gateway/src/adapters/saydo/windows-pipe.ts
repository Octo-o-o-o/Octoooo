// 从固定 SayDo native 源抽取的 pipe-only 依赖闭包；待独立 OS 验证。
// Windows native bindings(koffi,同步加载)。只在 win32 调 kernel32/advapi32。
// 失败 fail-closed:不得回退 taskkill / alive1 / icacls /grant。

import { randomUUID } from "node:crypto";

import { createRequire } from "node:module";

function hostKind(){return process.platform;}


type WinIoFn = {
  (handle: unknown, buf: Buffer, n: number, written: number[], overlapped: unknown): number;
  async: (
    handle: unknown,
    buf: Buffer,
    n: number,
    written: number[],
    overlapped: unknown,
    cb: (err: Error | null, result: number) => void
  ) => void;
};


/** 注入 stdio overlapped 读/写/关/取消边界。不是真机 kernel32。 */
type Win32PipeIoNative = {
  ConnectNamedPipe?: (handle: unknown, overlapped: unknown) => number;
  ReadFile: (handle: unknown, buf: Buffer, n: number, written: number[], overlapped: unknown) => number;
  WriteFile: (handle: unknown, buf: Buffer, n: number, written: number[], overlapped: unknown) => number;
  CreateEventW: (sa: unknown, manualReset: number, initialState: number, name: unknown) => unknown;
  CloseHandle: (h: unknown) => number;
  GetLastError: () => number;
  SetLastError: (code: number) => void;
  CancelIoEx: (handle: unknown, overlapped: unknown) => number;
  GetOverlappedResult: (
    handle: unknown,
    overlapped: unknown,
    transferred: number[],
    wait: number
  ) => number;
  WaitForSingleObject: (handle: unknown, ms: number) => number;
};


type Win32PipeIoResult = { kind: "data"; bytes: number } | { kind: "eof" };


type Win32PipeIoSession = {
  readonly buffer: Buffer;
  readonly overlapped: unknown;
  readonly event: unknown;
  readonly promise: Promise<Win32PipeIoResult>;
  readonly failure: Promise<Error>;
  requestCancel(): Error | undefined;
};


const require = createRequire(import.meta.url);


const platformNativeErrors = new WeakSet<object>();


class PlatformNativeError extends Error {
  readonly frozenMessage: string;
  readonly frozenStack: string;
  constructor(message: string) {
    super(message);
    this.name = "PlatformNativeError";
    const stack = typeof this.stack === "string" ? this.stack : message;
    this.frozenMessage = message;
    this.frozenStack = stack;
    Object.defineProperty(this, "message", {
      value: message,
      writable: false,
      configurable: false
    });
    Object.defineProperty(this, "stack", {
      value: stack,
      writable: false,
      configurable: false
    });
    Object.defineProperty(this, "frozenMessage", {
      value: message,
      writable: false,
      configurable: false,
      enumerable: true
    });
    Object.defineProperty(this, "frozenStack", {
      value: stack,
      writable: false,
      configurable: false,
      enumerable: true
    });
    platformNativeErrors.add(this);
  }
}


function isPlatformNativeError(err: unknown): err is PlatformNativeError {
  return typeof err === "object" && err !== null && platformNativeErrors.has(err);
}


/** bind catch 的受控收口；不读 unknown 的 message/String。 */
function captureNativeBindFailure(err: unknown): Error {
  if (isPlatformNativeError(err)) return new PlatformNativeError(err.frozenMessage);
  return new PlatformNativeError("native bind failed");
}


interface KoffiLib {
  func: (sig: string) => (...args: never[]) => unknown;
}


interface KoffiDecode {
  (value: unknown, type: unknown): unknown;
  (value: unknown, type: unknown, len: number): unknown;
  (value: unknown, offset: number, type: unknown): unknown;
  string16: (ptr: unknown) => string;
}


interface Koffi {
  load: (name: string) => KoffiLib;
  struct: (name: string, def: Record<string, string | unknown>) => unknown;
  decode: KoffiDecode;
  address: (ptr: unknown) => bigint | number;
  sizeof: (type: unknown) => number;
  offsetof: (type: unknown, field: string) => number;
  pointer: (name: string, ref: unknown) => unknown;
  opaque: () => unknown;
}


type Native = {
koffi: Koffi;
TOKEN_USER: unknown;
GetProcessTimes: (h: unknown, c: object, e: object, k: object, u: object) => number;
OpenProcess: (access: number, inherit: number, pid: number) => unknown;
CloseHandle: (h: unknown) => number;
GetLastError: () => number;
SetLastError: (code: number) => void;
GetExitCodeProcess: (h: unknown, code: number[]) => number;
GetCurrentProcess: () => unknown;
OpenProcessToken: (proc: unknown, access: number, token: unknown[]) => number;
GetTokenInformation: (
    token: unknown,
    cls: number,
    buf: Buffer,
    len: number,
    needed: number[]
  ) => number;
ConvertSidToStringSidW: (sid: unknown, out: unknown[]) => number;
LocalFree: (h: unknown) => unknown;
GetNamedSecurityInfoW: (
    path: string,
    objType: number,
    info: number,
    owner: unknown[],
    group: unknown[],
    dacl: unknown[],
    sacl: unknown[],
    sd: unknown[]
  ) => number;
GetSecurityInfo: (handle: unknown, objType: number, info: number, owner: unknown[], group: unknown[], dacl: unknown[], sacl: unknown[], sd: unknown[]) => number;
GetNamedPipeClientProcessId: (handle: unknown, pid: number[]) => number;
GetNamedPipeServerProcessId: (handle: unknown, pid: number[]) => number;
ConvertStringSecurityDescriptorToSecurityDescriptorW: (
    sddl: string,
    rev: number,
    sd: unknown[],
    size: number[]
  ) => number;
GetSecurityDescriptorControl: (
    sd: unknown,
    control: number[],
    revision: number[]
  ) => number;
GetAclInformation: (
    acl: unknown,
    info: Buffer,
    infoLen: number,
    infoClass: number
  ) => number;
GetAce: (acl: unknown, index: number, ace: unknown[]) => number;
EqualSid: (sid1: unknown, sid2: unknown) => number;
ConvertStringSidToSidW: (sid: string, out: unknown[]) => number;
CreateNamedPipeW: (
    name: string,
    openMode: number,
    pipeMode: number,
    maxInstances: number,
    outBuf: number,
    inBuf: number,
    timeout: number,
    sa: object | null
  ) => unknown;
ConnectNamedPipe: (handle: unknown, overlapped: unknown) => number;
ReadFile: WinIoFn;
WriteFile: WinIoFn;
WaitForSingleObject: (handle: unknown, ms: number) => number;
CreateEventW: (sa: unknown, manualReset: number, initialState: number, name: unknown) => unknown;
CancelIoEx: (handle: unknown, overlapped: unknown) => number;
GetOverlappedResult: (
    handle: unknown,
    overlapped: unknown,
    transferred: number[],
    wait: number
  ) => number;
CreateFileW: (
    path: string,
    access: number,
    share: number,
    sa: object | null,
    disp: number,
    flags: number,
    template: unknown
  ) => unknown;
SECURITY_ATTRIBUTES: unknown;
OVERLAPPED: unknown;
};


const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

const TOKEN_QUERY = 0x0008;

const TokenUser = 1;

const SE_FILE_OBJECT = 1;

const OWNER_SECURITY_INFORMATION = 0x00000001;

const DACL_SECURITY_INFORMATION = 0x00000004;

const SDDL_REVISION_1 = 1;

const ERROR_NOT_FOUND = 1168;

const STILL_ACTIVE = 259;

const FILE_FLAG_FIRST_PIPE_INSTANCE = 0x00080000;

const WIN32_FILE_FLAG_OVERLAPPED = 0x40000000;

const WIN32_ERROR_HANDLE_EOF = 38;

const WIN32_ERROR_BROKEN_PIPE = 109;

const WIN32_ERROR_IO_INCOMPLETE = 996;

const WIN32_ERROR_IO_PENDING = 997;

const WIN32_ERROR_PIPE_NOT_CONNECTED = 233;

const WAIT_OBJECT_0 = 0;

const WAIT_TIMEOUT = 258;

const OPEN_EXISTING = 3;

const INVALID_HANDLE_VALUE = -1n;


let cached: Native | null = null;

let bindError: Error | null = null;


function nativeSync(): Native {
  if (hostKind() !== "win32") throw new PlatformNativeError("win32 native API called on non-Windows");
  if (cached) return cached;
  if (bindError) {
    throw new PlatformNativeError(
      bindError instanceof PlatformNativeError ? bindError.frozenMessage : "native bind failed"
    );
  }
  try {
    cached = bindNow();
    return cached;
  } catch (err) {
    bindError = captureNativeBindFailure(err);
    throw new PlatformNativeError(
      bindError instanceof PlatformNativeError ? bindError.frozenMessage : "native bind failed"
    );
  }
}


function assertSupportedWin32Arch(): void {
  if (process.arch !== "x64" && process.arch !== "arm64") {
    throw new PlatformNativeError(`unsupported win32 arch:${process.arch}`);
  }
}


function bindNow(): Native {
 assertSupportedWin32Arch();
 const koffi=require("koffi") as Koffi;
 const kernel32=koffi.load("kernel32.dll"),advapi32=koffi.load("advapi32.dll");
 koffi.struct("ANYVIA_PC_FILETIME",{dwLowDateTime:"uint32",dwHighDateTime:"uint32"});
 const TOKEN_USER=koffi.struct("ANYVIA_PC_TOKEN_USER",{Sid:"void *",Attributes:"uint32"});
 const SECURITY_ATTRIBUTES=koffi.struct("ANYVIA_PC_SECURITY_ATTRIBUTES",{nLength:"uint32",lpSecurityDescriptor:"void *",bInheritHandle:"int32"});
 const OVERLAPPED=koffi.struct("ANYVIA_PC_OVERLAPPED",{Internal:"uintptr",InternalHigh:"uintptr",Offset:"uint32",OffsetHigh:"uint32",hEvent:"void *"});
 return {koffi,
TOKEN_USER,
SECURITY_ATTRIBUTES,
OVERLAPPED,
GetProcessTimes: kernel32.func(
      "int32 __stdcall GetProcessTimes(void *, _Out_ ANYVIA_PC_FILETIME *, _Out_ ANYVIA_PC_FILETIME *, _Out_ ANYVIA_PC_FILETIME *, _Out_ ANYVIA_PC_FILETIME *)"
    ) as Native["GetProcessTimes"],
OpenProcess: kernel32.func("void * __stdcall OpenProcess(uint32, int32, uint32)") as Native["OpenProcess"],
CloseHandle: kernel32.func("int32 __stdcall CloseHandle(void *)") as Native["CloseHandle"],
GetLastError: kernel32.func("uint32 __stdcall GetLastError()") as () => number,
SetLastError: kernel32.func("void __stdcall SetLastError(uint32)") as Native["SetLastError"],
GetExitCodeProcess: kernel32.func(
      "int32 __stdcall GetExitCodeProcess(void *, _Out_ uint32 *)"
    ) as Native["GetExitCodeProcess"],
GetCurrentProcess: kernel32.func("void * __stdcall GetCurrentProcess()") as Native["GetCurrentProcess"],
OpenProcessToken: advapi32.func(
      "int32 __stdcall OpenProcessToken(void *, uint32, _Out_ void **)"
    ) as Native["OpenProcessToken"],
GetTokenInformation: advapi32.func(
      "int32 __stdcall GetTokenInformation(void *, uint32, void *, uint32, _Out_ uint32 *)"
    ) as Native["GetTokenInformation"],
ConvertSidToStringSidW: advapi32.func(
      "int32 __stdcall ConvertSidToStringSidW(void *, _Out_ void **)"
    ) as Native["ConvertSidToStringSidW"],
LocalFree: kernel32.func("void * __stdcall LocalFree(void *)") as Native["LocalFree"],
GetNamedSecurityInfoW: advapi32.func(
      "uint32 __stdcall GetNamedSecurityInfoW(str16, int, uint32, _Out_ void **, _Out_ void **, _Out_ void **, _Out_ void **, _Out_ void **)"
    ) as Native["GetNamedSecurityInfoW"],
ConvertStringSecurityDescriptorToSecurityDescriptorW: advapi32.func(
      "int32 __stdcall ConvertStringSecurityDescriptorToSecurityDescriptorW(str16, uint32, _Out_ void **, _Out_ uint32 *)"
    ) as Native["ConvertStringSecurityDescriptorToSecurityDescriptorW"],
GetSecurityDescriptorControl: advapi32.func(
      "int32 __stdcall GetSecurityDescriptorControl(void *, _Out_ uint16 *, _Out_ uint32 *)"
    ) as Native["GetSecurityDescriptorControl"],
GetAclInformation: advapi32.func(
      "int32 __stdcall GetAclInformation(void *, _Out_ uint8 *, uint32, uint32)"
    ) as Native["GetAclInformation"],
GetAce: advapi32.func("int32 __stdcall GetAce(void *, uint32, _Out_ void **)") as Native["GetAce"],
EqualSid: advapi32.func("int32 __stdcall EqualSid(void *, void *)") as Native["EqualSid"],
ConvertStringSidToSidW: advapi32.func(
      "int32 __stdcall ConvertStringSidToSidW(str16, _Out_ void **)"
    ) as Native["ConvertStringSidToSidW"],
CreateNamedPipeW: kernel32.func(
      "void * __stdcall CreateNamedPipeW(str16, uint32, uint32, uint32, uint32, uint32, uint32, _In_ ANYVIA_PC_SECURITY_ATTRIBUTES *)"
    ) as Native["CreateNamedPipeW"],
ConnectNamedPipe: kernel32.func(
      "int32 __stdcall ConnectNamedPipe(void *, void *)"
    ) as Native["ConnectNamedPipe"],
GetSecurityInfo: advapi32.func("uint32 __stdcall GetSecurityInfo(void *, uint32, uint32, _Out_ void **, _Out_ void **, _Out_ void **, _Out_ void **, _Out_ void **)") as Native["GetSecurityInfo"],
GetNamedPipeClientProcessId: kernel32.func("int32 __stdcall GetNamedPipeClientProcessId(void *, _Out_ uint32 *)") as Native["GetNamedPipeClientProcessId"],
GetNamedPipeServerProcessId: kernel32.func("int32 __stdcall GetNamedPipeServerProcessId(void *, _Out_ uint32 *)") as Native["GetNamedPipeServerProcessId"],
ReadFile: kernel32.func(
      "int32 __stdcall ReadFile(void *, uint8 *, uint32, _Out_ uint32 *, void *)"
    ) as Native["ReadFile"],
WriteFile: kernel32.func(
      "int32 __stdcall WriteFile(void *, uint8 *, uint32, _Out_ uint32 *, void *)"
    ) as Native["WriteFile"],
WaitForSingleObject: kernel32.func(
      "uint32 __stdcall WaitForSingleObject(void *, uint32)"
    ) as Native["WaitForSingleObject"],
CreateEventW: kernel32.func(
      "void * __stdcall CreateEventW(void *, int32, int32, void *)"
    ) as Native["CreateEventW"],
CancelIoEx: kernel32.func(
      "int32 __stdcall CancelIoEx(void *, void *)"
    ) as Native["CancelIoEx"],
GetOverlappedResult: kernel32.func(
      "int32 __stdcall GetOverlappedResult(void *, void *, _Out_ uint32 *, int32)"
    ) as Native["GetOverlappedResult"],
CreateFileW: kernel32.func(
      "void * __stdcall CreateFileW(str16, uint32, uint32, _In_ ANYVIA_PC_SECURITY_ATTRIBUTES *, uint32, uint32, void *)"
    ) as Native["CreateFileW"]};
}


function sidToString(n: Native, sid: unknown): string {
  const out: unknown[] = [null];
  if (!n.ConvertSidToStringSidW(sid, out) || out[0] == null) {
    throw new PlatformNativeError("ConvertSidToStringSidW failed");
  }
  try {
    const text = n.koffi.decode.string16(out[0]);
    if (typeof text !== "string") throw new PlatformNativeError("ConvertSidToStringSidW decode failed");
    return text;
  } finally {
    n.LocalFree(out[0]);
  }
}


function currentUserSid(): string {
  const n = nativeSync();
  return processUserSid(n, n.GetCurrentProcess());
}


function processUserSid(n: Native, processHandle: unknown): string {
  const token: unknown[] = [null];
  if (!n.OpenProcessToken(processHandle, TOKEN_QUERY, token) || token[0] == null) {
    throw new PlatformNativeError("OpenProcessToken failed");
  }
  return withCheckedHandle(n, token[0], "OpenProcessToken", () => {
    const needed = [0];
    n.GetTokenInformation(token[0], TokenUser, Buffer.alloc(0), 0, needed);
    const size = needed[0] ?? 0;
    if (size <= 0) throw new PlatformNativeError("GetTokenInformation size failed");
    const buf = Buffer.alloc(size);
    const needed2 = [0];
    if (!n.GetTokenInformation(token[0], TokenUser, buf, buf.length, needed2)) {
      throw new PlatformNativeError("GetTokenInformation failed");
    }
    const decoded = n.koffi.decode(buf, n.TOKEN_USER) as { Sid?: unknown };
    if (decoded.Sid == null) throw new PlatformNativeError("TOKEN_USER.Sid missing");
    return sidToString(n, decoded.Sid);
  });
}

const ACCESS_ALLOWED_ACE_TYPE = 0x00;

const SE_DACL_PRESENT = 0x0004;

const SE_DACL_PROTECTED = 0x1000;

const ACL_SIZE_INFORMATION = 2;

const ACE_SID_OFFSET = 8;

const SID_STRING_RE = /^S-\d+(-\d+)+$/iu;

// Microsoft Learn「SID Strings」里有稳定 well-known SID 的官方两字母别名。
// 域相关别名(DA/DU…)没有机器无关 SID，不能在这里臆造，只能当未知 fail-closed。
const SDDL_SID_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  WD: "S-1-1-0",
  CO: "S-1-3-0",
  CG: "S-1-3-1",
  OW: "S-1-3-4",
  NU: "S-1-5-2",
  IU: "S-1-5-4",
  SU: "S-1-5-6",
  AN: "S-1-5-7",
  ED: "S-1-5-9",
  PS: "S-1-5-10",
  AU: "S-1-5-11",
  RC: "S-1-5-12",
  SY: "S-1-5-18",
  LS: "S-1-5-19",
  NS: "S-1-5-20",
  BA: "S-1-5-32-544",
  BU: "S-1-5-32-545",
  BG: "S-1-5-32-546",
  PU: "S-1-5-32-547",
  AO: "S-1-5-32-548",
  SO: "S-1-5-32-549",
  PO: "S-1-5-32-550",
  BO: "S-1-5-32-551",
  RE: "S-1-5-32-552",
  RU: "S-1-5-32-554",
  RD: "S-1-5-32-555",
  NO: "S-1-5-32-556",
  MU: "S-1-5-32-558",
  LU: "S-1-5-32-559",
  IS: "S-1-5-32-568",
  CY: "S-1-5-32-569",
  ER: "S-1-5-32-573",
  CD: "S-1-5-32-574",
  RA: "S-1-5-32-575",
  ES: "S-1-5-32-576",
  MS: "S-1-5-32-577",
  HA: "S-1-5-32-578",
  AA: "S-1-5-32-579",
  RM: "S-1-5-32-580",
  AC: "S-1-15-2-1",
  LW: "S-1-16-4096",
  ME: "S-1-16-8192",
  MP: "S-1-16-8448",
  HI: "S-1-16-12288",
  SI: "S-1-16-16384"
});


type Win32AclAceView = {
  aceType: number;
  aceFlags: number;
  mask: number;
  trusteeSid: string;
};


type Win32AclReadbackView = {
  ownerSid: string;
  control: number;
  aces: Win32AclAceView[];
};


function canonicalizeWin32SidToken(token: string): string | null {
  const trimmed = token.trim();
  if (SID_STRING_RE.test(trimmed)) return trimmed.toUpperCase();
  const mapped = SDDL_SID_ALIASES[trimmed.toUpperCase()];
  return mapped ?? null;
}


function sidTokensEqual(left: string, right: string): boolean {
  const a = canonicalizeWin32SidToken(left);
  const b = canonicalizeWin32SidToken(right);
  return a != null && b != null && a === b;
}


/** 按顺序校验 ACE 头与 SID 长度；未知布局不得先按 allow 布局读内存。 */
function decodeWin32AllowedAce(read: (offset: number, type: "uint8" | "uint16" | "uint32") => number): {
  aceType: number;
  aceFlags: number;
  mask: number;
  sidBuf: Buffer;
} {
  const aceType = read(0, "uint8");
  if (aceType !== ACCESS_ALLOWED_ACE_TYPE) {
    throw new PlatformNativeError(`ACL readback ACE type not allow:${String(aceType)}`);
  }
  const aceSize = read(2, "uint16");
  if (!Number.isInteger(aceSize) || aceSize < ACE_SID_OFFSET + 8) {
    throw new PlatformNativeError("ACL ACE size invalid");
  }
  const subCount = read(ACE_SID_OFFSET + 1, "uint8");
  if (!Number.isInteger(subCount) || subCount < 0 || subCount > 15) {
    throw new PlatformNativeError("ACL ACE SID subauthority invalid");
  }
  const sidLen = 8 + subCount * 4;
  if (aceSize < ACE_SID_OFFSET + sidLen) {
    throw new PlatformNativeError("ACL ACE SID truncated");
  }
  const sidBuf = Buffer.alloc(sidLen);
  for (let i = 0; i < sidLen; i += 1) sidBuf[i] = read(ACE_SID_OFFSET + i, "uint8");
  return { aceType, aceFlags: read(1, "uint8"), mask: read(4, "uint32"), sidBuf };
}


function aceTrusteeSidFromAllowedAce(n: Native, sidBuf: Buffer, currentSid: string): string {
  const currentPtr: unknown[] = [null];
  if (n.ConvertStringSidToSidW(currentSid, currentPtr) && currentPtr[0] != null) {
    try {
      if (n.EqualSid(currentPtr[0], sidBuf)) return currentSid;
    } finally {
      n.LocalFree(currentPtr[0]);
    }
  }
  return sidToString(n, sidBuf);
}


function readOwnerOnlyAclViewNative(n: Native, target: string | { handle: unknown }, currentSid: string): Win32AclReadbackView {
  const verifyOwner: unknown[] = [null];
  const verifyGroup: unknown[] = [null];
  const verifyDacl: unknown[] = [null];
  const verifySacl: unknown[] = [null];
  const verifySd: unknown[] = [null];
  const args = [
    SE_FILE_OBJECT,
    DACL_SECURITY_INFORMATION | OWNER_SECURITY_INFORMATION,
    verifyOwner,
    verifyGroup,
    verifyDacl,
    verifySacl,
    verifySd
  ] as const;
  const readRc = typeof target === "string" ? n.GetNamedSecurityInfoW(target, ...args) : n.GetSecurityInfo(target.handle, ...args);
  if (readRc !== 0 || verifySd[0] == null) {
    throw new PlatformNativeError(`ACL readback failed:${String(readRc)}`);
  }
  try {
    if (verifyOwner[0] == null) {
      throw new PlatformNativeError("ACL readback owner SID mismatch");
    }
    const ownerSid = sidToString(n, verifyOwner[0]);
    const control = [0];
    const revision = [0];
    if (!n.GetSecurityDescriptorControl(verifySd[0], control, revision)) {
      throw new PlatformNativeError("GetSecurityDescriptorControl failed");
    }
    if (verifyDacl[0] == null) {
      throw new PlatformNativeError("ACL readback DACL missing");
    }
    const info = Buffer.alloc(12);
    if (!n.GetAclInformation(verifyDacl[0], info, info.length, ACL_SIZE_INFORMATION)) {
      throw new PlatformNativeError(`GetAclInformation failed:${String(n.GetLastError())}`);
    }
    const aceCount = info.readUInt32LE(0);
    const aces: Win32AclAceView[] = [];
    for (let i = 0; i < aceCount; i += 1) {
      const ace: unknown[] = [null];
      if (!n.GetAce(verifyDacl[0], i, ace) || ace[0] == null) {
        throw new PlatformNativeError(`GetAce failed:${String(i)}`);
      }
      const decoded = decodeWin32AllowedAce((offset, type) => n.koffi.decode(ace[0], offset, type) as number);
      aces.push({
        aceType: decoded.aceType,
        aceFlags: decoded.aceFlags,
        mask: decoded.mask,
        trusteeSid: aceTrusteeSidFromAllowedAce(n, decoded.sidBuf, currentSid)
      });
    }
    return { ownerSid, control: control[0] ?? 0, aces };
  } finally {
    n.LocalFree(verifySd[0]);
  }
}


function isNullHandle(h: unknown): boolean {
  return h == null || h === 0 || h === 0n;
}


function closeHandleChecked(n: Pick<Native, "CloseHandle" | "GetLastError">, handle: unknown, label: string): void {
  if (isNullHandle(handle)) return;
  if (!n.CloseHandle(handle)) {
    throw new PlatformNativeError(`CloseHandle failed:${label}:err=${String(n.GetLastError())}`);
  }
}


function projectHandleFailure(err: unknown): Error {
  if (isPlatformNativeError(err)) return err;
  return new PlatformNativeError("checked handle failed");
}


/**
 * work 优先于 close；任意 rejection（含 falsy）都失败，不返回未初始化 result。
 * 未知对象投影为内部品牌，不原样抛出。
 */
function settleCheckedHandleWork<T>(work: () => T, close: () => void): T {
  let workFailed = false;
  let workError: unknown;
  let closeFailed = false;
  let closeError: unknown;
  let hasResult = false;
  let result: T | undefined;
  try {
    result = work();
    hasResult = true;
  } catch (err) {
    workFailed = true;
    workError = err;
  } finally {
    try {
      close();
    } catch (err) {
      closeFailed = true;
      closeError = err;
    }
  }
  if (workFailed) throw projectHandleFailure(workError);
  if (closeFailed) throw projectHandleFailure(closeError);
  if (!hasResult) throw new PlatformNativeError("checked handle work produced no result");
  return result as T;
}


function withCheckedHandle<T>(n: Native, handle: unknown, label: string, fn: () => T): T {
  return settleCheckedHandleWork(fn, () => closeHandleChecked(n, handle, label));
}


function processBirthFromHandleWin32(handle: unknown, pid: number): string | null {
  const n = nativeSync();
  const creation = { dwLowDateTime: 0, dwHighDateTime: 0 };
  const exit = { dwLowDateTime: 0, dwHighDateTime: 0 };
  const kernel = { dwLowDateTime: 0, dwHighDateTime: 0 };
  const user = { dwLowDateTime: 0, dwHighDateTime: 0 };
  if (!n.GetProcessTimes(handle, creation, exit, kernel, user)) {
    throw new PlatformNativeError(`GetProcessTimes failed:${String(pid)}:err=${String(n.GetLastError())}`);
  }
  return `ft:${String(creation.dwHighDateTime)}:${String(creation.dwLowDateTime)}:${String(pid)}`;
}


function processStillActiveFromHandleWin32(handle: unknown): boolean | "unknown" {
  const n = nativeSync();
  const code = [0];
  if (!n.GetExitCodeProcess(handle, code)) return "unknown";
  return code[0] === STILL_ACTIVE;
}


function handleAddress(n: Native, handle: unknown): bigint {
  const addr = n.koffi.address(handle);
  return typeof addr === "bigint" ? addr : BigInt(addr);
}


function isInvalidHandle(n: Native, handle: unknown): boolean {
  if (isNullHandle(handle)) return true;
  try {
    // koffi.address 在 Windows 返回无符号指针；-1 还必须按64位补码比较。
    // 否则失败的 CreateFile 会被误当成当前进程伪句柄继续查询。
    return BigInt.asIntN(64, handleAddress(n, handle)) === INVALID_HANDLE_VALUE;
  } catch {
    return true;
  }
}


function securityAttributes(n: Native, inherit: number): {
  nLength: number;
  lpSecurityDescriptor: null;
  bInheritHandle: number;
} {
  return {
    nLength: n.koffi.sizeof(n.SECURITY_ATTRIBUTES),
    lpSecurityDescriptor: null,
    bInheritHandle: inherit
  };
}


function pipeErrno(code: "EOF" | "EPIPE" | "EIO", message: string): NodeJS.ErrnoException {
  const err = new PlatformNativeError(message) as PlatformNativeError & NodeJS.ErrnoException;
  err.code = code;
  return err;
}


function win32IoFailure(code: "EPIPE" | "EIO", message: string, win32: number): NodeJS.ErrnoException {
  return pipeErrno(code, `${message}:win32=${String(win32)}`);
}


function projectIoFailure(err: unknown, fallback: "EIO" | "EPIPE", message: string): Error {
  if (isPlatformNativeError(err)) return err;
  return pipeErrno(fallback, message);
}


function isReadEofWin32(err: number): boolean {
  return err === WIN32_ERROR_BROKEN_PIPE || err === WIN32_ERROR_HANDLE_EOF;
}


function isWritePipeGoneWin32(err: number): boolean {
  return err === WIN32_ERROR_BROKEN_PIPE || err === WIN32_ERROR_PIPE_NOT_CONNECTED;
}


/**
 * overlapped ReadFile/WriteFile 在调用线程立即返回；GetLastError 必须同线程紧跟。
 * 不走 koffi func.async（worker 上的 LastError 不能回主线程）。
 * 完成前 OVERLAPPED/buffer/event/handle 保持强引用。
 */
function settleWin32Overlapped(
  ok: number,
  win32: number,
  bytes: number,
  maxBytes: number,
  kind: "read" | "write" | "connect"
): Win32PipeIoResult | { kind: "fail"; error: Error } {
  if (!Number.isInteger(bytes) || bytes < 0) {
    return { kind: "fail", error: pipeErrno("EIO", kind === "read" ? "named pipe read size invalid" : "named pipe write size invalid") };
  }
  if (ok) {
    if (bytes > maxBytes) {
      return {
        kind: "fail",
        error: pipeErrno("EIO", kind === "read" ? "named pipe read overflow" : "named pipe write overflow")
      };
    }
    if (kind === "read") {
      if (bytes <= 0) {
        return { kind: "fail", error: pipeErrno("EIO", "named pipe read empty success") };
      }
      return { kind: "data", bytes };
    }
    if (bytes !== maxBytes) {
      return { kind: "fail", error: pipeErrno("EIO", "named pipe write short") };
    }
    return { kind: "data", bytes };
  }
  if (kind === "read" && isReadEofWin32(win32)) {
    return { kind: "eof" };
  }
  if (kind === "write" && isWritePipeGoneWin32(win32)) {
    return { kind: "fail", error: win32IoFailure("EPIPE", "named pipe write failed", win32) };
  }
  if (win32 === WIN32_ERROR_IO_PENDING || win32 === WIN32_ERROR_IO_INCOMPLETE) {
    return {
      kind: "fail",
      error: win32IoFailure("EIO", kind === "read" ? "named pipe read pending" : "named pipe write pending", win32)
    };
  }
  return {
    kind: "fail",
    error: win32IoFailure("EIO", kind === "read" ? "named pipe read failed" : "named pipe write failed", win32)
  };
}


function makeOverlapped(n: Win32PipeIoNative, event: unknown): unknown {
  const withLayout = n as Win32PipeIoNative & Partial<Pick<Native, "koffi" | "OVERLAPPED">>;
  if (withLayout.koffi && withLayout.OVERLAPPED) {
    const size = withLayout.koffi.sizeof(withLayout.OVERLAPPED);
    const offset = withLayout.koffi.offsetof(withLayout.OVERLAPPED, "hEvent");
    if (size !== 32 || offset !== 24) throw pipeErrno("EIO", "unsupported OVERLAPPED layout");
    const address = BigInt(withLayout.koffi.address(event));
    if (address <= 0n) throw pipeErrno("EIO", "invalid OVERLAPPED event");
    const buf = Buffer.alloc(size);
    buf.writeBigUInt64LE(address, offset);
    return buf;
  }
  return { Internal: 0, InternalHigh: 0, Offset: 0, OffsetHigh: 0, hEvent: event };
}


function pipeApisUnavailable(n: Win32PipeIoNative, kind: "read" | "write" | "connect"): Error | undefined {
  if (kind === "connect" && typeof n.ConnectNamedPipe !== "function") return pipeErrno("EIO", "named pipe connect unavailable");
  if (typeof n.ReadFile !== "function" || typeof n.WriteFile !== "function") {
    return pipeErrno("EIO", kind === "read" ? "named pipe read unavailable" : "named pipe write unavailable");
  }
  if (
    typeof n.CreateEventW !== "function" ||
    typeof n.GetOverlappedResult !== "function" ||
    typeof n.WaitForSingleObject !== "function" ||
    typeof n.SetLastError !== "function" ||
    typeof n.GetLastError !== "function"
  ) {
    return pipeErrno("EIO", kind === "read" ? "named pipe read overlapped unavailable" : "named pipe write overlapped unavailable");
  }
  return undefined;
}


const heldPipeSessions = new Set<object>();


function startWin32HandleIo(
  n: Win32PipeIoNative,
  handle: unknown,
  buf: Buffer,
  kind: "read" | "write" | "connect"
): Win32PipeIoSession {
  let reportFailure!: (error: Error) => void;
  const failure = new Promise<Error>((resolve) => { reportFailure = resolve; });
  const unavailable = pipeApisUnavailable(n, kind);
  const rejected = (error: Error): Win32PipeIoSession => ({
    buffer: buf, overlapped: null, event: null, failure,
    promise: Promise.reject(error), requestCancel: () => error
  });
  if (unavailable) return rejected(unavailable);
  let event: unknown;
  try {
    event = n.CreateEventW(null, 1, 0, null);
  } catch {
    return rejected(pipeErrno("EIO", "CreateEventW failed"));
  }
  if (isNullHandle(event)) return rejected(win32IoFailure("EIO", "CreateEventW failed", n.GetLastError()));
  let overlapped: unknown;
  let layoutError: Error | undefined;
  try { overlapped = makeOverlapped(n, event); }
  catch { layoutError = pipeErrno("EIO", "OVERLAPPED layout failed"); }
  let settled = false;
  let completed = false;
  let cancelRequested = false;
  let lastCancelErr: Error | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const token = { buffer: buf, overlapped, event, handle };
  heldPipeSessions.add(token);
  const later = (work: () => void): void => {
    timer = setTimeout(work, 5);
    // 故障保留所有权,但不能让永不完成的内核请求阻挡宿主退出。
    if (cancelRequested) timer.unref();
  };
  const requestCancel = (): Error | undefined => {
    if (settled || completed) return undefined;
    if (cancelRequested) return lastCancelErr;
    cancelRequested = true;
    timer?.unref();
    try {
      if (!n.CancelIoEx(handle, overlapped)) {
        const error = n.GetLastError();
        if (error !== ERROR_NOT_FOUND) lastCancelErr = win32IoFailure("EIO", "CancelIoEx failed", error);
      }
    } catch { lastCancelErr = pipeErrno("EIO", "CancelIoEx failed"); }
    return lastCancelErr;
  };
  const fault = (error: Error): void => {
    reportFailure(error);
    requestCancel();
  };
  const promise = new Promise<Win32PipeIoResult>((resolve, reject) => {
    const finish = (result: Win32PipeIoResult | { kind: "fail"; error: Error }): void => {
      if (settled) return;
      completed = true;
      try { closeHandleChecked(n, event, "stdio-overlapped-event"); }
      catch (error) {
        reportFailure(projectIoFailure(error, "EIO", "event close failed"));
        // I/O 已终结,但事件关闭仍由本 session 持有;成功前不兑现释放 promise。
        later(() => finish(result));
        timer?.unref();
        return;
      }
      settled = true;
      heldPipeSessions.delete(token);
      if (result.kind === "fail") reject(result.error);
      else resolve(result);
    };
    const afterComplete = (): void => {
      const transferred = [0];
      let ok: number;
      let error: number;
      try {
        ok = n.GetOverlappedResult(handle, overlapped, transferred, 0);
        error = ok ? 0 : n.GetLastError();
      } catch {
        fault(pipeErrno("EIO", "named pipe result query failed"));
        later(afterComplete);
        return;
      }
      if (!ok && (error === WIN32_ERROR_IO_INCOMPLETE || error === WIN32_ERROR_IO_PENDING)) {
        later(poll);
        return;
      }
      // 无效句柄/参数只说明查询失效,不能证明内核已放弃缓冲区。
      if (!ok && (error === 6 || error === 87)) {
        fault(win32IoFailure("EIO", "named pipe completion unproved", error));
        later(afterComplete);
        return;
      }
      finish(settleWin32Overlapped(ok, error, transferred[0] ?? 0, buf.length, kind));
    };
    const poll = (): void => {
      if (settled) return;
      let wait: number;
      try { wait = n.WaitForSingleObject(event, 0); }
      catch {
        fault(pipeErrno("EIO", "named pipe wait failed"));
        afterComplete();
        return;
      }
      if (wait === WAIT_TIMEOUT) { later(poll); return; }
      if (wait !== WAIT_OBJECT_0) fault(pipeErrno("EIO", `named pipe wait failed:wait=${String(wait)}`));
      // WAIT_FAILED 不释放;仍须查询同一 OVERLAPPED 的真实终态。
      afterComplete();
    };
    if (layoutError) { finish({ kind: "fail", error: layoutError }); return; }
    const written = [0];
    let started: number;
    let error: number;
    try {
      started = kind === "connect" ? n.ConnectNamedPipe!(handle, overlapped)
        : kind === "read" ? n.ReadFile(handle, buf, buf.length, written, overlapped)
        : n.WriteFile(handle, buf, buf.length, written, overlapped);
      error = started ? 0 : n.GetLastError();
    } catch {
      fault(pipeErrno("EIO", "named pipe invocation failed; completion unknown"));
      later(afterComplete);
      return;
    }
    // 客户端先于 ConnectNamedPipe 打开时，内核已连接且没有待完成 I/O。
    if (kind === "connect" && !started && error === 535) { finish({ kind: "data", bytes: 0 }); return; }
    if (started) { afterComplete(); return; }
    if (error === WIN32_ERROR_IO_PENDING) { later(poll); return; }
    finish(settleWin32Overlapped(0, error, 0, buf.length, kind));
  });
  return { buffer: buf, overlapped, event, promise, failure, requestCancel };
}


function startWin32HandleRead(n: Win32PipeIoNative, handle: unknown, buf: Buffer): Win32PipeIoSession {
  return startWin32HandleIo(n, handle, buf, "read");
}


function startWin32HandleConnect(n: Win32PipeIoNative, handle: unknown): Win32PipeIoSession {
  return startWin32HandleIo(n, handle, Buffer.alloc(0), "connect");
}


// 个人接入专用管道。此层只证明 OS 用户/进程/端点，不授予安装或业务身份。
const PERSONAL_PIPE_MASK = 0x0012019b;
 // 明确去掉 FILE_CREATE_PIPE_INSTANCE。
const personalPipeName = /^\\\\\.\\pipe\\saydo-personal-context-[0-9a-f-]{36}$/u;

const retainedPersonalPipes = new Set<Win32PersonalPipe>();

export interface Win32PersonalPipeIdentity { pid: number; birth: string }

export interface Win32PersonalPipeObservation {
  name: string;
  owner: string;
  local: Win32PersonalPipeIdentity;
  peer: Win32PersonalPipeIdentity;
}


function verifyPersonalPipeAcl(n: Native, handle: unknown, sid: string): void {
  const view = readOwnerOnlyAclViewNative(n, { handle }, sid);
  if (!sidTokensEqual(view.ownerSid, sid) || (view.control & (SE_DACL_PRESENT | SE_DACL_PROTECTED)) !== (SE_DACL_PRESENT | SE_DACL_PROTECTED) ||
      view.aces.length !== 1 || view.aces.some(ace => ace.aceType !== ACCESS_ALLOWED_ACE_TYPE || ace.aceFlags !== 0 || ace.mask !== PERSONAL_PIPE_MASK || !sidTokensEqual(ace.trusteeSid, sid))) {
    throw new PlatformNativeError("personal pipe ACL rejected");
  }
}


async function boundedPipeWait<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new PlatformNativeError("personal pipe timeout; cleanup may be retained")), timeoutMs); })]); }
  finally { if (timer) clearTimeout(timer); }
}


export class Win32PersonalPipe {
  private readonly n = nativeSync();
  private readonly sid = currentUserSid();
  private readonly pending = new Set<Win32PipeIoSession>();
  private peerHandle: unknown;
  private observation: Win32PersonalPipeObservation | undefined;
  private stopping = false;
  private released = false;
  private connecting = false;
  private reading = false;
  private writing = false;
  private closePromise: Promise<void> | undefined;
  constructor(readonly name: string, private readonly handle: unknown, private readonly server: boolean) {
    retainedPersonalPipes.add(this);
  }
  async accept(): Promise<void> {
    if (!this.server || this.connecting || this.stopping) throw new PlatformNativeError("personal pipe accept rejected");
    this.connecting = true;
    try { await this.run(startWin32HandleConnect(this.n, this.handle), 5000); this.capturePeer(); }
    catch (error) { await this.close(); throw error; }
  }
  capturePeer(): void {
    if (this.stopping || this.observation) throw new PlatformNativeError("personal pipe identity rejected");
    verifyPersonalPipeAcl(this.n, this.handle, this.sid);
    const pid = this.peerPid();
    const processHandle = this.n.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
    if (isNullHandle(processHandle)) throw new PlatformNativeError("personal pipe peer process unavailable");
    this.peerHandle = processHandle;
    if (processUserSid(this.n, processHandle) !== this.sid || this.peerPid() !== pid || processStillActiveFromHandleWin32(processHandle) !== true) throw new PlatformNativeError("personal pipe peer owner rejected");
    const birth = processBirthFromHandleWin32(processHandle, pid), localBirth = processBirthFromHandleWin32(this.n.GetCurrentProcess(), process.pid);
    if (!birth || !localBirth) throw new PlatformNativeError("personal pipe process birth unavailable");
    this.observation = { name: this.name, owner: this.sid, local: { pid: process.pid, birth: localBirth }, peer: { pid, birth } };
  }
  assertCurrent(): Win32PersonalPipeObservation {
    if (this.stopping || !this.observation || !this.peerHandle) throw new PlatformNativeError("personal pipe closed or unverified");
    verifyPersonalPipeAcl(this.n, this.handle, this.sid);
    if (this.peerPid() !== this.observation.peer.pid || processStillActiveFromHandleWin32(this.peerHandle) !== true ||
        processBirthFromHandleWin32(this.peerHandle, this.observation.peer.pid) !== this.observation.peer.birth || processUserSid(this.n, this.peerHandle) !== this.sid) throw new PlatformNativeError("personal pipe peer changed");
    return structuredClone(this.observation);
  }
  async readExact(size: number): Promise<Buffer> {
    this.assertCurrent();
    if (this.reading || !Number.isSafeInteger(size) || size <= 0 || size > 65536) throw new PlatformNativeError("personal pipe read bound");
    this.reading = true; const result = Buffer.alloc(size); let offset = 0;
    const deadline = performance.now() + 5000;
    try {
      while (offset < size) {
        this.assertCurrent(); const remaining = deadline - performance.now();
        if (remaining <= 0) throw new PlatformNativeError("personal pipe read timeout");
        const read = await this.run(startWin32HandleRead(this.n, this.handle, result.subarray(offset)), remaining);
        if (read.kind !== "data" || read.bytes <= 0) throw new PlatformNativeError("personal pipe EOF");
        offset += read.bytes;
      }
      this.assertCurrent(); return result;
    } catch (error) { result.fill(0); await this.close(); throw error; }
    finally { this.reading = false; }
  }
  async write(data: Buffer, finalWriter: (commit: () => void) => void): Promise<void> {
    this.assertCurrent();
    if (this.writing || data.length === 0 || data.length > 65536) throw new PlatformNativeError("personal pipe write bound");
    this.writing = true; let active = true, called = false; let completion: Promise<Win32PipeIoResult> | undefined;
    try {
      finalWriter(() => {
        if (!active || called) throw new PlatformNativeError("personal pipe final writer stale");
        this.assertCurrent(); called = true;
        completion = this.run(startWin32HandleWrite(this.n, this.handle, Buffer.from(data)), 5000);
        // finalWriter 可能在写入启动后抛错；挂接处理，退出仍等待内核清理。
        void completion.catch(() => undefined);
      });
      active = false;
      if (!completion || !called) throw new PlatformNativeError("personal pipe final writer not called");
      await completion;
    } catch (error) { active = false; await this.close(); throw error; }
    finally { active = false; this.writing = false; }
  }
  close(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    this.stopping = true;
    this.closePromise = (async () => {
      const cancellationErrors = [...this.pending].map(session => session.requestCancel()).filter(value => value !== undefined);
      await boundedPipeWait(Promise.allSettled([...this.pending].map(session => session.promise)), 5000);
      if (this.pending.size) throw new PlatformNativeError("personal pipe I/O retained");
      if (!this.released) { closeHandleChecked(this.n, this.handle, "personal-pipe"); this.released = true; }
      if (this.peerHandle) { closeHandleChecked(this.n, this.peerHandle, "personal-peer-process"); this.peerHandle = undefined; }
      retainedPersonalPipes.delete(this);
      if (cancellationErrors.length) throw new PlatformNativeError("personal pipe cancellation failed");
    })();
    return this.closePromise;
  }
  private peerPid(): number {
    const pid = [0];
    if (!(this.server ? this.n.GetNamedPipeClientProcessId(this.handle, pid) : this.n.GetNamedPipeServerProcessId(this.handle, pid)) || !pid[0]) throw new PlatformNativeError("personal pipe peer ID unavailable");
    return pid[0];
  }
  private async run(session: Win32PipeIoSession, timeoutMs: number): Promise<Win32PipeIoResult> {
    this.pending.add(session);
    void session.promise.then(() => this.pending.delete(session), () => this.pending.delete(session));
    try { return await boundedPipeWait(Promise.race([session.promise, session.failure.then(error => { throw error; })]), timeoutMs); }
    catch (error) { session.requestCancel(); throw error; }
  }
}


export function createWin32PersonalPipe(): Win32PersonalPipe {
  if (hostKind() !== "win32") throw new PlatformNativeError("personal pipe Windows only");
  const n = nativeSync(), sid = currentUserSid(), name = `\\\\.\\pipe\\saydo-personal-context-${randomUUID()}`;
  const sd: unknown[] = [null], length = [0];
  if (!n.ConvertStringSecurityDescriptorToSecurityDescriptorW(`O:${sid}D:P(A;;0x0012019b;;;${sid})`, SDDL_REVISION_1, sd, length) || !sd[0]) throw new PlatformNativeError("personal pipe security descriptor failed");
  let handle: unknown;
  try {
    handle = n.CreateNamedPipeW(name, 3 | FILE_FLAG_FIRST_PIPE_INSTANCE | WIN32_FILE_FLAG_OVERLAPPED, 8, 1, 65536, 65536, 0,
      { nLength: n.koffi.sizeof(n.SECURITY_ATTRIBUTES), lpSecurityDescriptor: sd[0], bInheritHandle: 0 });
  } finally { n.LocalFree(sd[0]); }
  if (isNullHandle(handle) || isInvalidHandle(n, handle)) throw new PlatformNativeError(`personal pipe create failed:${String(n.GetLastError())}`);
  try { verifyPersonalPipeAcl(n, handle, sid); return new Win32PersonalPipe(name, handle, true); }
  catch (error) { closeHandleChecked(n, handle, "personal-pipe-rejected"); throw error; }
}


export async function openWin32PersonalPipe(name: string): Promise<Win32PersonalPipe> {
  if (hostKind() !== "win32" || !personalPipeName.test(name)) throw new PlatformNativeError("personal pipe name rejected");
  const n = nativeSync();
  // 不申请 GENERIC_WRITE，防止它隐含的 FILE_CREATE_PIPE_INSTANCE 权限。
  const handle = n.CreateFileW(name, PERSONAL_PIPE_MASK, 0, securityAttributes(n, 0), OPEN_EXISTING, WIN32_FILE_FLAG_OVERLAPPED | 0x00100000, null);
  if (isNullHandle(handle) || isInvalidHandle(n, handle)) throw new PlatformNativeError(`personal pipe open failed:${String(n.GetLastError())}`);
  const pipe = new Win32PersonalPipe(name, handle, false);
  try { pipe.capturePeer(); return pipe; } catch (error) { await pipe.close(); throw error; }
}


function startWin32HandleWrite(n: Win32PipeIoNative, handle: unknown, data: Buffer): Win32PipeIoSession {
  return startWin32HandleIo(n, handle, data, "write");
}