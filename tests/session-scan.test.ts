import { testChildStopper } from "../src/test-support/stop-child.js";
import { windowsProcessList } from "../src/adapters/windows-process-list.js";
import { afterEach, describe, expect, it } from "vitest";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { execFileSync, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { QueryAuthorization } from "../src/authorization.js";
import { knownClaudeLikeKeys, parseSessionScanConfig, resolveSessionTitle, scanSessions, SESSION_HISTORY_MS } from "../src/adapters/session-scan.js";
import { SourceObservations } from "../src/source-observations.js";
import { Store } from "../src/store.js";
import type { RoutingService } from "../src/routing.js";

const stores: Store[] = [];
const dirs: string[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const now = Date.parse("2026-09-21T03:00:00.000Z");
const identity = { instance_id: "default", host_id: "test-host" };

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "octoooo-session-scan-"));
  dirs.push(dir);
  return dir;
}

function touch(file: string, at: number): void {
  const seconds = at / 1000;
  utimesSync(file, seconds, seconds);
}

function writeSession(file: string, lines: unknown[], at: number): void {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, lines.map((line) => JSON.stringify(line)).join("\n") + "\n");
  touch(file, at);
}

function roots(home: string) {
  return {
    claudeProjects: [join(home, ".claude", "projects")],
    codexHomes: [join(home, ".codex")],
    cursorHome: join(home, ".cursor"),
    cursorAppSupport: [join(home, "Library/Application Support/Cursor")],
    grokSessions: [join(home, ".grok", "sessions")],
    kimiProjects: [join(home, ".claude-kimi", "projects")],
    glmProjects: [join(home, ".claude-glm", "projects")],
  };
}

function writeCursorSearch(home: string, rows: Array<{ id: string; title: string }>): void {
  const dir = join(home, "Library/Application Support/Cursor/User/globalStorage");
  mkdirSync(dir, { recursive: true });
  const db = new Database(join(dir, "conversation-search.db"));
  db.exec(`CREATE TABLE conversations (
    fts_rowid INTEGER PRIMARY KEY,
    source TEXT NOT NULL,
    scope TEXT NOT NULL,
    id TEXT NOT NULL,
    title TEXT,
    updated_at INTEGER
  )`);
  const insert = db.prepare("INSERT INTO conversations(source,scope,id,title,updated_at) VALUES ('local','',?,?,?)");
  for (const row of rows) insert.run(row.id, row.title, now);
  db.close();
}

