import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import type { GatewayConfig } from "../src/config.js";
import { Gateway } from "../src/gateway.js";

interface Message {
  type: string;
  [key: string]: unknown;
}

class SocketInbox {
  private readonly queued: Message[] = [];
  private readonly waiters = new Map<
    string,
    Array<{ resolve: (message: Message) => void; reject: (error: Error) => void }>
  >();

  constructor(socket: WebSocket) {
    socket.on("message", (data) => {
      const message = JSON.parse(data.toString()) as Message;
      const waiter = this.waiters.get(message.type)?.shift();
      if (waiter === undefined) {
        this.queued.push(message);
      } else {
        waiter.resolve(message);
      }
    });
  }

  next(type: string, timeoutMs = 5_000): Promise<Message> {
    const taken = this.takeQueued(type);
    if (taken !== undefined) {
      return Promise.resolve(taken);
    }
    return new Promise<Message>((resolve, reject) => {
      const entry = { resolve, reject };
      const entries = this.waiters.get(type) ?? [];
      entries.push(entry);
      this.waiters.set(type, entries);
      setTimeout(() => {
        const waiting = this.waiters.get(type);
        const waiterIndex = waiting?.indexOf(entry) ?? -1;
        if (waiting !== undefined && waiterIndex >= 0) {
          waiting.splice(waiterIndex, 1);
          reject(new Error(`等待 WS 消息超时: ${type}`));
        }
      }, timeoutMs);
    });
  }

  takeQueued(type: string): Message | undefined {
    const index = this.queued.findIndex((message) => message.type === type);
    if (index < 0) return undefined;
    return this.queued.splice(index, 1)[0];
  }
}

function isolatedConfig(
  directory: string,
  overrides: Partial<GatewayConfig> = {},
): GatewayConfig {
  return {
    host: "127.0.0.1",
    port: 0,
    databasePath: join(directory, "state.sqlite"),
    eventLogPath: join(directory, "events.jsonl"),
    providerInventoryPath: join(process.cwd(), "devices.yaml"),
    sourceToken: "source-token-0123456789abcdef",
    ownerToken: "owner-token-0123456789abcdefg",
    pairingTtlMs: 60_000,
    maxBodyBytes: 32 * 1024,
    callback: null,
    ntfy: null,
    ...overrides,
  };
}

function fakeSttCommand(script: string): string {
  return `${JSON.stringify(process.execPath)} -e ${JSON.stringify(script)}`;
}

function echoTextSttCommand(text: string): string {
  // 假 STT：原样打印固定文本，绝不调用真实 whisper；{wav} 参数被忽略
  return fakeSttCommand(`console.log(${JSON.stringify(text)})`) + " {wav}";
}

// 非静音合成音（440Hz）：网关会拒绝过短或静音音频，这些用例测的是协议与幂等而非识别质量
function tonePcm(bytes: number): Buffer {
  const pcm = Buffer.alloc(bytes - (bytes % 2));
  for (let index = 0; index < pcm.length / 2; index += 1) {
    pcm.writeInt16LE(Math.round(8_000 * Math.sin((index / 16_000) * 2 * Math.PI * 440)), index * 2);
  }
  return pcm;
}

function pcmChunk(bytes: number, seq: number): string {
  return JSON.stringify({
    type: "audio.chunk",
    audio_id: "",
    seq,
    data: tonePcm(bytes).toString("base64"),
  });
}

