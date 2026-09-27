import { mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentInput } from "../src/agent-input.js";
import type { AgentControl, NativeThread } from "../src/agent-control/contract.js";
import { BoundVoiceSession, type SpeechWindow } from "../src/voice-runtime/session.js";

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { for (const finish of cleanup.splice(0)) await finish(); });

async function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-voice-boundary-"));
  const db = new Database(":memory:");
  const threads = new Map<string, NativeThread>();
  const runtime: AgentControl = {
    create: async (cwd) => {
      const thread: NativeThread = { id: randomUUID(), cwd, status: { type: "idle" }, turns: [] };
      threads.set(thread.id, thread);
      return thread;
    },
    inspect: async (id) => threads.get(id)!,
    resume: async (id) => threads.get(id)!,
    lookupTurn: async (id, turn) => threads.get(id)?.turns.find((entry) => entry.id === turn) ?? null,
    append: vi.fn(async (id: string, _text: string) => {
      void _text;
      const thread = threads.get(id)!;
      const turn = randomUUID();
      thread.status = { type: "active" };
      thread.turns.push({ id: turn, status: "inProgress", items: [] });
      return turn;
    }),
    steer: async () => { throw new Error("not exposed"); },
    close: vi.fn(),
  };
  let identity: string | null = "binding-1";
  let current = true;
  const input = new AgentInput(db, () => identity, () => runtime);
  cleanup.push(async () => { await input.stop(); db.close(); rmSync(directory, { recursive: true, force: true }); });
  const project = input.register({ name: "voice fixture", cwd: directory, endpoint: "ws://127.0.0.1:19999", exclusive_runtime: true });
  input.grant({ device_id: "phone", project_id: project.id, steer: false, expires_at: Date.now() + 60000 });
  const initial = input.submit("phone", { request_id: randomUUID(), project_id: project.id, workspace_revision: project.workspace, text: "只读基线" });
  await input.settled();
  const binding = { deviceId: "phone", sessionId: initial.session_id, connectionEpoch: "epoch-1", authorizationRevision: "grant-1" };
  const deps = { input, isCurrent: () => current };
  const session = new BoundVoiceSession(binding, deps);
  const tick = async () => { input.tick(); await input.settled(); };
  const complete = async () => {
    for (const thread of threads.values()) {
      thread.status = { type: "idle" };
      for (const turn of thread.turns) { turn.status = "completed"; turn.items = [{ type: "agentMessage", text: "测试替身的完成结果" }]; }
    }
    await tick();
  };
  return { input, session, binding, deps, runtime, initial, complete, tick,
    revoke: () => { identity = null; }, invalidate: () => { current = false; } };
}
const quiet: SpeechWindow = { foreground: true, userSpeaking: false, responsePending: false, confirmationPending: false };