describe("scanSessions", () => {
  it("reads local Claude/Codex/Cursor/Grok/Kimi/GLM sessions in the 3-day window and keeps prompts out", () => {
    const home = tempDir();
    const day = 24 * 60 * 60_000;
    const recent = now - 6 * 60_000;
    const older = now - 2 * day;
    const tooOld = now - 4 * day;
    writeSession(join(home, ".claude", "projects", "-Users-demo-Octoooo", "sess-claude.jsonl"), [
      { type: "custom-title", customTitle: "Inbox scan" },
      { type: "user", timestamp: new Date(older).toISOString(), message: { role: "user", content: "SECRET_PROMPT" } },
    ], older);
    writeSession(join(home, ".claude", "projects", "-Users-demo-Octoooo", "sess-old.jsonl"), [
      { type: "custom-title", customTitle: "Too old" },
    ], tooOld);
    writeSession(join(home, ".codex", "sessions", "2026", "rollout-11111111-1111-4111-8111-111111111111.jsonl"), [
      { payload: { id: "11111111-1111-4111-8111-111111111111", cwd: "/Users/demo/WorkSpace/Octoooo", thread_source: "user" } },
      { type: "event_msg", timestamp: new Date(recent).toISOString(), payload: { type: "user_message" } },
    ], recent);
    writeFileSync(join(home, ".codex", "session_index.jsonl"), `${JSON.stringify({
      id: "11111111-1111-4111-8111-111111111111",
      thread_name: "Named Codex",
    })}\n`);
    const cursorMeta = join(home, ".cursor", "chats", "abc", "meta.json");
    mkdirSync(join(cursorMeta, ".."), { recursive: true });
    writeFileSync(cursorMeta, JSON.stringify({ title: "Cursor titled", cwd: "/tmp/demo-app" }));
    touch(cursorMeta, recent);
    const grokSummary = join(home, ".grok", "sessions", "proj", "sess1", "summary.json");
    mkdirSync(join(grokSummary, ".."), { recursive: true });
    writeFileSync(grokSummary, JSON.stringify({ generated_title: "Grok titled", session_kind: "interactive" }));
    touch(grokSummary, older);
    writeSession(join(home, ".claude-kimi", "projects", "KimiApp", "sess-kimi.jsonl"), [
      { type: "custom-title", customTitle: "Kimi titled" },
    ], older);
    writeSession(join(home, ".claude-glm", "projects", "GlmApp", "sess-glm.jsonl"), [
      { type: "custom-title", customTitle: "GLM titled" },
    ], older);

    const observations = scanSessions({ identity, roots: roots(home), now });
    const bySource = Object.fromEntries(observations.map((item) => [item.source_id, item]));
    expect(observations.map((item) => item.source_id).sort()).toEqual(["claude-code", "codex", "cursor", "glm", "grok", "kimi"]);
    expect(bySource["claude-code"]).toMatchObject({
      status: "completed", title: "Inbox scan · Octoooo", native_id: "sess-claude", instance_id: "default", host_id: "test-host",
    });
    expect(bySource.codex).toMatchObject({ status: "idle", title: "Named Codex · Octoooo" });
    expect(bySource.cursor).toMatchObject({ title: "Cursor titled · demo-app" });
    expect(bySource.grok).toMatchObject({ title: "Grok titled · proj" });
    expect(bySource.kimi).toMatchObject({ title: "Kimi titled · KimiApp" });
    expect(bySource.glm).toMatchObject({ title: "GLM titled · GlmApp" });
    expect(JSON.stringify(observations)).not.toContain("SECRET_PROMPT");
    expect(observations.some((item) => item.title === "Too old")).toBe(false);
  });

  it("uses age for live/idle/done and only promotes Claude wait from unmatched AskUserQuestion", () => {
    const home = tempDir();
    writeSession(join(home, ".claude", "projects", "App", "live.jsonl"), [
      { type: "custom-title", customTitle: "Live" },
      { type: "user", timestamp: new Date(now - 30_000).toISOString(), message: { role: "user", content: "fixture" } },
    ], now - 30_000);
    writeSession(join(home, ".claude", "projects", "App", "wait.jsonl"), [
      {
        type: "assistant",
        timestamp: new Date(now - 60_000).toISOString(),
        message: { content: [{ type: "tool_use", name: "AskUserQuestion", id: "ask-1" }] },
      },
    ], now - 60_000);
    writeSession(join(home, ".claude", "projects", "App", "answered.jsonl"), [
      {
        type: "assistant",
        timestamp: new Date(now - 90_000).toISOString(),
        message: { content: [{ type: "tool_use", name: "AskUserQuestion", id: "ask-2" }] },
      },
      {
        type: "user",
        timestamp: new Date(now - 30_000).toISOString(),
        message: { content: [{ type: "tool_result", tool_use_id: "ask-2" }] },
      },
    ], now - 30_000);
    const observations = scanSessions({ identity, roots: roots(home), now });
    expect(observations.find((item) => item.native_id === "live")?.status).toBe("running");
    expect(observations.find((item) => item.native_id === "wait")?.status).toBe("needs_attention");
    expect(observations.find((item) => item.native_id === "answered")?.status).toBe("running");
    expect(Date.parse(observations.find((item) => item.native_id === "live")?.source_observed_at ?? "")).toBe(now);
  });

  it("resolves Claude/Cursor/Grok titles from session files by native id", () => {
    const home = tempDir();
    writeSession(join(home, ".claude", "projects", "-Users-demo-Octoooo", "sess-claude.jsonl"), [
      { type: "custom-title", customTitle: "Inbox scan" },
    ], now - 4 * 24 * 60 * 60_000);
    const cursorMeta = join(home, ".cursor", "chats", "abc", "meta.json");
    mkdirSync(join(cursorMeta, ".."), { recursive: true });
    writeFileSync(cursorMeta, JSON.stringify({ title: "Cursor titled", cwd: "/tmp/demo-app" }));
    const grokSummary = join(home, ".grok", "sessions", "proj", "sess1", "summary.json");
    mkdirSync(join(grokSummary, ".."), { recursive: true });
    writeFileSync(grokSummary, JSON.stringify({ generated_title: "Grok titled" }));
    expect(resolveSessionTitle({ source_id: "claude-code", native_id: "sess-claude" }, roots(home))).toBe("Inbox scan · Octoooo");
    expect(resolveSessionTitle({ source_id: "cursor", native_id: "abc" }, roots(home))).toBe("Cursor titled · demo-app");
    expect(resolveSessionTitle({ source_id: "grok", native_id: "proj-sess1" }, roots(home))).toBe("Grok titled · proj");
    expect([...knownClaudeLikeKeys(roots(home))].sort()).toEqual(["claude-code:sess-claude"]);
  });

  it("reads Cursor conversation-search titles when meta.json has no title", () => {
    const home = tempDir();
    const recent = now - 4 * 60_000;
    writeCursorSearch(home, [
      { id: "17483bda-ff38-447c-a817-937aeb48eb69", title: "Task list display issues" },
      { id: "cursor-parent", title: "Named Cursor Chat" },
    ]);
    const untitledMeta = join(home, ".cursor", "chats", "workspace", "17483bda-ff38-447c-a817-937aeb48eb69", "meta.json");
    mkdirSync(join(untitledMeta, ".."), { recursive: true });
    writeFileSync(untitledMeta, JSON.stringify({ cwd: "/Users/demo/WorkSpace/Octoooo" }));
    touch(untitledMeta, recent);
    const cursorParent = join(home, ".cursor", "projects", "demo-app", "agent-transcripts", "cursor-parent");
    mkdirSync(cursorParent, { recursive: true });
    writeSession(join(cursorParent, "cursor-parent.jsonl"), [{ role: "assistant" }], recent);

    const observations = scanSessions({ identity, roots: roots(home), now });
    const byNative = Object.fromEntries(observations.map((item) => [item.native_id, item]));
    expect(byNative["17483bda-ff38-447c-a817-937aeb48eb69"]).toMatchObject({
      title: "Task list display issues · Octoooo",
    });
    expect(byNative["cursor-parent"]).toMatchObject({ title: "Named Cursor Chat · demo-app" });
    expect(resolveSessionTitle({ source_id: "cursor", native_id: "17483bda-ff38-447c-a817-937aeb48eb69" }, roots(home)))
      .toBe("Task list display issues · Octoooo");
    expect(JSON.stringify(observations)).not.toContain("SECRET");
  });

  it("sanitizes native ids and falls back to tool · project when metadata is missing", () => {
    const home = tempDir();
    writeSession(join(home, ".claude", "projects", "-Users-demo-Octoooo", "weird name.jsonl"), [
      { type: "user", message: { content: "SECRET_PROMPT" } },
    ], now - 3 * 60_000);
    const [observation] = scanSessions({ identity, roots: roots(home), now });
    expect(observation?.native_id).toMatch(/^[A-Za-z0-9_.:-]+$/);
    expect(observation?.title).toBe("Claude Code · Octoooo");
    expect(JSON.stringify(observation)).not.toContain("SECRET_PROMPT");
  });
});

