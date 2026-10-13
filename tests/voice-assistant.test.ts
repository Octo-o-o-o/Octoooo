import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sourceIdentityKey, sourceInstanceKey, type ObservationInput } from "../src/source-observations.js";
import { owner, r6Gateway, source } from "./helpers/r6-gateway.js";

type Fixture = Awaited<ReturnType<typeof r6Gateway>>;
type Phone = Awaited<ReturnType<Fixture["pair"]>>;
const fixtures: Fixture[] = [];
const directories: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const f of fixtures.splice(0)) await f.close();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const QUESTION = "请你帮我查看当前正在进行中的任务有哪些。";

// 测试替身 STT 只用于自动化契约，不代表真实识别验收
function echoStt(text: string) {
  return { command: `${JSON.stringify(process.execPath)} -e ${JSON.stringify(`console.log(${JSON.stringify(text)})`)} {wav}`, timeoutMs: 10_000 };
}

function tone(bytes: number, amplitude = 8_000): string {
  const pcm = Buffer.alloc(bytes - (bytes % 2));
  for (let index = 0; index < pcm.length / 2; index += 1) {
    pcm.writeInt16LE(Math.round(amplitude * Math.sin((index / 16_000) * 2 * Math.PI * 440)), index * 2);
  }
  return pcm.toString("base64");
}

async function boot(stt?: { command: string; timeoutMs: number }): Promise<Fixture> {
  const fixture = await r6Gateway(stt);
  fixtures.push(fixture);
  return fixture;
}

function send(phone: Phone, message: Record<string, unknown>): void {
  phone.socket.send(JSON.stringify(message));
}

async function nextMatching(phone: Phone, type: string, predicate: (message: Record<string, unknown>) => boolean): Promise<Record<string, unknown>> {
  for (;;) {
    const message = await phone.inbox.next(type);
    if (predicate(message)) return message;
  }
}

async function turn(phone: Phone, text: string, conversationId: string = randomUUID(), turnId: string = randomUUID()) {
  send(phone, { type: "assistant.turn", conversation_id: conversationId, turn_id: turnId, text });
  const reply = await nextMatching(phone, "assistant.reply", (message) => message.turn_id === turnId);
  return { conversationId, turnId, reply };
}

async function postActivity(f: Fixture, phone: Phone, title: string): Promise<string> {
  const response = await f.request("/v1/events", source, "POST", { title, body: `${title} 正文` });
  expect(response.status).toBe(201);
  const { activity } = await response.json() as { activity: { id: string } };
  await nextMatching(phone, "activity.created", (message) => (message.activity as { id: string }).id === activity.id);
  return activity.id;
}

function observation(nativeId: string, status: ObservationInput["status"], observedAt: string, title = "private task title"): ObservationInput {
  return {
    schema_version: "1.2.0", source_id: "claude-code", instance_id: "desk", host_id: "mac", native_id: nativeId,
    source_observed_at: observedAt, observation_id: `${nativeId}-${status}-${Date.parse(observedAt)}`, status, capability: "observe",
    availability: "healthy", reason: null, title,
  };
}

