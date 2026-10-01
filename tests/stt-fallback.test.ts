import { existsSync, mkdtempSync, rmSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { describeSttCommand, transcribeWithFallback } from "../src/stt.js";

// 用本机 node 小脚本模拟主 / 兜底识别命令，只验证切换规则，不代表真实识别效果
const directory = mkdtempSync(join(tmpdir(), "octo-stt-fallback-"));
afterAll(() => rmSync(directory, { recursive: true, force: true }));

function command(name: string, body: string): string {
  const path = join(directory, name);
  writeFileSync(path, body);
  return `"${process.execPath}" "${path}"`;
}

const ok = command("ok.mjs", 'process.stdout.write("把第一条标为已读\\n");');
const failing = command("fail.mjs", 'process.stderr.write("upstream down\\n"); process.exit(1);');
const slow = command("slow.mjs", 'setTimeout(() => process.stdout.write("太慢\\n"), 5000);');
const empty = command("empty.mjs", 'process.stdout.write("\\n");');
const echo = command("echo.mjs", 'process.stdout.write("详细。\\n");');
const marker = command("marker.mjs", 'import { writeFileSync } from "../src/test-support/fs-fixtures.js"; writeFileSync(process.argv[2], "ran"); process.stdout.write("兜底结果\\n");');
const pcm = Buffer.alloc(16000);
const options = { sampleRate: 16000, channels: 1 };

describe("STT 主命令失败时改用兜底命令", () => {
  it("主命令成功时不运行兜底命令", async () => {
    const ran = join(directory, "primary-ok-ran");
    const result = await transcribeWithFallback({ command: `${ok} {wav}`, fallbackCommand: `${marker} "${ran}" {wav}`, timeoutMs: 5000 }, pcm, options);
    expect(result).toEqual({ text: "把第一条标为已读", engine: "primary", primaryError: null });
    expect(existsSync(ran)).toBe(false);
  });

  it("主命令失败或超时改用兜底命令，并带回主命令失败码", async () => {
    const failed = await transcribeWithFallback({ command: `${failing} {wav}`, fallbackCommand: `${ok} {wav}`, timeoutMs: 5000 }, pcm, options);
    expect(failed).toMatchObject({ text: "把第一条标为已读", engine: "fallback", primaryError: { code: "stt_failed" } });
    const timedOut = await transcribeWithFallback({ command: `${slow} {wav}`, fallbackCommand: `${ok} {wav}`, timeoutMs: 800 }, pcm, options);
    expect(timedOut).toMatchObject({ text: "把第一条标为已读", engine: "fallback", primaryError: { code: "stt_timeout" } });
  });

  it("主命令判定为空识别或已取消时不兜底，避免把静音交给本机模型产生幻觉", async () => {
    const ran = join(directory, "empty-ran");
    await expect(transcribeWithFallback({ command: `${empty} {wav}`, fallbackCommand: `${marker} "${ran}" {wav}`, timeoutMs: 5000 }, pcm, options))
      .rejects.toMatchObject({ code: "empty_transcript", engine: "primary" });
    const controller = new AbortController();
    controller.abort();
    await expect(transcribeWithFallback({ command: `${slow} {wav}`, fallbackCommand: `${marker} "${ran}" {wav}`, timeoutMs: 5000 }, pcm, { ...options, signal: controller.signal }))
      .rejects.toMatchObject({ code: "stt_cancelled" });
    expect(existsSync(ran)).toBe(false);
  });

  it("兜底命令也失败或只回显提示词时报兜底的失败码，并保留主命令失败码", async () => {
    await expect(transcribeWithFallback({ command: `${failing} {wav}`, fallbackCommand: `${failing} {wav}`, timeoutMs: 5000 }, pcm, options))
      .rejects.toMatchObject({ code: "stt_failed", engine: "fallback", primaryCode: "stt_failed" });
    await expect(transcribeWithFallback({ command: `${failing} {wav}`, fallbackCommand: `${echo} --prompt 常用词：已读、未读、详细 {wav}`, timeoutMs: 5000 }, pcm, options))
      .rejects.toMatchObject({ code: "empty_transcript", engine: "fallback", primaryCode: "stt_failed" });
  });

  it("状态只描述两条命令的可执行文件名，不暴露参数", () => {
    expect(describeSttCommand({ command: "node /repo/scripts/stt-cloud.mjs --provider volcengine {wav}", fallbackCommand: "/opt/homebrew/bin/whisper-cli -m /m.bin --prompt 词 -f {wav}", timeoutMs: 30000 }))
      .toEqual({ configured: true, executable: "node", placeholder: true, timeout_ms: 30000, fallback_executable: "whisper-cli" });
    expect(describeSttCommand({ command: null, timeoutMs: 1 })).toMatchObject({ configured: false, fallback_executable: null });
  });
});
