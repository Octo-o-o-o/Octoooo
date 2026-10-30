import { statSync, type Stats } from "node:fs";
import { resolve } from "node:path";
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
  readTextFileResult,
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
  cache?: SessionTokenCache;
  onIncomplete?: (sourceId: string) => void;
}): UsageFact[] {
  const now = input.now ?? Date.now();
  const hits: TokenHit[] = [];
  const roots = input.roots;
  const cache = input.cache ?? defaultTokenCache;
  cache.prune();
  for (const [sourceId, paths, scan] of [
    ["dsh", roots.dshHomes, dshTokens], ["codebuddy", roots.codebuddyProjects, codebuddyTokens],
    ["qwen", roots.qwenProjects, qwenTokens], ["qoder", roots.qoderProjects, qoderTokens],
  ] as const) {
    try {
      const sourceHits = (paths ?? []).flatMap(path => scan(path, now, cache));
      hits.push(...sourceHits);
    } catch (error) {
      if (!(error instanceof IncompleteTokenScan)) throw error;
      // Do not replace the previous aggregate with a partial new observation.
      input.onIncomplete?.(sourceId);
    }
  }
  for (const home of roots.opencodeHomes ?? []) hits.push(...opencodeTokens(home, now));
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

/** Parsed facts only: never cache the time-window aggregate or source transcript. */
export class SessionTokenCache {
  private entries = new Map<string, { revision: string; hits: TokenHit[]; bytes: number; at: number }>();
  private bytes = 0;
  constructor(private readonly maxEntries = 1024, private readonly maxBytes = 16 * 1024 * 1024,
    private readonly ttlMs = 5 * 60_000, private readonly clock: () => number = Date.now) {}
  clear(): void { this.entries.clear(); this.bytes = 0; }
  private delete(key: string): void { const old = this.entries.get(key); if (old) this.bytes -= old.bytes; this.entries.delete(key); }
  prune(): void {
    const now = this.clock();
    for (const [key, entry] of this.entries) if (now < entry.at || now - entry.at >= this.ttlMs) this.delete(key);
  }
  get(key: string, revision: string): TokenHit[] | undefined {
    const entry = this.entries.get(key); if (!entry) return;
    this.delete(key);
    const now = this.clock();
    if (entry.revision !== revision || now < entry.at || now - entry.at >= this.ttlMs) return;
    this.entries.set(key, entry); this.bytes += entry.bytes;
    return entry.hits;
  }
  put(key: string, revision: string, hits: TokenHit[]): void {
    this.delete(key);
    // Include object/string overhead conservatively; oversized facts are still returned to this scan.
    const bytes = key.length * 2 + 256 + hits.reduce((sum, h) => sum + 192 + 2 * (h.sourceId.length + h.inner.account.length + h.inner.label.length), 0);
    if (bytes > this.maxBytes || this.maxEntries < 1) return;
    while (this.entries.size >= this.maxEntries || this.bytes + bytes > this.maxBytes) this.delete(this.entries.keys().next().value!);
    this.entries.set(key, { revision, hits, bytes, at: this.clock() }); this.bytes += bytes;
  }
}
const defaultTokenCache = new SessionTokenCache();
function revision(stat: Stats): string {
  return [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(":");
}
class IncompleteTokenScan extends Error {}
function fileTokens(file: string, sourceId: string, cache: SessionTokenCache): TokenHit[] {
  let before: Stats;
  try { before = statSync(file); if (!before.isFile()) throw new IncompleteTokenScan(); } catch { throw new IncompleteTokenScan(); }
  const key = `${sourceId}:v1:${resolve(file)}`, stamp = revision(before);
  const cached = cache.get(key, stamp); if (cached) return cached;
  const text = readTextFileResult(file); if (text === null) throw new IncompleteTokenScan();
  const hits: TokenHit[] = [];
  for (const rec of parseJsonl(text)) {
    const data = sourceId === "dsh" ? asRec(rec.data) : null;
    if (sourceId === "dsh" ? rec.type !== "assistant/message" && rec.type !== "assistant"
      : sourceId === "codebuddy" ? rec.type !== "message" && rec.role !== "assistant" : rec.type !== "assistant") continue;
    const parts = extractTokenParts(rec) ?? (data ? extractTokenParts(data) : null);
    if (!parts) continue;
    const message = asRec(data?.message) ?? asRec(rec.message), source = asRec(message?.source), providerData = asRec(rec.providerData);
    const provider = sourceId === "dsh" ? source?.provider ?? rec.provider
      : sourceId === "codebuddy" ? providerData?.provider ?? rec.provider : rec.provider;
    const model = sourceId === "dsh" ? source?.model ?? rec.model
      : sourceId === "codebuddy" ? providerData?.model ?? rec.model : sourceId === "qoder" ? message?.model ?? rec.model : rec.model;
    addHit(hits, sourceId, eventTime(rec, data) || before.mtimeMs, billableTokens(parts), stringOf(provider), stringOf(model));
  }
  try { if (revision(statSync(file)) !== stamp) throw new IncompleteTokenScan(); } catch { throw new IncompleteTokenScan(); }
  cache.put(key, stamp, hits);
  return hits;
}
function scanFiles(files: string[], sourceId: string, now: number, cache: SessionTokenCache): TokenHit[] {
  const hits: TokenHit[] = [];
  for (const file of files) {
    const modified = fileMtime(file); if (!modified) throw new IncompleteTokenScan();
    if (now - modified > TOKEN_7D_MS) continue;
    hits.push(...fileTokens(file, sourceId, cache));
  }
  return hits;
}
function dshTokens(home: string, now: number, cache: SessionTokenCache): TokenHit[] { return scanFiles(listDshSessionFiles(home), "dsh", now, cache); }
function codebuddyTokens(root: string, now: number, cache: SessionTokenCache): TokenHit[] { return scanFiles(listProjectJsonl(root), "codebuddy", now, cache); }
function qwenTokens(root: string, now: number, cache: SessionTokenCache): TokenHit[] { return scanFiles(listProjectJsonl(root, "chats"), "qwen", now, cache); }
function qoderTokens(root: string, now: number, cache: SessionTokenCache): TokenHit[] { return scanFiles(listProjectJsonl(root), "qoder", now, cache); }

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

function stringOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}
