import type { UsageFact } from "../usage-facts.js";
import {
  TOKEN_24H_MS,
  TOKEN_7D_MS,
  asRec,
  billableTokens,
  eventTime,
  extractTokenParts,
  fieldTime,
  fileMtime,
  listDshSessionFiles,
  listProjectJsonl,
  normalizeInnerAccount,
  openReadonlySqlite,
  opencodeDatabasePath,
  parseJsonl,
  readTextFile,
  type InnerAccount,
} from "./session-local.js";

export { normalizeInnerAccount, TOKEN_24H_MS, TOKEN_7D_MS } from "./session-local.js";

interface TokenHit {
  at: number;
  sourceId: string;
  inner: InnerAccount;
  tokens: number;
}

const WINDOWS = [
  { window: "token:24h", minutes: 1440, span: TOKEN_24H_MS },
  { window: "token:7d", minutes: 10080, span: TOKEN_7D_MS },
] as const;

export function scanSessionTokens(input: {
  roots: {
    kimiCodeHomes?: string[];
    zcodeHomes?: string[];
    dshHomes?: string[];
    codebuddyProjects?: string[];
    opencodeHomes?: string[];
    qwenProjects?: string[];
    qoderProjects?: string[];
  };
  now?: number;
}): UsageFact[] {
  const now = input.now ?? Date.now();
  const hits: TokenHit[] = [];
  const roots = input.roots;
  for (const home of roots.dshHomes ?? []) hits.push(...dshTokens(home, now));
  for (const root of roots.codebuddyProjects ?? []) hits.push(...codebuddyTokens(root, now));
  for (const home of roots.opencodeHomes ?? []) hits.push(...opencodeTokens(home, now));
  for (const root of roots.qwenProjects ?? []) hits.push(...qwenTokens(root, now));
  for (const root of roots.qoderProjects ?? []) hits.push(...qoderTokens(root, now));
  return projectHits(hits, now);
}

function projectHits(hits: TokenHit[], now: number): UsageFact[] {
  const groups = new Map<string, { sourceId: string; inner: InnerAccount; sum24: number; sum7: number }>();
  for (const hit of hits) {
    if (hit.tokens <= 0 || hit.at <= 0 || now - hit.at > TOKEN_7D_MS) continue;
    const key = `${hit.sourceId}\0${hit.inner.account}`;
    const group = groups.get(key) ?? { sourceId: hit.sourceId, inner: hit.inner, sum24: 0, sum7: 0 };
    group.sum7 += hit.tokens;
    if (now - hit.at <= TOKEN_24H_MS) group.sum24 += hit.tokens;
    groups.set(key, group);
  }
  const observed_at = new Date(now).toISOString();
  const facts: UsageFact[] = [];
  for (const group of groups.values()) {
    if (group.sum7 <= 0) continue;
    for (const window of WINDOWS) {
      facts.push({
        provider: group.sourceId,
        account: group.inner.account,
        window: window.window,
        metric: "token_count",
        observer: "session-scan",
        observed_at,
        received_at: observed_at,
        value: window.window === "token:24h" ? group.sum24 : group.sum7,
        resets_at: null,
        window_minutes: window.minutes,
        account_label: group.inner.label,
      });
    }
  }
  return facts.sort((a, b) => a.provider.localeCompare(b.provider) || a.account.localeCompare(b.account) || a.window.localeCompare(b.window));
}

function addHit(hits: TokenHit[], sourceId: string, at: number, tokens: number, rawProvider?: string | null, model?: string | null): void {
  if (tokens <= 0 || at <= 0) return;
  hits.push({ at, sourceId, tokens, inner: normalizeInnerAccount(sourceId, rawProvider, model) });
}

function dshTokens(home: string, now: number): TokenHit[] {
  const hits: TokenHit[] = [];
  for (const file of listDshSessionFiles(home)) {
    if (now - fileMtime(file) > TOKEN_7D_MS) continue;
    for (const rec of parseJsonl(readTextFile(file))) {
      const type = typeof rec.type === "string" ? rec.type : "";
      if (type !== "assistant/message" && type !== "assistant") continue;
      const data = asRec(rec.data);
      const parts = extractTokenParts(rec) ?? (data ? extractTokenParts(data) : null);
      if (!parts) continue;
      const message = asRec(data?.message) ?? asRec(rec.message);
      const source = asRec(message?.source);
      addHit(
        hits, "dsh", eventTime(rec, data) || fileMtime(file), billableTokens(parts),
        stringOf(source?.provider ?? rec.provider),
        stringOf(source?.model ?? rec.model),
      );
    }
  }
  return hits;
}

function codebuddyTokens(root: string, now: number): TokenHit[] {
  const hits: TokenHit[] = [];
  for (const file of listProjectJsonl(root)) {
    if (now - fileMtime(file) > TOKEN_7D_MS) continue;
    for (const rec of parseJsonl(readTextFile(file))) {
      if (rec.type !== "message" && rec.role !== "assistant") continue;
      const providerData = asRec(rec.providerData);
      const parts = extractTokenParts(rec);
      if (!parts) continue;
      addHit(
        hits, "codebuddy", eventTime(rec) || fileMtime(file), billableTokens(parts),
        stringOf(providerData?.provider ?? rec.provider),
        stringOf(providerData?.model ?? rec.model),
      );
    }
  }
  return hits;
}

function opencodeTokens(home: string, now: number): TokenHit[] {
  const hits: TokenHit[] = [];
  const db = openReadonlySqlite(opencodeDatabasePath(home) ?? "");
  if (!db) return hits;
  try {
    const since = now - TOKEN_7D_MS;
    const rows = db.prepare(`SELECT time_created, data FROM message WHERE time_created >= ?`).all(since) as Array<{
      time_created: number; data: string;
    }>;
    for (const row of rows) {
      let rec: Record<string, unknown> | null = null;
      try { rec = asRec(JSON.parse(row.data)); } catch { continue; }
      if (!rec) continue;
      const parts = extractTokenParts(rec);
      if (!parts) continue;
      const model = asRec(rec.model);
      addHit(
        hits, "opencode", fieldTime(row.time_created), billableTokens(parts),
        stringOf(model?.providerID ?? model?.provider ?? rec.provider),
        stringOf(model?.id ?? rec.model),
      );
    }
  } catch { /* missing table */ }
  db.close();
  return hits;
}

function qwenTokens(root: string, now: number): TokenHit[] {
  const hits: TokenHit[] = [];
  for (const file of listProjectJsonl(root, "chats")) {
    if (now - fileMtime(file) > TOKEN_7D_MS) continue;
    for (const rec of parseJsonl(readTextFile(file))) {
      if (rec.type !== "assistant") continue;
      const parts = extractTokenParts(rec);
      if (!parts) continue;
      addHit(hits, "qwen", eventTime(rec) || fileMtime(file), billableTokens(parts), stringOf(rec.provider), stringOf(rec.model));
    }
  }
  return hits;
}

function qoderTokens(root: string, now: number): TokenHit[] {
  const hits: TokenHit[] = [];
  for (const file of listProjectJsonl(root)) {
    if (now - fileMtime(file) > TOKEN_7D_MS) continue;
    for (const rec of parseJsonl(readTextFile(file))) {
      if (rec.type !== "assistant") continue;
      const parts = extractTokenParts(rec);
      if (!parts) continue;
      const message = asRec(rec.message);
      addHit(
        hits, "qoder", eventTime(rec) || fileMtime(file), billableTokens(parts),
        stringOf(rec.provider),
        stringOf(message?.model ?? rec.model),
      );
    }
  }
  return hits;
}

function stringOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}
