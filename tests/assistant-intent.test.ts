import { describe, expect, it } from "vitest";
import { normalizeUtterance, parseIntent, parseOrdinal, parseUsageProvider } from "../src/assistant-intent.js";

describe("助手意图解析（确定性、不可信文本）", () => {
  it.each([
    ["请你帮我查看当前正在进行中的任务有哪些。", "tasks.in_progress"],
    ["請你幫我查看當前正在進行中的任務有哪些?", "tasks.in_progress"],
    ["请 你 帮 我 查看，当前 正在进行中 的任务！", "tasks.in_progress"],
    ["需要我处理的任务有哪些", "tasks.needs_attention"],
    ["最近完成的任务", "tasks.history"],
    ["查看未读事项", "activities.unread"],
    ["查看用量", "usage.overview"],
    ["Codex 额度怎么样", "usage.overview"],
    ["還剩多少配額", "usage.overview"],
    ["用了多少", "usage.overview"],
    ["我有哪些任务", "tasks.overview"],
    ["确认", "confirm.spoken"],
    ["算了", "cancel"],
    ["你能做什么", "help"],
    ["今天天气怎么样", "unknown"],
    ["不要删除第一条", "unknown"],
    ["先不把第一条标为已读", "unknown"],
    ["請不要關閉第二條", "unknown"],
    ["", "unknown"],
  ])("%s → %s", (text, kind) => {
    expect(parseIntent(text).kind).toBe(kind);
  });

  it("动作意图带序数，且不会把“正在处理”误判成待处理", () => {
    expect(parseIntent("把第2条标为已读")).toEqual({ kind: "activity.mark_read", ordinal: 2 });
    expect(parseIntent("關閉第三條事項")).toEqual({ kind: "activity.dismiss", ordinal: 3 });
    expect(parseIntent("第一个详细说说")).toEqual({ kind: "item.detail", ordinal: 1 });
    expect(parseIntent("关闭它")).toEqual({ kind: "activity.dismiss", ordinal: null });
    expect(parseIntent("正在处理的任务").kind).toBe("tasks.in_progress");
  });

  it("标为已读容忍常见识别同音误写，但不把普通句子里的“一度”当成动作", () => {
    // 真实 whisper base 对合成语音的输出
    expect(parseIntent("法第1条标为语读")).toEqual({ kind: "activity.mark_read", ordinal: 1 });
    expect(parseIntent("法第1条标记唯一读")).toEqual({ kind: "activity.mark_read", ordinal: 1 });
    expect(parseIntent("把第一條標為已讀")).toEqual({ kind: "activity.mark_read", ordinal: 1 });
    expect(parseIntent("第二条表为以读")).toEqual({ kind: "activity.mark_read", ordinal: 2 });
    expect(parseIntent("我一度以为任务完成了").kind).not.toBe("activity.mark_read");
    expect(parseIntent("查看未读、事项。").kind).toBe("activities.unread");
    // 真机 Tab5 真人语音的转写
    expect(parseIntent("那第一条片位已读。")).toEqual({ kind: "activity.mark_read", ordinal: 1 });
    expect(parseIntent("第一条已读")).toEqual({ kind: "activity.mark_read", ordinal: 1 });
    expect(parseIntent("有哪些已读的事项").kind).not.toBe("activity.mark_read");
    expect(parseIntent("查看为读事项").kind).not.toBe("activity.mark_read");
  });

  it("序数与归一化", () => {
    expect(parseOrdinal(normalizeUtterance("第十二条"))).toBe(12);
    expect(parseOrdinal(normalizeUtterance("第二十个"))).toBe(20);
    expect(parseOrdinal(normalizeUtterance("最后一条"))).toBe(-1);
    expect(parseOrdinal(normalizeUtterance("第０条"))).toBeNull();
    expect(normalizeUtterance("１２３ 進行中。")).toBe("123进行中");
  });

  it("用量话语里的 provider 只作过滤，不改变意图", () => {
    expect(parseIntent("克劳德用量怎么样").kind).toBe("usage.overview");
    expect(parseUsageProvider("Antigravity 用量怎么样")).toBe("antigravity");
    expect(parseUsageProvider("agy 还剩多少")).toBe("antigravity");
    expect(parseUsageProvider("克劳德用量怎么样")).toBe("claude");
    expect(parseUsageProvider("Cursor 额度")).toBe("cursor");
    expect(parseUsageProvider("OpenAI 配额")).toBe("openai");
    expect(parseUsageProvider("Codex 还剩多少")).toBe("codex");
    expect(parseUsageProvider("Devin 用量怎么样")).toBe("devin");
    expect(parseUsageProvider("devin CLI 还剩多少")).toBe("devin");
    expect(parseUsageProvider("Grok Build 用量怎么样")).toBe("grok");
    expect(parseUsageProvider("grok 还剩多少")).toBe("grok");
    expect(parseUsageProvider("GLM 用量怎么样")).toBe("zai");
    expect(parseUsageProvider("智谱还剩多少")).toBe("zai");
    expect(parseUsageProvider("Kimi 额度")).toBe("kimi");
    expect(parseUsageProvider("DeepSeek Harness 用量")).toBe("dsh");
    expect(parseUsageProvider("DeepSeek 还剩多少")).toBe("deepseek");
    expect(parseUsageProvider("OpenCode 用量")).toBe("opencode");
    expect(parseUsageProvider("CodeBuddy 额度")).toBe("codebuddy");
    expect(parseUsageProvider("Qwen 用量")).toBe("qwen");
    expect(parseUsageProvider("查看用量")).toBeUndefined();
    expect(parseIntent("查看未读事项").kind).toBe("activities.unread");
  });
});
