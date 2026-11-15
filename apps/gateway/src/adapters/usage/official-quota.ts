import { execFileSync, spawn } from "node:child_process";
import { createDecipheriv } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import Database from "better-sqlite3";
import type { QuotaWindowRow } from "../../modules/usage/domain/quota.js";
import {
  antigravityWindows,
  claudeOAuthWindows,
  claudeStatuslineWindows,
  codexWindows,
  cursorWindows,
  deepseekBalance,
  deepseekTodayCost,
  grokWindows,
  kimiWindows,
  zaiWindows,
  type MoneyAmount,
  type OfficialSample,
} from "../../modules/usage/domain/official-quota.js";

const CLAUDE_FRESH_MS = 15 * 60 * 1000;

export interface OfficialQuotaDeps {
  timeoutMs: number;
  signal: AbortSignal;
  now?: string;
  claudeUsageFile?: string | null;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
  home?: string;
  unprotectDpapi?: (blob: Buffer) => Buffer | null;
}

interface Rpc {
  request(method: string, params?: unknown): Promise<unknown>;
  notify(method: string, params?: unknown): void;
}

let cachedWindowsCodexAppx: string | null | undefined;
const dpapiMasterKeyCache = new Map<string, Buffer>();

function clientEnv(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ["PATH", "Path", "HOME", "LANG", "LC_ALL", "USER", "LOGNAME", "TMPDIR", "CODEX_HOME", "XDG_CONFIG_HOME", "SystemRoot", "SYSTEMROOT", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP"]) {
    if (base[key]) env[key] = base[key];
  }
  return env;
}

function officialClientInvocation(command: string, args: string[], env: NodeJS.ProcessEnv): [string, string[]] {
  if (process.platform !== "win32") return [command, args];
  for (const directory of (env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean)) {
    const executable = join(directory, `${command}.exe`);
    if (existsSync(executable)) return [executable, args];
    if (command === "codex") {
      const script = join(directory, "node_modules/@openai/codex/bin/codex.js");
      if (existsSync(script)) return [process.execPath, [script, ...args]];
    }
    if (existsSync(join(directory, `${command}.cmd`)) || existsSync(join(directory, `${command}.bat`))) throw new Error(`官方客户端 ${command} 的 wrapper 布局不受支持`);
  }
  throw Object.assign(new Error(`官方客户端 ${command} 需要 PATH 中的原生 executable${command === "codex" ? " 或官方 npm CLI" : ""}`), { code: "ENOENT" });
}

function findExtensionCodexExe(home: string): string | null {
  for (const root of [
    join(home, ".vscode", "extensions"),
    join(home, ".cursor", "extensions"),
    join(home, ".gemini", "antigravity", "extensions"),
  ]) {
    if (!existsSync(root)) continue;
    let dirs: string[];
    try { dirs = readdirSync(root).filter((name) => name.toLowerCase().startsWith("openai.chatgpt-")).sort().reverse(); } catch { continue; }
    for (const dir of dirs) {
      const binRoot = join(root, dir, "bin");
      if (!existsSync(binRoot)) continue;
      let platforms: string[];
      try { platforms = readdirSync(binRoot).filter((name) => name.toLowerCase().startsWith("windows-")).sort(); } catch { continue; }
      for (const platform of platforms) {
        const exe = join(binRoot, platform, "codex.exe");
        if (existsSync(exe)) return exe;
      }
    }
  }
  return null;
}

