/**
 * 设备语音/文本助手的确定性意图解析。转写文本是不可信输入：这里只做有限意图匹配，
 * 不执行任何命令，也不从文本里读取授权信息。
 */

export type AssistantIntent =
  | { kind: "tasks.in_progress" }
  | { kind: "tasks.needs_attention" }
  | { kind: "tasks.history" }
  | { kind: "tasks.overview" }
  | { kind: "usage.overview" }
  | { kind: "activities.unread" }
  | { kind: "item.detail"; ordinal: number | null }
  | { kind: "activity.mark_read"; ordinal: number | null }
  | { kind: "activity.dismiss"; ordinal: number | null }
  | { kind: "confirm.spoken" }
  | { kind: "cancel" }
  | { kind: "help" }
  | { kind: "unknown" };

/* STT 常把普通话输出成繁体；只映射意图相关的常用字，展示仍用原始转写。 */
const TRADITIONAL: Record<string, string> = {
  請: "请", 幫: "帮", 當: "当", 進: "进", 務: "务", 們: "们", 麼: "么", 麽: "么", 讀: "读",
  標: "标", 記: "记", 關: "关", 閉: "闭", 歷: "历", 處: "处", 確: "确", 認: "认", 條: "条",
  項: "项", 個: "个", 還: "还", 詳: "详", 細: "细", 說: "说", 開: "开", 執: "执", 運: "运",
  時: "时", 這: "这", 裡: "里", 裏: "里", 經: "经", 結: "结", 從: "从", 為: "为", 嗎: "吗",
  沒: "没", 無: "无", 刪: "删", 設: "设", 態: "态", 啟: "启", 動: "动", 顯: "显", 現: "现",
  覽: "览", 絕: "绝", 識: "识", 別: "别", 須: "须", 訊: "讯", 單: "单", 淨: "净", 據: "据",
  報: "报", 講: "讲", 兩: "两", 與: "与", 屬: "属", 額: "额",
};

const CHINESE_DIGITS: Record<string, number> = {
  一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
};

export function normalizeUtterance(text: string): string {
  let out = "";
  for (const char of text.normalize("NFKC")) {
    out += TRADITIONAL[char] ?? char;
  }
  return out.replace(/[\s\p{P}\p{S}]/gu, "").toLowerCase();
}

export function parseOrdinal(normalized: string): number | null {
  if (/最后一(个|条|项|件)/u.test(normalized)) return -1;
  const match = normalized.match(/第([0-9]{1,2}|[一二两三四五六七八九十]{1,2})(个|条|项|件|位)?/u);
  if (match === null || match[1] === undefined) return null;
  const token = match[1];
  if (/^[0-9]+$/u.test(token)) {
    const value = Number.parseInt(token, 10);
    return value > 0 ? value : null;
  }
  if (token.length === 1) return CHINESE_DIGITS[token] ?? null;
  // 十一..十九、二十 以内足够设备小屏列表
  if (token[0] === "十") return 10 + (CHINESE_DIGITS[token[1] ?? ""] ?? 0);
  if (token[1] === "十") return (CHINESE_DIGITS[token[0] ?? ""] ?? 0) * 10;
  return null;
}

export function parseUsageProvider(text: string): string | undefined {
  const normalized = normalizeUtterance(text);
  if (/(claude|克劳德)/u.test(normalized)) return "claude";
  if (/cursor/u.test(normalized)) return "cursor";
  if (/openai/u.test(normalized)) return "openai";
  if (/codex/u.test(normalized)) return "codex";
  if (/devin/u.test(normalized)) return "devin";
  if (/grok/u.test(normalized)) return "grok";
  if (/(glm|智谱|zhipu|\bzai\b|zcode)/u.test(normalized)) return "zai";
  if (/kimi|月之暗面/u.test(normalized)) return "kimi";
  if (/(dsh|deepseekharness|deepseek.?harness)/u.test(normalized)) return "dsh";
  if (/deepseek/u.test(normalized)) return "deepseek";
  if (/opencode/u.test(normalized)) return "opencode";
  if (/workbuddy/u.test(normalized)) return "workbuddy";
  if (/codebuddy/u.test(normalized)) return "codebuddy";
  if (/qwen|通义/u.test(normalized)) return "qwen";
  if (/qoder/u.test(normalized)) return "qoder";
  return undefined;
}

export function negatesActivityAction(text: string): boolean {
  return /(不要|别|不想|先不|无需).*(删除|关闭|忽略|标.*读)/u.test(normalizeUtterance(text));
}

export function parseIntent(text: string): AssistantIntent {
  const normalized = normalizeUtterance(text);
  if (normalized.length === 0) return { kind: "unknown" };
  const ordinal = parseOrdinal(normalized);
  const short = [...normalized].length <= 6;
  if (negatesActivityAction(text)) return { kind: "unknown" };

  if (short && /(取消|算了|不用了|不要了|先不)/u.test(normalized)) return { kind: "cancel" };
  if (short && /^(确认|确定|是的|好的|执行|同意|可以)/u.test(normalized)) return { kind: "confirm.spoken" };
  // 识别常把“标为已读”写成同音字（片位已读、标为语读、标记唯一读）；动作仍须设备上确认，误判不会直接修改。
  // “为/位/成 + 已读”即视为标记；带序数时单独的“已读”也算（如“第一条已读”）。
  if (/(标|表)记?(为|位|唯|成)?(已|以|己|一|语|于|与)(读|独)|(为|位|唯|成)(已|以|己|一|语)(读|独)|已读掉|读掉/u.test(normalized) ||
      (ordinal !== null && /(已|以|己|语)读/u.test(normalized))) {
    return { kind: "activity.mark_read", ordinal };
  }
  if (/(关闭|忽略|删除|删掉|移除|清除)/u.test(normalized) &&
      (ordinal !== null || /(事项|通知|消息|这条|这个|它)/u.test(normalized))) {
    return { kind: "activity.dismiss", ordinal };
  }
  if (ordinal !== null || /(详细|展开|具体|详情|说说|讲讲)/u.test(normalized)) {
    return { kind: "item.detail", ordinal };
  }
  if (/(待确认|需要确认|等我确认|需要我|要我处理|等我处理|待处理|需要处理|卡住)/u.test(normalized)) {
    return { kind: "tasks.needs_attention" };
  }
  if (/(进行中|正在进行|在进行|正在做|正在跑|在跑|运行中|执行中|正在执行|正在处理)/u.test(normalized)) {
    return { kind: "tasks.in_progress" };
  }
  if (/(历史|已完成|完成了|做完|已结束|结束了|失败的|最近完成)/u.test(normalized)) {
    return { kind: "tasks.history" };
  }
  if (/(用量|额度|配额|已用比例|订阅窗口|用了多少|还剩多少)/u.test(normalized)) {
    return { kind: "usage.overview" };
  }
  if (/(未读|新消息|新通知|通知|事项|收件箱)/u.test(normalized)) return { kind: "activities.unread" };
  if (/任务/u.test(normalized)) return { kind: "tasks.overview" };
  if (/(你能做什么|能做什么|怎么用|帮助|功能)/u.test(normalized)) return { kind: "help" };
  return { kind: "unknown" };
}
