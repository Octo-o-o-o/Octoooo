import { describe, expect, it } from "vitest";
import { looksLikeSttHallucination } from "../src/stt.js";

const argv = ["/opt/homebrew/bin/whisper-cli", "-m", "model.bin", "-l", "zh", "--prompt", "以下是普通话的句子，使用简体中文。", "-f", "audio.wav"];

describe("识别结果幻觉判定（whisper 在静音或听不清时的回显）", () => {
  it.each([
    "普通话的句子，使用简体中文。。普通话的句子，使用简体中文。",
    "普通话的句子，使用简体中文。 普通话的句子，使用简体中文。 普通话的句子，使用简体中文。",
    "以下是普通话的句子。",
    "(字幕:J Chong)",
    "字幕由 Amara.org 社区提供",
    "[BLANK_AUDIO]",
    "（音乐）",
    "(拍攝)",
    "(音声)",
    "(笑) (音)",
    "   ",
  ])("%s → 视为没有清晰语音", (text) => {
    expect(looksLikeSttHallucination(text, argv)).toBe(true);
  });

  it.each([
    "请你帮我查看当前正在进行中的任务有哪些?",
    "把第一条标为已读",
    "查看未读事项",
    "使用简体中文回答我",
    "查看任务（进行中的）",
  ])("%s → 正常转写", (text) => {
    expect(looksLikeSttHallucination(text, argv)).toBe(false);
  });

  it("提示词含常用词时：成串或单个常用词回显都拦截，打散顺序后的正常说法按原话处理", () => {
    const withVocabulary = [...argv.slice(0, 6), "以下是普通话的句子，使用简体中文。常用词：已读、任务、事项、进行中、关闭、未读、标为、详细。", "-f", "audio.wav"];
    expect(looksLikeSttHallucination("常用词：已读、任务、事项。", withVocabulary)).toBe(true);
    expect(looksLikeSttHallucination("以下是普通话的句子，使用简体中文。", withVocabulary)).toBe(true);
    // 真实 whisper base 对 2 秒纯静音在该提示词下的输出
    expect(looksLikeSttHallucination("详细。", withVocabulary)).toBe(true);
    for (const text of ["未读、事项。", "查看未读、事项。", "法第1条标为已读", "关闭第二条试像。", "请你帮我查看当前正在进行中的任务有哪些?"]) {
      expect(looksLikeSttHallucination(text, withVocabulary)).toBe(false);
    }
  });

  it("没有 --prompt 参数时只按已知字幕/空白模式判定", () => {
    expect(looksLikeSttHallucination("普通话的句子", ["whisper-cli", "-f", "a.wav"])).toBe(false);
    expect(looksLikeSttHallucination("(字幕:某人)", ["whisper-cli", "-f", "a.wav"])).toBe(true);
  });
});
