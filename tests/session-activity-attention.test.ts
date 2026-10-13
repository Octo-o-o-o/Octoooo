import type * as NodeFs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultSessionRoots, scanSessions, sessionActivityAt } from "../src/adapters/session-scan.js";
import { agentHookObservation } from "../src/adapters/agent-hooks.js";
import { Gateway } from "../src/gateway.js";
import type { GatewayConfig } from "../src/config.js";

const reads = vi.hoisted(() => ({ bytes: 0 }));
vi.mock("node:fs", async (original) => {
  const fs = await original<typeof NodeFs>();
  return { ...fs, readSync: (fd: number, buffer: NodeJS.ArrayBufferView, offset: number, length: number, position: number | null) => {
    reads.bytes += length;
    return fs.readSync(fd, buffer, offset, length, position);
  } };
});
const dirs: string[] = [];
const gateways: Gateway[] = [];
afterEach(async () => {
  for (const gateway of gateways.splice(0)) await gateway.stop();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function home(): string { const dir = mkdtempSync(join(tmpdir(), "anyvia-activity-")); dirs.push(dir); return dir; }
function write(file: string, rows: unknown[], at: number): void {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, rows.map(row => JSON.stringify(row)).join("\n") + "\n");
  utimesSync(file, at / 1000, at / 1000);
}
const identity = { instance_id: "test", host_id: "host" };
const rows = (dir: string, now: number) => scanSessions({ identity, roots: defaultSessionRoots(dir), now });
const user = (at: number) => ({ type: "user", timestamp: new Date(at).toISOString(), message: { role: "user", content: "fixture" } });

describe("real transcript activity", () => {
  it.each(["custom-title", "mode", "last-prompt"])("ignores pure %s writes including their timestamps", type => {
    const dir = home(); const now = Date.now(); const old = now - 3_600_000;
    write(join(dir, ".claude/projects/app/s.jsonl"), [user(old), { type, timestamp: new Date(now).toISOString(), customTitle: "Fixture" }], now);
    const observation = rows(dir, now)[0]!;
    expect(observation.status).toBe("completed");
    expect(sessionActivityAt(observation)).toBe(old);
  });
  it("metadata without dated activity remains unknown", () => {
    const dir = home(); const now = Date.now();
    write(join(dir, ".claude/projects/app/s.jsonl"), [{ type: "custom-title", customTitle: "Fixture" }], now);
    const observation = rows(dir, now)[0]!;
    expect(observation.status).toBe("unknown");
    expect(sessionActivityAt(observation)).toBeUndefined();
  });
  it("Codex metadata does not refresh a completed CLI/Desktop transcript", () => {
    const dir = home(); const now = Date.now(); const old = now - 3_600_000;
    write(join(dir, ".codex/sessions/s.jsonl"), [
      { type: "session_meta", payload: { id: "s" } },
      { type: "event_msg", timestamp: new Date(old).toISOString(), payload: { type: "user_message", message: "fixture" } },
      { type: "turn_context", timestamp: new Date(now).toISOString(), payload: { mode: "plan" } },
    ], now);
    expect(rows(dir, now)[0]?.status).toBe("completed");
    expect(sessionActivityAt(rows(dir, now)[0]!)).toBe(old);
  });
  it("bounds reads for a large transcript with a metadata-only tail", () => {
    const dir = home(); const now = Date.now(); const old = now - 3_600_000;
    const file = join(dir, ".claude/projects/app/s.jsonl");
    write(file, [user(old)], old);
    appendFileSync(file, " ".repeat(8 * 1024 * 1024) + "\n" + JSON.stringify({ type: "mode", timestamp: new Date(now).toISOString() }) + "\n");
    reads.bytes = 0;
    expect(rows(dir, now)[0]?.status).toBe("completed");
    expect(reads.bytes).toBeLessThanOrEqual(160 * 1024);
  });
});

it("combines hook priority, exact questions, re-input and SQLite restart without native replies", async () => {
  const directory = home(); const nativeHome = join(directory, "home"); const now = Date.now();
  const file = join(nativeHome, ".codex/sessions/s.jsonl");
  write(file, [{ type: "session_meta", payload: { id: "s" } },
    { type: "event_msg", timestamp: new Date(now - 60_000).toISOString(), payload: { type: "user_message" } }], now - 60_000);
  const config: GatewayConfig = { host: "127.0.0.1", port: 0, databasePath: join(directory, "state.sqlite"), eventLogPath: join(directory, "events.jsonl"),
    providerInventoryPath: join(process.cwd(), "devices.yaml"), sourceToken: "fixture-source-token-0123456789", ownerToken: "fixture-owner-token-0123456789",
    pairingTtlMs: 60_000, maxBodyBytes: 32768, callback: null, ntfy: null,
    sessionScan: { enabled: true, intervalMs: 3_600_000, historyMs: 259_200_000, home: nativeHome, ...{ hostId: "host", instanceId: "test" } } };
  let gateway = new Gateway(config); gateways.push(gateway);
  await gateway.start();
  const hook = (phase: string, id?: string, session = "s", at = Date.now()) => agentHookObservation("codex", { source_id: "codex", ...identity },
    { session_id: session, tool_name: "request_user_input", hook_event_name: phase, ...(id ? { tool_use_id: id } : {}) }, new Date(at).toISOString(), crypto.randomUUID());
  const ingest = (phase: string, id?: string, session = "s", at = Date.now()) => gateway.observations.ingestHook(hook(phase, id, session, at));
  const scanner = () => (gateway as unknown as { sessionScanner: { tick(): Promise<number> } }).sessionScanner;
  const status = () => gateway.observations.list().find(o => o.native_id === "s")?.status;
  const states = () => gateway.store.database.prepare("SELECT state FROM agent_attention_requests ORDER BY rowid").all();
  const pre = hook("PreToolUse", "a");
  gateway.observations.ingestHook(pre); gateway.observations.ingestHook(pre);
  ingest("PreToolUse", "b"); ingest("PostToolUse", "a");
  ingest("PostToolUse", "late"); ingest("PreToolUse", "late");
  ingest("PostToolUse", "b", "other-session");
  expect(status()).toBe("needs_attention");
  ingest("UserPromptSubmit"); // Queued input is not evidence that b was answered.
  await scanner().tick(); expect(status()).toBe("needs_attention");
  await gateway.stop(); gateways.splice(gateways.indexOf(gateway), 1);
  gateway = new Gateway(config); gateways.push(gateway); await gateway.start();
  await scanner().tick(); expect(status()).toBe("needs_attention");
  ingest("PostToolUse", "b"); expect(status()).toBe("running");
  ingest("Stop"); expect(status()).toBe("idle");
  appendFileSync(file, JSON.stringify({ type: "turn_context", timestamp: new Date().toISOString() }) + "\n");
  await scanner().tick(); expect(status()).toBe("idle");
  appendFileSync(file, JSON.stringify({ type: "event_msg", timestamp: new Date(Date.now() + 1000).toISOString(), payload: { type: "user_message" } }) + "\n");
  await scanner().tick(); expect(status()).toBe("running");
  const beforeAnonymous = states().length;
  ingest("PreToolUse"); ingest("PreToolUse");
  expect(states()).toHaveLength(beforeAnonymous + 1);
  expect(status()).toBe("needs_attention");
  const before = states().length;
  ingest("PostToolUse"); expect(states()).toHaveLength(before); // No request ID cannot close an arbitrary question.
  ingest("SessionEnd"); expect(states().every(row => (row as { state: string }).state !== "observed")).toBe(true);
  ingest("PreToolUse", "after-end", "s", Date.now() - 60_000);
  expect(states()).toHaveLength(before);
});