function resolveWindowsAppxCodexExe(): string | null {
  if (cachedWindowsCodexAppx !== undefined && (cachedWindowsCodexAppx === null || existsSync(cachedWindowsCodexAppx))) {
    return cachedWindowsCodexAppx;
  }
  try {
    const installDir = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", "(Get-AppxPackage OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation"],
      { encoding: "utf8", timeout: 4000, stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
    const candidate = installDir ? join(installDir, "app", "resources", "codex.exe") : "";
    cachedWindowsCodexAppx = candidate && existsSync(candidate) ? candidate : null;
  } catch {
    cachedWindowsCodexAppx = null;
  }
  return cachedWindowsCodexAppx;
}

function codexInvocation(args: string[], env: NodeJS.ProcessEnv, home: string): [string, string[]] {
  const explicit = env.OCTO_CODEX_CLI?.trim();
  if (explicit) {
    return /\.(?:c|m)?js$/iu.test(explicit) ? [process.execPath, [explicit, ...args]] : [explicit, args];
  }
  try {
    return officialClientInvocation("codex", args, env);
  } catch (error) {
    if (process.platform !== "win32" || !absentClient(error)) throw error;
    const codexHome = env.CODEX_HOME?.trim() || join(home, ".codex");
    if (!existsSync(codexHome)) throw error;
    const appData = env.APPDATA?.trim() || join(home, "AppData", "Roaming");
    const npmScript = join(appData, "npm", "node_modules", "@openai", "codex", "bin", "codex.js");
    if (existsSync(npmScript)) return [process.execPath, [npmScript, ...args]];
    const extExe = findExtensionCodexExe(home);
    if (extExe) return [extExe, args];
    if (process.env.VITEST !== "true" || env.OCTO_CODEX_WINDOWS_APPX === "1") {
      const appxExe = resolveWindowsAppxCodexExe();
      if (appxExe) return [appxExe, args];
    }
    throw error;
  }
}

async function stdioRpc(
  commandOrLaunch: string | [string, string[]],
  args: string[],
  timeoutMs: number,
  signal: AbortSignal,
  env: NodeJS.ProcessEnv,
  talk: (rpc: Rpc) => Promise<void>,
): Promise<void> {
  signal.throwIfAborted();
  const launch = Array.isArray(commandOrLaunch) ? commandOrLaunch : officialClientInvocation(commandOrLaunch, args, env);
  const child = spawn(launch[0], launch[1], { env: clientEnv(env), stdio: ["pipe", "pipe", "pipe"] });
  let buffer = "";
  const waiters = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  let next = 1;
  let failed: Error | null = null;
  const fail = (error: Error) => {
    failed = error;
    for (const waiter of waiters.values()) waiter.reject(error);
    waiters.clear();
  };
  const pipeError = (error: Error) => { fail(error); kill(); };
  child.stdin.on("error", pipeError);
  child.stdout.on("error", pipeError);
  child.stderr.on("error", pipeError);
  child.stderr.resume();
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    if (buffer.length > 1_000_000) { fail(new Error("官方客户端输出过大")); kill(); return; }
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf("\n");
      if (!line.trim()) continue;
      let message: Record<string, unknown>;
      try { message = JSON.parse(line) as Record<string, unknown>; } catch { continue; }
      const id = typeof message.id === "number" ? message.id : null;
      if (id === null) continue;
      const waiter = waiters.get(id);
      if (waiter === undefined) continue;
      waiters.delete(id);
      const error = message.error;
      if (error && typeof error === "object" && "message" in error) waiter.reject(new Error(String((error as { message: unknown }).message).slice(0, 200)));
      else waiter.resolve(message.result);
    }
  });
  let settleClosed = () => {};
  const closed = new Promise<void>((resolve) => { settleClosed = resolve; });
  child.once("exit", () => {
    fail(new Error("官方客户端已退出"));
    settleClosed();
  });
  child.once("error", (error) => {
    fail(error);
    settleClosed();
  });
  const kill = () => { child.kill("SIGTERM"); setTimeout(() => child.kill("SIGKILL"), 1000).unref(); };
  const timer = setTimeout(() => { fail(new Error("官方客户端请求超时")); kill(); }, timeoutMs);
  const onAbort = () => { fail(new Error("官方客户端请求已取消")); kill(); };
  signal.addEventListener("abort", onAbort, { once: true });
  const rpc: Rpc = {
    notify(method, params) {
      if (failed) throw failed;
      child.stdin.write(`${JSON.stringify({ method, params: params ?? {} })}\n`);
    },
    request(method, params) {
      if (failed) return Promise.reject(failed);
      const id = next++;
      return new Promise((resolve, reject) => {
        waiters.set(id, { resolve, reject });
        try { child.stdin.write(`${JSON.stringify({ id, method, params: params ?? {} })}\n`); }
        catch (error) { pipeError(error instanceof Error ? error : new Error(String(error))); }
      });
    },
  };
  try {
    await talk(rpc);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
    kill();
    await closed;
  }
}

