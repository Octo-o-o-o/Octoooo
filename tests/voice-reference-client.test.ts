import { mkdtempSync, rmSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { voiceDoctor } from "../src/cli.js";
import { pcmToWav } from "../src/stt.js";
import { VoiceReferenceClient } from "../src/voice-reference-client.js";
import { r6Gateway, source } from "./helpers/r6-gateway.js";

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function tone(milliseconds: number): Buffer {
  const pcm = Buffer.alloc(Math.round(milliseconds * 16) * 2);
  for (let index = 0; index < pcm.length / 2; index += 1) {
    pcm.writeInt16LE(Math.round(9_000 * Math.sin((index / 16_000) * 2 * Math.PI * 330)), index * 2);
  }
  return pcm;
}

// 测试替身 STT：只证明参考客户端与网关协议兼容，不是真实识别
const fakeStt = { command: `${JSON.stringify(process.execPath)} -e ${JSON.stringify("console.log('查看未读事项')")} {wav}`, timeoutMs: 10_000 };

describe("语音助手参考客户端协议兼容", () => {
  it("缓冲上传与实时流式上传都走通识别、回复与确认取消", async () => {
    const f = await r6Gateway(fakeStt);
    cleanups.push(() => f.close());
    const phone = await f.pair("reference-device");
    const client = await VoiceReferenceClient.connect({ url: f.url, deviceId: phone.id, token: phone.token, timeoutMs: 5_000 });
    cleanups.push(() => client.close());

    expect(await client.status({ codecs: ["pcm-s16le"], sample_rates: [16000], channels: [1], streaming: true })).toMatchObject({
      type: "assistant.status", service: { stt: { state: "configured" } }, audio: { compatible: true },
    });
    const posted = await f.request("/v1/events", source, "POST", { title: "参考客户端事项", body: "正文" });
    const { activity } = await posted.json() as { activity: { id: string } };
    await client.next((message) => message.type === "activity.created");

    const buffered = await client.askAudio(tone(600), { chunkBytes: 4_000 });
    expect(buffered.accepted).toMatchObject({ bytes: 19_200 });
    expect(buffered.result).toMatchObject({ status: "recognized", text: "查看未读事项" });
    expect(buffered.reply).toMatchObject({ intent: "activities.unread", counts: { unread: 1 } });

    const streamed = await client.askAudio(tone(400), { realtime: true, chunkBytes: 1_600, conversationId: buffered.conversationId, maxDurationMs: 15_000 });
    expect(streamed.result).toMatchObject({ status: "recognized" });

    const { reply } = await client.askText("把第一条标为已读", buffered.conversationId);
    expect(reply).toMatchObject({ status: "needs_confirmation", confirmation: { target: { id: activity.id } } });
    expect(await client.confirm(reply, "cancel")).toMatchObject({ status: "cancelled" });
    expect(f.gateway.store.getActivity(activity.id)?.status).toBe("unread");
  });

  it("voice doctor 报告配置与测试识别结果，不输出命令参数", async () => {
    const directory = mkdtempSync(join(tmpdir(), "voice-doctor-"));
    cleanups.push(() => rmSync(directory, { recursive: true, force: true }));
    const wav = join(directory, "sample.wav");
    writeFileSync(wav, pcmToWav(tone(500), { sampleRate: 16_000, channels: 1 }));
    const env = { PATH: process.env.PATH ?? "", OCTO_STT_COMMAND: `${process.execPath} -e "console.log('诊断文本')" -- --token SECRET_ARG {wav}` };
    const passed = await voiceDoctor(["--wav", wav], env);
    expect(passed.ok).toBe(true);
    expect(passed.report).toMatchObject({ configured: true, executable_found: true, placeholder: true, test: { ok: true, chars: 4 } });
    expect(JSON.stringify(passed.report)).not.toContain("SECRET_ARG");
    expect(JSON.stringify(passed.report)).not.toContain("诊断文本");

    const missing = await voiceDoctor([], { PATH: "", OCTO_STT_COMMAND: "definitely-missing-stt {wav}" });
    expect(missing).toMatchObject({ ok: false, report: { executable_found: false } });
    expect((await voiceDoctor([], {})).report).toMatchObject({ configured: false });
  });
});
