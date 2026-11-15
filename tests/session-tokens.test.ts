import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import Database from "better-sqlite3";
import { Store } from "../src/store.js";
import { UsageFacts, formatUsageValue, usageWindowLabel } from "../src/usage-facts.js";
import { normalizeInnerAccount, scanSessionTokens } from "../src/adapters/session-tokens.js";
import type { SessionScanRoots } from "../src/adapters/session-scan.js";

const dirs: string[] = [];
const stores: Store[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const now = Date.parse("2026-09-21T03:00:00.000Z");
const hour = 60 * 60_000;
const day = 24 * hour;

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "octoooo-session-tokens-"));
  dirs.push(dir);
  return dir;
}

function touch(file: string, at: number): void {
  const seconds = at / 1000;
  utimesSync(file, seconds, seconds);
}

function writeJsonl(file: string, lines: unknown[], at: number): void {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, lines.map((line) => JSON.stringify(line)).join("\n") + "\n");
  touch(file, at);
}

function writeSqlite(path: string, setup: (db: Database.Database) => void): void {
  mkdirSync(join(path, ".."), { recursive: true });
  const db = new Database(path);
  try { setup(db); } finally { db.close(); }
}

function roots(home: string): SessionScanRoots {
  return {
    claudeProjects: [],
    codexHomes: [],
    cursorHome: join(home, ".cursor"),
    grokSessions: [],
    kimiProjects: [],
    glmProjects: [],
    kimiCodeHomes: [join(home, ".kimi-code")],
    zcodeHomes: [join(home, ".zcode")],
    dshHomes: [join(home, ".dsh")],
    codebuddyProjects: [join(home, ".codebuddy", "projects")],
    workbuddyDbs: [join(home, ".workbuddy", "workbuddy.db")],
    opencodeHomes: [join(home, ".opencode")],
    qwenProjects: [join(home, ".qwen", "projects")],
    qoderProjects: [join(home, ".qoder", "projects")],
  };
}

function pair(facts: ReturnType<typeof scanSessionTokens>, provider: string, account: string) {
  return {
    h24: facts.find((row) => row.provider === provider && row.account === account && row.window === "token:24h"),
    d7: facts.find((row) => row.provider === provider && row.account === account && row.window === "token:7d"),
  };
}

describe("normalizeInnerAccount", () => {
  it("maps model first, then provider, and does not treat OpenAI-compatible as the vendor", () => {
    expect(normalizeInnerAccount("qwen", "openai", "deepseek-v4-pro")).toEqual({ account: "deepseek", label: "DeepSeek" });
    expect(normalizeInnerAccount("kimi", "openai", "kimi-code/k3")).toEqual({ account: "kimi", label: "Kimi" });
    expect(normalizeInnerAccount("opencode", "anthropic", "claude-sonnet-4")).toEqual({ account: "anthropic", label: "Anthropic" });
    expect(normalizeInnerAccount("glm", "account:zai-individual-coding-plan", "GLM-5.3")).toEqual({ account: "glm", label: "GLM" });
    expect(normalizeInnerAccount("codebuddy", null, "hy4-preview")).toEqual({ account: "hunyuan", label: "混元" });
    expect(normalizeInnerAccount("dsh", "deepseek", "deepseek-v4")).toEqual({ account: "deepseek", label: "DeepSeek" });
    expect(normalizeInnerAccount("opencode", null, null)).toEqual({ account: "local", label: "本地" });
  });
});