describe("bound voice session with real AgentInput and SQLite, fake native boundary", () => {
  it("queues without waiting for native work and reuses the same request on duplicate tool calls", async () => {
    const f = await fixture();
    const draft = f.session.confirmInput("epoch-1", "turn-1", "不要提交，只解释错误");
    expect(f.session.confirmInput("epoch-1", "turn-1", draft.text)).toBe(draft);
    const receipt = f.session.submitConfirmed("epoch-1", "turn-1");
    expect(receipt).toMatchObject({ id: draft.requestId, state: "queued", text: draft.text });
    expect(f.session.submitConfirmed("epoch-1", "turn-1").id).toBe(receipt.id);
    await f.input.settled();
    expect(f.runtime.append).toHaveBeenCalledTimes(1);
    expect(f.session.status("epoch-1", f.initial.id).state).toBe("delivered");
    expect(receipt).not.toHaveProperty("identity");
    expect(receipt).not.toHaveProperty("request_hash");
  });

  it("rejects unconfirmed text and changed text without dispatch", async () => {
    const f = await fixture();
    expect(() => f.session.submitConfirmed("epoch-1", "unknown")).toThrow("尚未确认");
    f.session.confirmInput("epoch-1", "turn", "不要提交");
    expect(() => f.session.confirmInput("epoch-1", "turn", "要提交")).toThrow("冲突");
    expect(f.runtime.append).toHaveBeenCalledTimes(1);
  });

  it("freezes the host target against subsequent object mutation", async () => {
    const f = await fixture();
    f.binding.sessionId = "other";
    f.session.confirmInput("epoch-1", "turn", "只读提问");
    expect(f.session.submitConfirmed("epoch-1", "turn").session_id).toBe(f.initial.session_id);
  });

  it.each(["old_epoch", "host_revoked", "grant_revoked", "closed"])("rejects stale work: %s", async (reason) => {
    const f = await fixture();
    f.session.confirmInput("epoch-1", "turn", "不要改文件");
    if (reason === "host_revoked") f.invalidate();
    if (reason === "grant_revoked") f.revoke();
    if (reason === "closed") f.session.close();
    expect(() => f.session.submitConfirmed(reason === "old_epoch" ? "epoch-0" : "epoch-1", "turn")).toThrow();
    expect(f.runtime.append).toHaveBeenCalledTimes(1);
  });

  it("closing media leaves queued and running business work intact", async () => {
    const f = await fixture();
    f.session.confirmInput("epoch-1", "turn", "第二条");
    const queued = f.session.submitConfirmed("epoch-1", "turn");
    await f.input.settled();
    f.session.close(); f.session.close();
    expect(f.input.get("phone", queued.id).state).toBe("queued");
    expect(f.input.get("phone", f.initial.id).state).toBe("delivered");
    expect(f.runtime.close).not.toHaveBeenCalled();
    await f.complete(); await f.tick();
    expect(f.runtime.append).toHaveBeenCalledTimes(2);
  });

  it("does not replay unknown delivery on reconnect", async () => {
    const f = await fixture(); await f.complete();
    vi.mocked(f.runtime.append).mockRejectedValueOnce(new Error("ack lost"));
    f.session.confirmInput("epoch-1", "turn", "只读第二条");
    const queued = f.session.submitConfirmed("epoch-1", "turn");
    await f.input.settled();
    expect(f.session.status("epoch-1", queued.id).state).toBe("delivery_unknown");
    f.session.close();
    const next = new BoundVoiceSession({ ...f.binding, connectionEpoch: "epoch-2" }, f.deps);
    expect(next.status("epoch-2", queued.id).state).toBe("delivery_unknown");
    await f.tick();
    expect(f.runtime.append).toHaveBeenCalledTimes(2);
    expect(next.resultForSpeech("epoch-2", queued.id, 1, quiet)).toBeNull();
  });

  it("rejects a visible request from another bound session", async () => {
    const f = await fixture();
    const other = new BoundVoiceSession({ ...f.binding, sessionId: "other" }, f.deps);
    expect(() => other.status("epoch-1", f.initial.id)).toThrow("当前语音目标");
  });

  it("only offers the exact completed result at a safe window; it never marks read or played", async () => {
    const f = await fixture();
    expect(f.session.resultForSpeech("epoch-1", f.initial.id, 1, quiet)).toBeNull();
    await f.complete();
    const result = f.session.status("epoch-1", f.initial.id);
    expect(result.state).toBe("completed");
    for (const window of [{ ...quiet, userSpeaking: true }, { ...quiet, responsePending: true }, { ...quiet, confirmationPending: true }, { ...quiet, foreground: false }]) {
      expect(f.session.resultForSpeech("epoch-1", result.id, result.revision, window)).toBeNull();
    }
    expect(f.session.resultForSpeech("epoch-1", result.id, result.revision - 1, quiet)).toBeNull();
    expect(f.session.resultForSpeech("epoch-1", result.id, result.revision, quiet)).toEqual({ messageId: result.id, resultRevision: result.revision });
    expect(f.input.get("phone", result.id).revision).toBe(result.revision);
  });

  it("bounds pending evidence without evicting old idempotency keys", async () => {
    const f = await fixture();
    for (let i = 0; i < 32; i++) f.session.confirmInput("epoch-1", `turn-${i}`, "只读");
    expect(() => f.session.confirmInput("epoch-1", "turn-33", "只读")).toThrow("上限");
    expect(f.session.confirmInput("epoch-1", "turn-0", "只读").turnId).toBe("turn-0");
  });
});
