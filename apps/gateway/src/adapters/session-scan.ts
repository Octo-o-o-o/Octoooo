import { windowsProcessList } from "./windows-process-list.js";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, openSync, readSync, closeSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { observationInput, type ObservationInput, type SourceIdentity, type SourceStatus } from "../source-observations.js";
import type { UsageFact } from "../usage-facts.js";
import { scanSessionTokens, SessionTokenCache } from "./session-tokens.js";
import {
  asRec,
  fieldTime,
  fileMtime,
  listDshSessionFiles,
  listKimiCodeSessions,
  listProjectJsonl,
  openReadonlySqlite,
  opencodeDatabasePath,
  parseJsonl,
  readTextFile,
  sessionDirName,
  walkFiles,
  zcodeDatabasePath,
} from "./session-local.js";

export const SESSION_HISTORY_MS = 3 * 24 * 60 * 60_000;
export const SESSION_ACTIVE_MS = 2 * 60_000;
export const SESSION_IDLE_MS = 10 * 60_000;
export const SESSION_WAIT_MS = 60 * 60_000;
const TITLE_MAX = 256;
const TAIL_BYTES = 65_536;
const HEAD_BYTES = 16_384;
const MAX_SESSIONS = 500;

export interface SessionScanRoots {
  claudeProjects: string[];
  codexHomes: string[];
  cursorHome: string;
  cursorAppSupport?: string[];
  grokSessions: string[];
  kimiProjects: string[];
  glmProjects: string[];
  kimiCodeHomes?: string[];
  zcodeHomes?: string[];
  dshHomes?: string[];
  codebuddyProjects?: string[];
  workbuddyDbs?: string[];
  opencodeHomes?: string[];
  qwenProjects?: string[];
  qoderProjects?: string[];
  devinHomes?: string[];
  antigravityHomes?: string[];
}

export interface SessionScanConfig {
  enabled: boolean;
  intervalMs: number;
  historyMs: number;
  home: string;
  hostId: string;
  instanceId: string;
}

export interface ScanSessionsInput {
  identity: Pick<SourceIdentity, "instance_id" | "host_id">;
  roots: SessionScanRoots;
  now?: number;
  historyMs?: number;
}

type WaitFlavor = "claude" | "codex";

export function parseSessionScanConfig(env: NodeJS.ProcessEnv, hostName: string): SessionScanConfig {
  const raw = env.OCTO_SESSION_SCAN?.trim().toLowerCase();
  const enabled = raw === undefined || raw === "" ? true : !["0", "false", "off", "no"].includes(raw);
  const hostId = (env.OCTO_OBSERVE_HOST ?? hostName).replace(/[^A-Za-z0-9_.:-]/gu, "-").slice(0, 64) || "host";
  const instanceId = (env.OCTO_OBSERVE_INSTANCE ?? "default").replace(/[^A-Za-z0-9_.:-]/gu, "-").slice(0, 64) || "default";
  const home = env.OCTO_SESSION_HOME?.trim() || homedir();
  const intervalMs = Math.max(30_000, parsePositiveMs(env.OCTO_SESSION_SCAN_INTERVAL_MS, 60_000));
  const historyMs = Math.max(60_000, parsePositiveMs(env.OCTO_SESSION_HISTORY_MS, SESSION_HISTORY_MS));
  return { enabled, intervalMs, historyMs, home, hostId, instanceId };
}

export function defaultSessionRoots(home: string): SessionScanRoots {
  return {
    claudeProjects: [join(home, ".claude", "projects")],
    codexHomes: [join(home, ".codex")],
    cursorHome: join(home, ".cursor"),
    cursorAppSupport: [
      join(home, "Library/Application Support/Cursor"),
      join(process.env.APPDATA?.trim() || join(home, "AppData", "Roaming"), "Cursor"),
      join(home, ".config/Cursor"),
    ],
    grokSessions: [join(home, ".grok", "sessions")],
    kimiProjects: [join(home, ".claude-kimi", "projects")],
    glmProjects: [join(home, ".claude-glm", "projects")],
    kimiCodeHomes: [join(home, ".kimi-code")],
    zcodeHomes: [join(home, ".zcode")],
    dshHomes: [join(home, ".dsh")],
    codebuddyProjects: [join(home, ".codebuddy", "projects")],
    workbuddyDbs: [join(home, ".workbuddy", "workbuddy.db")],
    opencodeHomes: [join(home, ".local", "share", "opencode")],
    qwenProjects: [join(home, ".qwen", "projects")],
    qoderProjects: [join(home, ".qoder", "projects")],
    devinHomes: devinDataHomes(home),
    antigravityHomes: [
      join(home, ".gemini", "antigravity"),
      join(home, ".gemini", "antigravity-cli"),
      join(home, ".gemini", "antigravity-ide"),
    ],
  };
}

function devinDataHomes(home: string): string[] {
  const fallback = join(home, ".local", "share");
  const xdg = process.env.XDG_DATA_HOME?.trim();
  return [...new Set([join(xdg || fallback, "devin", "cli"), join(fallback, "devin", "cli")])];
}

export function scanSessions(input: ScanSessionsInput): ObservationInput[] {
  const now = input.now ?? Date.now();
  const historyMs = input.historyMs ?? SESSION_HISTORY_MS;
  const found: ObservationInput[] = [];
  found.push(...scanClaudeLike(input.roots.claudeProjects, "claude-code", "Claude Code", "claude", input.identity, now, historyMs));
  found.push(...scanKimiCode(input.roots.kimiCodeHomes ?? [], input.identity, now, historyMs));
  found.push(...scanClaudeLike(input.roots.kimiProjects, "kimi", "Kimi", "claude", input.identity, now, historyMs));
  found.push(...scanZcode(input.roots.zcodeHomes ?? [], input.identity, now, historyMs));
  found.push(...scanClaudeLike(input.roots.glmProjects, "glm", "GLM", "claude", input.identity, now, historyMs));
  for (const home of input.roots.codexHomes) found.push(...scanCodex(home, input.identity, now, historyMs));
  found.push(...scanCursor(input.roots.cursorHome, input.identity, now, historyMs, input.roots.cursorAppSupport ?? []));
  for (const dir of input.roots.grokSessions) found.push(...scanGrok(dir, input.identity, now, historyMs));
  for (const home of input.roots.dshHomes ?? []) found.push(...scanDsh(home, input.identity, now, historyMs));
  found.push(...scanCodebuddy(input.roots.codebuddyProjects ?? [], input.identity, now, historyMs));
  found.push(...scanWorkbuddy(input.roots.workbuddyDbs ?? [], input.identity, now, historyMs));
  for (const home of input.roots.opencodeHomes ?? []) found.push(...scanOpencode(home, input.identity, now, historyMs));
  found.push(...scanQwen(input.roots.qwenProjects ?? [], input.identity, now, historyMs));
  found.push(...scanQoder(input.roots.qoderProjects ?? [], input.identity, now, historyMs));
  for (const home of input.roots.devinHomes ?? []) found.push(...scanDevin(home, input.identity, now, historyMs));
  found.push(...scanAntigravity(input.roots.antigravityHomes ?? [], input.identity, now, historyMs));
  return found
    .sort((a, b) => b.source_observed_at.localeCompare(a.source_observed_at))
    .slice(0, MAX_SESSIONS);
}

function parsePositiveMs(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === "" || !/^[0-9]+$/.test(raw.trim())) return fallback;
  return Number.parseInt(raw.trim(), 10);
}

function who(sourceId: string, identity: Pick<SourceIdentity, "instance_id" | "host_id">): SourceIdentity {
  return { source_id: sourceId, instance_id: identity.instance_id, host_id: identity.host_id };
}

function nativeId(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9_.:-]/gu, "-").replace(/-+/gu, "-").replace(/^-|-$/gu, "").slice(0, 256);
  return cleaned || "session";
}

