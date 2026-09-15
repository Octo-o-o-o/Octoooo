import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { SttConfig } from "./config.js";
import { splitCommandLine } from "./quota.js";

const execFileAsync = promisify(execFile);

const MAX_BUFFER_BYTES = 4 * 1024 * 1024;
const MAX_ERROR_MESSAGE_LENGTH = 200;

export type SttFailureCode = "stt_unconfigured" | "stt_invalid_command" | "stt_timeout" | "stt_cancelled" | "stt_failed" | "empty_transcript";
export type SttEngine = "primary" | "fallback";

export class SttError extends Error {
  /** 失败发生在主命令还是兜底命令；兜底也失败时 primaryCode 记下主命令的失败码。 */
  engine: SttEngine = "primary";
  primaryCode: SttFailureCode | null = null;

  constructor(readonly code: SttFailureCode, message: string, options?: ErrorOptions) {
    super(message.length > MAX_ERROR_MESSAGE_LENGTH ? message.slice(0, MAX_ERROR_MESSAGE_LENGTH) : message, options);
  }
}

export function pcmToWav(
  pcm: Buffer,
  options: { sampleRate: number; channels: number },
): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(options.channels, 22);
  header.writeUInt32LE(options.sampleRate, 24);
  header.writeUInt32LE(options.sampleRate * options.channels * 2, 28);
  header.writeUInt16LE(options.channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** 解析 16-bit PCM WAV（诊断与参考客户端使用），只接受 fmt=1。 */
export function wavToPcm(wav: Buffer): { pcm: Buffer; sampleRate: number; channels: number } {
  if (wav.length < 44 || wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("不是 RIFF/WAVE 文件");
  }
  let offset = 12;
  let format: { sampleRate: number; channels: number; bits: number; audioFormat: number } | null = null;
  while (offset + 8 <= wav.length) {
    const id = wav.toString("ascii", offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt ") {
      format = { audioFormat: wav.readUInt16LE(body), channels: wav.readUInt16LE(body + 2), sampleRate: wav.readUInt32LE(body + 4), bits: wav.readUInt16LE(body + 14) };
    } else if (id === "data") {
      if (format === null || format.audioFormat !== 1 || format.bits !== 16) throw new Error("只支持 16-bit PCM WAV");
      return { pcm: wav.subarray(body, Math.min(wav.length, body + size)), sampleRate: format.sampleRate, channels: format.channels };
    }
    offset = body + size + (size % 2);
  }
  throw new Error("WAV 缺少 data 块");
}

/**
 * whisper 类模型在静音、噪声或远场听不清时会回显 `--prompt` 提示词或输出字幕署名。
 * 这些输出不是用户说的话，按空识别处理，避免把幻觉当转写展示或交给助手。
 */
export function looksLikeSttHallucination(text: string, argv: string[]): boolean {
  const normalize = (value: string): string => value.normalize("NFKC").replace(/[\s\p{P}\p{S}]/gu, "").toLowerCase();
  const heard = normalize(text);
  if (heard.length === 0) return true;
  // 整段只有括号内的声音标注，如“(拍攝)”“[BLANK_AUDIO]”“（音乐）”。
  if (/^(?:\s*[(（[【［<《][^()（）[\]【】［］<>《》]{0,24}[)）\]】］>》]\s*)+$/u.test(text)) return true;
  if (/^(字幕|subtitles?by|謝謝觀看|谢谢观看|blankaudio|music|音乐|掌声|笑声|静音|无声)/u.test(heard) &&
      heard.length <= 40) return true;
  const promptIndex = argv.indexOf("--prompt");
  const prompt = promptIndex >= 0 ? normalize(argv[promptIndex + 1] ?? "") : "";
  if (prompt.length < 4) return false;
  const segments = text.normalize("NFKC").split(/[\s\p{P}]+/u).map(normalize).filter((segment) => segment.length > 0);
  if (segments.length === 0) return false;
  // 回显是提示词里的连续片段：多段长片段各自出自提示词，或整段输出就是提示词里的一截（含只回显一个常用词，
  // 如静音时的“详细。”）。常用词按非自然顺序排列，“未读事项”这类正常说法不是提示词里的连续片段。
  if (segments.every((segment) => segment.length >= 4 && prompt.includes(segment))) return true;
  const joined = segments.join("");
  return joined.length >= 2 && prompt.includes(joined);
}

const executableName = (commandLine: string): string | null => splitCommandLine(commandLine)[0]?.split("/").pop() ?? null;

export function describeSttCommand(config: SttConfig): { configured: boolean; executable: string | null; placeholder: boolean; timeout_ms: number; fallback_executable: string | null } {
  const fallback = config.fallbackCommand ?? null;
  const fallbackExecutable = fallback === null ? null : executableName(fallback);
  if (config.command === null) {
    return { configured: false, executable: null, placeholder: false, timeout_ms: config.timeoutMs, fallback_executable: fallbackExecutable };
  }
  const argv = splitCommandLine(config.command);
  return {
    configured: true, executable: executableName(config.command), placeholder: argv.some((arg) => arg.includes("{wav}")),
    timeout_ms: config.timeoutMs, fallback_executable: fallbackExecutable,
  };
}

type SttOptions = { sampleRate: number; channels: number; signal?: AbortSignal };

// 只有这几类主命令失败才换兜底：空识别说明主引擎已判定无人声，交给本机模型只会增加幻觉；取消则不再继续。
const FALLBACK_CODES: ReadonlySet<SttFailureCode> = new Set(["stt_failed", "stt_timeout", "stt_invalid_command"]);

export async function transcribePcm(
  config: SttConfig,
  pcm: Buffer,
  options: SttOptions,
): Promise<string> {
  if (config.command === null) {
    throw new SttError("stt_unconfigured", "STT 未配置");
  }
  return runSttCommand(config.command, "OCTO_STT_COMMAND", config.timeoutMs, pcm, options);
}

/** 主识别命令失败或超时后改用 OCTO_STT_FALLBACK_COMMAND（如本机 whisper），返回实际使用的引擎。 */
export async function transcribeWithFallback(
  config: SttConfig,
  pcm: Buffer,
  options: SttOptions,
): Promise<{ text: string; engine: SttEngine; primaryError: SttError | null }> {
  try {
    return { text: await transcribePcm(config, pcm, options), engine: "primary", primaryError: null };
  } catch (error) {
    const fallback = config.fallbackCommand ?? null;
    if (fallback === null || !(error instanceof SttError) || !FALLBACK_CODES.has(error.code) || options.signal?.aborted === true) {
      throw error;
    }
    try {
      const text = await runSttCommand(fallback, "OCTO_STT_FALLBACK_COMMAND", config.timeoutMs, pcm, options);
      return { text, engine: "fallback", primaryError: error };
    } catch (fallbackError) {
      if (fallbackError instanceof SttError) {
        fallbackError.engine = "fallback";
        fallbackError.primaryCode = error.code;
      }
      throw fallbackError;
    }
  }
}

async function runSttCommand(
  commandLine: string,
  name: string,
  timeoutMs: number,
  pcm: Buffer,
  options: SttOptions,
): Promise<string> {
  const argv = splitCommandLine(commandLine);
  if (argv.length === 0 || argv[0] === undefined) {
    throw new SttError("stt_invalid_command", `${name} 为空`);
  }
  if (!argv.some((arg) => arg.includes("{wav}"))) {
    throw new SttError("stt_invalid_command", `${name} 必须包含 {wav} 占位符`);
  }
  const directory = mkdtempSync(join(tmpdir(), "octo-stt-"));
  try {
    const wavPath = join(directory, "audio.wav");
    writeFileSync(wavPath, pcmToWav(pcm, options), { mode: 0o600 });
    const resolved = argv.map((arg) => arg.replaceAll("{wav}", wavPath));
    const command = resolved[0];
    if (command === undefined) {
      throw new SttError("stt_invalid_command", `${name} 为空`);
    }
    let stdout: string;
    try {
      ({ stdout } = await execFileAsync(command, resolved.slice(1), {
        timeout: timeoutMs,
        maxBuffer: MAX_BUFFER_BYTES,
        windowsHide: true,
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      }));
    } catch (error) {
      const failure = error as { name?: string; killed?: boolean; signal?: string | null; code?: unknown; message?: string };
      if (options.signal?.aborted === true || failure.name === "AbortError") {
        throw new SttError("stt_cancelled", "识别已取消", { cause: error });
      }
      if (failure.killed === true || failure.signal === "SIGTERM") {
        throw new SttError("stt_timeout", "识别超时", { cause: error });
      }
      throw new SttError("stt_failed", failure.message ?? "识别命令失败", { cause: error });
    }
    const text = stdout.trim();
    if (text.length === 0) {
      throw new SttError("empty_transcript", "识别结果为空");
    }
    if (looksLikeSttHallucination(text, resolved)) {
      throw new SttError("empty_transcript", "识别结果只有提示词回显或静音幻觉");
    }
    return text;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