describe("语音输入 audio.*", () => {
  const gateways: Gateway[] = [];
  const sockets: WebSocket[] = [];
  const directories: string[] = [];

  afterEach(async () => {
    for (const socket of sockets.splice(0)) {
      socket.terminate();
    }
    for (const gateway of gateways.splice(0)) {
      await gateway.stop();
    }
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  async function boot(
    overrides: Partial<GatewayConfig> = {},
  ): Promise<{ gateway: Gateway; url: string; ownerToken: string }> {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-audio-"));
    directories.push(directory);
    const config = isolatedConfig(directory, overrides);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    return { gateway, url: address.url, ownerToken: config.ownerToken };
  }

  async function pairDevice(
    url: string,
    ownerToken: string,
    deviceId: string,
    scopes: string[] = ["activity:view", "activity:read", "reply:create"],
  ): Promise<{ socket: WebSocket; inbox: SocketInbox }> {
    const socket = new WebSocket(`${url.replace("http", "ws")}/ws`);
    sockets.push(socket);
    const inbox = new SocketInbox(socket);
    await inbox.next("hello");
    socket.send(
      JSON.stringify({ type: "pair.request", device_id: deviceId, label: deviceId }),
    );
    const challenge = await inbox.next("pairing.required");
    const response = await fetch(
      `${url}/v1/pairings/${String(challenge.code)}/approve`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ role: "surface", scopes, target: "web-surface" }),
      },
    );
    expect(response.status).toBe(200);
    const approval = (await response.json()) as { token: string };
    await inbox.next("pairing.approved");
    socket.send(
      JSON.stringify({ type: "auth", device_id: deviceId, token: approval.token }),
    );
    await inbox.next("auth.ok");
    await inbox.next("sync");
    return { socket, inbox };
  }

  function sendBegin(
    socket: WebSocket,
    fields: Record<string, unknown> = {},
  ): string {
    const audioId = randomUUID();
    socket.send(
      JSON.stringify({
        type: "audio.begin",
        audio_id: audioId,
        codec: "pcm-s16le",
        sample_rate: 16_000,
        channels: 1,
        duration_ms: 1_000,
        ...fields,
      }),
    );
    return audioId;
  }

  function sendChunk(socket: WebSocket, audioId: string, seq: number, bytes: number): void {
    const frame = JSON.parse(pcmChunk(bytes, seq)) as Record<string, unknown>;
    frame.audio_id = audioId;
    socket.send(JSON.stringify(frame));
  }

  async function testInbox(url: string, ownerToken: string): Promise<Array<Record<string, unknown>>> {
    const response = await fetch(`${url}/v1/test-inbox`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { replies: Array<Record<string, unknown>> };
    return body.replies;
  }

  it("begin/chunk/end 全流程：识别文本经同一 reply.received 进入 test-inbox", async () => {
    const { url, ownerToken } = await boot({
      stt: { command: echoTextSttCommand("你好世界"), timeoutMs: 30_000 },
    });
    const { socket, inbox } = await pairDevice(url, ownerToken, "audio-happy");
    const requestId = randomUUID();
    const audioId = sendBegin(socket, { request_id: requestId });
    sendChunk(socket, audioId, 0, 9_600);
    sendChunk(socket, audioId, 1, 4_800);
    socket.send(JSON.stringify({ type: "audio.end", audio_id: audioId }));

    const accepted = await inbox.next("audio.accepted");
    expect(accepted).toMatchObject({ audio_id: audioId, bytes: 14_400 });
    const result = await inbox.next("audio.result");
    expect(result).toMatchObject({
      audio_id: audioId,
      status: "recognized",
      text: "你好世界",
      request_id: requestId,
    });
    const replyAccepted = await inbox.next("reply.accepted");
    expect(replyAccepted).toMatchObject({
      request_id: requestId,
      destination: "test-inbox",
    });
    const event = replyAccepted.event as {
      type: string;
      security: { side_effect_allowed: boolean };
      payload: { data: { destination: string; text: string } };
    };
    expect(event.type).toBe("reply.received");
    expect(event.security.side_effect_allowed).toBe(false);
    expect(event.payload.data.destination).toBe("test-inbox");

    const replies = await testInbox(url, ownerToken);
    expect(replies).toHaveLength(1);
    expect(replies[0]).toMatchObject({ text: "你好世界", request_id: requestId });
  });

  it("未配置 STT：status unconfigured，音频丢弃，test-inbox 无新增", async () => {
    const { url, ownerToken } = await boot();
    const { socket, inbox } = await pairDevice(url, ownerToken, "audio-unconf");
    const audioId = sendBegin(socket);
    sendChunk(socket, audioId, 0, 1_600);
    socket.send(JSON.stringify({ type: "audio.end", audio_id: audioId }));

    expect(await inbox.next("audio.accepted")).toMatchObject({ audio_id: audioId, bytes: 1_600 });
    expect(await inbox.next("audio.result")).toMatchObject({
      audio_id: audioId,
      status: "unconfigured",
    });
    expect(inbox.takeQueued("reply.accepted")).toBeUndefined();
    expect(await testInbox(url, ownerToken)).toHaveLength(0);
  });

  it("幂等：同 request_id 同文本重放不新增事件，不同文本冲突报 409", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-audio-stt-"));
    directories.push(directory);
    const textFile = join(directory, "stt-text.txt");
    writeFileSync(textFile, "第一版文本", "utf8");
    const command = fakeSttCommand(
      "process.stdout.write(require('fs').readFileSync(process.argv[1],'utf8'))",
    ) + ` ${JSON.stringify(textFile)} {wav}`;
    const { url, ownerToken } = await boot({ stt: { command, timeoutMs: 30_000 } });
    const { socket, inbox } = await pairDevice(url, ownerToken, "audio-idem");
    const requestId = randomUUID();

    const firstId = sendBegin(socket, { request_id: requestId });
    sendChunk(socket, firstId, 0, 16_000);
    socket.send(JSON.stringify({ type: "audio.end", audio_id: firstId }));
    await inbox.next("audio.accepted");
    expect(await inbox.next("audio.result")).toMatchObject({ status: "recognized", text: "第一版文本" });
    const firstAccepted = await inbox.next("reply.accepted");
    expect(firstAccepted.event).not.toBeNull();
    const firstReply = firstAccepted.reply as { id: string };

    // 同 request_id + 同文本：幂等重放，event 为 null，不新增行
    const secondId = sendBegin(socket, { request_id: requestId });
    sendChunk(socket, secondId, 0, 16_000);
    socket.send(JSON.stringify({ type: "audio.end", audio_id: secondId }));
    await inbox.next("audio.accepted");
    expect(await inbox.next("audio.result")).toMatchObject({ status: "recognized", text: "第一版文本" });
    const replayed = await inbox.next("reply.accepted");
    expect(replayed.event).toBeNull();
    expect((replayed.reply as { id: string }).id).toBe(firstReply.id);
    expect(await testInbox(url, ownerToken)).toHaveLength(1);

    // 同 request_id + 不同文本：识别照常完成，recordReply 409 转为 failed
    writeFileSync(textFile, "第二版文本", "utf8");
    const thirdId = sendBegin(socket, { request_id: requestId });
    sendChunk(socket, thirdId, 0, 16_000);
    socket.send(JSON.stringify({ type: "audio.end", audio_id: thirdId }));
    await inbox.next("audio.accepted");
    const conflict = await inbox.next("audio.result");
    expect(conflict).toMatchObject({ audio_id: thirdId, status: "failed" });
    expect(String(conflict.error)).toContain("同一 request_id 已绑定不同的回发文本");
    expect(await testInbox(url, ownerToken)).toHaveLength(1);
  });

  it("分片乱序与超限：failed 后会话被清除；codec 非法走 error 帧", async () => {
    const { url, ownerToken } = await boot({
      stt: { command: echoTextSttCommand("不应到达"), timeoutMs: 30_000 },
    });
    const { socket, inbox } = await pairDevice(url, ownerToken, "audio-badseq");

    // codec 非法：begin 参数校验 → error 帧
    const badCodecId = randomUUID();
    socket.send(
      JSON.stringify({
        type: "audio.begin",
        audio_id: badCodecId,
        codec: "opus",
        sample_rate: 16_000,
        channels: 1,
        duration_ms: 1_000,
      }),
    );
    const codecError = await inbox.next("error");
    expect(String(codecError.error)).toContain("pcm-s16le");

    // 分片乱序：seq 必须从 0 连续递增
    const audioId = sendBegin(socket);
    sendChunk(socket, audioId, 1, 1_600);
    const outOfOrder = await inbox.next("audio.result");
    expect(outOfOrder).toMatchObject({ audio_id: audioId, status: "failed" });
    expect(String(outOfOrder.error)).toContain("序号不连续");
    // 会话已清除：后续分片收到「会话不存在」failed
    sendChunk(socket, audioId, 0, 1_600);
    expect(await inbox.next("audio.result")).toMatchObject({
      audio_id: audioId,
      status: "failed",
      error: "音频会话不存在或已过期",
    });

    // 累计解码超过 1 MiB → failed；每块 24000 字节（base64 32000 字符，帧仍低于 32KB
    // maxPayload），43 块为上限内，第 44 块越界
    const bigId = sendBegin(socket);
    for (let seq = 0; seq < 43; seq += 1) {
      sendChunk(socket, bigId, seq, 24_000);
    }
    sendChunk(socket, bigId, 43, 24_000);
    const oversized = await inbox.next("audio.result");
    expect(oversized).toMatchObject({ audio_id: bigId, status: "failed" });
    expect(String(oversized.error)).toContain("1 MiB");

    // end 零分片 → failed
    const emptyId = sendBegin(socket);
    socket.send(JSON.stringify({ type: "audio.end", audio_id: emptyId }));
    expect(await inbox.next("audio.result")).toMatchObject({
      audio_id: emptyId,
      status: "failed",
      error: "无音频数据",
    });
    expect(await testInbox(url, ownerToken)).toHaveLength(0);
  });

  it("缺少 reply:create scope 的设备 audio.begin 收到 403 风格 error 帧", async () => {
    const { url, ownerToken } = await boot();
    const { socket, inbox } = await pairDevice(url, ownerToken, "audio-noscope", [
      "activity:view",
    ]);
    sendBegin(socket);
    const error = await inbox.next("error");
    expect(String(error.error)).toContain("reply:create");
  });

  it("草稿模式 submit:false：识别文本回给设备但不写 test-inbox，也无 reply.accepted", async () => {
    const { url, ownerToken } = await boot({
      stt: { command: echoTextSttCommand("草稿文本"), timeoutMs: 30_000 },
    });
    const { socket, inbox } = await pairDevice(url, ownerToken, "audio-draft");
    const audioId = sendBegin(socket, { submit: false });
    sendChunk(socket, audioId, 0, 16_000);
    socket.send(JSON.stringify({ type: "audio.end", audio_id: audioId }));

    expect(await inbox.next("audio.accepted")).toMatchObject({ audio_id: audioId, bytes: 16_000 });
    const result = await inbox.next("audio.result");
    expect(result).toMatchObject({
      audio_id: audioId,
      status: "recognized",
      text: "草稿文本",
    });
    expect(result.request_id).toBeUndefined();
    expect(inbox.takeQueued("reply.accepted")).toBeUndefined();
    expect(await testInbox(url, ownerToken)).toHaveLength(0);

    // submit 非布尔 → begin 参数校验 error 帧
    const badId = randomUUID();
    socket.send(
      JSON.stringify({
        type: "audio.begin",
        audio_id: badId,
        codec: "pcm-s16le",
        sample_rate: 16_000,
        channels: 1,
        duration_ms: 1_000,
        submit: "yes",
      }),
    );
    const error = await inbox.next("error");
    expect(String(error.error)).toContain("submit");
  });

  it("临时 WAV 在识别后删除，tmpdir 不留 octo-stt- 残留", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-audio-hygiene-"));
    directories.push(directory);
    const recordFile = join(directory, "wav-path.txt");
    mkdirSync(recordFile + ".unused", { recursive: true });
    const command = fakeSttCommand(
      "require('fs').writeFileSync(process.argv[1], process.argv[2]); console.log('干净');",
    ) + ` ${JSON.stringify(recordFile)} {wav}`;
    const { url, ownerToken } = await boot({ stt: { command, timeoutMs: 30_000 } });
    const { socket, inbox } = await pairDevice(url, ownerToken, "audio-hygiene");
    const audioId = sendBegin(socket);
    sendChunk(socket, audioId, 0, 16_000);
    socket.send(JSON.stringify({ type: "audio.end", audio_id: audioId }));

    expect(await inbox.next("audio.accepted")).toMatchObject({ audio_id: audioId });
    expect(await inbox.next("audio.result")).toMatchObject({ status: "recognized", text: "干净" });
    await inbox.next("reply.accepted");

    const wavPath = readFileSync(recordFile, "utf8");
    expect(wavPath).toContain("octo-stt-");
    expect(existsSync(wavPath)).toBe(false);
    expect(existsSync(dirname(wavPath))).toBe(false);
  });
});
