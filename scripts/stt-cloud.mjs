#!/usr/bin/env node
// 云端语音识别命令，供网关 OCTO_STT_COMMAND 调用：stdout 只输出识别文本；密钥只从环境变量读取，报错不回显密钥或响应正文。
// 用法：node scripts/stt-cloud.mjs --provider volcengine|volcengine-flash|siliconflow|dashscope [--hotwords 词1,词2] {wav}
//   volcengine：豆包流式语音识别模型 2.0 的流式输入模式（bigmodel_nostream，发完整段音频后返回整句结果）。
//     VOLCENGINE_SPEECH_API_KEY（豆包语音新版控制台 API Key），可选 VOLCENGINE_SPEECH_RESOURCE_ID（默认小时版 volc.seedasr.sauc.duration，
//     并发版 volc.seedasr.sauc.concurrent）、VOLCENGINE_SPEECH_WS_URL、OCTO_STT_VOLC_SEND_INTERVAL_MS（200ms 分包的发送间隔，默认 0）
//   volcengine-flash：录音文件识别极速版 HTTP（豆包录音文件识别模型 1.0，volc.bigasr.auc_turbo），同样使用 VOLCENGINE_SPEECH_API_KEY
//   siliconflow：SILICONFLOW_API_KEY，可选 SILICONFLOW_BASE_URL（默认 https://api.siliconflow.cn/v1）、OCTO_STT_CLOUD_MODEL（默认 FunAudioLLM/SenseVoiceSmall）
//   dashscope：DASHSCOPE_API_KEY、DASHSCOPE_BASE_URL（百炼 OpenAI 兼容地址，如 https://<WorkspaceId>.cn-beijing.maas.aliyuncs.com/compatible-mode/v1）、可选 OCTO_STT_CLOUD_MODEL（默认 qwen3-asr-flash）
//   --hotwords 只对火山两种方式生效；OCTO_STT_CLOUD_TIMEOUT_MS 默认 15000
/* global FormData, Blob */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { WebSocket } from "ws";

const PROVIDERS = ["volcengine", "volcengine-flash", "siliconflow", "dashscope"];

function fail(message) {
  process.stderr.write(`stt-cloud: ${message}\n`);
  process.exit(1);
}

const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const provider = option("--provider");
const hotwords = (option("--hotwords") ?? "").split(/[,，]/u).map((word) => word.trim()).filter((word) => word.length > 0);
const wavPath = args.find((arg) => arg.endsWith(".wav"));
if (!PROVIDERS.includes(provider)) fail(`--provider 只能是 ${PROVIDERS.join(" / ")}`);
if (wavPath === undefined) fail("缺少 wav 文件参数");
const timeoutMs = Number.parseInt(process.env.OCTO_STT_CLOUD_TIMEOUT_MS ?? "15000", 10);
const audio = readFileSync(wavPath);

function requireEnv(name) {
  const value = process.env[name];
  if (value === undefined || value.trim().length === 0) fail(`缺少环境变量 ${name}`);
  return value.trim();
}