function clipTitle(raw: string): string {
  const text = raw.replace(/\s+/gu, " ").replace(/^#+\s*/u, "").trim();
  if (!text) return "";
  return text.length > TITLE_MAX ? `${[...text].slice(0, TITLE_MAX - 1).join("")}…` : text;
}

function projectLeaf(name: string): string {
  let value = name.trim().replace(/\\/gu, "/").replace(/\/+$/u, "");
  try { value = decodeURIComponent(value); } catch { /* keep */ }
  const leaf = value.split("/").filter(Boolean).pop() ?? value;
  if (leaf.includes("-") && /Users|home|WorkSpace|workspace/iu.test(leaf) && !leaf.includes("/")) {
    const parts = leaf.replace(/^-+/u, "").split("-").filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1]!;
  }
  return leaf || "project";
}

function fallbackTitle(tool: string, project?: string): string {
  const leaf = project ? projectLeaf(project) : "";
  return leaf ? `${tool} · ${leaf}` : tool;
}

function namedTitle(task: string, session: string | undefined, tool: string): string {
  const title = clipTitle(task);
  const leaf = session ? projectLeaf(session) : "";
  if (title && leaf && !title.includes(leaf)) return clipTitle(`${title} · ${leaf}`);
  if (title) return title;
  return fallbackTitle(tool, session);
}

function stateFromAge(ageMs: number, waiting: boolean): SourceStatus {
  if (waiting) return "needs_attention";
  if (ageMs <= SESSION_ACTIVE_MS) return "running";
  if (ageMs <= SESSION_IDLE_MS) return "idle";
  return "completed";
}

/** 扫描观测对应的会话最后活动时间（transcript/库记录时间，毫秒），供入库方判断是否晚于 hook 上报。 */
const activityAt = new WeakMap<ObservationInput, number>();
export function sessionActivityAt(value: ObservationInput): number | undefined {
  return activityAt.get(value);
}

function observation(
  identity: SourceIdentity,
  native: string,
  at: number,
  status: SourceStatus,
  title: string,
  seenAt = at,
  parentNative?: string,
): ObservationInput {
  const live = status === "running" || status === "idle";
  const source_observed_at = new Date(live || !at ? seenAt : at).toISOString();
  const safeTitle = clipTitle(title).slice(0, TITLE_MAX) || fallbackTitle(identity.source_id);
  const native_id = nativeId(native);
  const parent = parentNative && nativeId(parentNative) !== native_id ? nativeId(parentNative) : undefined;
  const value = observationInput({
    schema_version: "1.2.0",
    ...identity,
    native_id,
    ...(parent ? { parent_native_id: parent } : {}),
    observation_id: createHash("sha256").update(JSON.stringify([identity, native_id, parent ?? "", status, safeTitle, source_observed_at])).digest("hex"),
    source_observed_at,
    status,
    capability: "observe",
    title: safeTitle,
    availability: "healthy",
    reason: status === "failed" ? "source_failure" : null,
  });
  if (at > 0) activityAt.set(value, at);
  return value;
}

function fileTimes(file: string): { mtime: number } | null {
  try {
    return { mtime: statSync(file).mtimeMs };
  } catch {
    return null;
  }
}

function readSlice(file: string, start: number, length: number): string {
  try {
    const st = statSync(file);
    const fd = openSync(file, "r");
    try {
      const size = Math.max(0, Math.min(length, st.size - start));
      if (size <= 0) return "";
      const buf = Buffer.alloc(size);
      readSync(fd, buf, 0, size, start);
      return buf.toString("utf8");
    } finally {
      closeSync(fd);
    }
  } catch {
    return "";
  }
}

function readHeadTail(file: string): string {
  try {
    const size = statSync(file).size;
    if (size <= HEAD_BYTES + TAIL_BYTES) return readSlice(file, 0, size);
    return `${readSlice(file, 0, HEAD_BYTES)}\n${readSlice(file, size - TAIL_BYTES, TAIL_BYTES)}`;
  } catch {
    return "";
  }
}

function parseLines(text: string): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const rec = asRec(JSON.parse(line));
      if (rec) rows.push(rec);
    } catch { /* torn or non-json */ }
  }
  return rows;
}

function fieldTs(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    if (raw > 1e12) return raw;
    if (raw > 1e9) return raw * 1000;
    return 0;
  }
  if (typeof raw !== "string" || !raw.trim()) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function transcriptActivity(records: Record<string, unknown>[], flavor: WaitFlavor): number {
  let latest = 0;
  for (const rec of records) {
    const payload = asRec(rec.payload);
    const message = asRec(rec.message);
    const active = flavor === "claude"
      ? ["user", "assistant", "tool_use", "tool_result"].includes(String(rec.type))
      : rec.type === "response_item" || (rec.type === "event_msg" &&
        ["user_message", "agent_message", "agent_reasoning", "token_count", "task_started", "task_complete", "turn_aborted"].includes(String(payload?.type)));
    if (active) latest = Math.max(latest, fieldTs(rec.timestamp) || fieldTs(message?.timestamp) || fieldTs(payload?.timestamp));
  }
  return latest;
}

function claudeTitle(file: string, project: string, tool = "Claude Code"): string {
  const link = claudeLink(file);
  const label = link.child ? "子会话" : tool;
  const named = clipTitle(link.title);
  return named ? namedTitle(named, project, label) : fallbackTitle(label, project);
}

function claudeLink(file: string, records = parseLines(readHeadTail(file))): { title: string; parent?: string; child: boolean } {
  const stem = basename(file, ".jsonl");
  let title = "";
  let sessionId = "";
  let sidechain = stem.startsWith("agent-");
  for (const rec of records) {
    if (rec.type === "custom-title" && typeof rec.customTitle === "string") {
      const named = clipTitle(rec.customTitle);
      if (named) title = named;
    }
    if (rec.type === "agent-name" && typeof rec.agentName === "string") {
      const named = clipTitle(rec.agentName);
      if (named && !title) title = named;
    }
    if (rec.isSidechain === true) sidechain = true;
    if (typeof rec.sessionId === "string" && rec.sessionId.trim() && !sessionId) sessionId = rec.sessionId.trim();
  }
  const parent = (sidechain || stem.startsWith("agent-")) && sessionId && nativeId(sessionId) !== nativeId(stem)
    ? sessionId
    : undefined;
  return { title, ...(parent ? { parent } : {}), child: stem.startsWith("agent-") || Boolean(parent) };
}

function sessionWaiting(file: string, flavor: WaitFlavor, now: number): boolean {
  const pending = new Set<string>();
  const size = statSize(file);
  for (const rec of parseLines(readSlice(file, Math.max(0, size - TAIL_BYTES), TAIL_BYTES))) {
    for (const event of flavor === "claude" ? claudeWaitEvents(rec) : codexWaitEvents(rec)) {
      if (!event.ts || now - event.ts > SESSION_WAIT_MS) continue;
      if (event.kind === "ask" && event.id) pending.add(event.id);
      if (event.kind === "result" && event.id) pending.delete(event.id);
      if (event.kind === "human") pending.clear();
    }
  }
  return pending.size > 0;
}

function statSize(file: string): number {
  try { return statSync(file).size; } catch { return 0; }
}

function claudeWaitEvents(rec: Record<string, unknown>): Array<{ ts: number; kind: "ask" | "result" | "human"; id?: string }> {
  const message = asRec(rec.message);
  const ts = fieldTs(rec.timestamp) || fieldTs(message?.timestamp);
  const type = typeof rec.type === "string" ? rec.type : "";
  const events: Array<{ ts: number; kind: "ask" | "result" | "human"; id?: string }> = [];
  const considerAsk = (name?: string, id?: string) => {
    if (name === "AskUserQuestion" && id) events.push({ ts, kind: "ask", id });
  };
  const considerResult = (id?: string) => {
    if (id) events.push({ ts, kind: "result", id });
  };
  if (type === "tool_use") considerAsk(typeof rec.name === "string" ? rec.name : undefined, typeof rec.id === "string" ? rec.id : undefined);
  if (type === "tool_result") considerResult(typeof rec.tool_use_id === "string" ? rec.tool_use_id : undefined);
  const content = message?.content ?? rec.content;
  if (Array.isArray(content)) {
    for (const part of content) {
      const block = asRec(part);
      if (!block) continue;
      if (block.type === "tool_use") considerAsk(typeof block.name === "string" ? block.name : undefined, typeof block.id === "string" ? block.id : undefined);
      if (block.type === "tool_result") considerResult(typeof block.tool_use_id === "string" ? block.tool_use_id : undefined);
    }
  }
  return events;
}