async function readCodex(deps: OfficialQuotaDeps): Promise<QuotaWindowRow[]> {
  deps.signal.throwIfAborted();
  const env = deps.env ?? process.env;
  const home = deps.home ?? homedir();
  const args = ["app-server", "--listen", "stdio://", "-c", "approval_policy=\"never\"", "-c", "sandbox_mode=\"read-only\""];
  const launch = codexInvocation(args, env, home);
  let account = "default";
  let limits: unknown;
  await stdioRpc(launch, args, deps.timeoutMs, deps.signal, { ...env, HOME: env.HOME || home, USERPROFILE: env.USERPROFILE || home }, async (rpc) => {
    await rpc.request("initialize", { clientInfo: { name: "octoooo", title: "Octoooo", version: "0" }, capabilities: { experimentalApi: false } });
    rpc.notify("initialized");
    const identity = await rpc.request("account/read").catch(() => null);
    const record = identity && typeof identity === "object" ? identity as Record<string, unknown> : null;
    const identityAccount = asRecord(record?.account);
    const email = typeof identityAccount?.email === "string" ? identityAccount.email : null;
    if (email) account = email;
    limits = await rpc.request("account/rateLimits/read");
  });
  return codexWindows(limits, account, deps.now ?? new Date().toISOString());
}

function claudeToken(raw: string): string | null {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }
  const oauth = asRecord(asRecord(parsed)?.claudeAiOauth);
  const token = typeof oauth?.accessToken === "string" ? oauth.accessToken.trim() : "";
  if (!token) return null;
  const expiry = typeof oauth?.expiresAt === "number" ? oauth.expiresAt : Number.NaN;
  const expires = Number.isFinite(expiry) && expiry < 1e12 ? expiry * 1000 : expiry;
  if (Number.isFinite(expires) && expires <= Date.now()) return null;
  return token;
}

function commandText(command: string, args: string[], timeoutMs: number, signal: AbortSignal): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let settled = false;
    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const timer = setTimeout(() => { child.kill("SIGKILL"); finish(null); }, timeoutMs);
    const onAbort = () => { clearTimeout(timer); child.kill("SIGKILL"); finish(null); };
    signal.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", (chunk: Buffer | string) => {
      out += chunk.toString();
      if (out.length > 200_000) child.kill("SIGKILL");
    });
    child.on("error", () => { clearTimeout(timer); signal.removeEventListener("abort", onAbort); finish(null); });
    child.on("close", (code) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      finish(code === 0 ? out.trim() : null);
    });
  });
}

async function claudeAccessToken(deps: OfficialQuotaDeps): Promise<string | null> {
  const home = deps.home ?? homedir();
  if (process.env.VITEST !== "true") {
    const keychain = await commandText("security", ["find-generic-password", "-s", "Claude Code-credentials", "-w"], Math.min(deps.timeoutMs, 8000), deps.signal);
    const token = keychain ? claudeToken(keychain) : null;
    if (token) return token;
  }
  try { return claudeToken(readFileSync(join(home, ".claude/.credentials.json"), "utf8")); } catch { return null; }
}