describe("assistant.status 分维度协商", () => {
  it("服务配置、设备权限与音频兼容分开表达；HTTP 诊断不暴露完整命令", async () => {
    const f = await boot();
    const phone = await f.pair("status-phone");
    const requestId = randomUUID();
    send(phone, { type: "assistant.status", request_id: requestId, audio: { codecs: ["pcm-s16le"], sample_rates: [16000], channels: [1], streaming: true, max_duration_ms: 15000 } });
    const status = await phone.inbox.next("assistant.status");
    expect(status).toMatchObject({
      request_id: requestId,
      protocol: "octoooo-assistant/1",
      service: { stt: { state: "unconfigured" }, assistant: { state: "ready" } },
      permissions: { voice_input: true, assistant_query: true, activity_actions: true, task_sources: "not_granted" },
      audio: { compatible: true, selected: { codec: "pcm-s16le", sample_rate: 16000, channels: 1, max_duration_ms: 15000 }, min_duration_ms: 300 },
    });
    send(phone, { type: "assistant.status", audio: { codecs: ["opus"], sample_rates: [16000], channels: [1] } });
    expect(await phone.inbox.next("assistant.status")).toMatchObject({ audio: { compatible: false, reason: "codec" } });
    send(phone, { type: "assistant.status", voice: true });
    expect((await phone.inbox.next("error")).error).toContain("未知字段");

    const viewer = await f.pair("status-viewer", ["activity:view"]);
    send(viewer, { type: "assistant.status" });
    expect(await viewer.inbox.next("assistant.status")).toMatchObject({ permissions: { voice_input: false, activity_actions: false, assistant_query: true } });

    const deviceHttp = await f.request("/v1/assistant/status", phone.token, "GET", undefined, phone.id);
    expect(deviceHttp.status).toBe(200);
    expect(await deviceHttp.json()).toMatchObject({ permissions: { voice_input: true } });
    expect((await f.request("/v1/assistant/status", "wrong-token-0123456789abcdef")).status).toBe(401);

    const secretStt = await boot({ command: "/opt/tools/whisper-cli -m /private/model.bin --api-key SECRET_VALUE -f {wav}", timeoutMs: 1000 });
    const ownerStatus = await (await secretStt.request("/v1/assistant/status", owner)).json() as Record<string, unknown>;
    expect(ownerStatus).toMatchObject({ stt: { configured: true, executable: "whisper-cli", placeholder: true } });
    expect(JSON.stringify(ownerStatus)).not.toContain("SECRET_VALUE");
    expect(JSON.stringify(ownerStatus)).not.toContain("/private/model.bin");
  });
});