describe("session observation freshness", () => {
  it("keeps completed tasks healthy inside 3 days and hides them afterwards", () => {
    const store = new Store(":memory:");
    stores.push(store);
    const source = new SourceObservations(store, new QueryAuthorization(store, { why: () => null } as unknown as RoutingService));
    const observed = "2026-09-21T00:00:00.000Z";
    source.ingest({
      schema_version: "1.2.0",
      source_id: "claude-code",
      instance_id: "default",
      host_id: "test-host",
      native_id: "done-1",
      source_observed_at: observed,
      observation_id: "obs-done-1",
      status: "completed",
      capability: "observe",
      availability: "healthy",
      reason: null,
      title: "Done task",
    }, observed);
    const base = Date.parse(observed);
    expect(source.list(undefined, base + 20 * 60_000)[0]).toMatchObject({ status: "completed", availability: "healthy" });
    expect(source.list(undefined, base + SESSION_HISTORY_MS + 1)).toEqual([]);
  });
});

describe("parseSessionScanConfig", () => {
  it("defaults to enabled and a 3-day window", () => {
    const config = parseSessionScanConfig({}, "My Host!");
    expect(config.enabled).toBe(true);
    expect(config.historyMs).toBe(SESSION_HISTORY_MS);
    expect(config.hostId).toBe("My-Host-");
    expect(config.instanceId).toBe("default");
    expect(parseSessionScanConfig({ OCTO_SESSION_SCAN: "0" }, "host").enabled).toBe(false);
  });
});