function codexWaitEvents(rec: Record<string, unknown>): Array<{ ts: number; kind: "ask" | "result" | "human"; id?: string }> {
  const payload = asRec(rec.payload) ?? rec;
  const ts = fieldTs(rec.timestamp) || fieldTs(payload.timestamp);
  const ptype = typeof payload.type === "string" ? payload.type : "";
  const events: Array<{ ts: number; kind: "ask" | "result" | "human"; id?: string }> = [];
  if (ptype === "function_call" && payload.name === "request_user_input" && typeof payload.call_id === "string") {
    events.push({ ts, kind: "ask", id: payload.call_id });
  }
  if (ptype === "function_call_output" && typeof payload.call_id === "string") {
    events.push({ ts, kind: "result", id: payload.call_id });
  }
  return events;
}

function scanClaudeLike(
  roots: string[],
  sourceId: string,
  tool: string,
  wait: WaitFlavor | null,
  identity: Pick<SourceIdentity, "instance_id" | "host_id">,
  now: number,
  historyMs: number,
): ObservationInput[] {
  const out: ObservationInput[] = [];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    let projects;
    try { projects = readdirSync(root, { withFileTypes: true }); } catch { continue; }
    for (const project of projects) {
      if (!project.isDirectory()) continue;
      for (const file of walkFiles(join(root, project.name), (name) => name.endsWith(".jsonl"))) {
        const times = fileTimes(file);
        if (!times || now - times.mtime > historyMs) continue;
        const waiting = wait !== null && now - times.mtime <= SESSION_WAIT_MS && sessionWaiting(file, wait, now);
        const records = parseLines(readHeadTail(file));
        const at = transcriptActivity(records, "claude");
        const status = waiting ? "needs_attention" : at ? stateFromAge(now - at, false) : "unknown";
        const link = claudeLink(file, records);
        const label = link.child ? "子会话" : tool;
        const titled = link.title ? namedTitle(link.title, project.name, label) : fallbackTitle(label, project.name);
        out.push(observation(who(sourceId, identity), basename(file, ".jsonl"), at, status, titled, at ? now : times.mtime, link.parent));
      }
    }
  }
  return out;
}

function scanCodex(
  home: string,
  identity: Pick<SourceIdentity, "instance_id" | "host_id">,
  now: number,
  historyMs: number,
): ObservationInput[] {
  const names = loadCodexNames(home);
  const out: ObservationInput[] = [];
  for (const file of [
    ...walkFiles(join(home, "sessions"), (name) => name.endsWith(".jsonl")),
    ...walkFiles(join(home, "archived_sessions"), (name) => name.endsWith(".jsonl")),
  ]) {
    const times = fileTimes(file);
    if (!times || now - times.mtime > historyMs) continue;
    const meta = readCodexMeta(file);
    const threadId = basename(file).match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)?.[1]
      ?? meta.id ?? basename(file, ".jsonl");
    const waiting = now - times.mtime <= SESSION_WAIT_MS && sessionWaiting(file, "codex", now);
    const title = namedTitle(names.get(threadId) || "", meta.cwd, meta.parentThreadId ? "子会话" : "Codex");
    const at = transcriptActivity(parseLines(readHeadTail(file)), "codex");
    out.push(observation(
      who("codex", identity),
      threadId,
      at,
      waiting ? "needs_attention" : at ? stateFromAge(now - at, false) : "unknown",
      title,
      at ? now : times.mtime,
      meta.parentThreadId,
    ));
  }
  return out;
}

function loadCodexNames(home: string): Map<string, string> {
  const map = new Map<string, string>();
  const index = join(home, "session_index.jsonl");
  if (!existsSync(index)) return map;
  try {
    for (const rec of parseLines(readFileSync(index, "utf8"))) {
      if (typeof rec.id === "string" && typeof rec.thread_name === "string" && rec.thread_name.trim()) {
        map.set(rec.id, clipTitle(rec.thread_name));
      }
    }
  } catch { /* ignore broken index */ }
  return map;
}

function readCodexMeta(file: string): { id?: string; cwd?: string; parentThreadId?: string } {
  const head = readSlice(file, 0, 65_536);
  const first = head.split("\n")[0] ?? "";
  try {
    const payload = asRec(JSON.parse(first))?.payload;
    const rec = asRec(payload) ?? asRec(JSON.parse(first));
    if (rec) {
      return {
        ...(typeof rec.id === "string" ? { id: rec.id } : typeof rec.session_id === "string" ? { id: rec.session_id } : {}),
        ...(typeof rec.cwd === "string" ? { cwd: rec.cwd } : {}),
        ...(typeof rec.parent_thread_id === "string" ? { parentThreadId: rec.parent_thread_id } : {}),
      };
    }
  } catch { /* header larger than one JSON line or torn */ }
  const parent = head.match(/"parent_thread_id"\s*:\s*"([0-9a-f-]{36})"/iu)?.[1];
  const id = head.match(/"id"\s*:\s*"([0-9a-f-]{36})"/iu)?.[1];
  const cwd = head.match(/"cwd"\s*:\s*"([^"]+)"/u)?.[1];
  return {
    ...(id ? { id } : {}),
    ...(cwd ? { cwd } : {}),
    ...(parent ? { parentThreadId: parent } : {}),
  };
}

function scanCursor(
  home: string,
  identity: Pick<SourceIdentity, "instance_id" | "host_id">,
  now: number,
  historyMs: number,
  appSupport: string[] = [],
): ObservationInput[] {
  const out: ObservationInput[] = [];
  const seen = new Set<string>();
  const names = loadCursorNames(appSupport);
  const transcripts = listCursorTranscripts(join(home, "projects"));
  const parents = new Map<string, string>();
  for (const sess of transcripts) {
    if (sess.parent) parents.set(sess.id, sess.parent);
  }
  for (const dir of listCursorSessionDirs(join(home, "chats"))) {
    const hot = latestIn(dir, (name) => name === "meta.json" || name === "store.db" || name.endsWith(".jsonl"));
    const times = hot ? fileTimes(hot) : null;
    if (!times || now - times.mtime > historyMs) continue;
    const meta = readCursorMeta(dir);
    const id = basename(dir);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(observation(
      who("cursor", identity),
      id,
      times.mtime,
      stateFromAge(now - times.mtime, false),
      namedTitle(names.get(id) || meta.title || "", meta.project || id, "Cursor"),
      now,
      parents.get(id),
    ));
  }
  for (const sess of transcripts) {
    const times = fileTimes(sess.file);
    if (!times || now - times.mtime > historyMs || seen.has(sess.id)) continue;
    seen.add(sess.id);
    out.push(observation(
      who("cursor", identity),
      sess.id,
      times.mtime,
      stateFromAge(now - times.mtime, false),
      namedTitle(names.get(sess.id) || "", sess.project, sess.parent ? "子会话" : "Cursor"),
      now,
      sess.parent,
    ));
  }
  return out;
}

function loadCursorNames(supports: string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const support of supports) {
    const db = openReadonlySqlite(join(support, "User/globalStorage/conversation-search.db"));
    if (!db) continue;
    try {
      const rows = db.prepare("SELECT id, title FROM conversations WHERE title IS NOT NULL AND title != ''").all() as Array<{
        id: string; title: string;
      }>;
      for (const row of rows) {
        const title = clipTitle(row.title);
        if (!title || promptLikeTitle(title) || map.has(row.id)) continue;
        map.set(row.id, title);
      }
    } catch { /* missing table */ }
    db.close();
  }
  return map;
}

function listCursorSessionDirs(root: string): string[] {
  const out: string[] = [];
  const visit = (dir: string) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    const files = new Set(entries.filter((entry) => entry.isFile()).map((entry) => entry.name));
    if (files.has("meta.json") || files.has("store.db")) {
      out.push(dir);
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) visit(join(dir, entry.name));
    }
  };
  if (existsSync(root)) visit(root);
  return out;
}

