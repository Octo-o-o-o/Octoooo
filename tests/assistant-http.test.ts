import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { ASSISTANT_MAX_SPEECH_BYTES, ASSISTANT_TURNS_PER_MINUTE, formatAssistantSpeech } from "../src/assistant.js";
import { parseAssistantLlmConfig } from "../src/config.js";
import { usageKey } from "../src/usage-facts.js";
import { owner, r6Gateway, source } from "./helpers/r6-gateway.js";

type Fixture = Awaited<ReturnType<typeof r6Gateway>>;
const fixtures: Fixture[] = [];
const servers: Server[] = [];
afterEach(async () => {
  for (const fixture of fixtures.splice(0)) await fixture.close();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

async function boot(llm?: NonNullable<Parameters<typeof r6Gateway>[1]>["llm"]): Promise<Fixture> {
  const fixture = await r6Gateway(undefined, llm === undefined ? {} : { llm });
  fixtures.push(fixture);
  return fixture;
}

function turnBody(text: string, extras: Record<string, unknown> = {}) {
  return { conversation_id: randomUUID(), turn_id: randomUUID(), text, ...extras };
}

describe("HTTP 文本助手入口", () => {
  it("项目控制目录需要独立grant，owner接口不接受设备token，撤权即时生效", async () => {
    const f = await boot(); const phone = await f.pair("project-control-auth");
    const registration = { name: "test workspace", cwd: process.cwd(), endpoint: "ws://127.0.0.1:19999", exclusive_runtime: true };
    expect((await f.request("/v2/agent-control/projects", phone.token, "POST", registration, phone.id)).status).toBe(401);
    const created = await f.request("/v2/agent-control/projects", owner, "POST", registration);
    expect(created.status).toBe(201); const project = await created.json() as { id: string; workspace: string };
    const before = await f.request("/v2/agent-input/catalog", phone.token, "GET", undefined, phone.id);
    expect(await before.json()).toMatchObject({ protocol: "anyvia-agent-input/1", projects: [] });
    const body = { request_id: randomUUID(), project_id: project.id, workspace_revision: project.workspace, text: "不要修改文件" };
    expect((await f.request("/v2/agent-input/requests", phone.token, "POST", body, phone.id)).status).toBe(403);
    const grant = await f.request("/v2/agent-control/grants", owner, "POST", {device_id: phone.id, project_id: project.id, steer: false, expires_at: Date.now()+60000});
    expect(grant.status).toBe(200);
    const visible = await f.request("/v2/agent-input/catalog", phone.token, "GET", undefined, phone.id);
    const catalog = await visible.json() as {projects: Array<Record<string, unknown>>};
    expect(catalog.projects).toHaveLength(1); expect(catalog.projects[0]).not.toHaveProperty("cwd");
    expect((await f.request("/v2/agent-input/requests", phone.token, "POST", {...body, cwd:"/"}, phone.id)).status).toBe(400);
    await f.request("/v2/agent-control/grants", owner, "POST", {device_id:phone.id,project_id:project.id,revoke:true});
    expect((await f.request("/v2/agent-input/requests", phone.token, "POST", body, phone.id)).status).toBe(403);
    expect((await f.request("/v2/agent-control/projects", phone.token, "GET", undefined, phone.id)).status).toBe(401);
    expect((await f.request("/v2/agent-control/unknown", owner, "GET")).status).toBe(200);
    expect((await f.request("/v2/agent-control/reconcile", owner, "POST", { message_id: randomUUID(), action: "inspect" })).status).toBe(404);
  });

  it("设备鉴权：无凭据 401，仅 reply:create 为 403 forbidden，owner/source 不能用", async () => {
    const f = await boot();
    const phone = await f.pair("http-auth");
    const speaker = await f.pair("http-speaker");
    f.gateway.store.database
      .prepare("UPDATE devices SET scopes=? WHERE id=?")
      .run(JSON.stringify(["reply:create"]), speaker.id);
    const body = turnBody("查看未读事项");
    const raw = await fetch(`${f.url}/v1/assistant/turns`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Octoooo-Protocol-Version": "1.1.0" },
      body: JSON.stringify(body),
    });
    expect(raw.status).toBe(401);
    const forbidden = await f.request("/v1/assistant/turns", speaker.token, "POST", body, speaker.id);
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ error: { code: "forbidden" } });
    expect((await f.request("/v1/assistant/turns", owner, "POST", body, phone.id)).status).toBe(401);
    expect((await f.request("/v1/assistant/turns", source, "POST", body, phone.id)).status).toBe(401);
    expect((await f.request("/v1/assistant/confirmations", owner, "POST", {
      conversation_id: randomUUID(), turn_id: randomUUID(), confirmation_id: randomUUID(), option: "confirm",
    }, phone.id)).status).toBe(401);
  });

  it("HTTP 与 WS 共用会话与幂等，非法 channel 400，响应含 speech 且总耗时 < 6s", async () => {
    const f = await boot();
    const phone = await f.pair("http-share");
    const started = Date.now();
    const conversationId = randomUUID();
    const turnId = randomUUID();
    const first = await f.request("/v1/assistant/turns", phone.token, "POST", {
      conversation_id: conversationId, turn_id: turnId, text: "查看未读事项", channel: "siri",
    }, phone.id);
    expect(first.status).toBe(200);
    const reply = await first.json() as { text: string; speech?: string; replayed?: boolean };
    expect(typeof reply.speech).toBe("string");
    expect(Buffer.byteLength(reply.speech ?? "")).toBeLessThanOrEqual(ASSISTANT_MAX_SPEECH_BYTES);
    expect(reply.text).toContain("未读");
    expect(Date.now() - started).toBeLessThan(6_000);

    const replay = await f.request("/v1/assistant/turns", phone.token, "POST", {
      conversation_id: conversationId, turn_id: turnId, text: "查看未读事项",
    }, phone.id);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ text: reply.text, speech: reply.speech, replayed: true });

    const conflict = await f.request("/v1/assistant/turns", phone.token, "POST", {
      conversation_id: conversationId, turn_id: turnId, text: "我有哪些任务",
    }, phone.id);
    expect(conflict.status).toBe(200);
    expect(await conflict.json()).toMatchObject({ status: "failed", error: { code: "turn_conflict" } });

    phone.socket.send(JSON.stringify({
      type: "assistant.turn", conversation_id: conversationId, turn_id: randomUUID(), text: "第一条详细说说",
    }));
    const wsReply = await phone.inbox.next("assistant.reply");
    expect(wsReply).toMatchObject({ status: "failed", error: { code: "no_context" } });
    expect(typeof wsReply.speech).toBe("string");

    const badChannel = await f.request("/v1/assistant/turns", phone.token, "POST", {
      ...turnBody("查看未读事项"), channel: "homepod",
    }, phone.id);
    expect(badChannel.status).toBe(400);
  });

  it("turns 每设备 30 次/分钟，超出 429 且 error.code = rate_limited", async () => {
    const f = await boot();
    const phone = await f.pair("http-rate");
    for (let index = 0; index < ASSISTANT_TURNS_PER_MINUTE; index += 1) {
      const response = await f.request("/v1/assistant/turns", phone.token, "POST", turnBody("查看未读事项"), phone.id);
      expect(response.status, `turn ${index}`).toBe(200);
    }
    const limited = await f.request("/v1/assistant/turns", phone.token, "POST", turnBody("查看未读事项"), phone.id);
    expect(limited.status).toBe(429);
    expect(await limited.json()).toMatchObject({ error: { code: "rate_limited" } });
  });

  it("voice.turn 含 channel，不含 text/speech/凭据；LLM 超时回落规则并记 timeout", async () => {
    const writes: string[] = [];
    const original = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array, ...args: unknown[]) => {
      writes.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString());
      return (original as (...params: unknown[]) => boolean)(chunk, ...args);
    }) as typeof process.stdout.write;
    const llm = createServer((request, response) => {
      request.resume();
      setTimeout(() => {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ choices: [{ message: { content: '{"intent":"help"}' } }] }));
      }, 8_000);
    });
    servers.push(llm);
    await new Promise<void>((resolve) => llm.listen(0, "127.0.0.1", resolve));
    const { port } = llm.address() as { port: number };
    try {
      const f = await boot({
        baseUrl: `http://127.0.0.1:${port}`, model: "deepseek-flash", apiKey: "sk-http-timeout-secret", timeoutMs: 2500,
      });
      const phone = await f.pair("http-llm");
      const started = Date.now();
      const response = await f.request("/v1/assistant/turns", phone.token, "POST", {
        ...turnBody("查看未读事项"), channel: "shortcuts",
      }, phone.id);
      expect(response.status).toBe(200);
      expect(Date.now() - started).toBeLessThan(6_000);
      const reply = await response.json() as { intent: string; speech?: string; text: string };
      expect(reply.intent).toBe("activities.unread");
      const lines = writes.filter((line) => line.includes("voice.turn"));
      expect(lines.length).toBeGreaterThan(0);
      const joined = lines.join("");
      expect(joined).toContain("\"channel\":\"shortcuts\"");
      expect(joined).toContain("\"llm_reason\":\"timeout\"");
      expect(joined).not.toContain("查看未读事项");
      expect(joined).not.toContain(reply.text);
      expect(joined).not.toContain(reply.speech ?? "___missing_speech___");
      expect(joined).not.toContain(phone.token);
      expect(joined).not.toContain("sk-http-timeout-secret");
    } finally {
      process.stdout.write = original;
    }
  });

  it("Assistant unread query does not acknowledge delivery; HTTP inbox records it once", async () => {
    const f = await boot();
    const phone = await f.pair("readonly-query");
    phone.socket.terminate();
    await new Promise<void>(resolve => phone.socket.once("close", () => resolve()));
    expect((await f.request("/v1/events", source, "POST", { title: "只读查询事项", body: "正文" })).status).toBe(201);
    const activity = f.gateway.store.listActivities(false).find(item => item.title === "只读查询事项")!;
    const before = f.gateway.store.getActivity(activity.id)!.deliveries;
    const events = f.gateway.store.database.prepare("SELECT count(*) AS n FROM events").get();
    const response = await f.request("/v1/assistant/turns", phone.token, "POST", turnBody("查看未读事项"), phone.id);
    expect(response.status).toBe(200);
    expect(f.gateway.store.getActivity(activity.id)!.deliveries).toEqual(before);
    expect(f.gateway.store.database.prepare("SELECT count(*) AS n FROM events").get()).toEqual(events);
    expect((await f.request("/v1/activities", phone.token, "GET", undefined, phone.id)).status).toBe(200);
    expect(f.gateway.store.getActivity(activity.id)!.deliveries.find(item => item.surface_id === phone.id)?.status).toBe("delivered");
    const after = f.gateway.store.database.prepare("SELECT count(*) AS n FROM events").get();
    expect((await f.request("/v1/activities", phone.token, "GET", undefined, phone.id)).status).toBe(200);
    expect(f.gateway.store.database.prepare("SELECT count(*) AS n FROM events").get()).toEqual(after);
  });

  it("HTTP 确认走同一 HITL，speech 跟 action_result", async () => {
    const f = await boot();
    const phone = await f.pair("http-hitl");
    const created = await f.request("/v1/events", source, "POST", { title: "HTTP 确认事项", body: "正文" });
    expect(created.status).toBe(201);
    const listed = await f.request("/v1/assistant/turns", phone.token, "POST", turnBody("查看未读事项"), phone.id);
    expect(listed.status).toBe(200);
    const ask = await f.request("/v1/assistant/turns", phone.token, "POST", {
      conversation_id: ((await listed.json()) as { conversation_id: string }).conversation_id,
      turn_id: randomUUID(),
      text: "把第一条标为已读",
      channel: "watch-siri",
    }, phone.id);
    expect(ask.status).toBe(200);
    const pending = await ask.json() as {
      status: string; conversation_id: string; turn_id: string; speech?: string;
      confirmation: { id: string };
    };
    expect(pending).toMatchObject({ status: "needs_confirmation" });
    expect(pending.speech).toContain("标为已读");
    const confirmed = await f.request("/v1/assistant/confirmations", phone.token, "POST", {
      conversation_id: pending.conversation_id, turn_id: pending.turn_id,
      confirmation_id: pending.confirmation.id, option: "confirm",
    }, phone.id);
    expect(confirmed.status).toBe(200);
    expect(await confirmed.json()).toMatchObject({ status: "executed", speech: expect.stringContaining("已标为已读") });
  });

  it("quota:view 可问用量；仅 activity:view 不能看窗口；quota-only 问未读不泄露事项", async () => {
    const f = await boot();
    const quota = await f.pair("http-quota");
    const tasks = await f.pair("http-tasks", ["activity:view"]);
    f.gateway.store.database
      .prepare("UPDATE devices SET scopes=? WHERE id=?")
      .run(JSON.stringify(["quota:view"]), quota.id);
    const secretTitle = "机密事项标题-quota-only";
    expect((await f.request("/v1/events", source, "POST", { title: secretTitle, body: "不应泄露" })).status).toBe(201);
    const observedAt = new Date().toISOString();
    const fact = {
      provider: "codex", account: "private@example.com", window: "5h", metric: "used_percent",
      observed_at: observedAt, value: 42, resets_at: null, window_minutes: 300,
    };
    expect((await f.request("/v2/aindle/usage", source, "POST", fact)).status).toBe(200);

    const usage = await f.request("/v1/assistant/turns", quota.token, "POST", {
      ...turnBody("查看用量"), channel: "siri",
    }, quota.id);
    expect(usage.status).toBe(200);
    const reply = await usage.json() as { status: string; intent: string; speech?: string; text: string; conversation_id: string };
    expect(reply).toMatchObject({ status: "completed", intent: "usage.overview" });
    expect(reply.speech).toContain("已用 42%");
    expect(reply.text).toContain("已用 42%");
    expect(reply.speech).not.toContain("private@example.com");
    expect(reply.text).not.toContain("private@example.com");
    expect(reply.text).not.toContain(secretTitle);

    const unread = await f.request("/v1/assistant/turns", quota.token, "POST", {
      conversation_id: reply.conversation_id, turn_id: randomUUID(), text: "查看未读事项",
    }, quota.id);
    expect(unread.status).toBe(200);
    const unreadBody = await unread.json() as { status: string; error?: { code: string }; text: string; speech?: string };
    expect(unreadBody).toMatchObject({ status: "failed", error: { code: "forbidden" } });
    expect(JSON.stringify(unreadBody)).not.toContain(secretTitle);
    expect(JSON.stringify(unreadBody)).not.toContain("不应泄露");

    const noQuota = await f.request("/v1/assistant/turns", tasks.token, "POST", turnBody("查看用量"), tasks.id);
    expect(noQuota.status).toBe(200);
    const denied = await noQuota.json() as { status: string; error?: { code: string }; text: string };
    expect(denied).toMatchObject({ status: "failed", error: { code: "forbidden" } });
    expect(denied.text).toContain("用量");
    expect(JSON.stringify(denied)).not.toContain("已用 42");
    expect(JSON.stringify(denied)).not.toContain("private@example.com");
  });

  it("legacy 可见全部用量；explicit 只见授权 key；详情可念；对用量 mark_read 失败", async () => {
    const f = await boot();
    const phone = await f.pair("http-usage-grant");
    const now = new Date().toISOString();
    const visible = {
      provider: "codex", account: "ok@example.com", window: "5h", metric: "used_percent",
      observed_at: now, value: 18, resets_at: null, window_minutes: 300,
    };
    const hidden = {
      provider: "claude", account: "hidden@example.com", window: "weekly", metric: "used_percent",
      observed_at: now, value: 77, resets_at: null, window_minutes: 10_080,
    };
    expect((await f.request("/v2/aindle/usage", source, "POST", visible)).status).toBe(200);
    expect((await f.request("/v2/aindle/usage", source, "POST", hidden)).status).toBe(200);

    const all = await f.request("/v1/assistant/turns", phone.token, "POST", turnBody("查看用量"), phone.id);
    expect(all.status).toBe(200);
    const allBody = await all.json() as { text: string; speech?: string };
    expect(allBody.text).toContain("已用 18%");
    expect(allBody.text).toContain("已用 77%");
    expect(allBody.text).not.toContain("ok@example.com");
    expect(allBody.text).not.toContain("hidden@example.com");

    const key = usageKey({ provider: "codex", account: "ok@example.com", window: "5h", metric: "used_percent" });
    expect((await f.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", {
      source_ids: [], activity_ids: [], source_keys: [key], include_history: false,
    })).status).toBe(200);

    const listed = await f.request("/v1/assistant/turns", phone.token, "POST", turnBody("查看用量"), phone.id);
    expect(listed.status).toBe(200);
    const body = await listed.json() as { text: string; speech?: string; conversation_id: string };
    expect(body.text).toContain("已用 18%");
    expect(body.speech).toContain("已用 18%");
    expect(body.text).not.toContain("77");
    expect(body.text).not.toContain("hidden@example.com");

    const detail = await f.request("/v1/assistant/turns", phone.token, "POST", {
      conversation_id: body.conversation_id, turn_id: randomUUID(), text: "第一条详细说说",
    }, phone.id);
    expect(detail.status).toBe(200);
    const detailBody = await detail.json() as { intent: string; text: string; speech?: string };
    expect(detailBody.intent).toBe("item.detail");
    expect(detailBody.text).toContain("Codex");
    expect(detailBody.text).toContain("5h");
    expect(detailBody.text).toContain("账号：ok");
    expect(detailBody.text).not.toContain("受限账号");
    expect(detailBody.text).not.toContain("ok@example.com");
    expect(detailBody.speech).toContain("已用 18%");
    expect(detailBody.speech).not.toContain("ok@example.com");

    const mark = await f.request("/v1/assistant/turns", phone.token, "POST", {
      conversation_id: body.conversation_id, turn_id: randomUUID(), text: "把第一条标为已读",
    }, phone.id);
    expect(mark.status).toBe(200);
    expect(await mark.json()).toMatchObject({ status: "failed", error: { code: "unsupported_target" } });

    expect((await f.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", {
      source_ids: [], activity_ids: [], source_keys: [], include_history: false,
    })).status).toBe(200);
    const empty = await f.request("/v1/assistant/turns", phone.token, "POST", turnBody("Codex 额度怎么样"), phone.id);
    expect(empty.status).toBe(200);
    expect(await empty.json()).toMatchObject({
      status: "completed", intent: "usage.overview", text: "授权范围内暂无用量采样。",
    });
  });
});