async function post(url, init) {
  let response;
  try {
    response = await fetch(url, { ...init, method: "POST", signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    fail(error?.name === "TimeoutError" ? "请求超时" : "网络请求失败");
  }
  const logid = response.headers.get("x-tt-logid");
  const trace = logid ? `（logid ${logid}）` : "";
  if (!response.ok) {
    const apiCode = response.headers.get("x-api-status-code");
    await response.body?.cancel().catch(() => undefined);
    fail(`${provider} HTTP ${response.status}${apiCode ? ` 错误码 ${apiCode}` : ""}${trace}`);
  }
  return { response, trace };
}

async function readJson(response, trace = "") {
  try {
    return await response.json();
  } catch {
    fail(`${provider} 返回格式无效${trace}`);
  }
}

// SenseVoice 类模型可能带 <|zh|><|NEUTRAL|> 这类标签，只保留文字
const clean = (text) => String(text ?? "").replace(/<\|[^|>]*\|>/gu, "").trim();
const corpus = () => hotwords.length === 0 ? {} : { corpus: { context: JSON.stringify({ hotwords: hotwords.map((word) => ({ word })) }) } };
const VOLC_UID = "octoooo-gateway";

function pcmFromWav(wav) {
  if (wav.length < 12 || wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 8, 12) !== "WAVE") fail("不是 RIFF/WAVE 文件");
  let offset = 12;
  let format = null;
  while (offset + 8 <= wav.length) {
    const id = wav.toString("ascii", offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt ") {
      format = { audioFormat: wav.readUInt16LE(body), channels: wav.readUInt16LE(body + 2), rate: wav.readUInt32LE(body + 4), bits: wav.readUInt16LE(body + 14) };
    } else if (id === "data") {
      if (format === null || format.audioFormat !== 1 || format.bits !== 16 || format.rate !== 16000) fail("火山流式识别只接受 16kHz 16-bit PCM WAV");
      return { pcm: wav.subarray(body, Math.min(wav.length, body + size)), channels: format.channels };
    }
    offset = body + size + (size % 2);
  }
  fail("WAV 缺少 data 块");
}

// 火山 sauc 二进制帧：4 字节头（版本/头长、消息类型/标志、序列化/压缩、保留）+ 大端 payload 长度 + gzip payload
const FULL_CLIENT_REQUEST = 0b0001;
const AUDIO_ONLY_REQUEST = 0b0010;
const FULL_SERVER_RESPONSE = 0b1001;
const SERVER_ERROR = 0b1111;

function volcFrame(type, flags, serialization, payload) {
  const body = gzipSync(payload);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(body.length);
  return Buffer.concat([Buffer.from([0x11, (type << 4) | flags, (serialization << 4) | 0b0001, 0x00]), size, body]);
}

function parseVolcFrame(buffer) {
  const type = buffer[1] >> 4;
  const flags = buffer[1] & 0x0f;
  let offset = (buffer[0] & 0x0f) * 4;
  if (type === SERVER_ERROR) return { error: buffer.readUInt32BE(offset) };
  if (type !== FULL_SERVER_RESPONSE) return {};
  if ((flags & 0b0001) !== 0) offset += 4;
  const size = buffer.readUInt32BE(offset);
  let payload = buffer.subarray(offset + 4, offset + 4 + size);
  if ((buffer[2] & 0x0f) === 0b0001) payload = gunzipSync(payload);
  return { last: (flags & 0b0010) !== 0, body: JSON.parse(payload.toString("utf8")) };
}

async function volcengineStream(apiKey) {
  const { pcm, channels } = pcmFromWav(audio);
  const packetBytes = (16000 * 2 * channels) / 5;
  const sendIntervalMs = Number.parseInt(process.env.OCTO_STT_VOLC_SEND_INTERVAL_MS ?? "0", 10);
  const requestId = randomUUID();
  const socket = new WebSocket(process.env.VOLCENGINE_SPEECH_WS_URL ?? "wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_nostream", {
    headers: {
      "X-Api-Key": apiKey,
      "X-Api-Resource-Id": process.env.VOLCENGINE_SPEECH_RESOURCE_ID ?? "volc.seedasr.sauc.duration",
      "X-Api-Request-Id": requestId,
      "X-Api-Connect-Id": requestId,
      "X-Api-Sequence": "-1",
    },
    handshakeTimeout: timeoutMs,
  });
  let logid = "";
  const trace = () => (logid ? `（logid ${logid}）` : "");
  const timer = setTimeout(() => {
    socket.terminate();
    fail(`volcengine 请求超时${trace()}`);
  }, timeoutMs);
  return await new Promise((resolve) => {
    let done = false;
    socket.on("upgrade", (response) => { logid = String(response.headers["x-tt-logid"] ?? ""); });
    socket.on("unexpected-response", (_request, response) => {
      logid = String(response.headers["x-tt-logid"] ?? "");
      response.resume();
      fail(`volcengine 握手 HTTP ${response.statusCode}${trace()}`);
    });
    socket.on("error", () => { if (!done) fail(`volcengine 网络请求失败${trace()}`); });
    socket.on("close", () => { if (!done) fail(`volcengine 连接提前关闭${trace()}`); });
    socket.on("open", async () => {
      const request = { user: { uid: VOLC_UID }, audio: { format: "pcm", codec: "raw", rate: 16000, bits: 16, channel: channels }, request: { model_name: "bigmodel", enable_punc: true, ...corpus() } };
      socket.send(volcFrame(FULL_CLIENT_REQUEST, 0b0000, 0b0001, Buffer.from(JSON.stringify(request))));
      const packets = Math.max(1, Math.ceil(pcm.length / packetBytes));
      for (let index = 0; index < packets; index += 1) {
        const last = index === packets - 1;
        socket.send(volcFrame(AUDIO_ONLY_REQUEST, last ? 0b0010 : 0b0000, 0b0000, pcm.subarray(index * packetBytes, (index + 1) * packetBytes)));
        if (!last && sendIntervalMs > 0) await new Promise((wake) => setTimeout(wake, sendIntervalMs));
      }
    });
    socket.on("message", (data) => {
      let message;
      try {
        message = parseVolcFrame(Buffer.from(data));
      } catch {
        fail(`volcengine 返回格式无效${trace()}`);
      }
      if (message.error !== undefined) fail(`volcengine 错误码 ${message.error}${trace()}`);
      if (message.last !== true) return;
      done = true;
      clearTimeout(timer);
      // 直接断开：close 握手可能等服务端回帧，拖住进程退出
      socket.terminate();
      const result = Array.isArray(message.body?.result) ? message.body.result[0] : message.body?.result;
      resolve(result?.text);
    });
  });
}

let text;
if (provider === "volcengine") {
  text = await volcengineStream(requireEnv("VOLCENGINE_SPEECH_API_KEY"));
} else if (provider === "volcengine-flash") {
  const { response, trace } = await post(process.env.VOLCENGINE_SPEECH_FLASH_URL ?? "https://openspeech.bytedance.com/api/v3/auc/bigmodel/recognize/flash", {
    headers: {
      "X-Api-Key": requireEnv("VOLCENGINE_SPEECH_API_KEY"),
      "X-Api-Resource-Id": "volc.bigasr.auc_turbo",
      "X-Api-Request-Id": randomUUID(),
      "X-Api-Sequence": "-1",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ user: { uid: VOLC_UID }, audio: { data: audio.toString("base64"), format: "wav" }, request: { model_name: "bigmodel", enable_punc: true, ...corpus() } }),
  });
  const code = response.headers.get("x-api-status-code");
  if (code === "20000003") {
    // 静音音频：输出空行，交给网关按空识别处理
    await response.body?.cancel().catch(() => undefined);
  } else if (code !== "20000000") {
    await response.body?.cancel().catch(() => undefined);
    fail(`volcengine-flash 错误码 ${code ?? "缺失"}${trace}`);
  } else {
    text = (await readJson(response, trace))?.result?.text;
  }
} else if (provider === "siliconflow") {
  const base = (process.env.SILICONFLOW_BASE_URL ?? "https://api.siliconflow.cn/v1").replace(/\/+$/u, "");
  const form = new FormData();
  form.append("model", process.env.OCTO_STT_CLOUD_MODEL ?? "FunAudioLLM/SenseVoiceSmall");
  form.append("file", new Blob([audio], { type: "audio/wav" }), "audio.wav");
  const { response } = await post(`${base}/audio/transcriptions`, {
    headers: { Authorization: `Bearer ${requireEnv("SILICONFLOW_API_KEY")}` },
    body: form,
  });
  text = (await readJson(response))?.text;
} else {
  const base = requireEnv("DASHSCOPE_BASE_URL").replace(/\/+$/u, "");
  const { response } = await post(`${base}/chat/completions`, {
    headers: { Authorization: `Bearer ${requireEnv("DASHSCOPE_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.OCTO_STT_CLOUD_MODEL ?? "qwen3-asr-flash",
      stream: false,
      messages: [{ role: "user", content: [{ type: "input_audio", input_audio: { data: `data:audio/wav;base64,${audio.toString("base64")}` } }] }],
      asr_options: { language: "zh", enable_itn: false },
    }),
  });
  text = (await readJson(response))?.choices?.[0]?.message?.content;
}
process.stdout.write(`${clean(text)}\n`);