describe("进行中任务查询使用真实授权数据", () => {
  it("未授权来源任务时如实说明，未读事项不当作任务", async () => {
    const f = await boot();
    const phone = await f.pair("tasks-legacy");
    await postActivity(f, phone, "未读一");
    await postActivity(f, phone, "未读二");
    const { reply } = await turn(phone, QUESTION);
    expect(reply).toMatchObject({
      status: "completed", intent: "tasks.in_progress",
      scope: { task_sources: "not_granted", unread_activities: 2 }, counts: { unread: 2 }, items: [],
    });
    expect(String(reply.text)).toContain("没有获授权查看来源任务");
    expect(String(reply.text)).not.toMatch(/当前有 \d+ 项任务正在进行/u);
  });

  it("授权后区分进行中、观测过期、待处理与历史；空结果如实回答", async () => {
    const f = await boot();
    let phone = await f.pair("tasks-granted");
    const now = Date.now();
    const inputs = [
      observation("s-running", "running", new Date(now - 30_000).toISOString()),
      observation("s-stale", "running", new Date(now - 10 * 60_000).toISOString()),
      observation("s-attention", "needs_attention", new Date(now - 60_000).toISOString()),
      observation("s-done", "completed", new Date(now - 120_000).toISOString()),
    ];
    for (const input of inputs) expect((await f.request("/v2/source-observations", source, "POST", input)).status).toBe(201);
    const grant = { source_ids: [], activity_ids: [], source_keys: inputs.map((input) => sourceIdentityKey(input, input.native_id)), include_history: false };
    expect((await f.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", grant)).status).toBe(200);
    await phone.inbox.next("error");
    phone = await f.reconnect(phone.id, phone.token);

    const { reply, conversationId } = await turn(phone, QUESTION);
    expect(reply).toMatchObject({
      status: "completed", intent: "tasks.in_progress", scope: { task_sources: "granted" },
      counts: { in_progress: 1, in_progress_stale: 1, needs_attention: 1, history: 1, unread: 0 },
    });
    expect(reply.items).toEqual([
      expect.objectContaining({ ref: 1, kind: "task", status: "running", source: "claude-code" }),
      expect.objectContaining({ ref: 2, kind: "task", status: "running", stale: true }),
    ]);
    expect(String(reply.text)).toContain("当前有 1 项任务正在进行");
    expect(String(reply.text)).toContain("观测已过期");
    expect(String(reply.text)).toContain("private task title");

    const attention = await turn(phone, "需要我处理的任务", conversationId);
    expect(attention.reply).toMatchObject({ intent: "tasks.needs_attention", counts: { needs_attention: 1 } });
    const history = await turn(phone, "最近完成的任务", conversationId);
    expect(String(history.reply.text)).toContain("已完成");
    const detail = await turn(phone, "第一个详细说说", conversationId);
    expect(String(detail.reply.text)).toContain("已完成");

    const emptyGrant = { ...grant, source_keys: [grant.source_keys[3]!] };
    expect((await f.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", emptyGrant)).status).toBe(200);
    await phone.inbox.next("error");
    phone = await f.reconnect(phone.id, phone.token);
    const empty = await turn(phone, QUESTION);
    expect(empty.reply).toMatchObject({ counts: { in_progress: 0, in_progress_stale: 0 }, items: [] });
    expect(String(empty.reply.text)).toContain("当前没有确认正在进行中的任务");
  });

  it("按来源身份授权覆盖授权后才出现的任务；已授权但来源从未上报时不说成没有任务", async () => {
    const f = await boot();
    let phone = await f.pair("tasks-identity");
    const identity = { source_id: "claude-code", instance_id: "desk", host_id: "mac" };
    const grant = { source_ids: [], activity_ids: [], source_keys: [sourceInstanceKey(identity)], include_history: false };
    expect((await f.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", grant)).status).toBe(200);
    await phone.inbox.next("error");
    phone = await f.reconnect(phone.id, phone.token);

    const before = await turn(phone, QUESTION);
    expect(before.reply).toMatchObject({
      status: "completed", intent: "tasks.in_progress",
      scope: { task_sources: "granted", reporting_sources: [] }, counts: { unread: 0 }, items: [],
    });
    expect(before.reply.counts).not.toHaveProperty("in_progress");
    expect(String(before.reply.text)).toContain("还没有上报过任务状态");
    expect(String(before.reply.text)).not.toContain("没有确认正在进行中的任务");

    const now = new Date().toISOString();
    expect((await f.request("/v2/source-observations", source, "POST", observation("after-grant", "running", now))).status).toBe(201);
    expect((await f.request("/v2/source-observations", source, "POST", { ...observation("other-host", "running", now), host_id: "other-mac" })).status).toBe(201);
    const visible = await (await f.request("/v2/source-observations", phone.token, "GET", undefined, phone.id)).json() as { observations: unknown[] };
    expect(visible.observations).toHaveLength(1);

    const after = await turn(phone, QUESTION);
    expect(after.reply).toMatchObject({ scope: { task_sources: "granted", reporting_sources: ["Claude Code"] }, counts: { in_progress: 1 } });
    expect(String(after.reply.text)).toContain("当前有 1 项任务正在进行");
    expect(String(after.reply.text)).toContain("Claude Code");
  });
});

describe("语音助手音频链路", () => {
  it("只读设备可走助手音频，不能走回发草稿音频", async () => {
    const f = await boot(echoStt(QUESTION));
    const screen = await f.pair("voice-display", ["activity:view", "activity:read", "quota:view"]);
    const audioId = randomUUID();
    const conversationId = randomUUID();
    const turnId = randomUUID();
    send(screen, { type: "audio.begin", audio_id: audioId, codec: "pcm-s16le", sample_rate: 16000, channels: 1, duration_ms: 15000, conversation_id: conversationId, turn_id: turnId });
    send(screen, { type: "audio.chunk", audio_id: audioId, seq: 0, data: tone(16000) });
    send(screen, { type: "audio.end", audio_id: audioId });
    expect(await screen.inbox.next("audio.accepted")).toMatchObject({ audio_id: audioId, bytes: 16000, conversation_id: conversationId, turn_id: turnId });
    expect(await screen.inbox.next("audio.result")).toMatchObject({ audio_id: audioId, status: "recognized", text: QUESTION, conversation_id: conversationId, turn_id: turnId });
    expect(await screen.inbox.next("assistant.reply")).toMatchObject({ conversation_id: conversationId, turn_id: turnId, intent: "tasks.in_progress" });
    expect(await (await f.request("/v1/test-inbox", owner)).json()).toMatchObject({ replies: [] });
    send(screen, { type: "audio.begin", audio_id: randomUUID(), codec: "pcm-s16le", sample_rate: 16000, channels: 1, duration_ms: 1000 });
    expect(String((await screen.inbox.next("error")).error)).toContain("reply:create");
  });

  it("识别文本进入助手而不是 test-inbox，终态按 audio_id/turn_id 关联", async () => {
    const f = await boot(echoStt(QUESTION));
    const phone = await f.pair("voice-happy");
    const audioId = randomUUID();
    const conversationId = randomUUID();
    const turnId = randomUUID();
    send(phone, { type: "audio.begin", audio_id: audioId, codec: "pcm-s16le", sample_rate: 16000, channels: 1, duration_ms: 15000, conversation_id: conversationId, turn_id: turnId });
    for (let seq = 0; seq < 5; seq += 1) send(phone, { type: "audio.chunk", audio_id: audioId, seq, data: tone(3200) });
    send(phone, { type: "audio.end", audio_id: audioId });
    expect(await phone.inbox.next("audio.accepted")).toMatchObject({ audio_id: audioId, bytes: 16000, conversation_id: conversationId, turn_id: turnId });
    expect(await phone.inbox.next("audio.result")).toMatchObject({ audio_id: audioId, status: "recognized", text: QUESTION, conversation_id: conversationId, turn_id: turnId });
    expect(await phone.inbox.next("assistant.reply")).toMatchObject({ conversation_id: conversationId, turn_id: turnId, intent: "tasks.in_progress" });
    expect(await (await f.request("/v1/test-inbox", owner)).json()).toMatchObject({ replies: [] });
    expect(phone.inbox.messages.some((message) => message.type === "reply.accepted")).toBe(false);
  });

  it("过短、静音、超过声明时长、非法组合与取消都有明确终态", async () => {
    const f = await boot(echoStt("不应识别"));
    const phone = await f.pair("voice-edges");
    const begin = (extra: Record<string, unknown> = {}) => {
      const audioId = randomUUID();
      send(phone, { type: "audio.begin", audio_id: audioId, codec: "pcm-s16le", sample_rate: 16000, channels: 1, duration_ms: 15000, conversation_id: randomUUID(), turn_id: randomUUID(), ...extra });
      return audioId;
    };
    const result = (audioId: string) => nextMatching(phone, "audio.result", (message) => message.audio_id === audioId);

    const short = begin();
    send(phone, { type: "audio.chunk", audio_id: short, seq: 0, data: tone(4800) });
    send(phone, { type: "audio.end", audio_id: short });
    expect(await result(short)).toMatchObject({ status: "failed", code: "too_short" });

    const silent = begin();
    send(phone, { type: "audio.chunk", audio_id: silent, seq: 0, data: Buffer.alloc(16000).toString("base64") });
    send(phone, { type: "audio.end", audio_id: silent });
    expect(await result(silent)).toMatchObject({ status: "failed", code: "silent" });

    const long = begin({ duration_ms: 400 });
    send(phone, { type: "audio.chunk", audio_id: long, seq: 0, data: tone(24000) });
    send(phone, { type: "audio.chunk", audio_id: long, seq: 1, data: tone(24000) });
    send(phone, { type: "audio.end", audio_id: long });
    expect(await result(long)).toMatchObject({ status: "failed", code: "too_long" });

    const cancelled = begin();
    send(phone, { type: "audio.chunk", audio_id: cancelled, seq: 0, data: tone(16000) });
    send(phone, { type: "audio.cancel", audio_id: cancelled });
    expect(await result(cancelled)).toMatchObject({ status: "cancelled", code: "cancelled" });
    send(phone, { type: "audio.end", audio_id: cancelled });
    expect(await result(cancelled)).toMatchObject({ status: "failed", code: "session_missing" });
    const unknown = randomUUID();
    send(phone, { type: "audio.cancel", audio_id: unknown });
    expect(await result(unknown)).toMatchObject({ status: "cancelled", code: "not_found" });

    begin({ submit: true });
    expect((await phone.inbox.next("error")).error).toContain("助手语音");
    send(phone, { type: "audio.begin", audio_id: randomUUID(), codec: "pcm-s16le", sample_rate: 16000, channels: 1, duration_ms: 1000, conversation_id: randomUUID() });
    expect((await phone.inbox.next("error")).error).toContain("同时提供");
    expect(phone.inbox.messages.some((message) => message.status === "recognized")).toBe(false);
  });

  it("识别命令只回显提示词时按空识别失败，不把幻觉交给助手", async () => {
    const echo = `${JSON.stringify(process.execPath)} -e ${JSON.stringify("console.log('普通话的句子，使用简体中文。。普通话的句子，使用简体中文。')")} -- --prompt 以下是普通话的句子，使用简体中文。 {wav}`;
    const f = await boot({ command: echo, timeoutMs: 10_000 });
    const phone = await f.pair("voice-echo");
    const audioId = randomUUID();
    const turnId = randomUUID();
    send(phone, { type: "audio.begin", audio_id: audioId, codec: "pcm-s16le", sample_rate: 16000, channels: 1, duration_ms: 15000, conversation_id: randomUUID(), turn_id: turnId });
    send(phone, { type: "audio.chunk", audio_id: audioId, seq: 0, data: tone(16000) });
    send(phone, { type: "audio.end", audio_id: audioId });
    expect(await nextMatching(phone, "audio.result", (message) => message.audio_id === audioId)).toMatchObject({ status: "failed", code: "empty_transcript" });
    expect(phone.inbox.messages.some((message) => message.type === "assistant.reply" && message.turn_id === turnId)).toBe(false);
  });

  it("重录中止仍在识别的旧音频，取消识别中的一轮，迟到结果不会送达", async () => {
    const directory = mkdtempSync(join(tmpdir(), "voice-slow-stt-"));
    directories.push(directory);
    const script = join(directory, "stt.cjs");
    writeFileSync(script, `const fs=require('node:fs');const marker=process.argv[2];fs.writeFileSync(marker,'1');
      setTimeout(()=>{console.log('迟到的旧结果');},1500);`);
    const f = await boot({ command: `${JSON.stringify(process.execPath)} ${JSON.stringify(script)} {wav}.started {wav}`, timeoutMs: 5000 });
    const phone = await f.pair("voice-supersede");
    const conversationId = randomUUID();
    const upload = (turnId: string) => {
      const audioId = randomUUID();
      send(phone, { type: "audio.begin", audio_id: audioId, codec: "pcm-s16le", sample_rate: 16000, channels: 1, duration_ms: 15000, conversation_id: conversationId, turn_id: turnId });
      send(phone, { type: "audio.chunk", audio_id: audioId, seq: 0, data: tone(16000) });
      send(phone, { type: "audio.end", audio_id: audioId });
      return audioId;
    };
    const first = upload(randomUUID());
    await nextMatching(phone, "audio.accepted", (message) => message.audio_id === first);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const secondTurn = randomUUID();
    const second = upload(secondTurn);
    expect(await nextMatching(phone, "audio.result", (message) => message.audio_id === first)).toMatchObject({ status: "cancelled", code: "superseded" });
    await nextMatching(phone, "audio.accepted", (message) => message.audio_id === second);
    await new Promise((resolve) => setTimeout(resolve, 200));
    send(phone, { type: "assistant.cancel", conversation_id: conversationId, turn_id: secondTurn });
    expect(await nextMatching(phone, "audio.result", (message) => message.audio_id === second)).toMatchObject({ status: "cancelled", code: "cancelled" });
    expect(await nextMatching(phone, "assistant.reply", (message) => message.turn_id === secondTurn)).toMatchObject({ status: "cancelled" });
    await new Promise((resolve) => setTimeout(resolve, 1800));
    expect(phone.inbox.messages.some((message) => message.status === "recognized" || (message.type === "assistant.reply" && message.status !== "cancelled"))).toBe(false);
  });
});

describe("真实 HITL：只有需要修改事项时才确认", () => {
  it("确认后执行一次，重复确认不重复副作用，结果来自服务端状态", async () => {
    const f = await boot();
    const phone = await f.pair("hitl-confirm");
    const older = await postActivity(f, phone, "较早事项");
    const newest = await postActivity(f, phone, "最新事项");
    const listed = await turn(phone, "查看未读事项");
    expect(listed.reply).toMatchObject({ status: "completed", counts: { unread: 2 } });
    // 标题沿用设备呈现策略（弱认证设备可能只见摘要），排序按创建时间倒序
    expect(listed.reply.items).toHaveLength(2);

    const request = await turn(phone, "把第一条标为已读", listed.conversationId);
    expect(request.reply).toMatchObject({ status: "needs_confirmation", intent: "activity.mark_read", confirmation: { action: "activity.read", target: { id: newest } } });
    expect(f.gateway.store.getActivity(newest)?.status).toBe("unread");
    const confirmation = request.reply.confirmation as { id: string; options: Array<{ id: string }> };
    expect(confirmation.options.map((option) => option.id)).toEqual(["confirm", "cancel"]);

    const confirm = { type: "assistant.confirm", conversation_id: listed.conversationId, turn_id: request.turnId, confirmation_id: confirmation.id, option: "confirm" };
    send(phone, confirm);
    expect(await phone.inbox.next("assistant.action_result")).toMatchObject({ status: "executed", confirmation_id: confirmation.id });
    expect(await nextMatching(phone, "activity.updated", (message) => (message.activity as { id: string }).id === newest)).toMatchObject({ activity: { status: "read" } });
    const readAt = f.gateway.store.getActivity(newest)?.read_at;
    expect(readAt).toEqual(expect.any(String));
    send(phone, confirm);
    expect(await phone.inbox.next("assistant.action_result")).toMatchObject({ status: "executed", duplicate: true });
    expect(f.gateway.store.getActivity(newest)?.read_at).toBe(readAt);
    expect(f.gateway.store.getActivity(older)?.status).toBe("unread");
  });

  it("取消、新一轮作废、超时、跨设备、授权变化与缺少权限都不会执行", async () => {
    const f = await boot();
    let phone = await f.pair("hitl-guard");
    const activity = await postActivity(f, phone, "待处理事项");
    const ask = async (conversationId?: string) => {
      const listed = await turn(phone, "查看未读事项", conversationId);
      const request = await turn(phone, "把第一条标为已读", listed.conversationId);
      expect(request.reply.status).toBe("needs_confirmation");
      const id = (request.reply.confirmation as { id: string }).id;
      return { conversationId: listed.conversationId, turnId: request.turnId, id };
    };
    const confirm = (target: { conversationId: string; turnId: string; id: string }, device = phone, option = "confirm") => {
      send(device, { type: "assistant.confirm", conversation_id: target.conversationId, turn_id: target.turnId, confirmation_id: target.id, option });
      return device.inbox.next("assistant.action_result");
    };

    const cancelled = await ask();
    expect(await confirm(cancelled, phone, "cancel")).toMatchObject({ status: "cancelled" });
    expect(await confirm(cancelled)).toMatchObject({ status: "cancelled", duplicate: true });

    const superseded = await ask();
    await turn(phone, "查看未读事项", superseded.conversationId);
    expect(await confirm(superseded)).toMatchObject({ status: "expired", code: "superseded" });

    const other = await f.pair("hitl-other");
    const foreign = await ask();
    expect(await confirm(foreign, other)).toMatchObject({ status: "expired", code: "confirmation_missing" });

    const late = await ask();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 61_000);
    expect(await confirm(late)).toMatchObject({ status: "expired", code: "expired" });
    vi.useRealTimers();

    const changed = await ask();
    const rotated = await f.request(`/v1/devices/${phone.id}/rotate`, owner, "POST");
    expect(rotated.status).toBe(200);
    phone = await f.reconnect(phone.id, ((await rotated.json()) as { token: string }).token);
    expect(await confirm(changed)).toMatchObject({ status: "failed", code: "authorization_changed" });
    expect(f.gateway.store.getActivity(activity)?.status).toBe("unread");

    const viewer = await f.pair("hitl-viewer", ["activity:view"]);
    await postActivity(f, viewer, "只读设备可见事项");
    const listed = await turn(viewer, "查看未读事项");
    const denied = await turn(viewer, "把第一条标为已读", listed.conversationId);
    expect(denied.reply).toMatchObject({ status: "failed", error: { code: "forbidden" } });
  });

  it("turn 幂等、内容冲突与跨设备会话隔离", async () => {
    const f = await boot();
    const phone = await f.pair("turn-idem");
    await postActivity(f, phone, "幂等事项");
    const first = await turn(phone, "查看未读事项");
    const replay = await turn(phone, "查看未读事项", first.conversationId, first.turnId);
    expect(replay.reply).toMatchObject({ text: first.reply.text, replayed: true });
    const conflict = await turn(phone, "我有哪些任务", first.conversationId, first.turnId);
    expect(conflict.reply).toMatchObject({ status: "failed", error: { code: "turn_conflict" } });
    const other = await f.pair("turn-other");
    const isolated = await turn(other, "第一条详细说说", first.conversationId);
    expect(isolated.reply).toMatchObject({ status: "failed", error: { code: "no_context" } });
  });
});