function listCursorTranscripts(root: string): Array<{ file: string; project: string; id: string; parent?: string }> {
  const out: Array<{ file: string; project: string; id: string; parent?: string }> = [];
  let projects;
  try { projects = readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const project of projects) {
    if (!project.isDirectory()) continue;
    const transcripts = join(root, project.name, "agent-transcripts");
    if (!existsSync(transcripts)) continue;
    let sessions;
    try { sessions = readdirSync(transcripts, { withFileTypes: true }); } catch { continue; }
    for (const sess of sessions) {
      if (!sess.isDirectory()) continue;
      const main = join(transcripts, sess.name, `${sess.name}.jsonl`);
      if (existsSync(main)) out.push({ file: main, project: project.name, id: sess.name });
      const nested = join(transcripts, sess.name, "subagents");
      let kids;
      try { kids = readdirSync(nested, { withFileTypes: true }); } catch { continue; }
      for (const kid of kids) {
        if (!kid.isFile() || !kid.name.endsWith(".jsonl")) continue;
        out.push({
          file: join(nested, kid.name),
          project: project.name,
          id: basename(kid.name, ".jsonl"),
          parent: sess.name,
        });
      }
    }
  }
  return out;
}

function readCursorMeta(dir: string): { title?: string; project?: string } {
  const file = join(dir, "meta.json");
  if (!existsSync(file)) return {};
  try {
    const rec = JSON.parse(readFileSync(file, "utf8")) as { title?: unknown; cwd?: unknown };
    const title = typeof rec.title === "string" ? clipTitle(rec.title) : "";
    return {
      ...(title ? { title } : {}),
      ...(typeof rec.cwd === "string" ? { project: projectLeaf(rec.cwd) } : {}),
    };
  } catch {
    return {};
  }
}

function latestIn(dir: string, test: (name: string) => boolean): string | undefined {
  let best: { file: string; mtime: number } | undefined;
  for (const file of walkFiles(dir, test)) {
    const times = fileTimes(file);
    if (!times) continue;
    if (!best || times.mtime > best.mtime) best = { file, mtime: times.mtime };
  }
  return best?.file;
}

function scanGrok(
  root: string,
  identity: Pick<SourceIdentity, "instance_id" | "host_id">,
  now: number,
  historyMs: number,
): ObservationInput[] {
  if (!existsSync(root)) return [];
  const out: ObservationInput[] = [];
  for (const dir of listGrokSessionDirs(root)) {
    const hot = latestIn(dir, (name) => /\.(jsonl|json)$/iu.test(name));
    const times = hot ? fileTimes(hot) : null;
    if (!times || now - times.mtime > historyMs) continue;
    const summary = readGrokSummary(dir);
    out.push(observation(who("grok", identity), `${basename(dirname(dir))}-${basename(dir)}`, times.mtime,
      stateFromAge(now - times.mtime, false), namedTitle(summary, basename(dirname(dir)), "Grok"), now));
  }
  return out;
}

function listGrokSessionDirs(root: string): string[] {
  const out: string[] = [];
  let projects;
  try { projects = readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const project of projects) {
    if (!project.isDirectory()) continue;
    const proj = join(root, project.name);
    if (existsSync(join(proj, "summary.json")) || existsSync(join(proj, "updates.jsonl"))) {
      out.push(proj);
      continue;
    }
    let children;
    try { children = readdirSync(proj, { withFileTypes: true }); } catch { continue; }
    for (const child of children) {
      if (!child.isDirectory()) continue;
      const sess = join(proj, child.name);
      if (existsSync(join(sess, "summary.json")) || existsSync(join(sess, "updates.jsonl"))) out.push(sess);
    }
  }
  return out;
}

function readGrokSummary(dir: string): string {
  const file = join(dir, "summary.json");
  if (!existsSync(file)) return "";
  try {
    const rec = JSON.parse(readFileSync(file, "utf8")) as { generated_title?: unknown };
    return typeof rec.generated_title === "string" ? clipTitle(rec.generated_title) : "";
  } catch {
    return "";
  }
}

function promptLikeTitle(title: string, lastPrompt?: string): boolean {
  if (!title) return true;
  const text = title.trim();
  if (lastPrompt && text === lastPrompt.trim()) return true;
  if ([...text].length > 80) return true;
  return /^(请你|请帮|请完整|帮我|implement\b|please\b|fix this|write a|read the)/iu.test(text);
}

function readJsonFile(file: string): Record<string, unknown> | null {
  try { return asRec(JSON.parse(readFileSync(file, "utf8"))); } catch { return null; }
}

function maybeObserve(
  sourceId: string,
  identity: Pick<SourceIdentity, "instance_id" | "host_id">,
  native: string,
  at: number,
  now: number,
  historyMs: number,
  title: string,
): ObservationInput | null {
  if (!at || now - at > historyMs) return null;
  return observation(who(sourceId, identity), native, at, stateFromAge(now - at, false), title, now);
}

function scanKimiCode(
  homes: string[],
  identity: Pick<SourceIdentity, "instance_id" | "host_id">,
  now: number,
  historyMs: number,
): ObservationInput[] {
  const out: ObservationInput[] = [];
  const seen = new Set<string>();
  for (const home of homes) {
    for (const dir of listKimiCodeSessions(home)) {
      const rec = readJsonFile(join(dir, "state.json"));
      if (!rec) continue;
      const native = typeof rec.id === "string" ? rec.id : basename(dir);
      if (seen.has(native)) continue;
      const lastPrompt = typeof rec.lastPrompt === "string" ? rec.lastPrompt : "";
      const raw = typeof rec.title === "string" ? clipTitle(rec.title) : "";
      const cwd = typeof rec.cwd === "string" ? rec.cwd : "";
      const custom = rec.isCustomTitle === true && raw && !promptLikeTitle(raw, lastPrompt);
      const title = custom ? namedTitle(raw, cwd, "Kimi") : fallbackTitle("Kimi", cwd);
      const at = fieldTime(rec.updatedAt) || fileMtime(join(dir, "state.json"));
      const item = maybeObserve("kimi", identity, native, at, now, historyMs, title);
      if (item) { seen.add(native); out.push(item); }
    }
  }
  return out;
}

function scanSqliteAgent(
  path: string,
  sourceId: string,
  tool: string,
  identity: Pick<SourceIdentity, "instance_id" | "host_id">,
  now: number,
  historyMs: number,
): ObservationInput[] {
  const db = openReadonlySqlite(path);
  if (!db) return [];
  const out: ObservationInput[] = [];
  try {
    const rows = db.prepare(`SELECT id, title, directory, time_updated FROM session WHERE time_archived IS NULL`).all() as Array<{
      id: string; title: string | null; directory: string | null; time_updated: number | null;
    }>;
    for (const row of rows) {
      const raw = clipTitle(row.title ?? "");
      const title = promptLikeTitle(raw) ? fallbackTitle(tool, row.directory ?? "") : namedTitle(raw, row.directory ?? "", tool);
      const item = maybeObserve(sourceId, identity, row.id, fieldTime(row.time_updated), now, historyMs, title);
      if (item) out.push(item);
    }
  } catch { /* missing table */ }
  db.close();
  return out;
}

function scanZcode(
  homes: string[],
  identity: Pick<SourceIdentity, "instance_id" | "host_id">,
  now: number,
  historyMs: number,
): ObservationInput[] {
  return homes.flatMap((home) => scanSqliteAgent(zcodeDatabasePath(home) ?? "", "glm", "GLM", identity, now, historyMs));
}

function scanOpencode(
  home: string,
  identity: Pick<SourceIdentity, "instance_id" | "host_id">,
  now: number,
  historyMs: number,
): ObservationInput[] {
  return scanSqliteAgent(opencodeDatabasePath(home) ?? "", "opencode", "OpenCode", identity, now, historyMs);
}