describe("scanSessionTokens", () => {
  it("splits rolling 24h/7d token windows and keeps inner providers apart", () => {
    const home = tempDir();
    const recent = now - 2 * hour;
    const older = now - 3 * day;
    writeJsonl(join(home, ".dsh", "sessions", "--Users-demo-App--", "session-dsh-1", "session.v4.jsonl"), [
      { type: "user/message", data: { text: "SECRET_DSH_PROMPT" }, time: older },
      {
        type: "assistant/message",
        time: older,
        data: {
          usage: { inputTokens: 100, outputTokens: 20, reasoningTokens: 5, cacheReadTokens: 80 },
          message: { source: { model: "deepseek-v4", provider: "deepseek" } },
        },
      },
      {
        type: "assistant/message",
        time: recent,
        data: {
          usage: { inputTokens: 10, outputTokens: 4, reasoningTokens: 1, cacheReadTokens: 50 },
          message: { source: { model: "deepseek-v4", provider: "deepseek" } },
        },
      },
    ], recent);
    writeSqlite(join(home, ".opencode", "opencode.db"), (db) => {
      db.exec(`CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT)`);
      db.prepare("INSERT INTO message VALUES (?,?,?,?,?)").run("m1", "s1", recent, recent, JSON.stringify({
        role: "assistant",
        model: { providerID: "anthropic", id: "claude-sonnet-4" },
        tokens: { input: 10, output: 4, reasoning: 1, cache: { read: 8, write: 2 } },
      }));
      db.prepare("INSERT INTO message VALUES (?,?,?,?,?)").run("m2", "s1", recent, recent, JSON.stringify({
        role: "assistant",
        model: { providerID: "deepseek", id: "deepseek-v4" },
        tokens: { input: 30, output: 6, reasoning: 0, cache: { read: 0, write: 0 } },
      }));
    });
    writeJsonl(join(home, ".qwen", "projects", "-Users-demo-Octoooo", "chats", "qwen-1.jsonl"), [
      { type: "user", timestamp: new Date(recent).toISOString(), message: { content: "SECRET_QWEN_PROMPT" } },
      {
        type: "assistant",
        timestamp: new Date(recent).toISOString(),
        model: "deepseek-v4-pro",
        usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, thoughtsTokenCount: 5, cachedContentTokenCount: 40 },
      },
    ], recent);

    const facts = scanSessionTokens({ roots: roots(home), now });
    expect(JSON.stringify(facts)).not.toContain("SECRET_");
    const dsh = pair(facts, "dsh", "deepseek");
    expect(dsh.h24?.value).toBe(15);
    expect(dsh.d7?.value).toBe(140);
    expect(dsh.h24).toMatchObject({ metric: "token_count", observer: "session-scan", resets_at: null, window_minutes: 1440, account_label: "DeepSeek" });
    expect(dsh.d7?.window_minutes).toBe(10080);
    expect(pair(facts, "opencode", "anthropic").h24?.value).toBe(17);
    expect(pair(facts, "opencode", "deepseek").h24?.value).toBe(36);
    expect(pair(facts, "qwen", "deepseek").h24?.value).toBe(85);
    expect(facts.some((row) => row.provider === "deepseek")).toBe(false);
  });

  it("uses official Kimi turn usage and ZCode model_usage, and ignores context-size counters", () => {
    const home = tempDir();
    const recent = now - hour;
    const session = join(home, ".kimi-code", "sessions", "wd_app", "session_abc");
    mkdirSync(join(session, "agents", "main"), { recursive: true });
    writeFileSync(join(session, "state.json"), JSON.stringify({
      id: "session_abc", cwd: "/Users/demo/WorkSpace/Octoooo", updatedAt: recent,
      title: "ok", lastPrompt: "SECRET_KIMI_PROMPT",
    }));
    writeJsonl(join(session, "agents", "main", "wire.jsonl"), [
      { type: "turn.prompt", prompt: "SECRET_KIMI_PROMPT", time: recent },
      { type: "token_counting.turn_recorded", tokens: 99999, time: recent },
      {
        type: "usage.record", model: "kimi-code/k3", usageScope: "turn", time: recent,
        usage: { inputOther: 10, output: 2, inputCacheRead: 100, inputCacheCreation: 3 },
      },
    ], recent);
    writeSqlite(join(home, ".zcode", "cli", "db", "db.sqlite"), (db) => {
      db.exec(`CREATE TABLE model_usage (
        id TEXT, provider_id TEXT, model_id TEXT, input_tokens INTEGER, output_tokens INTEGER,
        reasoning_tokens INTEGER, cache_creation_input_tokens INTEGER, cache_read_input_tokens INTEGER, completed_at INTEGER
      )`);
      db.prepare("INSERT INTO model_usage VALUES (?,?,?,?,?,?,?,?,?)").run(
        "u1", "account:zai-individual-coding-plan", "GLM-5.3", 10, 2, 1, 3, 50, recent,
      );
    });
    writeJsonl(join(home, ".codebuddy", "projects", "Octoooo", "cb-1.jsonl"), [
      {
        type: "message", role: "assistant", timestamp: new Date(recent).toISOString(),
        providerData: {
          model: "hy4-preview",
          usage: { inputTokens: 10, outputTokens: 4, outputTokensDetails: [{ reasoning_tokens: 2 }] },
          rawUsage: { cache_read_input_tokens: 8, cache_creation_input_tokens: 1 },
        },
      },
    ], recent);

    const facts = scanSessionTokens({ roots: roots(home), now });
    expect(JSON.stringify(facts)).not.toContain("SECRET_");
    expect(JSON.stringify(facts)).not.toContain("99999");
    expect(pair(facts, "kimi", "kimi").h24).toBeUndefined();
    expect(pair(facts, "glm", "glm").h24).toBeUndefined();
    expect(pair(facts, "codebuddy", "hunyuan").h24?.value).toBe(17);
  });

  it("decompresses multi-frame zstd DSH sessions in-process without external zstd CLI", () => {
    const home = tempDir();
    const recent = now - hour;
    const older = now - 2 * day;
    const zstdFile = join(home, ".dsh", "sessions", "--C-Users-demo--", "session-zstd-1", "session.v4.jsonl.zstd");
    mkdirSync(join(zstdFile, ".."), { recursive: true });
    const frames = [
      { type: "session", id: "session-zstd-1", time: older },
      {
        type: "assistant/message",
        time: older,
        data: {
          usage: { inputTokens: 200, outputTokens: 50, cacheReadTokens: 100 },
          message: { source: { model: "deepseek-v4.1-flash", provider: "opencode-go" } },
        },
      },
      {
        type: "assistant/message",
        time: recent,
        data: {
          usage: { inputTokens: 40, outputTokens: 10, reasoningTokens: 5 },
          message: { source: { model: "deepseek-v4.1-flash", provider: "opencode-go" } },
        },
      },
    ].map((line) => zstdCompressSync(Buffer.from(`${JSON.stringify(line)}\n`, "utf8")));
    writeFileSync(zstdFile, Buffer.concat(frames));
    touch(zstdFile, recent);

    const facts = scanSessionTokens({ roots: roots(home), now });
    const dsh = pair(facts, "dsh", "deepseek");
    expect(dsh.h24?.value).toBe(55);
    expect(dsh.d7?.value).toBe(305);
  });
});