describe("speech 格式化与 LLM 默认超时", () => {
  it("列表最多念 3 项并收尾余数，且不超过 300 字节", () => {
    const speech = formatAssistantSpeech({
      status: "completed", intent: "tasks.in_progress", text: "屏幕用长文案不应直接当口语",
      items: [
        { ref: 1, kind: "task", title: "任务甲", status: "running", source: "codex", at: "2026-09-16T00:00:00Z" },
        { ref: 2, kind: "task", title: "任务乙", status: "running", source: "codex", at: "2026-09-16T00:00:00Z" },
        { ref: 3, kind: "task", title: "任务丙", status: "running", source: "codex", at: "2026-09-16T00:00:00Z" },
        { ref: 4, kind: "task", title: "任务丁", status: "running", source: "codex", at: "2026-09-16T00:00:00Z" },
        { ref: 5, kind: "task", title: "任务戊", status: "running", source: "codex", at: "2026-09-16T00:00:00Z" },
      ],
      counts: { in_progress: 5, in_progress_stale: 0 },
    });
    expect(speech).toContain("任务甲");
    expect(speech).toContain("任务丙");
    expect(speech).not.toContain("任务丁");
    expect(speech).toContain("还有 2 项没念");
    expect(Buffer.byteLength(speech)).toBeLessThanOrEqual(ASSISTANT_MAX_SPEECH_BYTES);
  });

  it("用量列表最多念 3 项，空列表不区分 grant 与无观测", () => {
    const speech = formatAssistantSpeech({
      status: "completed", intent: "usage.overview", text: "屏幕长文案",
      items: [
        { ref: 1, kind: "usage", title: "Codex 5h 已用 10%", status: "fresh", source: "codex", at: "2026-09-16T00:00:00Z" },
        { ref: 2, kind: "usage", title: "Claude weekly 已用 20%", status: "fresh", source: "claude", at: "2026-09-16T00:00:00Z" },
        { ref: 3, kind: "usage", title: "Cursor 5h 已用 30%", status: "stale", source: "cursor", at: "2026-09-16T00:00:00Z" },
        { ref: 4, kind: "usage", title: "OpenAI 5h 已用 40%", status: "fresh", source: "openai", at: "2026-09-16T00:00:00Z" },
      ],
      counts: { usage: 4, usage_stale: 1 },
    });
    expect(speech).toContain("Codex 5h");
    expect(speech).toContain("Cursor 5h");
    expect(speech).not.toContain("OpenAI");
    expect(speech).toContain("还有 1 项没念");
    expect(speech).toContain("其中 1 项是旧采样");
    expect(Buffer.byteLength(speech)).toBeLessThanOrEqual(ASSISTANT_MAX_SPEECH_BYTES);
    expect(formatAssistantSpeech({
      status: "completed", intent: "usage.overview", text: "授权范围内暂无用量采样。",
      counts: { usage: 0, usage_stale: 0 }, items: [],
    })).toBe("授权范围内暂无用量采样。");
  });

  it("未配置超时变量时默认 2500ms", () => {
    expect(parseAssistantLlmConfig({
      OCTO_ASSISTANT_LLM_API_KEY: "sk-test",
      OCTO_ASSISTANT_LLM_BASE_URL: "http://127.0.0.1:9",
    })?.timeoutMs).toBe(2500);
  });
});
