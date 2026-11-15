import { mkdtempSync, readFileSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { agentHookObservation } from "../src/adapters/agent-hooks.js";
import { runCli } from "../src/cli.js";
import { sourceInstanceKey } from "../src/source-observations.js";
import { owner, r6Gateway, source } from "./helpers/r6-gateway.js";

const fixtures: Array<Awaited<ReturnType<typeof r6Gateway>>> = [];
const directories: string[] = [];
afterEach(async () => {
  for (const fixture of fixtures.splice(0)) await fixture.close();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function io() {
  return { out: vi.fn<(value: string) => void>(), error: vi.fn<(value: string) => void>() };
}

const at = "2026-09-14T12:00:00.000Z";
const codex = { source_id: "codex", instance_id: "default", host_id: "desk" };
const cursor = { source_id: "cursor", instance_id: "default", host_id: "desk" };
const antigravity = { source_id: "antigravity", instance_id: "default", host_id: "desk" };

describe("Codex / Cursor / Antigravity hook 观测映射", () => {
  it("Codex 事件名不分大小写与下划线，会话标识可回落 thread_id；私有字段不进观测", () => {
    const running = agentHookObservation("codex", codex, { hook_event_name: "UserPromptSubmit", session_id: "s-1", prompt: "secret prompt", cwd: "/secret" }, at, "e1");
    expect(running).toMatchObject({ source_id: "codex", native_id: "s-1", status: "running", title: "Codex 任务" });
    expect(JSON.stringify(running)).not.toContain("secret");
    expect(agentHookObservation("codex", codex, { hook_event_name: "permission_request", thread_id: "t-1" }, at, "e2")).toMatchObject({ native_id: "t-1", status: "needs_attention" });
    expect(agentHookObservation("codex", codex, { hook_event_name: "Stop", session_id: "s-1" }, at, "e3").status).toBe("idle");
    expect(agentHookObservation("codex", codex, { hook_event_name: "SessionEnd", session_id: "s-1" }, at, "e4").status).toBe("unknown");
    expect(() => agentHookObservation("codex", codex, { hook_event_name: "PreCompact", session_id: "s-1" }, at, "e5")).toThrow(/事件不受支持/u);
    expect(() => agentHookObservation("codex", codex, { hook_event_name: "constructor", session_id: "s-1" }, at, "e6")).toThrow(/事件不受支持/u);
    expect(() => agentHookObservation("codex", cursor, { hook_event_name: "Stop", session_id: "s-1" }, at, "e7")).toThrow();
  });

  it("Cursor 提交即进行中，stop 按结束状态区分本轮结束与失败", () => {
    expect(agentHookObservation("cursor", cursor, { hook_event_name: "beforeSubmitPrompt", conversation_id: "c-1", prompt: "secret" }, at, "e1"))
      .toMatchObject({ native_id: "c-1", status: "running", title: "Cursor 任务" });
    expect(agentHookObservation("cursor", cursor, { hook_event_name: "stop", conversation_id: "c-1", status: "completed" }, at, "e2").status).toBe("idle");
    expect(agentHookObservation("cursor", cursor, { hook_event_name: "stop", conversation_id: "c-1", status: "aborted" }, at, "e3").status).toBe("idle");
    expect(agentHookObservation("cursor", cursor, { hook_event_name: "stop", conversation_id: "c-1", status: "error" }, at, "e4")).toMatchObject({ status: "failed", reason: "source_failure" });
    expect(() => agentHookObservation("cursor", cursor, { hook_event_name: "afterFileEdit", conversation_id: "c-1" }, at, "e5")).toThrow(/事件不受支持/u);
  });

  it("Antigravity 兼容 camelCase hookEventName、ask_question 提问提醒与子会话标识", () => {
    const started = agentHookObservation("antigravity", antigravity, {
      hookEventName: "PreInvocation", conversationId: "ag-child", parentConversationId: "ag-root",
      lastUserInput: "secret prompt", workspacePaths: ["/secret/path"],
    }, at, "ag-1");
    expect(started).toMatchObject({
      source_id: "antigravity", native_id: "ag-child", parent_native_id: "ag-root",
      status: "running", title: "Antigravity 任务",
    });
    expect(JSON.stringify(started)).not.toContain("secret");

    const asking = agentHookObservation("antigravity", antigravity, {
      hookEventName: "PreToolUse", conversationId: "ag-child",
      toolCall: { id: "call-q1", name: "ask_question", args: { questions: ["secret?"] } },
    }, at, "ag-2");
    expect(asking).toMatchObject({
      status: "needs_attention",
      attention: { kind: "question", phase: "observed", tool_use_id: "call-q1" },
    });
    expect(JSON.stringify(asking)).not.toContain("secret?");

    const answered = agentHookObservation("antigravity", antigravity, {
      hookEventName: "PostToolUse", conversationId: "ag-child",
      toolCall: { id: "call-q1", name: "ask_question" },
    }, at, "ag-3");
    expect(answered).toMatchObject({
      status: "running",
      attention: { kind: "question", phase: "ended", tool_use_id: "call-q1" },
    });

    expect(agentHookObservation("antigravity", antigravity, {
      hookEventName: "Stop", conversationId: "ag-child", fullyIdle: false,
    }, at, "ag-4").status).toBe("running");
    expect(agentHookObservation("antigravity", antigravity, {
      hookEventName: "Stop", conversationId: "ag-child", fullyIdle: true, terminationReason: "AGENT_DONE",
    }, at, "ag-5").status).toBe("idle");
    expect(agentHookObservation("antigravity", antigravity, {
      hookEventName: "Stop", conversationId: "ag-child", terminationReason: "ERROR",
    }, at, "ag-6")).toMatchObject({ status: "failed", reason: "source_failure" });
  });
});

describe("octo observe codex-hook / cursor-hook / antigravity-hook", () => {
  it("写入真实网关后，获授权设备把各来源的进行中任务都计入；诊断只记事件名与字段名", async () => {
    const f = await r6Gateway();
    fixtures.push(f);
    let phone = await f.pair("agent-hooks");
    const grant = { source_ids: [], activity_ids: [], source_keys: [sourceInstanceKey(codex), sourceInstanceKey(cursor), sourceInstanceKey(antigravity)], include_history: false };
    expect((await f.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", grant)).status).toBe(200);
    await phone.inbox.next("error");
    phone = await f.reconnect(phone.id, phone.token);

    const endpoint = new URL(f.url);
    const directory = mkdtempSync(join(tmpdir(), "octo-hook-diag-"));
    directories.push(directory);
    const diag = join(directory, "diag.jsonl");
    const env = { OCTO_URL: f.url, OCTO_HOST: endpoint.hostname, OCTO_PORT: endpoint.port, OCTO_SOURCE_TOKEN: source, OCTO_OBSERVE_HOST: "desk", OCTO_OBSERVE_DIAG: diag };
    const run = async (adapter: string, payload: Record<string, unknown>) => {
      const output = io();
      const code = await runCli(["observe", adapter], env, output, fetch, async () => JSON.stringify(payload));
      expect(output.out).not.toHaveBeenCalled();
      return code;
    };
    expect(await run("codex-hook", { hook_event_name: "UserPromptSubmit", session_id: "codex-live", prompt: "private prompt" })).toBe(0);
    expect(await run("cursor-hook", { hook_event_name: "beforeSubmitPrompt", conversation_id: "cursor-live", prompt: "private prompt" })).toBe(0);
    expect(await run("antigravity-hook", { hookEventName: "PreInvocation", conversationId: "ag-live", lastUserInput: "private prompt" })).toBe(0);
    expect(await run("antigravity-hook", { hookEventName: "UnsupportedHookEvent", conversationId: "ag-live", lastUserInput: "private prompt" })).toBe(0);
    expect(await run("cursor-hook", { hook_event_name: "afterFileEdit", conversation_id: "cursor-live", file_path: "/private/file" })).toBe(0);
    expect(await run("codex-hook", { hook_event_name: "Stop", unexpected_id: "private value" })).toBe(1);
    const diagnostics = readFileSync(diag, "utf8");
    expect(diagnostics).toContain("afterFileEdit");
    expect(diagnostics).toContain("UnsupportedHookEvent");
    expect(diagnostics).toContain("unexpected_id");
    expect(diagnostics).not.toMatch(/private|cursor-live|ag-live/u);

    phone.socket.send(JSON.stringify({ type: "assistant.turn", conversation_id: crypto.randomUUID(), turn_id: crypto.randomUUID(), text: "请你帮我查看当前正在进行中的任务有哪些。" }));
    expect(await phone.inbox.next("assistant.reply")).toMatchObject({
      intent: "tasks.in_progress", counts: { in_progress: 3 }, scope: { reporting_sources: expect.arrayContaining(["Codex", "Cursor", "Antigravity"]) },
    });
  });
});