describe("token facts coexist with subscription windows", () => {
  it("keeps non-subscription token_count when CodexBar forgets other keys and drops subscription tokens", () => {
    const store = new Store(":memory:");
    stores.push(store);
    const facts = new UsageFacts(store);
    const older = "2026-09-21T02:00:00.000Z";
    const latest = "2026-09-21T03:00:00.000Z";
    facts.ingest({
      provider: "kimi", account: "user@example.com", window: "primary", metric: "used_percent",
      observer: "codexbar-cli", observed_at: latest, received_at: latest, value: 12, resets_at: null, window_minutes: 10080,
    });
    facts.ingest({
      provider: "dsh", account: "deepseek", window: "token:24h", metric: "token_count",
      observer: "session-scan", observed_at: older, received_at: older, value: 15, resets_at: null, window_minutes: 1440,
    });
    facts.ingest({
      provider: "dsh", account: "deepseek", window: "token:7d", metric: "token_count",
      observer: "session-scan", observed_at: older, received_at: older, value: 40, resets_at: null, window_minutes: 10080,
    });
    facts.ingest({
      provider: "kimi", account: "kimi", window: "token:24h", metric: "token_count",
      observer: "session-scan", observed_at: older, received_at: older, value: 15, resets_at: null, window_minutes: 1440,
    });
    facts.forgetExcept([{
      provider: "kimi", account: "user@example.com", window_key: "primary", label: "kimi", title: null,
      window_minutes: 10080, used_percent: 12, resets_at: null, reset_description: null, confidence: null,
      sampled_at: latest, received_at: latest,
    }]);
    facts.forgetSubscriptionTokens();
    const listed = facts.list(Date.parse(latest)).map((row) => [row.provider, row.account, row.window, row.metric, row.value]);
    expect(listed.sort()).toEqual([
      ["dsh", "deepseek", "token:24h", "token_count", 15],
      ["dsh", "deepseek", "token:7d", "token_count", 40],
      ["kimi", "user@example.com", "primary", "used_percent", 12],
    ].sort());
    expect(formatUsageValue("token_count", 15_000)).toBe("1.5 万 token");
    expect(formatUsageValue("used_percent", 12)).toBe("已用 12%");
    expect(usageWindowLabel("token:24h", 1440)).toBe("24 小时");
    expect(usageWindowLabel("token:7d", 10080)).toBe("7 天");
    expect(usageWindowLabel("primary", 300, "antigravity")).toBe("Gemini · 5 小时");
    expect(usageWindowLabel("secondary", 10080, "antigravity")).toBe("Gemini · 7 天");
    expect(usageWindowLabel("extra:antigravity-3p-5h", 300, "antigravity")).toBe("Claude/GPT · 5 小时");
    expect(usageWindowLabel("extra:antigravity-3p-weekly", 10080, "antigravity")).toBe("Claude/GPT · 7 天");
    expect(usageWindowLabel("extra:mcp", null, "zai")).toBe("MCP");
  });
});
