#!/usr/bin/env tsx
/**
 * 语音助手参考客户端命令行。设备 token 只从环境变量读取，避免出现在进程参数里。
 *
 *   OCTO_VOICE_DEVICE_TOKEN=... pnpm exec tsx scripts/voice-reference-client.ts \
 *     --url http://127.0.0.1:8788 --device-id <device-id> --status --wav question.wav [--realtime] [--confirm cancel]
 *
 * 输出每一步收到的网关消息（JSON 行）。协议兼容不等于具体硬件支持。
 */
import { readFileSync } from "node:fs";
import { wavToPcm } from "../src/stt.js";
import { VoiceReferenceClient } from "../src/voice-reference-client.js";

function option(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index < 0 ? undefined : process.argv[index + 1];
}

async function main(): Promise<void> {
  const url = option("--url");
  const deviceId = option("--device-id");
  const tokenEnv = option("--token-env") ?? "OCTO_VOICE_DEVICE_TOKEN";
  const token = process.env[tokenEnv];
  if (url === undefined || deviceId === undefined || token === undefined || token.length === 0) {
    throw new Error("用法: OCTO_VOICE_DEVICE_TOKEN=... tsx scripts/voice-reference-client.ts --url <gateway> --device-id <id> [--status] [--text 文本] [--wav 文件] [--realtime] [--chunk-bytes 3200] [--confirm confirm|cancel]");
  }
  const print = (step: string, value: unknown): void => {
    process.stdout.write(`${JSON.stringify({ step, value })}\n`);
  };
  const client = await VoiceReferenceClient.connect({ url, deviceId, token });
  try {
    if (process.argv.includes("--status")) {
      print("status", await client.status({ codecs: ["pcm-s16le"], sample_rates: [16000], channels: [1], streaming: process.argv.includes("--realtime") }));
    }
    let reply: Record<string, unknown> | null = null;
    const wav = option("--wav");
    if (wav !== undefined) {
      const audio = wavToPcm(readFileSync(wav));
      const turn = await client.askAudio(audio.pcm, {
        sampleRate: audio.sampleRate, channels: audio.channels, realtime: process.argv.includes("--realtime"),
        chunkBytes: Number.parseInt(option("--chunk-bytes") ?? "3200", 10),
      });
      print("audio.accepted", turn.accepted);
      print("audio.result", turn.result);
      print("assistant.reply", turn.reply);
      reply = turn.reply;
    }
    const text = option("--text");
    if (text !== undefined) {
      const conversationId = typeof reply?.conversation_id === "string" ? reply.conversation_id : undefined;
      reply = (await client.askText(text, conversationId)).reply;
      print("assistant.reply", reply);
    }
    const choice = option("--confirm");
    if (choice !== undefined && reply !== null && reply.status === "needs_confirmation") {
      if (choice !== "confirm" && choice !== "cancel") throw new Error("--confirm 只能是 confirm 或 cancel");
      print("assistant.action_result", await client.confirm(reply as Parameters<VoiceReferenceClient["confirm"]>[0], choice));
    }
  } finally {
    client.close();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
