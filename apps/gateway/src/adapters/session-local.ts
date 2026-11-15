import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { basename, dirname, join } from "node:path";
import { zstdDecompressSync } from "node:zlib";
import Database from "better-sqlite3";

export const TOKEN_24H_MS = 24 * 60 * 60_000;
export const TOKEN_7D_MS = 7 * 24 * 60 * 60_000;
export const MAX_TOKEN_FILE_BYTES = 8 * 1024 * 1024;
const MAX_ZSTD_INPUT_BYTES = 32 * 1024 * 1024;
const MAX_ZSTD_BYTES = 64 * 1024 * 1024;

export interface TokenParts {
  input: number;
  output: number;
  reasoning: number;
  cacheCreation: number;
  cacheRead: number;
}

export interface InnerAccount {
  account: string;
  label: string;
}

const MODEL_VENDORS: ReadonlyArray<{ test: RegExp; account: string; label: string }> = [
  { test: /kimi|moonshot|\bk3\b/iu, account: "kimi", label: "Kimi" },
  { test: /glm|zhipu|chatglm/iu, account: "glm", label: "GLM" },
  { test: /deepseek|dsv/iu, account: "deepseek", label: "DeepSeek" },
  { test: /claude|sonnet|opus|haiku|anthropic/iu, account: "anthropic", label: "Anthropic" },
  { test: /gpt-|openai|\bo[1-4]\b|chatgpt/iu, account: "openai", label: "OpenAI" },
  { test: /gemini|google/iu, account: "google", label: "Gemini" },
  { test: /qwen|tongyi|dashscope/iu, account: "qwen", label: "Qwen" },
  { test: /qmodel/iu, account: "qoder", label: "Qoder" },
  { test: /hunyuan|\bhy\d/iu, account: "hunyuan", label: "混元" },
  { test: /grok|xai/iu, account: "xai", label: "Grok" },
  { test: /minimax/iu, account: "minimax", label: "MiniMax" },
  { test: /ollama|lmstudio|vllm|\blocal\b/iu, account: "local", label: "本地" },
];

const AGENT_DEFAULT: Record<string, InnerAccount> = {
  kimi: { account: "kimi", label: "Kimi" },
  glm: { account: "glm", label: "GLM" },
  dsh: { account: "deepseek", label: "DeepSeek" },
  qwen: { account: "qwen", label: "Qwen" },
  qoder: { account: "qoder", label: "Qoder" },
  codebuddy: { account: "hunyuan", label: "混元" },
  workbuddy: { account: "local", label: "本地" },
  opencode: { account: "local", label: "本地" },
};

export function normalizeInnerAccount(sourceId: string, rawProvider?: string | null, model?: string | null): InnerAccount {
  const fromModel = matchVendor(`${model ?? ""}`);
  if (fromModel) return fromModel;
  const fromProvider = providerAccount(rawProvider);
  if (fromProvider) return fromProvider;
  return AGENT_DEFAULT[sourceId] ?? { account: "local", label: "本地" };
}

function matchVendor(text: string): InnerAccount | null {
  if (!text.trim()) return null;
  for (const row of MODEL_VENDORS) {
    if (row.test.test(text)) return { account: row.account, label: row.label };
  }
  return null;
}

function providerAccount(raw?: string | null): InnerAccount | null {
  if (!raw) return null;
  const p = raw.toLowerCase();
  if (/openai|compatible/u.test(p) && !/anthropic|claude|deepseek|kimi|glm|zai|qwen/u.test(p)) return null;
  if (/zai|zhipu|glm/u.test(p)) return { account: "glm", label: "GLM" };
  if (/kimi|moonshot/u.test(p)) return { account: "kimi", label: "Kimi" };
  if (/deepseek/u.test(p)) return { account: "deepseek", label: "DeepSeek" };
  if (/anthropic|claude/u.test(p)) return { account: "anthropic", label: "Anthropic" };
  if (/google|gemini/u.test(p)) return { account: "google", label: "Gemini" };
  if (/qwen|dashscope/u.test(p)) return { account: "qwen", label: "Qwen" };
  if (/hunyuan|tencent/u.test(p)) return { account: "hunyuan", label: "混元" };
  if (/ollama|lmstudio|vllm|local/u.test(p)) return { account: "local", label: "本地" };
  const cleaned = raw.replace(/^account:/u, "").replace(/^builtin:/u, "").replace(/[^A-Za-z0-9_.-]/gu, "-").slice(0, 64);
  if (!cleaned || cleaned === "openai") return null;
  return matchVendor(cleaned) ?? matchVendor(raw);
}

export function billableTokens(parts: TokenParts): number {
  return Math.max(0, parts.input) + Math.max(0, parts.output) + Math.max(0, parts.reasoning) + Math.max(0, parts.cacheCreation);
}

export function num(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, value);
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Math.max(0, Number(value));
  return 0;
}