async function readClaude(deps: OfficialQuotaDeps): Promise<QuotaWindowRow[]> {
  const now = deps.now ?? new Date().toISOString();
  const token = await claudeAccessToken(deps);
  if (token) {
    const response = await (deps.fetch ?? fetch)("https://api.anthropic.com/api/oauth/usage", {
      headers: { Authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20", Accept: "application/json" },
      signal: AbortSignal.any([deps.signal, AbortSignal.timeout(deps.timeoutMs)]),
    });
    if (response.status !== 401 && response.status !== 403) {
      if (!response.ok) throw new Error(`Claude 用量接口返回 ${response.status}`);
      const rows = claudeOAuthWindows(await response.json(), now);
      if (rows.length > 0) return rows;
    }
  }
  const path = deps.claudeUsageFile;
  if (!path) return [];
  const snapshot = JSON.parse(readFileSync(path, "utf8")) as unknown;
  return claudeStatuslineWindows(snapshot, now, CLAUDE_FRESH_MS);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function kimiAccessToken(home: string): string | null {
  let parsed: unknown;
  try { parsed = JSON.parse(readFileSync(join(home, "credentials", "kimi-code.json"), "utf8")); } catch { return null; }
  const root = parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : null;
  const nested = root?.token && typeof root.token === "object" ? root.token as Record<string, unknown> : null;
  const token = [root?.access_token, root?.accessToken, nested?.access_token, nested?.accessToken].find((value) => typeof value === "string" && value.length > 0);
  if (typeof token !== "string") return null;
  const expiry = root?.expires_at ?? root?.expiresAt ?? nested?.expires_at ?? nested?.expiresAt;
  const numeric = typeof expiry === "number" ? expiry : typeof expiry === "string" ? Date.parse(expiry) : Number.NaN;
  const expires = Number.isFinite(numeric) && numeric < 1e12 ? numeric * 1000 : numeric;
  if (Number.isFinite(expires) && expires <= Date.now()) return null;
  return token;
}

function grokAccessToken(home: string): string | null {
  let parsed: unknown;
  try { parsed = JSON.parse(readFileSync(join(home, ".grok", "auth.json"), "utf8")); } catch { return null; }
  if (!parsed || typeof parsed !== "object") return null;
  const entries = Object.entries(parsed as Record<string, unknown>)
    .flatMap(([scope, value]) => value && typeof value === "object" ? [[scope, value as Record<string, unknown>]] as const : []);
  entries.sort((a, b) => Number(b[0].includes("auth.x.ai")) - Number(a[0].includes("auth.x.ai")));
  for (const [, entry] of entries) {
    const key = typeof entry.key === "string" ? entry.key.trim() : "";
    if (!key) continue;
    const expires = typeof entry.expires_at === "string" ? Date.parse(entry.expires_at) : Number.NaN;
    if (!Number.isFinite(expires) || expires <= Date.now()) continue;
    return key;
  }
  return null;
}

function dshCredentialsText(home: string): string {
  try { return readFileSync(join(home, ".dsh", ".credentials.yaml"), "utf8"); } catch { return ""; }
}

async function readKimi(deps: OfficialQuotaDeps): Promise<QuotaWindowRow[]> {
  const env = deps.env ?? process.env;
  const home = deps.home ?? homedir();
  const dshText = dshCredentialsText(home);
  const candidates = [...new Set([
    env.KIMI_CODE_API_KEY?.trim() ?? "",
    env.KIMI_CODING_API_KEY?.trim() ?? "",
    kimiAccessToken(env.KIMI_CODE_HOME?.trim() || join(home, ".kimi-code")) ?? "",
    yamlScalar(dshText, "KIMI_CODING_API_KEY"),
    yamlScalar(dshText, "KIMI_CODE_API_KEY"),
  ].filter(Boolean))];
  if (candidates.length === 0) return [];
  const signal = AbortSignal.any([deps.signal, AbortSignal.timeout(deps.timeoutMs)]);
  const now = deps.now ?? new Date().toISOString();
  for (const token of candidates) {
    const response = await (deps.fetch ?? fetch)("https://api.kimi.com/coding/v1/usages", {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal,
    });
    if (response.status === 401 || response.status === 403) continue;
    if (!response.ok) throw new Error(`Kimi 用量接口返回 ${response.status}`);
    const rows = kimiWindows(await response.json(), now);
    if (rows.length > 0) return rows;
  }
  return [];
}

async function readGrok(deps: OfficialQuotaDeps): Promise<QuotaWindowRow[]> {
  const now = deps.now ?? new Date().toISOString();
  const env = deps.env ?? process.env;
  const home = deps.home ?? homedir();
  try {
    let payload: unknown;
    await stdioRpc("grok", ["agent", "stdio"], deps.timeoutMs, deps.signal, env, async (rpc) => {
      await rpc.request("initialize", { protocolVersion: 1, clientInfo: { name: "octoooo", version: "0" } });
      payload = await rpc.request("x.ai/billing");
    });
    const rows = grokWindows(payload, now);
    if (rows.length > 0) return rows;
  } catch (error) {
    if (!absentClient(error)) throw error;
  }
  const token = grokAccessToken(home);
  if (!token) return [];
  const response = await (deps.fetch ?? fetch)("https://cli-chat-proxy.grok.com/v1/billing?format=credits", {
    headers: { Authorization: `Bearer ${token}`, "x-xai-token-auth": "xai-grok-cli", Accept: "application/json" },
    signal: AbortSignal.any([deps.signal, AbortSignal.timeout(deps.timeoutMs)]),
  });
  if (!response.ok) throw new Error(`Grok 用量接口返回 ${response.status}`);
  return grokWindows(await response.json(), now);
}

function unprotectWindowsDpapi(blob: Buffer): Buffer | null {
  if (process.platform !== "win32" || process.env.VITEST === "true") return null;
  try {
    const out = execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Add-Type -AssemblyName System.Security; $b = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::Unprotect($b, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser))",
      ],
      { input: blob.toString("base64"), encoding: "utf8", timeout: 5000, stdio: ["pipe", "pipe", "ignore"] },
    ).trim();
    return out ? Buffer.from(out, "base64") : null;
  } catch {
    return null;
  }
}