function scanDsh(
  home: string,
  identity: Pick<SourceIdentity, "instance_id" | "host_id">,
  now: number,
  historyMs: number,
): ObservationInput[] {
  const out: ObservationInput[] = [];
  for (const file of listDshSessionFiles(home)) {
    const at = fileMtime(file);
    if (!at || now - at > historyMs) continue;
    const project = basename(dirname(dirname(file)));
    const title = dshTitle(file, project);
    const item = maybeObserve("dsh", identity, sessionDirName(file), at, now, historyMs, title);
    if (item) out.push(item);
  }
  return out;
}

function dshTitle(file: string, project: string): string {
  let title = "";
  for (const rec of parseJsonl(readTextFile(file))) {
    if (rec.type !== "session/title") continue;
    const data = asRec(rec.data);
    // v4 先写一条 fallback，内容就是用户原话；等模型标题到达后再采用。
    if (asRec(data?.source)?.kind === "fallback") continue;
    const named = typeof data?.title === "string" ? clipTitle(data.title) : "";
    if (named && !promptLikeTitle(named)) title = namedTitle(named, project, "DeepSeek Harness");
  }
  return title || fallbackTitle("DeepSeek Harness", project);
}

function scanCodebuddy(
  roots: string[],
  identity: Pick<SourceIdentity, "instance_id" | "host_id">,
  now: number,
  historyMs: number,
): ObservationInput[] {
  const out: ObservationInput[] = [];
  for (const root of roots) {
    for (const file of listProjectJsonl(root)) {
      const at = fileMtime(file);
      if (!at || now - at > historyMs) continue;
      const native = basename(file, ".jsonl");
      const project = basename(dirname(file));
      const item = maybeObserve("codebuddy", identity, native, at, now, historyMs, jsonlMetaTitle(file, project, "CodeBuddy"));
      if (item) out.push(item);
    }
  }
  return out;
}

function scanQwen(
  roots: string[],
  identity: Pick<SourceIdentity, "instance_id" | "host_id">,
  now: number,
  historyMs: number,
): ObservationInput[] {
  const out: ObservationInput[] = [];
  for (const root of roots) {
    for (const file of listProjectJsonl(root, "chats")) {
      const at = fileMtime(file);
      if (!at || now - at > historyMs) continue;
      const native = basename(file, ".jsonl");
      const project = basename(dirname(dirname(file)));
      const item = maybeObserve("qwen", identity, native, at, now, historyMs, jsonlMetaTitle(file, project, "Qwen"));
      if (item) out.push(item);
    }
  }
  return out;
}

function scanQoder(
  roots: string[],
  identity: Pick<SourceIdentity, "instance_id" | "host_id">,
  now: number,
  historyMs: number,
): ObservationInput[] {
  const out: ObservationInput[] = [];
  for (const root of roots) {
    for (const file of listProjectJsonl(root)) {
      const at = fileMtime(file);
      if (!at || now - at > historyMs) continue;
      const native = basename(file, ".jsonl");
      const project = basename(dirname(file));
      const item = maybeObserve("qoder", identity, native, at, now, historyMs, jsonlMetaTitle(file, project, "Qoder"));
      if (item) out.push(item);
    }
  }
  return out;
}

function jsonlMetaTitle(file: string, project: string, tool: string): string {
  for (const rec of parseLines(readHeadTail(file))) {
    if (rec.type === "last-prompt" || rec.type === "user") continue;
    const cwd = typeof rec.cwd === "string" ? rec.cwd : project;
    const custom = typeof rec.customTitle === "string" ? clipTitle(rec.customTitle) : "";
    if (custom && !promptLikeTitle(custom)) return namedTitle(custom, cwd, tool);
  }
  return fallbackTitle(tool, project);
}

function scanWorkbuddy(
  dbs: string[],
  identity: Pick<SourceIdentity, "instance_id" | "host_id">,
  now: number,
  historyMs: number,
): ObservationInput[] {
  const out: ObservationInput[] = [];
  for (const path of dbs) {
    const db = openReadonlySqlite(path);
    if (!db) continue;
    try {
      const rows = db.prepare(`SELECT id, cwd, title, custom_title, status, updated_at, last_activity_at, deleted_at
        FROM sessions`).all() as Array<{
        id: string; cwd: string | null; title: string | null; custom_title: string | null;
        status: string | null; updated_at: number | null; last_activity_at: number | null; deleted_at: number | null;
      }>;
      for (const row of rows) {
        if (row.deleted_at) continue;
        const raw = clipTitle(row.custom_title || "") || clipTitle(row.title || "");
        const title = promptLikeTitle(raw) ? fallbackTitle("WorkBuddy", row.cwd ?? "") : namedTitle(raw, row.cwd ?? "", "WorkBuddy");
        const at = fieldTime(row.last_activity_at) || fieldTime(row.updated_at);
        const waiting = ["needs_attention", "awaiting_input", "awaiting_approval", "waiting_for_user", "waiting_for_approval"].includes((row.status ?? "").toLowerCase());
        if (!at || now - at > historyMs) continue;
        out.push(observation(who("workbuddy", identity), row.id, at, stateFromAge(now - at, waiting), title, now));
      }
    } catch { /* missing table */ }
    db.close();
  }
  return out;
}

interface DevinSessionRow {
  id: string;
  title: string | null;
  working_directory: string | null;
  created_at: number | null;
  last_activity_at: number | null;
}

function devinSessionRows(path: string): DevinSessionRow[] {
  const db = openReadonlySqlite(path);
  if (!db) return [];
  try {
    try {
      return db.prepare(`SELECT id, title, working_directory, created_at, last_activity_at
        FROM sessions WHERE hidden = 0 ORDER BY last_activity_at DESC`).all() as DevinSessionRow[];
    } catch {
      return db.prepare(`SELECT id, title, working_directory, created_at, last_activity_at
        FROM sessions ORDER BY last_activity_at DESC`).all() as DevinSessionRow[];
    }
  } catch { /* missing table */ }
  finally { db.close(); }
  return [];
}

