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

export async function transcribePcm(
  config: SttConfig,
  pcm: Buffer,
  options: { sampleRate: number; channels: number },
): Promise<string> {
  if (config.command === null) {
    throw new Error("STT 未配置");
  }
  const argv = splitCommandLine(config.command);
  if (argv.length === 0 || argv[0] === undefined) {
    throw new Error("OCTO_STT_COMMAND 为空");
  }
  if (!argv.some((arg) => arg.includes("{wav}"))) {
    throw new Error("OCTO_STT_COMMAND 必须包含 {wav} 占位符");
  }
  const directory = mkdtempSync(join(tmpdir(), "octo-stt-"));
  try {
    const wavPath = join(directory, "audio.wav");
    writeFileSync(wavPath, pcmToWav(pcm, options), { mode: 0o600 });
    const resolved = argv.map((arg) => arg.replaceAll("{wav}", wavPath));
    const command = resolved[0];
    if (command === undefined) {
      throw new Error("OCTO_STT_COMMAND 为空");
    }
    const { stdout } = await execFileAsync(command, resolved.slice(1), {
      timeout: config.timeoutMs,
      maxBuffer: MAX_BUFFER_BYTES,
      windowsHide: true,
    });
    const text = stdout.trim();
    if (text.length === 0) {
      throw new Error("识别结果为空");
    }
    return text;
  } catch (error) {
    if (error instanceof Error && error.message.length > MAX_ERROR_MESSAGE_LENGTH) {
      throw new Error(error.message.slice(0, MAX_ERROR_MESSAGE_LENGTH), {
        cause: error,
      });
    }
    throw error;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