function decryptCursorSafeStorage(
  rawToken: string,
  databasePath: string,
  unprotect?: (blob: Buffer) => Buffer | null,
): string | null {
  if (!rawToken.startsWith("cursor-safe-storage:")) return rawToken;
  const segments = rawToken.split(":");
  const encoded = segments.at(-1) ?? "";
  if (!encoded) return null;
  let cipher: Buffer;
  try { cipher = Buffer.from(encoded, "base64"); } catch { return null; }
  if (cipher.length <= 3 + 12 + 16 || cipher.subarray(0, 3).toString("utf8") !== "v10") return null;
  const localStatePath = join(dirname(dirname(dirname(databasePath))), "Local State");
  let encryptedKeyB64 = "";
  try {
    const parsed = asRecord(JSON.parse(readFileSync(localStatePath, "utf8")));
    const osCrypt = asRecord(parsed?.os_crypt);
    if (typeof osCrypt?.encrypted_key === "string") encryptedKeyB64 = osCrypt.encrypted_key.trim();
  } catch {
    return null;
  }
  if (!encryptedKeyB64) return null;
  let masterKey = dpapiMasterKeyCache.get(encryptedKeyB64) ?? null;
  if (!masterKey) {
    const keyBlob = Buffer.from(encryptedKeyB64, "base64");
    if (keyBlob.length <= 5 || keyBlob.subarray(0, 5).toString("utf8") !== "DPAPI") return null;
    masterKey = (unprotect ?? unprotectWindowsDpapi)(keyBlob.subarray(5));
    if (!masterKey || masterKey.length !== 32) return null;
    dpapiMasterKeyCache.set(encryptedKeyB64, masterKey);
  }
  try {
    const decipher = createDecipheriv("aes-256-gcm", masterKey, cipher.subarray(3, 15));
    decipher.setAuthTag(cipher.subarray(cipher.length - 16));
    return Buffer.concat([decipher.update(cipher.subarray(15, cipher.length - 16)), decipher.final()]).toString("utf8").trim();
  } catch {
    return null;
  }
}

function cursorToken(databasePath: string, unprotect?: (blob: Buffer) => Buffer | null): { user: string; token: string } | null {
  const db = new Database(databasePath, { readonly: true, fileMustExist: true });
  try {
    const row = db.prepare("SELECT value FROM ItemTable WHERE key = ?").get("cursorAuth/accessToken") as { value: string | Buffer } | undefined;
    if (row === undefined) return null;
    const raw = Buffer.isBuffer(row.value) ? row.value : Buffer.from(row.value);
    const text = raw.includes(0) ? raw.toString("utf16le").replaceAll("\u0000", "") : raw.toString("utf8");
    const token = decryptCursorSafeStorage(text.trim(), databasePath, unprotect);
    if (!token) return null;
    const parts = token.split(".");
    if (parts.length < 2) return null;
    let payload: { sub?: string; exp?: number };
    try { payload = JSON.parse(Buffer.from(parts[1] ?? "", "base64url").toString("utf8")) as { sub?: string; exp?: number }; } catch { return null; }
    if (typeof payload.exp === "number" && payload.exp * 1000 <= Date.now() + 60_000) return null;
    const subject = typeof payload.sub === "string" ? payload.sub.split("|").at(-1) ?? "" : "";
    if (!/^[A-Za-z0-9._-]{1,128}$/u.test(subject)) return null;
    return { user: subject, token };
  } finally {
    db.close();
  }
}