export function asRec(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function eventTime(rec: Record<string, unknown>, nested?: Record<string, unknown> | null): number {
  for (const raw of [rec.time, rec.timestamp, rec.ts, rec.completed_at, rec.completedAt, rec.updatedAt, rec.createdAt, nested?.time, nested?.timestamp]) {
    const at = fieldTime(raw);
    if (at > 0) return at;
  }
  return 0;
}

export function fieldTime(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    if (raw > 1e12) return raw;
    if (raw > 1e9) return raw * 1000;
    return 0;
  }
  if (typeof raw !== "string" || !raw.trim()) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function extractTokenParts(rec: Record<string, unknown>): TokenParts | null {
  if (rec.type === "token_counting.turn_recorded" || rec.type === "token_counting.measured") return null;
  if (rec.type === "usage.record") {
    if (rec.usageScope !== undefined && rec.usageScope !== "turn") return null;
    const usage = asRec(rec.usage);
    if (!usage) return null;
    return {
      input: num(usage.inputOther ?? usage.input),
      output: num(usage.output),
      reasoning: num(usage.reasoning ?? usage.reasoningTokens),
      cacheCreation: num(usage.inputCacheCreation),
      cacheRead: num(usage.inputCacheRead),
    };
  }
  const usageMeta = asRec(rec.usageMetadata);
  if (usageMeta && (usageMeta.promptTokenCount !== undefined || usageMeta.candidatesTokenCount !== undefined)) {
    const cached = num(usageMeta.cachedContentTokenCount);
    return {
      input: Math.max(0, num(usageMeta.promptTokenCount) - cached),
      output: num(usageMeta.candidatesTokenCount),
      reasoning: num(usageMeta.thoughtsTokenCount),
      cacheCreation: 0,
      cacheRead: cached,
    };
  }
  const data = asRec(rec.data);
  const message = asRec(rec.message) ?? asRec(data?.message);
  const providerData = asRec(rec.providerData) ?? asRec(message?.providerData);
  const usage = asRec(rec.usage) ?? asRec(data?.usage) ?? asRec(message?.usage) ?? asRec(providerData?.usage);
  const rawUsage = asRec(providerData?.rawUsage) ?? asRec(rec.rawUsage);
  const tokens = asRec(rec.tokens) ?? asRec(data?.tokens) ?? asRec(message?.tokens);
  if (!usage && !rawUsage && !tokens) return null;
  const cache = asRec(tokens?.cache);
  const reasoningDetails = firstReasoning(usage?.outputTokensDetails);
  return {
    input: firstNum(usage, ["inputTokens", "input_tokens", "prompt_tokens", "input"]) || firstNum(tokens, ["input"]) || firstNum(rawUsage, ["prompt_tokens"]),
    output: firstNum(usage, ["outputTokens", "output_tokens", "completion_tokens", "output", "candidatesTokenCount"]) || firstNum(tokens, ["output"]) || firstNum(rawUsage, ["completion_tokens"]),
    reasoning: firstNum(usage, ["reasoningTokens", "reasoning_tokens", "thoughtsTokenCount", "reasoning"]) || firstNum(tokens, ["reasoning"]) || firstNum(rawUsage, ["completion_thinking_tokens"]) || reasoningDetails,
    cacheCreation: firstNum(usage, ["cacheCreationTokens", "cache_creation_input_tokens", "inputCacheCreation", "cacheWriteTokens"]) || firstNum(tokens, ["cache_write"]) || num(cache?.write) || firstNum(rawUsage, ["cache_creation_input_tokens", "prompt_cache_write_tokens"]),
    cacheRead: firstNum(usage, ["cacheReadTokens", "cache_read_input_tokens", "inputCacheRead", "cachedContentTokenCount"]) || firstNum(tokens, ["cache_read"]) || num(cache?.read) || firstNum(rawUsage, ["cache_read_input_tokens", "cached_tokens"]),
  };
}

function firstNum(rec: Record<string, unknown> | null | undefined, keys: string[]): number {
  if (!rec) return 0;
  for (const key of keys) {
    if (rec[key] !== undefined) return num(rec[key]);
  }
  return 0;
}

function firstReasoning(value: unknown): number {
  if (!Array.isArray(value)) return 0;
  return value.reduce((sum, item) => sum + num(asRec(item)?.reasoning_tokens), 0);
}

export function openReadonlySqlite(path: string): Database.Database | null {
  if (!path || !existsSync(path)) return null;
  try {
    return new Database(path, { readonly: true, fileMustExist: true });
  } catch {
    return null;
  }
}

export function decompressZstdFrames(buf: Buffer, maxOutputBytes = MAX_ZSTD_BYTES): string | null {
  if (typeof zstdDecompressSync !== "function") return null;
  const out: Buffer[] = [];
  let total = 0;
  let offset = 0;
  while (offset < buf.length) {
    if (offset + 4 > buf.length) return null;
    const magic = buf.readUInt32LE(offset);
    if ((magic & 0xfffffff0) === 0x184d2a50) {
      if (offset + 8 > buf.length) return null;
      offset += 8 + buf.readUInt32LE(offset + 4);
      continue;
    }
    if (magic !== 0xfd2fb528) return null;
    let pos = offset + 4;
    if (pos >= buf.length) return null;
    const fhd = buf[pos++]!;
    const fcsFlag = fhd >>> 6;
    const singleSegment = (fhd >>> 5) & 1;
    const checksumFlag = (fhd >>> 2) & 1;
    const dictIdFlag = fhd & 3;
    if (!singleSegment) pos += 1;
    pos += [0, 1, 2, 4][dictIdFlag]!;
    pos += fcsFlag === 0 ? (singleSegment ? 1 : 0) : (1 << fcsFlag);
    if (pos > buf.length) return null;
    while (true) {
      if (pos + 3 > buf.length) return null;
      const bh = buf[pos]! | (buf[pos + 1]! << 8) | (buf[pos + 2]! << 16);
      pos += 3;
      const lastBlock = bh & 1;
      const blockType = (bh >>> 1) & 3;
      const blockSize = bh >>> 3;
      if (blockType === 3) return null;
      pos += blockType === 1 ? 1 : blockSize;
      if (pos > buf.length) return null;
      if (lastBlock) break;
    }
    if (checksumFlag) pos += 4;
    if (pos > buf.length || total >= maxOutputBytes) return null;
    try {
      const chunk = zstdDecompressSync(buf.subarray(offset, pos), { maxOutputLength: maxOutputBytes - total });
      total += chunk.length;
      out.push(chunk);
    } catch {
      return null;
    }
    offset = pos;
  }
  return Buffer.concat(out).toString("utf8");
}

function decompressZstd(file: string): string | null {
  try {
    const size = statSync(file).size;
    if (size <= MAX_ZSTD_INPUT_BYTES) {
      const builtin = decompressZstdFrames(readFileSync(file));
      if (builtin !== null) return builtin;
    }
  } catch { /* 回退命令行 */ }
  // launchd 的 PATH 只有系统目录，Homebrew 的 zstd 不在其中。
  const bins = ["zstd", "/opt/homebrew/bin/zstd", "/usr/local/bin/zstd"];
  for (const bin of bins) {
    if (bin !== "zstd" && !existsSync(bin)) continue;
    try {
      return execFileSync(bin, ["-dc", "--", file], { encoding: "utf8", maxBuffer: MAX_ZSTD_BYTES, timeout: 4000 });
    } catch { /* 下一个候选 */ }
  }
  return null;
}

export function readTextFile(file: string, maxBytes = MAX_TOKEN_FILE_BYTES): string {
  return readTextFileResult(file, maxBytes) ?? "";
}

/** null distinguishes a failed/budget-rejected read from a successfully empty file. */
export function readTextFileResult(file: string, maxBytes = MAX_TOKEN_FILE_BYTES): string | null {
  try {
    if (file.endsWith(".zstd")) return decompressZstd(file);
    const size = statSync(file).size;
    if (size > maxBytes) return null;
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

export function parseJsonl(text: string): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const rec = asRec(JSON.parse(line));
      if (rec) rows.push(rec);
    } catch { /* torn */ }
  }
  return rows;
}

