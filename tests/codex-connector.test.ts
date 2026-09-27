import { mkdtempSync, realpathSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { codexConnector } from "../src/adapters/codex-connector.js";
import { registerCodexTarget } from "../src/adapters/codex-target.js";
import { handler } from "../src/agent-input/port.js";
import type { AgentControl, NativeThread } from "../src/adapters/codex-control.js";

const cleanup: Array<() => void> = [];
afterEach(() => { for (const stop of cleanup.splice(0)) stop(); });
function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-codex-port-"));
  cleanup.push(() => rmSync(directory, { recursive: true, force: true }));
  const project = registerCodexTarget({ name: "fixture", cwd: directory, endpoint: "ws://127.0.0.1:19001/", exclusive_runtime: true });
  const thread: NativeThread = { id: "thread", cwd: realpathSync(directory), status: { type: "idle" }, turns: [] };
  const runtime: AgentControl = {
    create: async () => thread, inspect: async () => thread, resume: async () => thread,
    lookupTurn: async (_id, turn) => thread.turns.find((item) => item.id === turn) ?? null,
    append: async () => "turn", steer: async (_id, turn) => turn, close() {},
  };
  return { project, thread, connector: codexConnector(project, () => runtime) };
}
it("normalizes idle, unloaded, active interaction and unknown states", async () => {
  const f = fixture();
  for (const [type, flags, availability, busy, interaction, appendable] of [
    ["idle", [], "loaded", false, false, true], ["notLoaded", [], "unloaded", false, false, false],
    ["active", ["waitingForApproval"], "loaded", true, true, false], ["future", [], "unknown", false, false, false],
  ] as const) {
    f.thread.status = { type, activeFlags: [...flags] };
    expect(await handler(f.connector, "inspect")("thread")).toMatchObject({ availability, busy, interaction, appendable });
  }
});
it("normalizes results without inventing absent body and preserves legacy diagnostic shape", async () => {
  const f = fixture();
  f.thread.turns = [{ id: "turn", status: "inProgress", itemsView: "summary", items: [] }];
  expect(await handler(f.connector, "lookupTurn")("thread", "turn")).toMatchObject({ status: "running" });
  expect(await handler(f.connector, "lookupTurn")("thread", "turn")).not.toHaveProperty("result");
  f.thread.turns[0] = { id: "turn", status: "completed", itemsView: "full", items: [{ type: "userMessage", text: "private prompt" }, { type: "agentMessage", text: "answer" }] };
  const view = await handler(f.connector, "inspect")("thread");
  expect(view.turns[0]).toMatchObject({ status: "completed", result: "answer" });
  expect(f.connector.diagnostic(view, view.turns[0]!)).toEqual({ id: "thread", cwd: f.project.cwd, status: { type: "idle" }, turn: { id: "turn", status: "completed", itemsView: "full" } });
  expect(await handler(f.connector, "append")("thread", "prompt")).toMatchObject({ kind: "accepted", turn: { id: "turn", session: { id: "thread" } } });
});
it("retains local registration and actual native target checks", async () => {
  const f = fixture();
  expect(() => registerCodexTarget({ name: "x", cwd: f.project.cwd, endpoint: "wss://remote.example/", exclusive_runtime: true })).toThrow("本机");
  expect(() => registerCodexTarget({ name: "x", cwd: f.project.cwd, endpoint: f.project.endpoint })).toThrow("专用");
  f.connector.checkTarget();
  const view = await handler(f.connector, "inspect")("thread");
  expect(f.connector.matches(view, "wrong-thread")).toBe(false);
  f.thread.cwd = tmpdir();
  expect(f.connector.matches(await handler(f.connector, "inspect")("thread"), "thread")).toBe(false);
});

it("closing a connector cannot reopen its transport during pending shutdown", async () => {
  const f = fixture(); f.connector.close();
  await expect(handler(f.connector, "inspect")("thread")).rejects.toThrow("连接已关闭");
});
