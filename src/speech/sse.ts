import { PCM_SAMPLE_RATE, PROVIDER_MAX_BYTES } from "./contract.js";
import { readWav } from "./wav.js";

const COMPLETE = 20000000;

export class DoubaoSseDecoder {
  private pending = Buffer.alloc(0);
  private dataLines: string[] = [];
  private pcm = Buffer.alloc(0);
  private received = 0;
  private complete = false;
  private failed = false;
  private failReason = "";

  push(chunk: Buffer): boolean {
    if (this.failed) return false;
    this.received += chunk.length;
    if (this.received > PROVIDER_MAX_BYTES) return this.fail("响应超过字节上限");
    this.pending = Buffer.concat([this.pending, chunk]);
    while (true) {
      const newline = this.pending.indexOf(0x0a);
      if (newline < 0) break;
      const raw = this.pending.subarray(0, newline);
      this.pending = this.pending.subarray(newline + 1);
      const lineBytes = raw.length > 0 && raw[raw.length - 1] === 0x0d ? raw.subarray(0, raw.length - 1) : raw;
      let line: string;
      try {
        line = new TextDecoder("utf-8", { fatal: true }).decode(lineBytes);
      } catch {
        return this.fail("SSE 行不是完整 UTF-8");
      }
      if (!this.takeLine(line)) return false;
    }
    return true;
  }

  finish(): Buffer | null {
    if (this.failed) return null;
    if (this.pending.length > 0) {
      let line: string;
      try {
        line = new TextDecoder("utf-8", { fatal: true }).decode(this.pending);
      } catch {
        this.fail("SSE 行不是完整 UTF-8");
        return null;
      }
      this.pending = Buffer.alloc(0);
      if (!this.takeLine(line)) return null;
      if (!this.dispatch()) return null;
    }
    if (!this.complete || this.pcm.length === 0 || this.pcm.length % 2 !== 0) return null;
    return this.pcm;
  }

  private takeLine(line: string): boolean {
    if (line === "") return this.dispatch();
    if (line.startsWith(":")) return true;
    const field = /^(data|event|id|retry):(.*)$/.exec(line);
    if (field === null) return this.fail("SSE 字段无效");
    if (field[1] !== "data") return true;
    const value = field[2]?.startsWith(" ") ? field[2].slice(1) : field[2] ?? "";
    this.dataLines.push(value);
    return true;
  }

  private dispatch(): boolean {
    if (this.dataLines.length === 0) return true;
    const payload = this.dataLines.join("\n");
    this.dataLines = [];
    if (this.complete) return this.fail("终态之后仍有数据");
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return this.fail("SSE JSON 无效");
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return this.fail("SSE JSON 无效");
    const record = parsed as Record<string, unknown>;
    const code = record.code;
    if (typeof code !== "number" || !Number.isInteger(code)) return this.fail("SSE 状态码无效");
    if (code !== 0 && code !== COMPLETE) return this.fail(`SSE 错误 ${code}`);
    if (record.data !== undefined && record.data !== null) {
      if (typeof record.data !== "string" || !decodeBase64(record.data, (chunk) => {
        this.pcm = Buffer.concat([this.pcm, chunk]);
      })) return this.fail("SSE 音频无效");
      if (this.pcm.length > PROVIDER_MAX_BYTES) return this.fail("音频超过字节上限");
    }
    if (code === COMPLETE) this.complete = true;
    return true;
  }

  private fail(reason: string): boolean {
    this.failed = true;
    this.failReason = reason;
    this.pcm = Buffer.alloc(0);
    return false;
  }

  reason(): string {
    return this.failReason;
  }
}

function decodeBase64(value: string, write: (chunk: Buffer) => void): boolean {
  if (value.length === 0) return true;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 !== 0) return false;
  const chunk = Buffer.from(value, "base64");
  if (chunk.length === 0) return false;
  write(chunk);
  return true;
}

export function doubaoBody(text: string, voice: string): Buffer {
  return Buffer.from(JSON.stringify({
    user: { uid: "anyvia-gateway" },
    req_params: {
      text,
      speaker: voice,
      audio_params: { format: "pcm", sample_rate: PCM_SAMPLE_RATE },
    },
  }));
}

export function openAiBody(text: string, model: string, voice: string): Buffer {
  return Buffer.from(JSON.stringify({
    model,
    input: text,
    voice,
    response_format: "pcm",
  }));
}

export function validateSpeechBytes(
  contentType: string,
  body: Buffer,
  contractRate: number,
): { pcm: Buffer; sampleRate: number; sampleRateSource: "wav" | "request_contract" } {
  if (body.length === 0 || body.length > PROVIDER_MAX_BYTES) throw new Error("音频大小无效");
  const mime = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (mime === "audio/wav" || mime === "audio/x-wav" || mime === "audio/wave" || body.toString("ascii", 0, 4) === "RIFF") {
    const wav = readWav(body);
    if (wav.channels !== 1) throw new Error("只接受单声道");
    return { pcm: wav.pcm, sampleRate: wav.sampleRate, sampleRateSource: "wav" };
  }
  if (mime === "audio/mpeg" || mime === "audio/mp3" || mime === "audio/ogg") throw new Error("压缩格式未启用");
  if (mime !== "audio/pcm" && mime !== "application/octet-stream" && mime !== "audio/l16" && mime !== "") {
    throw new Error("音频类型无效");
  }
  if (body.length % 2 !== 0) throw new Error("PCM 长度不是采样对齐");
  return { pcm: body, sampleRate: contractRate, sampleRateSource: "request_contract" };
}