export function listKimiCodeSessions(home: string): string[] {
  const root = join(home, "sessions");
  const out: string[] = [];
  if (!existsSync(root)) return out;
  let workspaces;
  try { workspaces = readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const workspace of workspaces) {
    if (!workspace.isDirectory()) continue;
    let sessions;
    try { sessions = readdirSync(join(root, workspace.name), { withFileTypes: true }); } catch { continue; }
    for (const session of sessions) {
      if (!session.isDirectory()) continue;
      const dir = join(root, workspace.name, session.name);
      if (existsSync(join(dir, "state.json"))) out.push(dir);
    }
  }
  return out;
}

export function zcodeDatabasePath(home: string): string | null {
  const candidates = [join(home, "cli", "db", "db.sqlite"), join(home, "db.sqlite"), home];
  return candidates.find((path) => existsSync(path) && (path.endsWith(".sqlite") || path.endsWith(".db"))) ?? null;
}

export function opencodeDatabasePath(home: string): string | null {
  const path = join(home, "opencode.db");
  return existsSync(path) ? path : null;
}

export function listDshSessionFiles(home: string): string[] {
  const root = join(home, "sessions");
  return walkFiles(root, (name) => name === "session.v4.jsonl" || name === "session.v4.jsonl.zstd");
}

export function listProjectJsonl(root: string, nested?: string): string[] {
  const out: string[] = [];
  if (!existsSync(root)) return out;
  let projects;
  try { projects = readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const project of projects) {
    if (!project.isDirectory()) continue;
    const dir = nested ? join(root, project.name, nested) : join(root, project.name);
    for (const file of walkFiles(dir, (name) => name.endsWith(".jsonl"))) {
      try { if (statSync(file).size > 0) out.push(file); } catch { /* skip */ }
    }
  }
  return out;
}

export function walkFiles(root: string, test: (name: string) => boolean): string[] {
  const out: string[] = [];
  const visit = (dir: string) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile() && test(entry.name)) out.push(full);
    }
  };
  if (existsSync(root)) visit(root);
  return out;
}

export function fileMtime(file: string): number {
  try { return statSync(file).mtimeMs; } catch { return 0; }
}

export function sessionDirName(file: string): string {
  return basename(dirname(file));
}
