import { afterEach, describe, expect, it, vi } from "vitest";
import { runCli } from "../src/cli.js";
import { sourceIdentityKey, sourceInstanceKey } from "../src/source-observations.js";
import { owner, r6Gateway, source } from "./helpers/r6-gateway.js";

const fixtures: Array<Awaited<ReturnType<typeof r6Gateway>>> = [];
afterEach(async () => {
  for (const fixture of fixtures.splice(0)) await fixture.close();
});

function io() {
  return { out: vi.fn<(value: string) => void>(), error: vi.fn<(value: string) => void>() };
}

const env = { OCTO_URL: "http://127.0.0.1:8787", OCTO_SOURCE_TOKEN: "test-source-token", OCTO_OBSERVE_HOST: "desk mac" };

describe("octo observe claude-hook", () => {
  it("把会话事件转成来源观测上报，stdout 保持为空且不携带 prompt 或工具参数", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ changed: true }), { status: 201 }));
    const output = io();
    const hook = { hook_event_name: "PreToolUse", session_id: "session-1", prompt: "private prompt", tool_input: { command: "rm -rf" }, transcript_path: "/private/t.jsonl" };
    const code = await runCli(["observe", "claude-hook", "--instance", "laptop"], env, output, fetchMock, async () => JSON.stringify(hook));
    expect(code).toBe(0);
    expect(output.out).not.toHaveBeenCalled();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://127.0.0.1:8787/v2/source-observations");
    expect(init).toMatchObject({ method: "POST", headers: expect.objectContaining({ Authorization: "Bearer test-source-token" }) });
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ source_id: "claude-code", instance_id: "laptop", host_id: "desk-mac", native_id: "session-1", status: "running" });
    expect(JSON.stringify(body)).not.toMatch(/private prompt|rm -rf|t\.jsonl/u);
  });

  it("权限请求记为待处理；不支持的事件静默忽略；缺少 source token 报错但不泄露输入", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}", { status: 201 }));
    expect(await runCli(["observe", "claude-hook"], env, io(), fetchMock, async () => JSON.stringify({ hook_event_name: "PermissionRequest", session_id: "s2" }))).toBe(0);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({ status: "needs_attention" });
    fetchMock.mockClear();
    expect(await runCli(["observe", "claude-hook"], env, io(), fetchMock, async () => JSON.stringify({ hook_event_name: "PreCompact", session_id: "s3" }))).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
    const output = io();
    expect(await runCli(["observe", "claude-hook"], { OCTO_URL: env.OCTO_URL }, output, fetchMock, async () => JSON.stringify({ hook_event_name: "Stop", session_id: "s4" }))).toBe(1);
    expect(String(output.error.mock.calls[0]?.[0])).toContain("OCTO_SOURCE_TOKEN");
  });

  it("写入真实网关后，获授权设备的助手查询把它计为进行中任务", async () => {
    const f = await r6Gateway();
    fixtures.push(f);
    let phone = await f.pair("hook-grant");
    const endpoint = new URL(f.url);
    const hookEnv = { OCTO_URL: f.url, OCTO_HOST: endpoint.hostname, OCTO_PORT: endpoint.port, OCTO_SOURCE_TOKEN: source, OCTO_OBSERVE_HOST: "desk" };
    const hookOutput = io();
    const hookCode = await runCli(["observe", "claude-hook"], hookEnv, hookOutput, fetch, async () => JSON.stringify({ hook_event_name: "UserPromptSubmit", session_id: "live-session" }));
    expect(hookCode, String(hookOutput.error.mock.calls[0]?.[0])).toBe(0);
    const key = sourceIdentityKey({ source_id: "claude-code", instance_id: "default", host_id: "desk" }, "live-session");
    expect((await f.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", { source_ids: [], activity_ids: [], source_keys: [key], include_history: false })).status).toBe(200);
    await phone.inbox.next("error");
    phone = await f.reconnect(phone.id, phone.token);
    phone.socket.send(JSON.stringify({ type: "assistant.turn", conversation_id: crypto.randomUUID(), turn_id: crypto.randomUUID(), text: "请你帮我查看当前正在进行中的任务有哪些。" }));
    expect(await phone.inbox.next("assistant.reply")).toMatchObject({ intent: "tasks.in_progress", counts: { in_progress: 1 } });
  });
});

describe("来源任务接入：octo sources list 与 octo devices query-grant", () => {
  it("列出可授权的来源身份 key；预览不写入，--apply 才替换授权，之后新会话无需再改授权", async () => {
    const f = await r6Gateway();
    fixtures.push(f);
    const endpoint = new URL(f.url);
    const base = { OCTO_URL: f.url, OCTO_HOST: endpoint.hostname, OCTO_PORT: endpoint.port };
    const ownerEnv = { ...base, OCTO_OWNER_TOKEN: owner };
    const hook = (event: string, session: string) => runCli(["observe", "claude-hook"], { ...base, OCTO_SOURCE_TOKEN: source, OCTO_OBSERVE_HOST: "desk" },
      io(), fetch, async () => JSON.stringify({ hook_event_name: event, session_id: session }));
    expect(await hook("Stop", "earlier-session")).toBe(0);

    const listed = io();
    expect(await runCli(["sources", "list"], ownerEnv, listed, fetch)).toBe(0);
    const identityKey = sourceInstanceKey({ source_id: "claude-code", instance_id: "default", host_id: "desk" });
    expect(JSON.parse(String(listed.out.mock.calls[0]?.[0]))).toEqual({
      sources: [expect.objectContaining({ source_id: "claude-code", host_id: "desk", identity_key: identityKey, tasks: { idle: 1 } })],
    });

    let phone = await f.pair("grant-cli");
    const preview = io();
    expect(await runCli(["devices", "query-grant", phone.id, "--source-key", identityKey], ownerEnv, preview, fetch)).toBe(0);
    expect(JSON.parse(String(preview.out.mock.calls[0]?.[0]))).toMatchObject({ applied: false, current: { mode: "legacy" }, planned: { source_keys: [identityKey] } });
    expect(await (await f.request(`/v1/owner/devices/${phone.id}/query-grant`, owner)).json()).toMatchObject({ authorization: { mode: "legacy" } });

    const applied = io();
    expect(await runCli(["devices", "query-grant", phone.id, "--source-key", identityKey, "--apply"], ownerEnv, applied, fetch)).toBe(0);
    expect(JSON.parse(String(applied.out.mock.calls[0]?.[0]))).toMatchObject({
      applied: true, result: { authorization: { mode: "explicit", grant: { source_keys: [identityKey] } } },
    });
    await phone.inbox.next("error");
    phone = await f.reconnect(phone.id, phone.token);
    expect(await hook("UserPromptSubmit", "new-session")).toBe(0);
    phone.socket.send(JSON.stringify({ type: "assistant.turn", conversation_id: crypto.randomUUID(), turn_id: crypto.randomUUID(), text: "请你帮我查看当前正在进行中的任务有哪些。" }));
    expect(await phone.inbox.next("assistant.reply")).toMatchObject({ intent: "tasks.in_progress", counts: { in_progress: 1, history: 0 } });
  });
});