function devinTitle(raw: string | null, cwd: string | null): string {
  const title = clipTitle(raw ?? "");
  const directory = cwd ?? "";
  if (!title || promptLikeTitle(title) || /^[{`[]|^[A-Za-z_][\w.]*:\d*[({[]/u.test(title)) {
    return fallbackTitle("Devin", directory);
  }
  return namedTitle(title, directory, "Devin");
}

function devinLockPid(file: string): number | null {
  try {
    const pid = Number.parseInt(readFileSync(file, "utf8").trim(), 10);
    return Number.isFinite(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function devinLivePids(): Set<number> | null {
  try {
    if (process.platform === "win32") return new Set(windowsProcessList().filter(row => /(?:^|[\s/\\])devin(?:\.exe)?(?=[\s"']|$)/u.test(row.command)).map(row=>row.pid));
    const out = execFileSync("ps", ["-axo", "pid=,args="], { encoding: "utf8", timeout: 5000, maxBuffer: 8 * 1024 * 1024 });
    const pids = new Set<number>();
    for (const line of out.split("\n")) {
      const match = line.trim().match(/^(\d+)\s+(.*)$/u);
      if (match && /(?:^|[\s/\\])devin(?:\.exe)?(?=[\s"']|$)/u.test(match[2]!)) pids.add(Number(match[1]));
    }
    return pids;
  } catch {
    return null;
  }
}

function devinSessionLive(home: string, sessionId: string, livePids: Set<number> | null): boolean {
  const pid = devinLockPid(join(home, "session_locks", `${sessionId}.lock`));
  if (pid === null) return false;
  return livePids === null ? pidAlive(pid) : livePids.has(pid);
}

function scanDevin(
  home: string,
  identity: Pick<SourceIdentity, "instance_id" | "host_id">,
  now: number,
  historyMs: number,
): ObservationInput[] {
  const rows = devinSessionRows(join(home, "sessions.db")).filter(row => {
    const at = fieldTime(row.last_activity_at) || fieldTime(row.created_at);
    return at > 0 && now - at <= historyMs;
  });
  if (rows.length === 0) return [];
  const livePids = devinLivePids();
  const out: ObservationInput[] = [];
  for (const row of rows) {
    const at = fieldTime(row.last_activity_at) || fieldTime(row.created_at);
    if (!at || now - at > historyMs) continue;
    const live = devinSessionLive(home, row.id, livePids);
    const status: SourceStatus = !live ? "completed" : now - at <= SESSION_ACTIVE_MS ? "running" : "idle";
    out.push(observation(who("devin", identity), row.id, at, status, devinTitle(row.title, row.working_directory), now));
  }
  return out;
}

interface AntigravitySummaryRow {
  conversation_id: string;
  title: string | null;
  workspace_uris: string | null;
  status: string | null;
  parent_conversation_id: string | null;
  not_fully_idle: number | null;
  killed: number | null;
  last_modified_time: string | number | null;
  last_user_input_time: string | number | null;
}

function antigravitySummaryRows(path: string): AntigravitySummaryRow[] {
  const db = openReadonlySqlite(path);
  if (!db) return [];
  try {
    const info = db.prepare("PRAGMA table_info(conversation_summaries)").all() as Array<{ name?: string }>;
    const columns = new Set(info.map((item) => item.name ?? ""));
    if (!columns.has("conversation_id")) return [];
    const pick = (name: string) => (columns.has(name) ? name : `NULL AS ${name}`);
    const query = `SELECT conversation_id, ${pick("title")}, ${pick("workspace_uris")}, ${pick("status")},
      ${pick("parent_conversation_id")}, ${pick("not_fully_idle")}, ${pick("killed")},
      ${pick("last_modified_time")}, ${pick("last_user_input_time")}
      FROM conversation_summaries`;
    return db.prepare(query).all() as AntigravitySummaryRow[];
  } catch { /* missing table */ }
  finally { db.close(); }
  return [];
}

function antigravityTimestamp(raw: unknown): number {
  if (typeof raw === "number") return fieldTime(raw);
  if (typeof raw !== "string") return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const normalized = trimmed
    .replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})/u, "$1T$2")
    .replace(/\.(\d{3})\d+/u, ".$1");
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

function antigravityWorkspaceProject(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  let first = raw.trim();
  if (first.startsWith("[")) {
    try {
      const parsed = JSON.parse(first) as unknown;
      if (Array.isArray(parsed)) {
        const entry = parsed.find((item): item is string => typeof item === "string" && item.trim().length > 0);
        first = entry?.trim() ?? "";
      }
    } catch { /* fallback to plain split */ }
  } else {
    first = first.split(/[\r\n,]+/u)[0]?.trim() ?? "";
  }
  if (!first) return "";
  let cleaned = first.replace(/^file:\/\/\/?/iu, "");
  try { cleaned = decodeURIComponent(cleaned); } catch { /* keep raw */ }
  cleaned = cleaned.replace(/^\/([A-Za-z]:)/u, "$1");
  return cleaned;
}

function antigravityTitle(rawTitle: string | null | undefined, workspaceUris: string | null | undefined, parentId?: string | null): string {
  const project = antigravityWorkspaceProject(workspaceUris);
  const label = parentId ? "子会话" : "Antigravity";
  const cleaned = clipTitle(rawTitle ?? "");
  if (!cleaned || promptLikeTitle(cleaned)) return fallbackTitle(label, project);
  return namedTitle(cleaned, project, label);
}

function antigravityTranscriptFile(home: string, id: string): string {
  return join(home, "brain", id, ".system_generated", "logs", "transcript.jsonl");
}

function listAntigravityBrainIds(home: string): string[] {
  const root = join(home, "brain");
  if (!existsSync(root)) return [];
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(antigravityTranscriptFile(home, entry.name)))
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

function antigravityTranscriptState(file: string, now: number): { at: number; waiting: boolean; parentId?: string } {
  const size = statSize(file);
  if (size <= 0) return { at: 0, waiting: false };
  const mtime = fileMtime(file);
  let latest = 0;
  let parentId: string | undefined;
  const pending = new Set<string>();
  const tail = parseLines(readSlice(file, Math.max(0, size - TAIL_BYTES), TAIL_BYTES));
  for (const rec of tail) {
    const ts = antigravityTimestamp(rec.created_at ?? rec.timestamp);
    if (ts > latest) latest = ts;
    const effectiveTs = ts || latest || mtime;
    const type = typeof rec.type === "string" ? rec.type : "";
    const source = typeof rec.source === "string" ? rec.source : "";
    if (typeof rec.parent_conversation_id === "string" && rec.parent_conversation_id.trim() && !parentId) {
      parentId = rec.parent_conversation_id.trim();
    }
    if (type === "USER_INPUT" || source === "USER_EXPLICIT" || type === "TOOL_RESPONSE" || type === "TOOL_RESULT") {
      pending.clear();
      continue;
    }
    if (type === "PLANNER_RESPONSE") {
      pending.clear();
      if (rec.status === "ERROR") continue;
      const calls = Array.isArray(rec.tool_calls) ? rec.tool_calls : [];
      for (const item of calls) {
        const call = asRec(item);
        const fn = asRec(call?.function);
        const name = String(call?.name ?? call?.tool_name ?? call?.declaration_name ?? fn?.name ?? "");
        if (name === "ask_question" && effectiveTs > 0 && now - effectiveTs <= SESSION_WAIT_MS) {
          pending.add(String(call?.id ?? call?.tool_call_id ?? effectiveTs));
        }
      }
    }
  }
  return { at: Math.max(latest, mtime), waiting: pending.size > 0, ...(parentId ? { parentId } : {}) };
}

function scanAntigravity(
  homes: string[],
  identity: Pick<SourceIdentity, "instance_id" | "host_id">,
  now: number,
  historyMs: number,
): ObservationInput[] {
  const best = new Map<string, { at: number; item: ObservationInput }>();
  const put = (key: string, at: number, item: ObservationInput) => {
    const prev = best.get(key);
    if (!prev || at >= prev.at) best.set(key, { at, item });
  };
  for (const home of homes) {
    if (!home || !existsSync(home)) continue;
    const seenInHome = new Set<string>();
    for (const row of antigravitySummaryRows(join(home, "conversation_summaries.db"))) {
      const id = row.conversation_id?.trim();
      if (!id) continue;
      seenInHome.add(id);
      const dbAt = Math.max(antigravityTimestamp(row.last_modified_time), antigravityTimestamp(row.last_user_input_time));
      const transcript = antigravityTranscriptFile(home, id);
      const mtime = existsSync(transcript) ? fileMtime(transcript) : 0;
      const roughAt = Math.max(dbAt, mtime);
      if (!roughAt || now - roughAt > historyMs) continue;
      const state = mtime > 0 && now - roughAt <= SESSION_WAIT_MS
        ? antigravityTranscriptState(transcript, now)
        : { at: mtime, waiting: false };
      const at = Math.max(dbAt, state.at);
      if (!at || now - at > historyMs) continue;
      const rawStatus = (row.status ?? "").toUpperCase();
      const parent = row.parent_conversation_id?.trim() || state.parentId;
      let status: SourceStatus;
      if (row.killed) status = "completed";
      else if (state.waiting) status = "needs_attention";
      else if (rawStatus.includes("ERROR") || rawStatus.includes("FAILED")) status = "failed";
      else if ((rawStatus.includes("RUNNING") || Boolean(row.not_fully_idle)) && now - at <= SESSION_IDLE_MS) status = "running";
      else status = stateFromAge(now - at, false);
      const title = antigravityTitle(row.title, row.workspace_uris, parent);
      put(nativeId(id), at, observation(who("antigravity", identity), id, at, status, title, now, parent));
    }
    for (const id of listAntigravityBrainIds(home)) {
      if (seenInHome.has(id)) continue;
      const transcript = antigravityTranscriptFile(home, id);
      const mtime = fileMtime(transcript);
      if (!mtime || now - mtime > historyMs) continue;
      const state = now - mtime <= SESSION_WAIT_MS
        ? antigravityTranscriptState(transcript, now)
        : { at: mtime, waiting: false };
      const at = Math.max(mtime, state.at);
      if (!at || now - at > historyMs) continue;
      const title = fallbackTitle(state.parentId ? "子会话" : "Antigravity");
      put(nativeId(id), at, observation(who("antigravity", identity), id, at, stateFromAge(now - at, state.waiting), title, now, state.parentId));
    }
  }
  return [...best.values()].map((entry) => entry.item);
}

export function knownClaudeLikeKeys(roots: SessionScanRoots): Set<string> {
  const out = new Set<string>();
  const add = (sourceId: string, native: string) => {
    out.add(`${sourceId}:${nativeId(native)}`);
  };
  indexClaudeLikeNatives(roots.claudeProjects, "claude-code", add);
  for (const home of roots.kimiCodeHomes ?? []) {
    for (const dir of listKimiCodeSessions(home)) {
      const rec = readJsonFile(join(dir, "state.json"));
      add("kimi", typeof rec?.id === "string" ? rec.id : basename(dir));
    }
  }
  indexClaudeLikeNatives(roots.kimiProjects, "kimi", add);
  for (const home of roots.zcodeHomes ?? []) indexSqliteNatives(zcodeDatabasePath(home), "glm", add);
  indexClaudeLikeNatives(roots.glmProjects, "glm", add);
  for (const home of roots.dshHomes ?? []) {
    for (const file of listDshSessionFiles(home)) add("dsh", sessionDirName(file));
  }
  for (const root of roots.codebuddyProjects ?? []) {
    for (const file of listProjectJsonl(root)) add("codebuddy", basename(file, ".jsonl"));
  }
  for (const path of roots.workbuddyDbs ?? []) indexWorkbuddyNatives(path, add);
  for (const home of roots.opencodeHomes ?? []) indexSqliteNatives(opencodeDatabasePath(home), "opencode", add);
  for (const root of roots.qwenProjects ?? []) {
    for (const file of listProjectJsonl(root, "chats")) add("qwen", basename(file, ".jsonl"));
  }
  for (const root of roots.qoderProjects ?? []) {
    for (const file of listProjectJsonl(root)) add("qoder", basename(file, ".jsonl"));
  }
  for (const home of roots.devinHomes ?? []) {
    for (const row of devinSessionRows(join(home, "sessions.db"))) add("devin", row.id);
  }
  for (const home of roots.antigravityHomes ?? []) {
    for (const row of antigravitySummaryRows(join(home, "conversation_summaries.db"))) {
      if (row.conversation_id?.trim()) add("antigravity", row.conversation_id.trim());
    }
    for (const id of listAntigravityBrainIds(home)) add("antigravity", id);
  }
  return out;
}

function indexSqliteNatives(path: string | null, sourceId: string, add: (sourceId: string, native: string) => void): void {
  const db = openReadonlySqlite(path ?? "");
  if (!db) return;
  try {
    for (const row of db.prepare("SELECT id FROM session").all() as Array<{ id: string }>) add(sourceId, row.id);
  } catch { /* missing */ }
  db.close();
}

function indexWorkbuddyNatives(path: string, add: (sourceId: string, native: string) => void): void {
  const db = openReadonlySqlite(path);
  if (!db) return;
  try {
    for (const row of db.prepare("SELECT id FROM sessions WHERE deleted_at IS NULL").all() as Array<{ id: string }>) add("workbuddy", row.id);
  } catch { /* missing */ }
  db.close();
}

function indexClaudeLikeNatives(
  roots: string[],
  sourceId: string,
  add: (sourceId: string, native: string) => void,
): void {
  for (const root of roots) {
    if (!existsSync(root)) continue;
    let projects;
    try { projects = readdirSync(root, { withFileTypes: true }); } catch { continue; }
    for (const project of projects) {
      if (!project.isDirectory()) continue;
      for (const file of walkFiles(join(root, project.name), (name) => name.endsWith(".jsonl"))) {
        add(sourceId, basename(file, ".jsonl"));
      }
    }
  }
}

export function resolveSessionTitle(
  value: { source_id: string; native_id: string },
  roots: SessionScanRoots,
): string | null {
  return resolveSessionTitles([value], roots).get(`${value.source_id}:${value.native_id}`) ?? null;
}

export function resolveSessionTitles(
  items: Array<{ source_id: string; native_id: string }>,
  roots: SessionScanRoots,
): Map<string, string> {
  const wanted = new Map<string, Set<string>>();
  for (const item of items) {
    const set = wanted.get(item.source_id) ?? new Set();
    set.add(item.native_id);
    wanted.set(item.source_id, set);
  }
  const out = new Map<string, string>();
  const put = (sourceId: string, native: string, title: string) => {
    if (title) out.set(`${sourceId}:${nativeId(native)}`, title);
  };
  const claude = wanted.get("claude-code");
  if (claude) indexClaudeLike(roots.claudeProjects, "claude-code", "Claude Code", claude, put);
  const kimi = wanted.get("kimi");
  if (kimi) {
    indexClaudeLike(roots.kimiProjects, "kimi", "Kimi", kimi, put);
    for (const home of roots.kimiCodeHomes ?? []) {
      for (const dir of listKimiCodeSessions(home)) {
        const rec = readJsonFile(join(dir, "state.json"));
        const native = typeof rec?.id === "string" ? rec.id : basename(dir);
        if (!kimi.has(native) && !kimi.has(nativeId(native))) continue;
        const lastPrompt = typeof rec?.lastPrompt === "string" ? rec.lastPrompt : "";
        const raw = typeof rec?.title === "string" ? clipTitle(rec.title) : "";
        const cwd = typeof rec?.cwd === "string" ? rec.cwd : "";
        const title = rec?.isCustomTitle === true && raw && !promptLikeTitle(raw, lastPrompt)
          ? namedTitle(raw, cwd, "Kimi") : fallbackTitle("Kimi", cwd);
        put("kimi", native, title);
      }
    }
  }
  const glm = wanted.get("glm");
  if (glm) {
    indexClaudeLike(roots.glmProjects, "glm", "GLM", glm, put);
    for (const home of roots.zcodeHomes ?? []) indexSqliteTitles(zcodeDatabasePath(home), "glm", "GLM", glm, put);
  }
  const cursor = wanted.get("cursor");
  if (cursor) indexCursor(roots.cursorHome, cursor, put, roots.cursorAppSupport ?? []);
  const grok = wanted.get("grok");
  if (grok) {
    for (const root of roots.grokSessions) indexGrok(root, grok, put);
  }
  const codex = wanted.get("codex");
  if (codex) {
    for (const home of roots.codexHomes) indexCodex(home, codex, put);
  }
  const dsh = wanted.get("dsh");
  if (dsh) {
    for (const home of roots.dshHomes ?? []) {
      for (const file of listDshSessionFiles(home)) {
        const native = sessionDirName(file);
        if (!dsh.has(native) && !dsh.has(nativeId(native))) continue;
        const project = basename(dirname(dirname(file)));
        put("dsh", native, dshTitle(file, project));
      }
    }
  }
  const codebuddy = wanted.get("codebuddy");
  if (codebuddy) {
    for (const root of roots.codebuddyProjects ?? []) {
      for (const file of listProjectJsonl(root)) {
        const native = basename(file, ".jsonl");
        if (!codebuddy.has(native) && !codebuddy.has(nativeId(native))) continue;
        put("codebuddy", native, jsonlMetaTitle(file, basename(dirname(file)), "CodeBuddy"));
      }
    }
  }
  const workbuddy = wanted.get("workbuddy");
  if (workbuddy) {
    for (const path of roots.workbuddyDbs ?? []) indexWorkbuddyTitles(path, workbuddy, put);
  }
  const opencode = wanted.get("opencode");
  if (opencode) {
    for (const home of roots.opencodeHomes ?? []) indexSqliteTitles(opencodeDatabasePath(home), "opencode", "OpenCode", opencode, put);
  }
  const qwen = wanted.get("qwen");
  if (qwen) {
    for (const root of roots.qwenProjects ?? []) {
      for (const file of listProjectJsonl(root, "chats")) {
        const native = basename(file, ".jsonl");
        if (!qwen.has(native) && !qwen.has(nativeId(native))) continue;
        put("qwen", native, jsonlMetaTitle(file, basename(dirname(dirname(file))), "Qwen"));
      }
    }
  }
  const qoder = wanted.get("qoder");
  if (qoder) {
    for (const root of roots.qoderProjects ?? []) {
      for (const file of listProjectJsonl(root)) {
        const native = basename(file, ".jsonl");
        if (!qoder.has(native) && !qoder.has(nativeId(native))) continue;
        put("qoder", native, jsonlMetaTitle(file, basename(dirname(file)), "Qoder"));
      }
    }
  }
  const devin = wanted.get("devin");
  if (devin) {
    for (const home of roots.devinHomes ?? []) {
      for (const row of devinSessionRows(join(home, "sessions.db"))) {
        if (!devin.has(row.id) && !devin.has(nativeId(row.id))) continue;
        put("devin", row.id, devinTitle(row.title, row.working_directory));
      }
    }
  }
  const antigravity = wanted.get("antigravity");
  if (antigravity) {
    for (const home of roots.antigravityHomes ?? []) {
      for (const row of antigravitySummaryRows(join(home, "conversation_summaries.db"))) {
        const id = row.conversation_id?.trim();
        if (!id || (!antigravity.has(id) && !antigravity.has(nativeId(id)))) continue;
        put("antigravity", id, antigravityTitle(row.title, row.workspace_uris, row.parent_conversation_id));
      }
    }
  }
  return out;
}

function indexSqliteTitles(
  path: string | null,
  sourceId: string,
  tool: string,
  natives: Set<string>,
  put: (sourceId: string, native: string, title: string) => void,
): void {
  const db = openReadonlySqlite(path ?? "");
  if (!db) return;
  try {
    const rows = db.prepare("SELECT id, title, directory FROM session").all() as Array<{ id: string; title: string | null; directory: string | null }>;
    for (const row of rows) {
      if (!natives.has(row.id) && !natives.has(nativeId(row.id))) continue;
      const raw = clipTitle(row.title ?? "");
      put(sourceId, row.id, promptLikeTitle(raw) ? fallbackTitle(tool, row.directory ?? "") : namedTitle(raw, row.directory ?? "", tool));
    }
  } catch { /* missing */ }
  db.close();
}

function indexWorkbuddyTitles(
  path: string,
  natives: Set<string>,
  put: (sourceId: string, native: string, title: string) => void,
): void {
  const db = openReadonlySqlite(path);
  if (!db) return;
  try {
    const rows = db.prepare("SELECT id, cwd, title, custom_title FROM sessions WHERE deleted_at IS NULL").all() as Array<{
      id: string; cwd: string | null; title: string | null; custom_title: string | null;
    }>;
    for (const row of rows) {
      if (!natives.has(row.id) && !natives.has(nativeId(row.id))) continue;
      const raw = clipTitle(row.custom_title || "") || clipTitle(row.title || "");
      put("workbuddy", row.id, promptLikeTitle(raw) ? fallbackTitle("WorkBuddy", row.cwd ?? "") : namedTitle(raw, row.cwd ?? "", "WorkBuddy"));
    }
  } catch { /* missing */ }
  db.close();
}

function indexClaudeLike(
  roots: string[],
  sourceId: string,
  tool: string,
  natives: Set<string>,
  put: (sourceId: string, native: string, title: string) => void,
): void {
  for (const root of roots) {
    if (!existsSync(root)) continue;
    let projects;
    try { projects = readdirSync(root, { withFileTypes: true }); } catch { continue; }
    for (const project of projects) {
      if (!project.isDirectory()) continue;
      for (const file of walkFiles(join(root, project.name), (name) => name.endsWith(".jsonl"))) {
        const native = basename(file, ".jsonl");
        if (!natives.has(native) && !natives.has(nativeId(native))) continue;
        put(sourceId, native, claudeTitle(file, project.name, sourceId === "claude-code" ? "Claude Code" : tool));
      }
    }
  }
}

function indexCursor(
  home: string,
  natives: Set<string>,
  put: (sourceId: string, native: string, title: string) => void,
  appSupport: string[] = [],
): void {
  const names = loadCursorNames(appSupport);
  for (const dir of listCursorSessionDirs(join(home, "chats"))) {
    const id = basename(dir);
    if (!natives.has(id) && !natives.has(nativeId(id))) continue;
    const meta = readCursorMeta(dir);
    put("cursor", id, namedTitle(names.get(id) || meta.title || "", meta.project || id, "Cursor"));
  }
  for (const sess of listCursorTranscripts(join(home, "projects"))) {
    if (!natives.has(sess.id) && !natives.has(nativeId(sess.id))) continue;
    put("cursor", sess.id, namedTitle(names.get(sess.id) || "", sess.project, sess.parent ? "子会话" : "Cursor"));
  }
}

function indexGrok(
  root: string,
  natives: Set<string>,
  put: (sourceId: string, native: string, title: string) => void,
): void {
  for (const dir of listGrokSessionDirs(root)) {
    const native = `${basename(dirname(dir))}-${basename(dir)}`;
    if (!natives.has(native) && !natives.has(nativeId(native))) continue;
    put("grok", native, namedTitle(readGrokSummary(dir), basename(dirname(dir)), "Grok"));
  }
}

function indexCodex(
  home: string,
  natives: Set<string>,
  put: (sourceId: string, native: string, title: string) => void,
): void {
  const names = loadCodexNames(home);
  for (const file of [
    ...walkFiles(join(home, "sessions"), (name) => name.endsWith(".jsonl")),
    ...walkFiles(join(home, "archived_sessions"), (name) => name.endsWith(".jsonl")),
  ]) {
    const meta = readCodexMeta(file);
    const threadId = basename(file).match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)?.[1]
      ?? meta.id ?? basename(file, ".jsonl");
    if (!natives.has(threadId) && !natives.has(nativeId(threadId))) continue;
    put("codex", threadId, namedTitle(names.get(threadId) || "", meta.cwd, meta.parentThreadId ? "子会话" : "Codex"));
  }
}

export class SessionScanner {
  private readonly tokenCache = new SessionTokenCache();
  private timer: NodeJS.Timeout | null = null;
  private inFlight: Promise<number> | null = null;
  constructor(private readonly deps: {
    config: SessionScanConfig;
    ingest: (observation: ObservationInput, activityAt: number | undefined) => Promise<void> | void;
    ingestUsage?: (fact: UsageFact) => void;
    forgetSubscriptionTokens?: () => void;
  }) {}
  start(): void {
    if (!this.deps.config.enabled || this.timer !== null) return;
    void this.tick();
    this.timer = setInterval(() => { void this.tick(); }, this.deps.config.intervalMs);
    this.timer.unref();
  }
  async stop(): Promise<void> {
    this.tokenCache.clear();
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.inFlight;
    this.tokenCache.clear();
  }
  async tick(): Promise<number> {
    if (this.inFlight !== null) return this.inFlight;
    const run = this.perform();
    this.inFlight = run;
    try { return await run; } finally { this.inFlight = null; }
  }
  private async perform(): Promise<number> {
    const input = {
      identity: { instance_id: this.deps.config.instanceId, host_id: this.deps.config.hostId },
      roots: defaultSessionRoots(this.deps.config.home),
      historyMs: this.deps.config.historyMs,
    };
    const observations = scanSessions(input);
    let changed = 0;
    for (const observation of observations) {
      try {
        await this.deps.ingest(observation, sessionActivityAt(observation));
        changed += 1;
      } catch { /* 暂停来源或非法观测不阻断其余会话 */ }
    }
    if (this.deps.ingestUsage) {
      for (const fact of scanSessionTokens({ ...input, cache: this.tokenCache, onIncomplete: source => console.warn(`[session-scan] ${source} token scan incomplete; retaining previous usage`) })) {
        try { this.deps.ingestUsage(fact); } catch { /* 非法用量不阻断其余窗口 */ }
      }
      this.deps.forgetSubscriptionTokens?.();
    }
    return changed;
  }
}
