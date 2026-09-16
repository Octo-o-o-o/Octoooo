import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { ASSISTANT_MAX_SPEECH_BYTES, ASSISTANT_TURNS_PER_MINUTE, formatAssistantSpeech } from "../src/assistant.js";
import { parseAssistantLlmConfig } from "../src/config.js";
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
  it("设备鉴权：无凭据 401，无 activity:view 为 403 forbidden，owner/source 不能用", async () => {
    const f = await boot();
    const phone = await f.pair("http-auth");
    const viewer = await f.pair("http-viewer");
    f.gateway.store.database
      .prepare("UPDATE devices SET scopes=? WHERE id=?")
      .run(JSON.stringify(["quota:view"]), viewer.id);
    const body = turnBody("查看未读事项");
    const raw = await fetch(`${f.url}/v1/assistant/turns`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Octoooo-Protocol-Version": "1.1.0" },
      body: JSON.stringify(body),
    });
    expect(raw.status).toBe(401);
    const forbidden = await f.request("/v1/assistant/turns", viewer.token, "POST", body, viewer.id);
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

  it("未配置超时变量时默认 2500ms", () => {
    expect(parseAssistantLlmConfig({
      OCTO_ASSISTANT_LLM_API_KEY: "sk-test",
      OCTO_ASSISTANT_LLM_BASE_URL: "http://127.0.0.1:9",
    })?.timeoutMs).toBe(2500);
  });
});
