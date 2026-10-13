import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { gunzipSync, gzipSync } from "node:zlib";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";

// 测试替身服务只验证请求与输出契约，不代表真实云端识别效果
const run = promisify(execFile);
const script = join(process.cwd(), "scripts/stt-cloud.mjs");
const directory = mkdtempSync(join(tmpdir(), "octo-stt-cloud-"));

function writeWav(name: string, pcmBytes: number): string {
  const pcm = Buffer.alloc(pcmBytes);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0); header.writeUInt32LE(36 + pcm.length, 4); header.write("WAVE", 8); header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(16000, 24);
  header.writeUInt32LE(32000, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write("data", 36); header.writeUInt32LE(pcm.length, 40);
  const path = join(directory, name);
  writeFileSync(path, Buffer.concat([header, pcm]));
  return path;
}
const wav = writeWav("audio.wav", 3200);
// 0.5 秒 16kHz 单声道：按 200ms 分包应为 6400 + 6400 + 3200 字节三包
const halfSecondWav = writeWav("half-second.wav", 16000);

const servers: Server[] = [];
const socketServers: WebSocketServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  for (const server of socketServers.splice(0)) {
    for (const client of server.clients) client.terminate();
    await new Promise((resolve) => server.close(resolve));
  }
});
afterAll(() => rmSync(directory, { recursive: true, force: true }));

type MockReply = { status: number; body: unknown; headers?: Record<string, string> };

async function mock(respond: (path: string, body: Buffer, authorization: string | undefined) => MockReply) {
  const seen: Array<{ path: string; body: Buffer; authorization: string | undefined; contentType: string | undefined; headers: IncomingHttpHeaders }> = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body = Buffer.concat(chunks);
      seen.push({ path: request.url ?? "", body, authorization: request.headers.authorization, contentType: request.headers["content-type"], headers: request.headers });
      const reply = respond(request.url ?? "", body, request.headers.authorization);
      response.writeHead(reply.status, { "Content-Type": "application/json", ...reply.headers });
      response.end(JSON.stringify(reply.body));
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
}