describe("session parent and child recording", () => {
  it("records Codex/Claude/Cursor children under the parent native id and keeps sibling sessions flat", () => {
    const home = tempDir();
    const recent = now - 3 * 60_000;
    writeSession(join(home, ".codex", "sessions", "2026", "rollout-11111111-1111-4111-8111-111111111111.jsonl"), [
      { payload: { id: "11111111-1111-4111-8111-111111111111", cwd: "/Users/demo/WorkSpace/Octoooo", thread_source: "user" } },
    ], recent);
    writeSession(join(home, ".codex", "sessions", "2026", "rollout-22222222-2222-4222-8222-222222222222.jsonl"), [
      {
        payload: {
          id: "22222222-2222-4222-8222-222222222222",
          cwd: "/Users/demo/WorkSpace/Octoooo",
          thread_source: "subagent",
          parent_thread_id: "11111111-1111-4111-8111-111111111111",
        },
      },
    ], recent);
    writeFileSync(join(home, ".codex", "session_index.jsonl"), [
      JSON.stringify({ id: "11111111-1111-4111-8111-111111111111", thread_name: "Parent Codex" }),
      JSON.stringify({ id: "22222222-2222-4222-8222-222222222222", thread_name: "Child Codex" }),
    ].join("\n") + "\n");
    writeSession(join(home, ".claude", "projects", "-Users-demo-Octoooo", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jsonl"), [
      { type: "custom-title", customTitle: "Parent Claude", sessionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
    ], recent);
    writeSession(join(home, ".claude", "projects", "-Users-demo-Octoooo", "agent-abc123.jsonl"), [
      { type: "user", sessionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", isSidechain: true, agentId: "abc123" },
    ], recent);
    const cursorParent = join(home, ".cursor", "projects", "demo-app", "agent-transcripts", "cursor-parent");
    mkdirSync(join(cursorParent, "subagents"), { recursive: true });
    writeSession(join(cursorParent, "cursor-parent.jsonl"), [{ role: "assistant" }], recent);
    writeSession(join(cursorParent, "subagents", "cursor-child.jsonl"), [{ role: "assistant" }], recent);
    const grokA = join(home, ".grok", "sessions", "sameproj", "sess-a", "summary.json");
    const grokB = join(home, ".grok", "sessions", "sameproj", "sess-b", "summary.json");
    mkdirSync(join(grokA, ".."), { recursive: true });
    mkdirSync(join(grokB, ".."), { recursive: true });
    writeFileSync(grokA, JSON.stringify({ generated_title: "Grok A", session_kind: "interactive" }));
    writeFileSync(grokB, JSON.stringify({ generated_title: "Grok B", session_kind: "headless" }));
    touch(grokA, recent);
    touch(grokB, recent);

    const observations = scanSessions({ identity, roots: roots(home), now });
    const byNative = Object.fromEntries(observations.map((item) => [item.native_id, item]));
    expect(byNative["11111111-1111-4111-8111-111111111111"]).toMatchObject({
      title: "Parent Codex · Octoooo",
    });
    expect(byNative["11111111-1111-4111-8111-111111111111"]?.parent_native_id).toBeUndefined();
    expect(byNative["22222222-2222-4222-8222-222222222222"]).toMatchObject({
      title: "Child Codex · Octoooo",
      parent_native_id: "11111111-1111-4111-8111-111111111111",
    });
    expect(byNative["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"]).toMatchObject({ title: "Parent Claude · Octoooo" });
    expect(byNative["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"]?.parent_native_id).toBeUndefined();
    expect(byNative["agent-abc123"]).toMatchObject({
      title: "子会话 · Octoooo",
      parent_native_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    });
    expect(byNative["cursor-parent"]?.parent_native_id).toBeUndefined();
    expect(byNative["cursor-child"]).toMatchObject({
      parent_native_id: "cursor-parent",
    });
    expect(byNative["sameproj-sess-a"]?.parent_native_id).toBeUndefined();
    expect(byNative["sameproj-sess-b"]?.parent_native_id).toBeUndefined();
    expect(resolveSessionTitle({ source_id: "codex", native_id: "22222222-2222-4222-8222-222222222222" }, roots(home)))
      .toBe("Child Codex · Octoooo");
  });

  it("persists parent_native_id on the current observation", () => {
    const store = new Store(":memory:");
    stores.push(store);
    const source = new SourceObservations(store, new QueryAuthorization(store, { why: () => null } as unknown as RoutingService));
    source.ingest({
      schema_version: "1.2.0",
      source_id: "codex",
      instance_id: "default",
      host_id: "test-host",
      native_id: "child-1",
      parent_native_id: "parent-1",
      source_observed_at: "2026-09-21T03:00:00.000Z",
      observation_id: "obs-child-1",
      status: "completed",
      capability: "observe",
      availability: "healthy",
      reason: null,
      title: "Child Codex · Octoooo",
    }, "2026-09-21T03:00:00.000Z");
    expect(source.list(undefined, now)[0]).toMatchObject({
      native_id: "child-1",
      parent_native_id: "parent-1",
      title: "Child Codex · Octoooo",
    });
  });

  it("lists parent source_observed_at as the latest of itself and its children", () => {
    const store = new Store(":memory:");
    stores.push(store);
    const source = new SourceObservations(store, new QueryAuthorization(store, { why: () => null } as unknown as RoutingService));
    const parentAt = "2026-09-21T01:00:00.000Z";
    const childAt = "2026-09-21T03:10:00.000Z";
    source.ingest({
      schema_version: "1.2.0",
      source_id: "codex",
      instance_id: "default",
      host_id: "test-host",
      native_id: "parent-1",
      source_observed_at: parentAt,
      observation_id: "obs-parent-1",
      status: "completed",
      capability: "observe",
      availability: "healthy",
      reason: null,
      title: "Parent Codex · Octoooo",
    }, parentAt);
    source.ingest({
      schema_version: "1.2.0",
      source_id: "codex",
      instance_id: "default",
      host_id: "test-host",
      native_id: "child-1",
      parent_native_id: "parent-1",
      source_observed_at: childAt,
      observation_id: "obs-child-1",
      status: "running",
      capability: "observe",
      availability: "healthy",
      reason: null,
      title: "Child Codex · Octoooo",
    }, childAt);
    const listed = source.list(undefined, now);
    expect(listed.find((item) => item.native_id === "parent-1")).toMatchObject({
      source_observed_at: childAt,
      status: "completed",
    });
    expect(listed.find((item) => item.native_id === "child-1")).toMatchObject({
      source_observed_at: childAt,
    });
  });
});

function mainlandRoots(home: string) {
  return {
    ...roots(home),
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

describe("official mainland session homes", () => {
  it("reads official Kimi/ZCode/DSH/CodeBuddy/OpenCode/Qwen/Qoder/WorkBuddy and keeps prompts out", () => {
    const home = tempDir();
    const recent = now - 6 * 60_000;
    const kimiDir = join(home, ".kimi-code", "sessions", "wd_app", "session_abc");
    mkdirSync(kimiDir, { recursive: true });
    writeFileSync(join(kimiDir, "state.json"), JSON.stringify({
      id: "session_abc",
      cwd: "/Users/demo/WorkSpace/Octoooo",
      updatedAt: recent,
      title: "Kimi custom",
      isCustomTitle: true,
      lastPrompt: "SECRET_KIMI_PROMPT",
    }));
    touch(join(kimiDir, "state.json"), recent);
    const zcodeDb = join(home, ".zcode", "cli", "db", "db.sqlite");
    mkdirSync(join(zcodeDb, ".."), { recursive: true });
    const zdb = new Database(zcodeDb);
    zdb.exec(`CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT, directory TEXT, time_updated INTEGER, time_archived INTEGER)`);
    zdb.prepare("INSERT INTO session VALUES (?,?,?,?,?)").run(
      "sess_z1", "请你完整阅读下面这段秘密提示词然后改代码 SECRET_ZCODE_PROMPT",
      "/Users/demo/WorkSpace/OctoDesk", recent, null,
    );
    zdb.close();
    writeSession(join(home, ".dsh", "sessions", "--Users-demo-Octoooo--", "session-dsh-1", "session.v4.jsonl"), [
      { type: "session", version: 4, id: "session-dsh-1" },
      { type: "session/title", data: { title: "SECRET_DSH_PROMPT", source: { kind: "fallback" } } },
      { type: "user/message", data: { content: [{ type: "text", text: "SECRET_DSH_PROMPT" }], source: { kind: "user" } } },
      { type: "session/title", data: { title: "DSH titled", source: { kind: "provider" } } },
    ], recent);
    writeSession(join(home, ".codebuddy", "projects", "Octoooo", "cb-1.jsonl"), [
      { type: "message", role: "user", cwd: "/Users/demo/WorkSpace/Octoooo", content: "SECRET_CB_PROMPT" },
    ], recent);
    const openDb = join(home, ".opencode", "opencode.db");
    mkdirSync(join(openDb, ".."), { recursive: true });
    const odb = new Database(openDb);
    odb.exec(`CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT, directory TEXT, time_updated INTEGER, time_archived INTEGER)`);
    odb.prepare("INSERT INTO session VALUES (?,?,?,?,?)").run("oc-1", "OpenCode titled", "/Users/demo/WorkSpace/Octoooo", recent, null);
    odb.close();
    writeSession(join(home, ".qwen", "projects", "-Users-demo-Octoooo", "chats", "qwen-1.jsonl"), [
      { type: "user", cwd: "/Users/demo/WorkSpace/Octoooo", message: { content: "SECRET_QWEN_PROMPT" } },
    ], recent);
    writeSession(join(home, ".qoder", "projects", "-Users-demo-Octoooo", "qoder-1.jsonl"), [
      { type: "user", cwd: "/Users/demo/WorkSpace/Octoooo", message: { content: "SECRET_QODER_PROMPT" } },
      { type: "last-prompt", lastPrompt: "SECRET_QODER_PROMPT" },
    ], recent);
    const wb = join(home, ".workbuddy", "workbuddy.db");
    mkdirSync(join(wb, ".."), { recursive: true });
    const wdb = new Database(wb);
    wdb.exec(`CREATE TABLE sessions (id TEXT PRIMARY KEY, cwd TEXT, user_id TEXT, title TEXT, custom_title TEXT,
      status TEXT, created_at INTEGER, updated_at INTEGER, last_activity_at INTEGER, deleted_at INTEGER, model TEXT)`);
    wdb.prepare("INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(
      "wb-1", "/Users/demo/WorkSpace/Octoooo", "u", "ignored prompt title", "WorkBuddy titled",
      "Running", recent, recent, recent, null, "glm-4",
    );
    wdb.close();

    const observations = scanSessions({ identity, roots: mainlandRoots(home), now });
    const bySource = Object.fromEntries(observations.map((item) => [item.source_id, item]));
    expect(bySource.kimi).toMatchObject({ title: "Kimi custom · Octoooo", native_id: "session_abc" });
    expect(bySource.glm).toMatchObject({ title: "GLM · OctoDesk", native_id: "sess_z1" });
    expect(bySource.dsh).toMatchObject({ title: "DSH titled · Octoooo", native_id: "session-dsh-1" });
    expect(bySource.codebuddy).toMatchObject({ native_id: "cb-1" });
    expect(bySource.opencode).toMatchObject({ title: "OpenCode titled · Octoooo", native_id: "oc-1" });
    expect(bySource.qwen).toMatchObject({ title: "Qwen · Octoooo", native_id: "qwen-1" });
    expect(bySource.qoder).toMatchObject({ title: "Qoder · Octoooo", native_id: "qoder-1" });
    expect(bySource.workbuddy).toMatchObject({ title: "WorkBuddy titled · Octoooo", native_id: "wb-1" });
    expect(JSON.stringify(observations)).not.toContain("SECRET_");
    expect([...knownClaudeLikeKeys(mainlandRoots(home))]).toEqual(expect.arrayContaining([
      "kimi:session_abc", "glm:sess_z1", "dsh:session-dsh-1", "codebuddy:cb-1",
      "opencode:oc-1", "qwen:qwen-1", "qoder:qoder-1", "workbuddy:wb-1",
    ]));
    expect(resolveSessionTitle({ source_id: "kimi", native_id: "session_abc" }, mainlandRoots(home))).toBe("Kimi custom · Octoooo");
  });
});

function devinRoots(home: string) {
  return { ...roots(home), devinHomes: [join(home, ".local", "share", "devin", "cli")] };
}

function writeDevinDb(home: string, rows: Array<{
  id: string; title?: string | null; cwd?: string | null; created?: number; activity?: number; hidden?: number;
}>): void {
  const file = join(home, ".local", "share", "devin", "cli", "sessions.db");
  mkdirSync(join(file, ".."), { recursive: true });
  const db = new Database(file);
  db.exec(`CREATE TABLE sessions (id TEXT PRIMARY KEY, working_directory TEXT NOT NULL, backend_type TEXT NOT NULL,
    model TEXT NOT NULL, agent_mode TEXT NOT NULL, created_at INTEGER NOT NULL, last_activity_at INTEGER NOT NULL,
    title TEXT, main_chain_id INTEGER, hidden INTEGER NOT NULL DEFAULT 0, metadata TEXT)`);
  const insert = db.prepare(`INSERT INTO sessions (id, working_directory, backend_type, model, agent_mode,
    created_at, last_activity_at, title, hidden) VALUES (?,?,?,?,?,?,?,?,?)`);
  for (const row of rows) {
    insert.run(row.id, row.cwd ?? "/Users/demo/WorkSpace/Octoooo", "windsurf", "swe", "normal",
      Math.floor((row.created ?? row.activity ?? now) / 1000), Math.floor((row.activity ?? now) / 1000),
      row.title ?? null, row.hidden ?? 0);
  }
  db.close();
}

describe("Devin CLI session scan", () => {
  it("reads sessions.db, filters hidden and old rows, sanitizes structured titles", () => {
    const home = tempDir();
    const recent = now - 6 * 60_000;
    writeDevinDb(home, [
      { id: "dev-titled", title: "修复待机页任务展示", activity: recent },
      { id: "dev-junk", title: "```json { \"status\": \"completed\" }", activity: recent },
      { id: "dev-empty", title: null, cwd: "/Users/demo/agent-tools", activity: recent },
      { id: "dev-hidden", title: "Hidden", activity: recent, hidden: 1 },
      { id: "dev-old", title: "Too old", activity: now - 4 * 24 * 60 * 60_000 },
    ]);
    const observations = scanSessions({ identity, roots: devinRoots(home), now });
    const byNative = Object.fromEntries(observations.map((item) => [item.native_id, item]));
    expect(observations.every((item) => item.source_id === "devin")).toBe(true);
    expect(byNative["dev-titled"]).toMatchObject({ title: "修复待机页任务展示 · Octoooo", status: "completed" });
    expect(byNative["dev-junk"]?.title).toBe("Devin · Octoooo");
    expect(byNative["dev-empty"]?.title).toBe("Devin · agent-tools");
    expect(byNative["dev-hidden"]).toBeUndefined();
    expect(byNative["dev-old"]).toBeUndefined();
    expect([...knownClaudeLikeKeys(devinRoots(home))]).toEqual(expect.arrayContaining(["devin:dev-titled"]));
    expect([...knownClaudeLikeKeys(devinRoots(home))]).not.toContain("devin:dev-hidden");
    expect(resolveSessionTitle({ source_id: "devin", native_id: "dev-titled" }, devinRoots(home)))
      .toBe("修复待机页任务展示 · Octoooo");
  });

  it("marks sessions running or idle only while a live devin process holds the lock", async () => {
    const home = tempDir();
    const recent = now - 30_000;
    const stale = now - 2 * 60 * 60_000;
    const locks = join(home, ".local", "share", "devin", "cli", "session_locks");
    mkdirSync(locks, { recursive: true });
    const fake = join(home, process.platform === "win32" ? "devin.exe" : "devin");
    writeFileSync(fake, process.platform === "win32" ? "#!/usr/bin/env node\nsetTimeout(()=>{},60000);\n" : "#!/bin/sh\nsleep 60\n");
    chmodSync(fake, 0o755);
    const child = spawn(fake, { stdio: "ignore" });
    const stopChild = testChildStopper(child);
    try {
      if (!child.pid) throw new Error("devin double failed to spawn");
      const pid = child.pid;
      const visible = () => {
        try {
          if(process.platform === "win32") return windowsProcessList().some(row=>row.pid===pid && row.command.includes("devin"));
          return execFileSync("ps", ["-p", String(pid), "-o", "args="], { encoding: "utf8" }).includes("devin");
        } catch {
          return false;
        }
      };
      for (let attempt = 0; attempt < 50 && !visible(); ++attempt) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(visible()).toBe(true);
      writeFileSync(join(locks, "dev-live.lock"), String(pid));
      writeFileSync(join(locks, "dev-idle.lock"), String(pid));
      writeFileSync(join(locks, "dev-dead.lock"), "987654");
      writeFileSync(join(locks, "dev-junk.lock"), "not-a-pid");
      writeDevinDb(home, [
        { id: "dev-live", title: "Live", activity: recent },
        { id: "dev-idle", title: "Idle", activity: stale },
        { id: "dev-dead", title: "Dead", activity: recent },
        { id: "dev-junk", title: "Junk lock", activity: recent },
        { id: "dev-none", title: "No lock", activity: recent },
      ]);
      const observations = scanSessions({ identity, roots: devinRoots(home), now });
      const byNative = Object.fromEntries(observations.map((item) => [item.native_id, item]));
      expect(byNative["dev-live"]?.status).toBe("running");
      expect(byNative["dev-idle"]?.status).toBe("idle");
      expect(byNative["dev-dead"]?.status).toBe("completed");
      expect(byNative["dev-junk"]?.status).toBe("completed");
      expect(byNative["dev-none"]?.status).toBe("completed");
    } finally {
      await stopChild();
    }
  });
});

function antigravityRoots(home: string) {
  return {
    ...roots(home),
    antigravityHomes: [
      join(home, ".gemini", "antigravity"),
      join(home, ".gemini", "antigravity-cli"),
      join(home, ".gemini", "antigravity-ide"),
    ],
  };
}

describe("Antigravity session scan", () => {
  it("reads conversation_summaries.db, links subagents, detects ask_question waits and falls back to brain transcripts", () => {
    const home = tempDir();
    const appDir = join(home, ".gemini", "antigravity");
    const cliDir = join(home, ".gemini", "antigravity-cli");
    mkdirSync(appDir, { recursive: true });
    mkdirSync(cliDir, { recursive: true });

    const db = new Database(join(appDir, "conversation_summaries.db"));
    db.exec(`CREATE TABLE conversation_summaries (
      conversation_id TEXT PRIMARY KEY,
      title TEXT,
      workspace_uris TEXT,
      status TEXT,
      parent_conversation_id TEXT,
      not_fully_idle INTEGER,
      killed INTEGER,
      last_modified_time TEXT,
      last_user_input_time TEXT
    )`);
    const insert = db.prepare(`INSERT INTO conversation_summaries VALUES (?,?,?,?,?,?,?,?,?)`);
    const goStamp = (ms: number) => new Date(ms).toISOString().replace("T", " ").replace("Z", "3989435+00:00");
    insert.run("ag-parent", "接入 Antigravity 能力", JSON.stringify(["file:///c%3A/WorkSpace/Octoooo"]), "CASCADE_RUN_STATUS_RUNNING", null, 1, 0, goStamp(now - 30_000), goStamp(now - 45_000));
    insert.run("ag-subagent", "协议调研", JSON.stringify(["file:///c%3A/WorkSpace/Octoooo"]), "CASCADE_RUN_STATUS_IDLE", "ag-parent", 0, 0, goStamp(now - 4 * 60_000), null);
    insert.run("ag-killed", "已终止子代理", JSON.stringify(["file:///c%3A/WorkSpace/Octoooo"]), "CASCADE_RUN_STATUS_RUNNING", "ag-parent", 1, 1, goStamp(now - 20_000), null);
    insert.run("ag-waiting", "等待用户回答", JSON.stringify(["file:///Users/demo/WorkSpace/OctoDesk"]), "CASCADE_RUN_STATUS_IDLE", null, 0, 0, goStamp(now - 5 * 60_000), null);
    insert.run("ag-answered", "已回答问题", JSON.stringify(["file:///Users/demo/WorkSpace/OctoDesk"]), "CASCADE_RUN_STATUS_IDLE", null, 0, 0, goStamp(now - 5 * 60_000), null);
    db.close();

    writeSession(join(appDir, "brain", "ag-waiting", ".system_generated", "logs", "transcript.jsonl"), [
      { step_index: 0, source: "USER_EXPLICIT", type: "USER_INPUT", created_at: new Date(now - 6 * 60_000).toISOString(), content: "SECRET_AG_USER_PROMPT" },
      { step_index: 1, source: "MODEL", type: "PLANNER_RESPONSE", status: "DONE", created_at: new Date(now - 5 * 60_000).toISOString(), tool_calls: [{ id: "q-1", name: "ask_question", args: { secret: "SECRET_AG_ARGS" } }] },
    ], now - 5 * 60_000);

    writeSession(join(appDir, "brain", "ag-answered", ".system_generated", "logs", "transcript.jsonl"), [
      { step_index: 0, source: "MODEL", type: "PLANNER_RESPONSE", status: "DONE", created_at: new Date(now - 6 * 60_000).toISOString(), tool_calls: [{ id: "q-2", name: "ask_question" }] },
      { step_index: 1, source: "USER_EXPLICIT", type: "USER_INPUT", created_at: new Date(now - 5 * 60_000).toISOString(), content: "SECRET_AG_REPLY" },
    ], now - 5 * 60_000);

    writeSession(join(cliDir, "brain", "ag-cli-only", ".system_generated", "logs", "transcript.jsonl"), [
      { step_index: 0, source: "USER_EXPLICIT", type: "USER_INPUT", created_at: new Date(now - 20_000).toISOString(), content: "SECRET_CLI_ONLY" },
    ], now - 20_000);

    const r = antigravityRoots(home);
    const observations = scanSessions({ identity, roots: r, now });
    const byNative = Object.fromEntries(observations.map((item) => [item.native_id, item]));
    expect(observations.every((item) => item.source_id === "antigravity")).toBe(true);
    expect(byNative["ag-parent"]).toMatchObject({ title: "接入 Antigravity 能力 · Octoooo", status: "running" });
    expect(byNative["ag-subagent"]).toMatchObject({ title: "协议调研 · Octoooo", parent_native_id: "ag-parent", status: "idle" });
    expect(byNative["ag-killed"]).toMatchObject({ status: "completed", parent_native_id: "ag-parent" });
    expect(byNative["ag-waiting"]).toMatchObject({ title: "等待用户回答 · OctoDesk", status: "needs_attention" });
    expect(byNative["ag-answered"]).toMatchObject({ status: "idle" });
    expect(byNative["ag-cli-only"]).toMatchObject({ title: "Antigravity", status: "running" });
    expect(JSON.stringify(observations)).not.toContain("SECRET_");
    expect([...knownClaudeLikeKeys(r)]).toEqual(expect.arrayContaining([
      "antigravity:ag-parent", "antigravity:ag-subagent", "antigravity:ag-cli-only",
    ]));
    expect(resolveSessionTitle({ source_id: "antigravity", native_id: "ag-parent" }, r)).toBe("接入 Antigravity 能力 · Octoooo");
  });
});