function cursorStateDbPath(env: NodeJS.ProcessEnv, home: string): string | null {
  const explicit = env.OCTO_CURSOR_STATE_DB?.trim();
  if (explicit) return existsSync(explicit) ? explicit : null;
  const appData = env.APPDATA?.trim() || join(home, "AppData", "Roaming");
  const xdgConfig = env.XDG_CONFIG_HOME?.trim() || join(home, ".config");
  for (const candidate of [
    join(home, "Library/Application Support/Cursor/User/globalStorage/state.vscdb"),
    join(appData, "Cursor", "User", "globalStorage", "state.vscdb"),
    join(xdgConfig, "Cursor", "User", "globalStorage", "state.vscdb"),
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

async function readCursor(deps: OfficialQuotaDeps): Promise<QuotaWindowRow[]> {
  const env = deps.env ?? process.env;
  const home = deps.home ?? homedir();
  const database = cursorStateDbPath(env, home);
  if (!database) return [];
  const session = cursorToken(database, deps.unprotectDpapi);
  if (session === null) return [];
  const headers = {
    Cookie: `WorkosCursorSessionToken=${session.user}%3A%3A${session.token}`,
    Origin: "https://cursor.com",
    Accept: "application/json",
  };
  const signal = AbortSignal.any([deps.signal, AbortSignal.timeout(deps.timeoutMs)]);
  const fetchImpl = deps.fetch ?? fetch;
  const summary = await fetchImpl("https://cursor.com/api/usage-summary", { headers, signal });
  if (!summary.ok) throw new Error(`Cursor 用量接口返回 ${summary.status}`);
  const sand = await fetchImpl("https://cursor.com/api/dashboard/get-sand-usage-status", { method: "POST", headers, body: "{}", signal }).catch(() => null);
  const sandJson = sand && sand.ok ? await sand.json() : null;
  return cursorWindows(await summary.json(), sandJson, session.user, deps.now ?? new Date().toISOString());
}

function zcodeProviderKeys(zcodeHome: string): Array<{ token: string; host: string }> {
  const out: Array<{ token: string; host: string }> = [];
  for (const rel of [join("v2", "provider_config.json"), "provider_config.json"]) {
    let parsed: unknown;
    try { parsed = JSON.parse(readFileSync(join(zcodeHome, rel), "utf8")); } catch { continue; }
    const config = asRecord(asRecord(parsed)?.config);
    const rules = asRecord(config?.providerConfigRules)?.providerRules;
    if (!Array.isArray(rules)) continue;
    for (const item of rules) {
      const rule = asRecord(item);
      const id = `${typeof rule?.providerId === "string" ? rule.providerId : ""} ${typeof rule?.templateId === "string" ? rule.templateId : ""}`.trim();
      if (!/^(?:zai|glm|zhipu|bigmodel)/iu.test(id)) continue;
      const access = asRecord(asRecord(rule?.config)?.access);
      const apiKey = typeof access?.apiKey === "string" ? access.apiKey.trim() : "";
      if (!apiKey) continue;
      out.push({ token: apiKey, host: /^zai/iu.test(id) ? "https://api.z.ai" : "https://open.bigmodel.cn" });
    }
  }
  return out;
}

function zaiKeys(env: NodeJS.ProcessEnv, home: string): Array<{ token: string; host: string }> {
  const out: Array<{ token: string; host: string }> = [];
  const push = (token: string | undefined, host: string) => {
    const trimmed = token?.trim();
    if (trimmed && !out.some((item) => item.token === trimmed && item.host === host)) out.push({ token: trimmed, host });
  };
  push(env.Z_AI_API_KEY, "https://api.z.ai");
  for (const name of ["BIGMODEL_API_KEY", "ZHIPU_API_KEY", "ZHIPUAI_API_KEY", "GLM_API_KEY"]) {
    push(env[name], "https://open.bigmodel.cn");
  }
  for (const path of [join(home, ".config/bigmodel/api_key"), join(home, ".config/zhipu/api_key")]) {
    try {
      push(readFileSync(path, "utf8").trim().split(/\r?\n/u)[0], "https://open.bigmodel.cn");
    } catch { /* 没有这份本机 key */ }
  }
  for (const item of zcodeProviderKeys(env.ZCODE_HOME?.trim() || join(home, ".zcode"))) {
    push(item.token, item.host);
  }
  const dshText = dshCredentialsText(home);
  if (dshText) {
    push(yamlScalar(dshText, "ZAI_API_KEY"), "https://api.z.ai");
    for (const name of ["GLM_API_KEY", "BIGMODEL_API_KEY", "ZHIPU_API_KEY", "ZHIPUAI_API_KEY"]) {
      push(yamlScalar(dshText, name), "https://open.bigmodel.cn");
    }
  }
  return out;
}

async function readZai(deps: OfficialQuotaDeps): Promise<QuotaWindowRow[]> {
  const env = deps.env ?? process.env;
  const candidates = zaiKeys(env, deps.home ?? homedir());
  if (candidates.length === 0) return [];
  const signal = AbortSignal.any([deps.signal, AbortSignal.timeout(deps.timeoutMs)]);
  const now = deps.now ?? new Date().toISOString();
  for (const key of candidates) {
    const response = await (deps.fetch ?? fetch)(`${key.host}/api/monitor/usage/quota/limit`, {
      headers: { authorization: `Bearer ${key.token}`, accept: "application/json" },
      signal,
    });
    if (response.status === 401 || response.status === 403) continue;
    if (!response.ok) throw new Error(`GLM 用量接口返回 ${response.status}`);
    const payload = await response.json();
    const code = asRecord(payload)?.code;
    if (code === 401 || code === 403) continue;
    const rows = zaiWindows(payload, now);
    if (rows.length > 0) return rows;
  }
  return [];
}

function yamlScalar(text: string, key: string): string {
  for (const line of text.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith(`${key}:`)) continue;
    return trimmed.slice(key.length + 1).trim().replace(/^['"]|['"]$/gu, "");
  }
  return "";
}

function platformToken(text: string): string {
  const lines = text.split(/\r?\n/u);
  let inside = false;
  for (const line of lines) {
    if (/^ {2}deepseek-account-platform\/default:/u.test(line)) { inside = true; continue; }
    if (inside && /^ {2}\S/u.test(line)) break;
    if (inside && /^ {6}token:/u.test(line)) return line.trim().slice("token:".length).trim().replace(/^['"]|['"]$/gu, "");
  }
  return "";
}

function shanghaiParts(now: Date): { day: string; month: number; year: number } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const [year, month] = parts.split("-");
  return { day: parts, month: Number(month), year: Number(year) };
}

function deepseekCredentials(deps: OfficialQuotaDeps): { apiKey: string; platform: string } {
  const env = deps.env ?? process.env;
  let apiKey = env.DEEPSEEK_API_KEY?.trim() || env.DEEPSEEK_KEY?.trim() || "";
  let platform = "";
  try {
    const text = readFileSync(join(deps.home ?? homedir(), ".dsh/.credentials.yaml"), "utf8");
    if (!apiKey) apiKey = yamlScalar(text, "DEEPSEEK_API_KEY");
    platform = platformToken(text);
  } catch { /* 没有 DeepSeek Harness 凭证 */ }
  return { apiKey, platform };
}

async function readDeepseek(deps: OfficialQuotaDeps): Promise<{ amounts: MoneyAmount[]; refreshed: boolean }> {
  const creds = deepseekCredentials(deps);
  if (!creds.apiKey && !creds.platform) return { amounts: [], refreshed: false };
  const now = new Date(deps.now ?? Date.now());
  const fetchImpl = deps.fetch ?? fetch;
  const signal = AbortSignal.any([deps.signal, AbortSignal.timeout(deps.timeoutMs)]);
  const amounts: MoneyAmount[] = [];
  if (creds.apiKey) {
    const response = await fetchImpl("https://api.deepseek.com/user/balance", {
      headers: { Authorization: `Bearer ${creds.apiKey}`, Accept: "application/json" },
      signal,
    });
    if (!response.ok) throw new Error(`DeepSeek 余额接口返回 ${response.status}`);
    const balance = deepseekBalance(await response.json());
    if (balance) {
      const currency = balance.currency.toLowerCase() === "usd" ? "usd" : "cny";
      amounts.push({
        provider: "dsh", account: "deepseek", label: "DeepSeek", window: `money:balance:${currency}`,
        title: currency === "usd" ? "余额 USD" : "余额", value: balance.total, windowMinutes: null,
      });
    }
  }
  if (creds.platform) {
    const when = shanghaiParts(now);
    const response = await fetchImpl(`https://platform.deepseek.com/api/v0/usage/cost?month=${when.month}&year=${when.year}`, {
      headers: { Authorization: `Bearer ${creds.platform}`, Accept: "application/json" },
      signal,
    }).catch(() => null);
    const cost = response && response.ok ? deepseekTodayCost(await response.json(), when.day) : null;
    if (cost !== null) {
      const currency = amounts.find((item) => item.window.endsWith(":usd")) ? "usd" : "cny";
      amounts.push({
        provider: "dsh", account: "deepseek", label: "DeepSeek", window: `money:today:${currency}`,
        title: "今日", value: cost, windowMinutes: 1440,
      });
    }
  }
  return { amounts, refreshed: true };
}

function antigravityInvocation(env: NodeJS.ProcessEnv, home: string): [string, string[]] | null {
  const args = ["--print", "/usage", "--output-format", "json"];
  const explicit = env.OCTO_ANTIGRAVITY_CLI?.trim();
  if (explicit) {
    return /\.(?:c|m)?js$/iu.test(explicit) ? [process.execPath, [explicit, ...args]] : [explicit, args];
  }
  const hasLocalState = ["antigravity", "antigravity-cli", "antigravity-ide"]
    .some((dir) => existsSync(join(home, ".gemini", dir)));
  if (!hasLocalState) return null;
  if (process.platform === "win32") {
    try {
      return officialClientInvocation("agy", args, env);
    } catch (error) {
      if (!absentClient(error)) throw error;
    }
    const localAppData = env.LOCALAPPDATA?.trim() || join(home, "AppData", "Local");
    const candidate = join(localAppData, "agy", "bin", "agy.exe");
    return existsSync(candidate) ? [candidate, args] : null;
  }
  for (const directory of (env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean)) {
    const candidate = join(directory, "agy");
    if (existsSync(candidate)) return [candidate, args];
  }
  const localBin = join(home, ".local", "bin", "agy");
  return existsSync(localBin) ? [localBin, args] : null;
}

async function readAntigravity(deps: OfficialQuotaDeps): Promise<QuotaWindowRow[]> {
  const env = deps.env ?? process.env;
  const home = deps.home ?? homedir();
  const launch = antigravityInvocation(env, home);
  if (launch === null) return [];
  deps.signal.throwIfAborted();
  const { code, stdout, stderr } = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(launch[0], launch[1], {
      env: clientEnv({ ...env, HOME: env.HOME || home, USERPROFILE: env.USERPROFILE || home }),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      deps.signal.removeEventListener("abort", onAbort);
      fn();
    };
    const kill = () => { child.kill("SIGTERM"); setTimeout(() => child.kill("SIGKILL"), 1000).unref(); };
    const timer = setTimeout(() => { kill(); finish(() => reject(new Error("Antigravity 用量请求超时"))); }, deps.timeoutMs);
    const onAbort = () => { kill(); finish(() => reject(new Error("Antigravity 用量请求已取消"))); };
    deps.signal.addEventListener("abort", onAbort, { once: true });
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      out += chunk;
      if (out.length > 200_000) { kill(); finish(() => reject(new Error("Antigravity 输出过大"))); }
    });
    child.stderr.on("data", (chunk: string) => {
      if (err.length < 16_384) err += chunk;
    });
    child.on("error", (error) => finish(() => reject(error)));
    child.on("close", (exitCode) => finish(() => resolve({ code: exitCode, stdout: out.trim(), stderr: err.trim() })));
  });
  const combined = `${stdout}\n${stderr}`;
  if (/not logged in|not signed in|sign in|login required|unauthenticated/iu.test(combined)) return [];
  if (code !== 0 || !stdout) throw new Error("Antigravity 用量命令失败");
  let parsed: unknown;
  try { parsed = JSON.parse(stdout); } catch { throw new Error("Antigravity 用量输出不是合法 JSON"); }
  const root = asRecord(parsed);
  if (root && typeof root.status === "string" && root.status.toUpperCase() !== "SUCCESS") {
    const msg = typeof root.error === "string" ? root.error : typeof root.message === "string" ? root.message : "";
    if (/not logged in|not signed in|sign in|login required|unauthenticated/iu.test(msg)) return [];
    throw new Error("Antigravity 用量命令返回失败状态");
  }
  return antigravityWindows(parsed, deps.now ?? new Date().toISOString());
}

const readers: Array<[string, (deps: OfficialQuotaDeps) => Promise<QuotaWindowRow[]> | QuotaWindowRow[]]> = [
  ["Antigravity", readAntigravity],
  ["Codex", readCodex],
  ["Claude", readClaude],
  ["Kimi", readKimi],
  ["Grok Build", readGrok],
  ["Cursor", readCursor],
  ["GLM", readZai],
];

function absentClient(error: unknown): boolean {
  const code = typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : "";
  if (code === "ENOENT") return true;
  const message = error instanceof Error ? error.message : "";
  return /method not found|-32601|ENOENT|no such file/iu.test(message);
}

export async function collectOfficialQuota(deps: OfficialQuotaDeps): Promise<OfficialSample> {
  const rows: QuotaWindowRow[] = [];
  const unavailable: string[] = [];
  for (const [name, read] of readers) {
    deps.signal.throwIfAborted();
    try {
      rows.push(...await read(deps));
    } catch (error) {
      if (!absentClient(error)) unavailable.push(name);
    }
  }
  let amounts: MoneyAmount[] = [];
  const refreshedProviders: string[] = [];
  deps.signal.throwIfAborted();
  try {
    const deepseek = await readDeepseek(deps);
    amounts = deepseek.amounts;
    if (deepseek.refreshed) refreshedProviders.push("dsh");
  } catch (error) {
    if (!absentClient(error)) unavailable.push("DeepSeek");
  }
  return { rows, unavailable, amounts, refreshedProviders };
}