// 按火山 sauc 二进制协议回包：每个请求包回一个 full server response，末包用负序号并带整句结果
async function mockVolcStream(options: { rejectStatus?: number; errorCode?: number; text?: string } = {}) {
  const seen: { headers: IncomingHttpHeaders; request: Record<string, unknown> | null; audioFrames: number[]; flags: number[] } = {
    headers: {}, request: null, audioFrames: [], flags: [],
  };
  const server = new WebSocketServer({
    host: "127.0.0.1",
    port: 0,
    verifyClient: (info, callback) => {
      seen.headers = info.req.headers;
      if (options.rejectStatus === undefined) callback(true);
      else callback(false, options.rejectStatus);
    },
  });
  socketServers.push(server);
  server.on("connection", (socket) => {
    let sequence = 0;
    socket.on("message", (data: Buffer) => {
      const type = data[1]! >> 4;
      const flags = data[1]! & 0x0f;
      const payload = gunzipSync(data.subarray(8, 8 + data.readUInt32BE(4)));
      sequence += 1;
      if (type === 0b0001) {
        seen.request = JSON.parse(payload.toString()) as Record<string, unknown>;
      } else {
        seen.audioFrames.push(payload.length);
        seen.flags.push(flags);
      }
      const last = type === 0b0010 && (flags & 0b0010) !== 0;
      if (last && options.errorCode !== undefined) {
        const message = Buffer.from(JSON.stringify({ error: "invalid key vk-test-secret" }));
        const fields = Buffer.alloc(8);
        fields.writeUInt32BE(options.errorCode, 0);
        fields.writeUInt32BE(message.length, 4);
        socket.send(Buffer.concat([Buffer.from([0x11, 0xf0, 0x10, 0x00]), fields, message]));
        return;
      }
      const body = gzipSync(JSON.stringify(last ? { audio_info: { duration: 500 }, result: { text: options.text ?? "" } } : { result: { text: "" } }));
      const fields = Buffer.alloc(8);
      fields.writeInt32BE(last ? -sequence : sequence, 0);
      fields.writeUInt32BE(body.length, 4);
      socket.send(Buffer.concat([Buffer.from([0x11, (0b1001 << 4) | (last ? 0b0011 : 0b0001), 0x11, 0x00]), fields, body]));
    });
  });
  await new Promise<void>((resolve) => server.once("listening", resolve));
  return { url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}/api/v3/sauc/bigmodel_nostream`, seen };
}

const env = (extra: Record<string, string>) => ({ PATH: process.env.PATH ?? "", ...extra });
type Failure = { code: number; stderr: string; stdout: string };
const failure = (error: Failure) => error;

describe("云端识别命令 scripts/stt-cloud.mjs", () => {
  it("火山引擎：豆包流式识别 2.0 流式输入模式，API Key 握手、gzip 二进制 200ms 分包、末包标志，热词进 corpus.context", async () => {
    const server = await mockVolcStream({ text: "把第一条标为已读。" });
    const { stdout } = await run(process.execPath, [script, "--provider", "volcengine", "--hotwords", "未读,标为已读，Claude Code", halfSecondWav], {
      env: env({ VOLCENGINE_SPEECH_API_KEY: "vk-test-secret", VOLCENGINE_SPEECH_WS_URL: server.url }),
    });
    expect(stdout).toBe("把第一条标为已读。\n");
    expect(server.seen.headers).toMatchObject({ "x-api-key": "vk-test-secret", "x-api-resource-id": "volc.seedasr.sauc.duration", "x-api-sequence": "-1" });
    expect(server.seen.headers["x-api-request-id"]).toMatch(/^[0-9a-f-]{36}$/u);
    expect(server.seen.request).toMatchObject({ audio: { format: "pcm", codec: "raw", rate: 16000, bits: 16, channel: 1 }, request: { model_name: "bigmodel" } });
    const { corpus } = server.seen.request!.request as { corpus: { context: string } };
    expect(JSON.parse(corpus.context)).toEqual({ hotwords: [{ word: "未读" }, { word: "标为已读" }, { word: "Claude Code" }] });
    expect(server.seen.audioFrames).toEqual([6400, 6400, 3200]);
    expect(server.seen.flags).toEqual([0, 0, 0b0010]);
  });

  it("火山引擎：握手被拒与服务端错误帧以非零退出，只报 HTTP 状态或错误码，不回显密钥", async () => {
    const rejected = await mockVolcStream({ rejectStatus: 401 });
    const denied = await run(process.execPath, [script, "--provider", "volcengine", wav], {
      env: env({ VOLCENGINE_SPEECH_API_KEY: "vk-test-secret", VOLCENGINE_SPEECH_WS_URL: rejected.url }),
    }).then(() => null, failure);
    expect(denied).toMatchObject({ code: 1, stdout: "" });
    expect(denied!.stderr).toContain("HTTP 401");
    const broken = await mockVolcStream({ errorCode: 45000001 });
    const failed = await run(process.execPath, [script, "--provider", "volcengine", wav], {
      env: env({ VOLCENGINE_SPEECH_API_KEY: "vk-test-secret", VOLCENGINE_SPEECH_WS_URL: broken.url }),
    }).then(() => null, failure);
    expect(failed).toMatchObject({ code: 1, stdout: "" });
    expect(failed!.stderr).toContain("45000001");
    for (const output of [denied!.stderr, failed!.stderr]) expect(output).not.toContain("vk-test-secret");
  });

  it("火山引擎极速版：HTTP 一次请求，X-Api-Key 与 auc_turbo 资源，按 X-Api-Status-Code 判定，静音输出空行", async () => {
    const server = await mock((_path, body) => {
      const request = JSON.parse(body.toString()) as { request: { corpus?: unknown } };
      return request.request.corpus === undefined
        ? { status: 200, body: {}, headers: { "X-Api-Status-Code": "20000003", "X-Tt-Logid": "logid-silence" } }
        : { status: 200, body: { result: { text: "查看未读事项" } }, headers: { "X-Api-Status-Code": "20000000", "X-Tt-Logid": "logid-ok" } };
    });
    const flashEnv = env({ VOLCENGINE_SPEECH_API_KEY: "vk-test-secret", VOLCENGINE_SPEECH_FLASH_URL: `${server.url}/api/v3/auc/bigmodel/recognize/flash` });
    const { stdout } = await run(process.execPath, [script, "--provider", "volcengine-flash", "--hotwords", "未读", wav], { env: flashEnv });
    expect(stdout).toBe("查看未读事项\n");
    const [request] = server.seen;
    expect(request).toMatchObject({
      path: "/api/v3/auc/bigmodel/recognize/flash",
      headers: { "x-api-key": "vk-test-secret", "x-api-resource-id": "volc.bigasr.auc_turbo", "x-api-sequence": "-1" },
    });
    const body = JSON.parse(request!.body.toString()) as { audio: { data: string; format: string }; request: { model_name: string } };
    expect(body.audio.format).toBe("wav");
    expect(Buffer.from(body.audio.data, "base64").subarray(0, 4).toString()).toBe("RIFF");
    expect(body.request.model_name).toBe("bigmodel");
    const silent = await run(process.execPath, [script, "--provider", "volcengine-flash", wav], { env: flashEnv });
    expect(silent.stdout).toBe("\n");
  });

  it("火山引擎极速版：业务错误码以非零退出，带 logid 便于排查，不回显密钥或响应正文", async () => {
    const server = await mock(() => ({ status: 200, body: { message: "busy vk-test-secret" }, headers: { "X-Api-Status-Code": "55000031", "X-Tt-Logid": "logid-busy" } }));
    const failed = await run(process.execPath, [script, "--provider", "volcengine-flash", wav], {
      env: env({ VOLCENGINE_SPEECH_API_KEY: "vk-test-secret", VOLCENGINE_SPEECH_FLASH_URL: `${server.url}/flash` }),
    }).then(() => null, failure);
    expect(failed).toMatchObject({ code: 1, stdout: "" });
    expect(failed!.stderr).toContain("55000031");
    expect(failed!.stderr).toContain("logid-busy");
    expect(failed!.stderr).not.toContain("vk-test-secret");
  });

  it("硅基流动：multipart 上传 wav 与 SenseVoice 模型，去掉标签后只输出文字", async () => {
    const server = await mock(() => ({ status: 200, body: { text: "<|zh|><|NEUTRAL|><|Speech|>请你帮我查看当前正在进行中的任务" } }));
    const { stdout } = await run(process.execPath, [script, "--provider", "siliconflow", wav], { env: env({ SILICONFLOW_API_KEY: "sk-test-secret", SILICONFLOW_BASE_URL: `${server.url}/v1` }) });
    expect(stdout).toBe("请你帮我查看当前正在进行中的任务\n");
    const [request] = server.seen;
    expect(request).toMatchObject({ path: "/v1/audio/transcriptions", authorization: "Bearer sk-test-secret" });
    expect(request!.contentType).toMatch(/^multipart\/form-data/u);
    expect(request!.body.toString("latin1")).toContain("FunAudioLLM/SenseVoiceSmall");
    expect(request!.body.toString("latin1")).toContain('filename="audio.wav"');
  });

  it("阿里云百炼：OpenAI 兼容 input_audio 传 base64 wav，读取 choices 文本", async () => {
    const server = await mock(() => ({ status: 200, body: { choices: [{ message: { content: "把第一条标为已读" } }] } }));
    const { stdout } = await run(process.execPath, [script, "--provider", "dashscope", wav], { env: env({ DASHSCOPE_API_KEY: "sk-ds-secret", DASHSCOPE_BASE_URL: `${server.url}/compatible-mode/v1` }) });
    expect(stdout).toBe("把第一条标为已读\n");
    const request = JSON.parse(server.seen[0]!.body.toString()) as { model: string; messages: Array<{ content: Array<{ input_audio: { data: string } }> }>; asr_options: unknown };
    expect(server.seen[0]).toMatchObject({ path: "/compatible-mode/v1/chat/completions", authorization: "Bearer sk-ds-secret" });
    expect(request.model).toBe("qwen3-asr-flash");
    expect(request.messages[0]!.content[0]!.input_audio.data.startsWith("data:audio/wav;base64,")).toBe(true);
    expect(request.asr_options).toEqual({ language: "zh", enable_itn: false });
  });

  it("HTTP 失败与缺少密钥以非零退出，错误信息不回显密钥或响应正文", async () => {
    const server = await mock(() => ({ status: 401, body: { message: "invalid key sk-test-secret" } }));
    const denied = await run(process.execPath, [script, "--provider", "siliconflow", wav], { env: env({ SILICONFLOW_API_KEY: "sk-test-secret", SILICONFLOW_BASE_URL: `${server.url}/v1` }) })
      .then(() => null, failure);
    expect(denied).toMatchObject({ code: 1, stdout: "" });
    expect(denied!.stderr).toContain("HTTP 401");
    expect(denied!.stderr).not.toContain("sk-test-secret");
    const missing = await run(process.execPath, [script, "--provider", "volcengine", wav], { env: env({}) })
      .then(() => null, failure);
    expect(missing).toMatchObject({ code: 1 });
    expect(missing!.stderr).toContain("缺少环境变量 VOLCENGINE_SPEECH_API_KEY");
  });
});
