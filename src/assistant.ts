import { createHash, randomUUID } from "node:crypto";
import { negatesActivityAction, parseIntent, parseUsageProvider, type AssistantIntent } from "./assistant-intent.js";
import { formatUsageValue, usageWindowLabel } from "./usage-facts.js";
import { sourceIdentityKey, type SourceObservation } from "./source-observations.js";
import type { Activity, DeviceScope } from "./types.js";
import type { UsageView } from "./usage-facts.js";

/**
 * 设备助手：把转写/文本请求落到真实数据查询与需要确认的事项动作。
 * 只读查询不插入确认；会修改事项的动作必须经设备端显式确认，并在执行时由网关重新校验授权。
 */

export const ASSISTANT_PROTOCOL = "octoooo-assistant/1";
export const ASSISTANT_MAX_TEXT_BYTES = 1500;
export const ASSISTANT_MAX_SPEECH_BYTES = 300;
export const ASSISTANT_TURNS_PER_MINUTE = 30;
const CONVERSATION_IDLE_MS = 10 * 60_000;
const CONFIRMATION_TTL_MS = 60_000;
const MAX_CONVERSATIONS_PER_DEVICE = 4;
const MAX_TURNS_PER_CONVERSATION = 32;
const MAX_LIST_ITEMS = 8;
const SPEECH_LIST_ITEMS = 3;

export interface AssistantDevice {
  id: string;
  tokenHash: string;
  fingerprint: string;
  scopes: DeviceScope[];
}

export type ActivityActionKind = "activity.read" | "activity.dismiss";

export interface AssistantDeps {
  /** 当前设备对象授权内、未读的事项投影；不得产生读态或投递副作用。 */
  unreadActivities(deviceId: string): Activity[];
  /** 当前设备授权内的某条事项投影；无权或不存在返回 null。 */
  activityForDevice(deviceId: string, activityId: string): Activity | null;
  /** 当前设备授权内的来源任务观测；未授权时 granted=false。 */
  sourceTasks(deviceId: string): { granted: boolean; observations: SourceObservation[] };
  /** 当前设备可见的用量事实；无 quota:view 时 granted=false。 */
  usageForDevice(deviceId: string): { granted: boolean; facts: Array<{ id: string; value: UsageView }> };
  /** 由网关重新校验 scope/授权后执行，返回是否真的改变了状态。 */
  executeActivityAction(deviceId: string, action: ActivityActionKind, activityId: string): { changed: boolean; activity: Activity };
  now(): number;
}

export interface AssistantItem {
  ref: number;
  kind: "task" | "activity" | "usage";
  title: string;
  status: string;
  source: string;
  at: string;
  stale?: boolean;
}

export interface AssistantConfirmation {
  id: string;
  action: ActivityActionKind;
  target: { kind: "activity"; id: string; title: string };
  prompt: string;
  options: Array<{ id: "confirm" | "cancel"; label: string }>;
  expires_at: string;
}

export interface AssistantReply {
  type: "assistant.reply";
  conversation_id: string;
  turn_id: string;
  status: "completed" | "needs_confirmation" | "failed" | "cancelled";
  intent: AssistantIntent["kind"] | null;
  text: string;
  scope?: { task_sources: "granted" | "not_granted"; unread_activities: number; reporting_sources?: string[] };
  counts?: Record<string, number>;
  items?: AssistantItem[];
  confirmation?: AssistantConfirmation;
  error?: { code: string; message: string };
  replayed?: true;
  speech?: string;
}

export interface AssistantActionResult {
  type: "assistant.action_result";
  conversation_id: string;
  turn_id: string;
  confirmation_id: string;
  status: "executed" | "already_done" | "cancelled" | "expired" | "failed";
  text: string;
  code?: string;
  duplicate?: true;
  speech?: string;
}

export interface SpeechEvidence {
  bound: boolean;
  activities: Array<{ id: string; updated_at: string }>;
  sources: Array<{ key: string; observed_at: string; status: string }>;
  usages: Array<{ id: string; observed_at: string }>;
  confirmation?: { id: string; expiresAt: number; phase: "pending" | "settled" };
}

export interface SpeechConfirmationState {
  activityId: string;
  expiresAt: number;
  phase: "pending" | "settled";
  superseded: boolean;
}

function unboundEvidence(): SpeechEvidence {
  return { bound: false, activities: [], sources: [], usages: [] };
}

interface PendingConfirmation {
  record: AssistantConfirmation;
  turnId: string;
  expiresAtMs: number;
  superseded: boolean;
  result: AssistantActionResult | null;
  evidence: SpeechEvidence;
}

interface ListRef {
  kind: "task" | "activity" | "usage";
  id: string;
  title: string;
  status: string;
  source: string;
  at: string;
}

interface Conversation {
  deviceId: string;
  tokenHash: string;
  fingerprint: string;
  conversationId: string;
  createdAtMs: number;
  updatedAtMs: number;
  turns: Map<string, { textHash: string; reply: AssistantReply; evidence: SpeechEvidence }>;
  lastList: ListRef[];
  confirmations: Map<string, PendingConfirmation>;
  draft: SpeechEvidence;
}

export class AssistantError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export function truncateUtf8(text: string, maxBytes = ASSISTANT_MAX_TEXT_BYTES): string {
  if (Buffer.byteLength(text) <= maxBytes) return text;
  let out = "";
  let bytes = 0;
  const ellipsisBytes = Buffer.byteLength("…");
  for (const char of text) {
    const size = Buffer.byteLength(char);
    if (bytes + size + ellipsisBytes > maxBytes) break;
    out += char;
    bytes += size;
  }
  return `${out}…`;
}

function joinSpokenTitles(titles: string[]): string {
  if (titles.length === 0) return "";
  if (titles.length === 1) return titles[0]!;
  if (titles.length === 2) return `${titles[0]}和${titles[1]}`;
  return `${titles.slice(0, -1).join("、")}和${titles[titles.length - 1]}`;
}

function speakList(lead: string, titles: string[], total: number, titleChars = 12): string {
  const spoken = titles.slice(0, SPEECH_LIST_ITEMS);
  const rest = Math.max(0, total - spoken.length);
  const named = joinSpokenTitles(spoken.map((title) => shortTitle(title, titleChars)));
  const body = named.length === 0 ? lead : `${lead}${named}`;
  return rest > 0 ? `${body}，还有 ${rest} 项没念。` : `${body}。`;
}

/** 口语化一句，≤ 300 UTF-8 字节；不改变 `text`。 */
export function formatAssistantSpeech(reply: Pick<AssistantReply, "status" | "intent" | "text" | "items" | "counts" | "confirmation" | "error" | "scope">): string {
  if (reply.status === "needs_confirmation") {
    return truncateUtf8(reply.confirmation?.prompt ?? reply.text.split("\n")[0] ?? reply.text, ASSISTANT_MAX_SPEECH_BYTES);
  }
  if (reply.status === "failed" || reply.status === "cancelled") {
    return truncateUtf8(reply.error?.message ?? reply.text, ASSISTANT_MAX_SPEECH_BYTES);
  }
  if (reply.intent?.startsWith("tasks.") && (reply.scope?.task_sources === "not_granted" || reply.counts?.in_progress === undefined)) {
    return truncateUtf8(reply.text.split("\n")[0] ?? reply.text, ASSISTANT_MAX_SPEECH_BYTES);
  }
  const items = reply.items ?? [];
  const titles = items.map((item) => item.title);
  if (reply.intent === "tasks.in_progress") {
    const total = reply.counts?.in_progress ?? 0;
    const stale = reply.counts?.in_progress_stale ?? 0;
    const current = total === 0 ? "当前没有确认正在进行中的任务。" : speakList(`确认有 ${total} 项任务进行中：`, items.filter((item) => !item.stale).map((item) => item.title), total);
    return truncateUtf8(`${current}${stale > 0 ? `另有 ${stale} 项状态已过期，暂时无法确认。` : ""}`, ASSISTANT_MAX_SPEECH_BYTES);
  }
  if (reply.intent === "tasks.needs_attention") {
    const total = reply.counts?.needs_attention ?? items.length;
    if ((reply.counts?.needs_attention_stale ?? 0) > 0) return truncateUtf8(`确认有 ${total} 项等你处理，另有 ${reply.counts?.needs_attention_stale} 项等待状态已过期。`, ASSISTANT_MAX_SPEECH_BYTES);
    if (total === 0) return truncateUtf8("没有等你处理的任务。", ASSISTANT_MAX_SPEECH_BYTES);
    return truncateUtf8(speakList(`有 ${total} 项任务在等你处理：`, titles, total), ASSISTANT_MAX_SPEECH_BYTES);
  }
  if (reply.intent === "tasks.history") {
    if (items.length === 0) return truncateUtf8("授权范围内没有已结束的任务记录。", ASSISTANT_MAX_SPEECH_BYTES);
    return truncateUtf8(speakList("最近结束的任务：", titles, items.length), ASSISTANT_MAX_SPEECH_BYTES);
  }
  if (reply.intent === "tasks.overview") {
    const running = reply.counts?.in_progress ?? 0;
    const attention = reply.counts?.needs_attention ?? 0;
    const unread = reply.counts?.unread ?? 0;
    return truncateUtf8(`来源任务进行中 ${running} 项，等你处理 ${attention} 项，未读事项 ${unread} 条。`, ASSISTANT_MAX_SPEECH_BYTES);
  }
  if (reply.intent === "usage.overview") {
    const total = reply.counts?.usage ?? items.length;
    const stale = reply.counts?.usage_stale ?? 0;
    if (total === 0) return truncateUtf8("授权范围内暂无用量采样。", ASSISTANT_MAX_SPEECH_BYTES);
    const spoken = speakList(`当前有 ${total} 项用量：`, titles, total, 22);
    return truncateUtf8(stale > 0 ? `${spoken.replace(/。$/u, "")}，其中 ${stale} 项是旧采样。` : spoken, ASSISTANT_MAX_SPEECH_BYTES);
  }
  if (reply.intent === "activities.unread") {
    const total = reply.counts?.unread ?? items.length;
    if (total === 0) return truncateUtf8("现在没有未读事项。", ASSISTANT_MAX_SPEECH_BYTES);
    return truncateUtf8(speakList(`你有 ${total} 条未读事项：`, titles, total), ASSISTANT_MAX_SPEECH_BYTES);
  }
  if (reply.intent === "item.detail") {
    const lines = reply.text.split("\n");
    const firstLine = lines[0] ?? reply.text;
    const statusLine = lines.find((line) => line.startsWith("状态："));
    const usageLine = lines.find((line) => line.startsWith("已用") || line === "未知");
    const spoken = statusLine !== undefined
      ? `${shortTitle(firstLine, 18)}，${statusLine.slice("状态：".length)}`
      : usageLine !== undefined
        ? `${shortTitle(firstLine, 18)}，${usageLine}`
        : firstLine;
    return truncateUtf8(`${spoken}。`.replace(/。+/u, "。"), ASSISTANT_MAX_SPEECH_BYTES);
  }
  return truncateUtf8(reply.text.split("\n")[0] ?? reply.text, ASSISTANT_MAX_SPEECH_BYTES);
}

export function formatActionSpeech(text: string): string {
  return truncateUtf8(text, ASSISTANT_MAX_SPEECH_BYTES);
}

function sourceLabel(sourceId: string): string {
  if (sourceId === "codex") return "Codex";
  if (sourceId === "claude-code") return "Claude Code";
  if (sourceId === "cursor") return "Cursor";
  if (sourceId === "devin") return "Devin";
  if (sourceId === "grok") return "Grok Build";
  if (sourceId === "kimi") return "Kimi";
  if (sourceId === "glm") return "GLM";
  if (sourceId === "dsh") return "DeepSeek Harness";
  if (sourceId === "codebuddy") return "CodeBuddy";
  if (sourceId === "workbuddy") return "WorkBuddy";
  if (sourceId === "opencode") return "OpenCode";
  if (sourceId === "qwen") return "Qwen";
  if (sourceId === "qoder") return "Qoder";
  return sourceId;
}

function usageProviderLabel(provider: string): string {
  const lower = provider.toLowerCase();
  if (lower === "codex") return "Codex";
  if (lower === "claude" || lower === "claude-code") return "Claude";
  if (lower === "cursor") return "Cursor";
  if (lower === "openai") return "OpenAI";
  if (lower === "devin") return "Devin";
  if (lower === "grok") return "Grok Build";
  if (lower === "zai" || lower === "glm") return "GLM";
  if (lower === "kimi") return "Kimi";
  if (lower === "dsh") return "DeepSeek Harness";
  if (lower === "codebuddy") return "CodeBuddy";
  if (lower === "workbuddy") return "WorkBuddy";
  if (lower === "opencode") return "OpenCode";
  if (lower === "qwen") return "Qwen";
  if (lower === "qoder") return "Qoder";
  return provider;
}

function usageAccountLabel(account: string, label?: string): string {
  const named = label?.trim();
  if (named) return named;
  return /^[0-9a-f]{64}$/u.test(account) ? "受限账号" : account;
}

function usageMatchesProvider(fact: UsageView, provider: string): boolean {
  const needle = provider.toLowerCase();
  const hay = fact.provider.toLowerCase();
  const account = fact.account.toLowerCase();
  const label = (fact.account_label ?? "").toLowerCase();
  if (needle === "claude") return hay.includes("claude");
  if (needle === "zai" || needle === "glm") return hay === "zai" || hay === "glm" || hay.includes("glm") || account === "glm" || label === "glm";
  if (needle === "deepseek") return hay === "deepseek" || hay === "dsh" || account === "deepseek" || label === "deepseek";
  if (needle === "dsh") return hay === "dsh";
  return hay === needle || hay.includes(needle) || account === needle || label === needle;
}

function ago(at: string, nowMs: number): string {
  const delta = nowMs - Date.parse(at);
  if (!Number.isFinite(delta) || delta < 60_000) return "刚刚";
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)} 分钟前`;
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)} 小时前`;
  return `${Math.floor(delta / 86_400_000)} 天前`;
}

function shortTitle(title: string, chars = 18): string {
  const points = [...title.replace(/\s+/gu, " ").trim()];
  return points.length <= chars ? points.join("") : `${points.slice(0, chars).join("")}…`;
}

const STATUS_TEXT: Record<string, string> = {
  running: "进行中", needs_attention: "等你处理", idle: "空闲", completed: "已完成", failed: "失败", unknown: "状态未知",
};

export class AssistantService {
  private readonly conversations = new Map<string, Conversation>();
  private readonly turnTimes = new Map<string, number[]>();

  constructor(private readonly deps: AssistantDeps) {}

  clear(): void {
    this.conversations.clear();
    this.turnTimes.clear();
  }

  sweep(): void {
    const now = this.deps.now();
    for (const [key, conversation] of this.conversations) {
      if (now - conversation.updatedAtMs > CONVERSATION_IDLE_MS) this.conversations.delete(key);
    }
  }

  /** 同一设备、同一轮是否还有待确认动作（供取消/新一轮失效使用）。 */
  hasPending(deviceId: string, conversationId: string): boolean {
    const conversation = this.conversations.get(`${deviceId}:${conversationId}`);
    return conversation !== undefined && [...conversation.confirmations.values()].some((item) => item.result === null && !item.superseded);
  }

  turn(device: AssistantDevice, input: { conversationId: string; turnId: string; text: string; intent?: AssistantIntent }): AssistantReply {
    const now = this.deps.now();
    const conversation = this.conversation(device, input.conversationId, now);
    const textHash = createHash("sha256").update(input.text).digest("hex");
    const previous = conversation.turns.get(input.turnId);
    if (previous !== undefined) {
      if (previous.textHash !== textHash) {
        return this.failed(input, "turn_conflict", "同一 turn_id 已绑定不同的请求内容，请开始新一轮");
      }
      return { ...previous.reply, replayed: true };
    }
    if (!this.allowTurn(device.id, now)) {
      return this.failed(input, "rate_limited", "请求太频繁，请稍后再试");
    }
    let livePending = false;
    for (const pending of conversation.confirmations.values()) {
      if (pending.result !== null) continue;
      livePending ||= !pending.superseded && now <= pending.expiresAtMs;
      pending.superseded = true;
    }
    conversation.draft = unboundEvidence();
    if (!device.scopes.includes("activity:view") && !device.scopes.includes("quota:view")) {
      return this.remember(conversation, input.turnId, textHash,
        this.failed(input, "forbidden", "此设备没有查看权限"), conversation.draft);
    }
    // 意图模型给出明确意图时采用，否则回落到确定性规则
    const intent = negatesActivityAction(input.text) ? { kind: "unknown" as const } : input.intent !== undefined && input.intent.kind !== "unknown" ? input.intent : parseIntent(input.text);
    let reply: AssistantReply;
    try {
      reply = this.answer(device, conversation, input, intent, now, livePending);
    } catch (error) {
      if (!(error instanceof AssistantError)) throw error;
      conversation.draft = unboundEvidence();
      reply = { ...this.failed(input, error.code, error.message), intent: intent.kind };
    }
    reply.text = truncateUtf8(reply.text);
    reply.speech = formatAssistantSpeech(reply);
    conversation.updatedAtMs = now;
    return this.remember(conversation, input.turnId, textHash, reply, conversation.draft);
  }

  speechAnchor(deviceId: string, conversationId: string, confirmationId: string): SpeechConfirmationState | null {
    const pending = this.conversations.get(`${deviceId}:${conversationId}`)?.confirmations.get(confirmationId);
    if (pending === undefined) return null;
    return {
      activityId: pending.record.target.id,
      expiresAt: pending.expiresAtMs,
      phase: pending.result === null ? "pending" : "settled",
      superseded: pending.superseded && pending.result === null,
    };
  }

  speechEvidence(deviceId: string, conversationId: string, turnId: string, kind: "reply" | "action_result", confirmationId?: string): SpeechEvidence | null {
    const conversation = this.conversations.get(`${deviceId}:${conversationId}`);
    if (conversation === undefined) return null;
    if (kind === "action_result") {
      if (confirmationId === undefined) return unboundEvidence();
      return conversation.confirmations.get(confirmationId)?.evidence ?? unboundEvidence();
    }
    return conversation.turns.get(turnId)?.evidence ?? null;
  }

  confirm(device: AssistantDevice, input: { conversationId: string; turnId: string; confirmationId: string; option: "confirm" | "cancel" }): AssistantActionResult {
    const now = this.deps.now();
    const base = { type: "assistant.action_result" as const, conversation_id: input.conversationId, turn_id: input.turnId, confirmation_id: input.confirmationId };
    const conversation = this.conversations.get(`${device.id}:${input.conversationId}`);
    const pending = conversation?.confirmations.get(input.confirmationId);
    if (conversation === undefined || pending === undefined) {
      const text = "这个确认已失效，未做任何修改。";
      return { ...base, status: "expired", code: "confirmation_missing", text, speech: formatActionSpeech(text) };
    }
    if (pending.result !== null) return { ...pending.result, duplicate: true };
    const settle = (result: Omit<AssistantActionResult, keyof typeof base | "type">): AssistantActionResult => {
      pending.result = { ...base, ...result, speech: formatActionSpeech(result.text) };
      const current = this.deps.activityForDevice(device.id, pending.record.target.id);
      const leaks = result.status === "executed";
      pending.evidence = {
        bound: leaks,
        activities: leaks ? [{ id: pending.record.target.id, updated_at: current?.updated_at ?? "missing" }] : [],
        sources: [],
        usages: [],
        confirmation: { id: pending.record.id, expiresAt: pending.expiresAtMs, phase: "settled" },
      };
      conversation.updatedAtMs = now;
      return pending.result;
    };
    if (pending.turnId !== input.turnId) {
      const text = "确认与当前这一轮不匹配，未做任何修改。";
      return { ...base, status: "failed", code: "turn_mismatch", text, speech: formatActionSpeech(text) };
    }
    if (conversation.tokenHash !== device.tokenHash || conversation.fingerprint !== device.fingerprint) {
      return settle({ status: "failed", code: "authorization_changed", text: "设备授权已变化，未做任何修改。" });
    }
    if (pending.superseded) return settle({ status: "expired", code: "superseded", text: "你已开始新的一轮，之前的操作没有执行。" });
    if (now > pending.expiresAtMs) return settle({ status: "expired", code: "expired", text: "确认已超时，未做任何修改。" });
    if (input.option === "cancel") return settle({ status: "cancelled", text: "已取消，未做任何修改。" });
    const { action, target } = pending.record;
    if (!device.scopes.includes("activity:read")) {
      return settle({ status: "failed", code: "forbidden", text: "此设备没有处理事项的权限，未做任何修改。" });
    }
    try {
      const result = this.deps.executeActivityAction(device.id, action, target.id);
      const verb = action === "activity.read" ? "标为已读" : "关闭";
      return result.changed
        ? settle({ status: "executed", text: `已${verb}：「${shortTitle(target.title, 24)}」` })
        : settle({ status: "already_done", text: `这条事项已经不是未读状态，没有重复${verb}。` });
    } catch (error) {
      const status = (error as { status?: number }).status;
      if (status === 403 || status === 401) {
        return settle({ status: "failed", code: "forbidden", text: "这条事项已不在设备授权范围内，未做任何修改。" });
      }
      if (status === 404 || status === 400) {
        return settle({ status: "failed", code: "not_found", text: "这条事项已不存在，未做任何修改。" });
      }
      throw error;
    }
  }

  cancel(device: AssistantDevice, input: { conversationId: string; turnId?: string }): AssistantReply {
    const conversation = this.conversations.get(`${device.id}:${input.conversationId}`);
    let cancelled = 0;
    if (conversation !== undefined) {
      for (const pending of conversation.confirmations.values()) {
        if (pending.result !== null || (input.turnId !== undefined && pending.turnId !== input.turnId)) continue;
        pending.result = {
          type: "assistant.action_result", conversation_id: input.conversationId, turn_id: pending.turnId,
          confirmation_id: pending.record.id, status: "cancelled", text: "已取消，未做任何修改。",
        };
        cancelled += 1;
      }
    }
    const text = cancelled > 0 ? "已取消，未做任何修改。" : "已取消。";
    const reply: AssistantReply = {
      type: "assistant.reply", conversation_id: input.conversationId, turn_id: input.turnId ?? "", status: "cancelled",
      intent: null, text,
    };
    reply.speech = formatAssistantSpeech(reply);
    return reply;
  }

  private conversation(device: AssistantDevice, conversationId: string, now: number): Conversation {
    const key = `${device.id}:${conversationId}`;
    const existing = this.conversations.get(key);
    if (existing !== undefined && existing.tokenHash === device.tokenHash && existing.fingerprint === device.fingerprint &&
        now - existing.updatedAtMs <= CONVERSATION_IDLE_MS) {
      return existing;
    }
    // 授权或 token 变化后旧上下文与确认一并作废，不能跨绑定延续
    const created: Conversation = {
      deviceId: device.id, tokenHash: device.tokenHash, fingerprint: device.fingerprint, conversationId,
      createdAtMs: now, updatedAtMs: now, turns: new Map(), lastList: [], confirmations: new Map(), draft: unboundEvidence(),
    };
    this.conversations.set(key, created);
    const own = [...this.conversations.entries()].filter(([, item]) => item.deviceId === device.id)
      .sort((a, b) => a[1].updatedAtMs - b[1].updatedAtMs);
    while (own.length > MAX_CONVERSATIONS_PER_DEVICE) {
      const [oldest] = own.shift()!;
      this.conversations.delete(oldest);
    }
    return created;
  }

  private allowTurn(deviceId: string, now: number): boolean {
    const recent = (this.turnTimes.get(deviceId) ?? []).filter((at) => now - at < 60_000);
    if (recent.length >= ASSISTANT_TURNS_PER_MINUTE) {
      this.turnTimes.set(deviceId, recent);
      return false;
    }
    recent.push(now);
    this.turnTimes.set(deviceId, recent);
    return true;
  }

  private remember(conversation: Conversation, turnId: string, textHash: string, reply: AssistantReply, evidence: SpeechEvidence): AssistantReply {
    conversation.turns.set(turnId, { textHash, reply, evidence });
    while (conversation.turns.size > MAX_TURNS_PER_CONVERSATION) {
      const oldest = conversation.turns.keys().next().value as string;
      conversation.turns.delete(oldest);
    }
    return reply;
  }

  private failed(input: { conversationId: string; turnId: string }, code: string, message: string): AssistantReply {
    const reply: AssistantReply = {
      type: "assistant.reply", conversation_id: input.conversationId, turn_id: input.turnId, status: "failed",
      intent: null, text: message, error: { code, message },
    };
    reply.speech = formatAssistantSpeech(reply);
    return reply;
  }

  private answer(device: AssistantDevice, conversation: Conversation, input: { conversationId: string; turnId: string; text: string },
    intent: AssistantIntent, now: number, livePending: boolean): AssistantReply {
    const base = { type: "assistant.reply" as const, conversation_id: input.conversationId, turn_id: input.turnId, intent: intent.kind };
    const unread = this.deps.unreadActivities(device.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    switch (intent.kind) {
      case "tasks.in_progress":
      case "tasks.needs_attention":
      case "tasks.history":
      case "tasks.overview":
        if (!device.scopes.includes("activity:view")) {
          throw new AssistantError("forbidden", "此设备没有查看权限");
        }
        return { ...base, ...this.tasksReply(device, conversation, intent.kind, unread.length, now) };
      case "usage.overview":
        return { ...base, ...this.usageReply(device, conversation, parseUsageProvider(input.text)) };
      case "activities.unread": {
        if (!device.scopes.includes("activity:view")) {
          throw new AssistantError("forbidden", "此设备没有查看权限");
        }
        const shown = unread.slice(0, MAX_LIST_ITEMS);
        conversation.lastList = shown.map((item) => ({ kind: "activity", id: item.id, title: item.title, status: item.status, source: item.source.id, at: item.created_at }));
        conversation.draft = shown.length === 0 ? unboundEvidence() : {
          bound: true,
          activities: shown.map((item) => ({ id: item.id, updated_at: item.updated_at })),
          sources: [],
          usages: [],
        };
        const text = unread.length === 0
          ? "现在没有未读事项。"
          : [`你有 ${unread.length} 条未读事项${unread.length > shown.length ? `，先列出最近 ${shown.length} 条` : ""}：`,
            ...shown.map((item, index) => `${index + 1}. ${shortTitle(item.title)}（${ago(item.created_at, now)}）`),
            device.scopes.includes("activity:read") ? "可以说“把第一条标为已读”。" : ""].filter(Boolean).join("\n");
        return {
          ...base, status: "completed", text,
          scope: { task_sources: this.deps.sourceTasks(device.id).granted ? "granted" : "not_granted", unread_activities: unread.length },
          counts: { unread: unread.length },
          items: conversation.lastList.map((item, index) => ({ ref: index + 1, kind: "activity", title: item.title, status: item.status, source: item.source, at: item.at })),
        };
      }
      case "item.detail": {
        const ref = this.resolve(conversation, intent.ordinal);
        if (ref.kind === "task") {
          if (!device.scopes.includes("activity:view")) {
            throw new AssistantError("forbidden", "此设备没有查看权限");
          }
          const current = this.deps.sourceTasks(device.id).observations.find((item) => sourceIdentityKey(item, item.native_id) === ref.id);
          if (!current) throw new AssistantError("not_found", "这项任务已不在授权范围内，请刷新列表。");
          conversation.draft = {
            bound: true, activities: [], usages: [],
            sources: [{ key: ref.id, observed_at: current.source_observed_at, status: current.status }],
          };
          const status = current.availability === "healthy" ? STATUS_TEXT[current.status] ?? current.status : "观测过期或来源不可用，当前状态未知";
          return { ...base, status: "completed", text: `${current.title}\n\n状态：${status}\n来源：${sourceLabel(current.source_id)}\n最近观测：${ago(current.source_observed_at, now)}` };
        }
        if (ref.kind === "usage") {
          const fact = this.deps.usageForDevice(device.id).facts.find((item) => item.id === ref.id);
          if (fact !== undefined) {
            conversation.draft = { bound: true, activities: [], sources: [], usages: [{ id: fact.id, observed_at: fact.value.observed_at }] };
          }
          return { ...base, status: "completed", text: this.usageDetail(device, ref.id) };
        }
        if (!device.scopes.includes("activity:view")) {
          throw new AssistantError("forbidden", "此设备没有查看权限");
        }
        const activity = this.deps.activityForDevice(device.id, ref.id);
        if (activity === null || activity.status !== "unread") {
          return { ...base, status: "completed", text: "这条事项已不在未读列表中，可能已在其他设备处理。" };
        }
        conversation.draft = { bound: true, activities: [{ id: activity.id, updated_at: activity.updated_at }], sources: [], usages: [] };
        return { ...base, status: "completed", text: `${activity.title}\n\n${activity.body}` };
      }
      case "activity.mark_read":
      case "activity.dismiss": {
        const ref = this.resolve(conversation, intent.ordinal);
        if (ref.kind === "usage") {
          throw new AssistantError("unsupported_target", "用量窗口只能查看，不能标为已读或关闭。");
        }
        if (ref.kind !== "activity") {
          throw new AssistantError("unsupported_target", "来源任务只能在电脑上的对应会话里处理，设备端只能查看。");
        }
        if (!device.scopes.includes("activity:read")) {
          throw new AssistantError("forbidden", "此设备没有处理事项的权限。");
        }
        const activity = this.deps.activityForDevice(device.id, ref.id);
        if (activity === null || activity.status !== "unread") {
          return { ...base, status: "completed", text: "这条事项已不在未读列表中，不需要再处理。" };
        }
        const action: ActivityActionKind = intent.kind === "activity.mark_read" ? "activity.read" : "activity.dismiss";
        const verb = action === "activity.read" ? "标为已读" : "关闭";
        const confirmation: AssistantConfirmation = {
          id: randomUUID(), action, target: { kind: "activity", id: activity.id, title: activity.title },
          prompt: `要把这条事项${verb}吗？`,
          options: [{ id: "confirm", label: `确认${verb}` }, { id: "cancel", label: "取消" }],
          expires_at: new Date(now + CONFIRMATION_TTL_MS).toISOString(),
        };
        conversation.draft = {
          bound: true,
          activities: [{ id: activity.id, updated_at: activity.updated_at }],
          sources: [],
          usages: [],
          confirmation: { id: confirmation.id, expiresAt: now + CONFIRMATION_TTL_MS, phase: "pending" },
        };
        conversation.confirmations.set(confirmation.id, {
          record: confirmation, turnId: input.turnId, expiresAtMs: now + CONFIRMATION_TTL_MS, superseded: false, result: null,
          evidence: unboundEvidence(),
        });
        while (conversation.confirmations.size > MAX_TURNS_PER_CONVERSATION) {
          conversation.confirmations.delete(conversation.confirmations.keys().next().value as string);
        }
        return {
          ...base, status: "needs_confirmation", confirmation,
          text: `要把这条事项${verb}吗？\n「${shortTitle(activity.title, 30)}」\n确认后会同步到所有设备。`,
        };
      }
      case "confirm.spoken":
        return { ...base, status: "completed", text: "为了安全，语音不会直接执行操作。请在设备上选择“确认”或“取消”。" };
      case "cancel":
        return { ...base, status: "completed", text: livePending ? "已取消，未做任何修改。" : "好的。" };
      case "help":
      case "unknown": {
        const heard = intent.kind === "unknown" ? `我没听懂“${shortTitle(input.text, 24)}”。\n` : "";
        const canTasks = device.scopes.includes("activity:view");
        const canUsage = device.scopes.includes("quota:view");
        const canAct = device.scopes.includes("activity:read");
        const parts = [
          canTasks ? "进行中的任务、需要你处理的任务、最近结束的任务、未读事项" : "",
          canUsage ? "用量和额度" : "",
        ].filter(Boolean).join("，以及");
        const action = canAct ? "；也可以在你确认后把某条事项标为已读或关闭" : "";
        const catalog = parts.length === 0 ? "当前授权范围内没有可查询的内容" : `我可以帮你查看：${parts}${action}`;
        return { ...base, status: "completed", text: `${heard}${catalog}。` };
      }
    }
  }

  private resolve(conversation: Conversation, ordinal: number | null): ListRef {
    const list = conversation.lastList;
    if (list.length === 0) throw new AssistantError("no_context", "请先让我列出任务、用量或未读事项，再说第几条。");
    if (ordinal === null) {
      if (list.length === 1) return list[0]!;
      throw new AssistantError("ambiguous_target", `刚才列出了 ${list.length} 条，请说“第几条”。`);
    }
    const ref = ordinal === -1 ? list[list.length - 1] : list[ordinal - 1];
    if (ref === undefined) throw new AssistantError("not_found", `刚才的列表里没有第 ${ordinal} 条。`);
    return ref;
  }

  private tasksReply(device: AssistantDevice, conversation: Conversation, kind: "tasks.in_progress" | "tasks.needs_attention" | "tasks.history" | "tasks.overview",
    unreadCount: number, now: number): Omit<AssistantReply, "type" | "conversation_id" | "turn_id" | "intent"> {
    const access = this.deps.sourceTasks(device.id);
    const unreadNote = `另有 ${unreadCount} 条未读事项（事项不是任务，可以说“查看未读事项”）。`;
    const asked = { "tasks.in_progress": "有哪些任务正在进行", "tasks.needs_attention": "有哪些任务在等你处理", "tasks.history": "最近结束了哪些任务", "tasks.overview": "任务的整体情况" }[kind];
    if (!access.granted) {
      conversation.lastList = [];
      return {
        status: "completed",
        text: `这台设备还没有获授权查看来源任务，所以无法确认${asked}。\n需要在电脑上为本设备设置来源任务授权。\n${unreadNote}`,
        scope: { task_sources: "not_granted", unread_activities: unreadCount },
        counts: { unread: unreadCount },
        items: [],
      };
    }
    const observations = access.observations;
    const scope = { task_sources: "granted" as const, unread_activities: unreadCount, reporting_sources: [...new Set(observations.map((item) => sourceLabel(item.source_id)))] };
    if (observations.length === 0) {
      // 已授权但来源从未上报：没有观测不等于没有任务，计数未知所以不给 0
      conversation.lastList = [];
      return {
        status: "completed",
        text: `本设备已获授权查看来源任务，但授权的来源还没有上报过任务状态，所以现在无法确认${asked}。\n请确认电脑上的任务观测已开启。\n${unreadNote}`,
        scope, counts: { unread: unreadCount }, items: [],
      };
    }
    const fresh = (item: SourceObservation) => item.availability === "healthy";
    const running = observations.filter((item) => item.status === "running" && fresh(item));
    const runningStale = observations.filter((item) => item.status === "running" && !fresh(item));
    const attention = observations.filter((item) => item.status === "needs_attention" && fresh(item));
    const attentionStale = observations.filter((item) => item.status === "needs_attention" && !fresh(item));
    const finished = observations.filter((item) => ["completed", "failed"].includes(item.status))
      .sort((a, b) => b.source_observed_at.localeCompare(a.source_observed_at));
    const counts = { in_progress: running.length, in_progress_stale: runningStale.length, needs_attention: attention.length, needs_attention_stale: attentionStale.length, history: finished.length, unread: unreadCount };
    const line = (item: SourceObservation, index: number) =>
      `${index + 1}. ${shortTitle(item.title)} · ${sourceLabel(item.source_id)} · ${ago(item.source_observed_at, now)}`;
    const setList = (items: SourceObservation[]) => {
      conversation.lastList = items.slice(0, MAX_LIST_ITEMS).map((item) => ({
        kind: "task", id: sourceIdentityKey(item, item.native_id), title: item.title, status: item.status, source: item.source_id, at: item.source_observed_at,
      }));
      conversation.draft = conversation.lastList.length === 0 ? unboundEvidence() : {
        bound: true, activities: [], usages: [],
        sources: conversation.lastList.map((item, index) => ({
          key: item.id,
          observed_at: items[index]?.source_observed_at ?? item.at,
          status: items[index]?.status ?? item.status,
        })),
      };
      return conversation.lastList.map((item, index): AssistantItem => ({
        ref: index + 1, kind: "task", title: item.title, status: item.status, source: item.source, at: item.at,
        ...(items[index] !== undefined && !fresh(items[index]) ? { stale: true } : {}),
      }));
    };
    const scopeLine = `查询范围：本设备已授权来源（${scope.reporting_sources.join("、")}）上报的任务，共 ${observations.length} 个。`;
    if (kind === "tasks.in_progress") {
      const listed = [...running, ...runningStale];
      const items = setList(listed);
      const parts: string[] = [];
      if (running.length === 0) parts.push("当前没有确认正在进行中的任务。");
      else parts.push(`当前有 ${running.length} 项任务正在进行：`, ...running.slice(0, MAX_LIST_ITEMS).map(line));
      if (runningStale.length > 0) {
        parts.push(`另有 ${runningStale.length} 项最后一次观测是进行中，但观测已过期或来源离线，现在无法确认：`,
          ...runningStale.slice(0, Math.max(0, MAX_LIST_ITEMS - running.length)).map((item, index) => line(item, running.length + index)));
      }
      if (attention.length > 0) parts.push(`还有 ${attention.length} 项在等你处理，可以说“需要我处理的任务”。`);
      parts.push(scopeLine, unreadNote);
      return { status: "completed", text: parts.join("\n"), scope, counts, items };
    }
    if (kind === "tasks.needs_attention") {
      const items = setList(attention);
      const text = attention.length === 0
        ? `没有等你处理的任务。\n${scopeLine}`
        : [`有 ${attention.length} 项任务在等你处理，需要在电脑上的对应会话里完成：`, ...attention.slice(0, MAX_LIST_ITEMS).map(line), scopeLine].join("\n");
      return { status: "completed", text: `${text}${attentionStale.length ? `\n另有 ${attentionStale.length} 项等待状态已过期，当前无法确认。` : ""}`, scope, counts, items };
    }
    if (kind === "tasks.history") {
      const shown = finished.slice(0, 5);
      const items = setList(shown);
      const text = shown.length === 0
        ? `授权范围内没有已结束的任务记录。\n${scopeLine}`
        : ["最近结束的任务：", ...shown.map((item, index) => `${line(item, index)} · ${STATUS_TEXT[item.status] ?? item.status}`), scopeLine].join("\n");
      return { status: "completed", text, scope, counts, items };
    }
    conversation.lastList = [];
    conversation.draft = observations.length === 0 ? unboundEvidence() : {
      bound: true, activities: [], usages: [],
      sources: observations.map((item) => ({
        key: sourceIdentityKey(item, item.native_id),
        observed_at: item.source_observed_at,
        status: item.status,
      })),
    };
    return {
      status: "completed",
      text: `来源任务：进行中 ${running.length} 项${runningStale.length ? `（另有 ${runningStale.length} 项观测过期）` : ""}，等你处理 ${attention.length} 项，已结束 ${finished.length} 项。\n未读事项 ${unreadCount} 条（事项不是任务）。\n${scopeLine}`,
      scope, counts, items: [],
    };
  }

  private usageReply(device: AssistantDevice, conversation: Conversation, provider: string | undefined): Omit<AssistantReply, "type" | "conversation_id" | "turn_id" | "intent"> {
    if (!device.scopes.includes("quota:view")) {
      conversation.lastList = [];
      throw new AssistantError("forbidden", "此设备没有查看用量的权限");
    }
    const access = this.deps.usageForDevice(device.id);
    if (!access.granted) {
      conversation.lastList = [];
      throw new AssistantError("forbidden", "此设备没有查看用量的权限");
    }
    const matched = provider === undefined
      ? access.facts
      : access.facts.filter((item) => usageMatchesProvider(item.value, provider));
    if (matched.length === 0) {
      conversation.lastList = [];
      return { status: "completed", text: "授权范围内暂无用量采样。", counts: { usage: 0, usage_stale: 0 }, items: [] };
    }
    const shown = matched.slice(0, MAX_LIST_ITEMS);
    conversation.lastList = shown.map((item) => ({
      kind: "usage" as const, id: item.id,
      title: `${usageProviderLabel(item.value.provider)} · ${usageWindowLabel(item.value.window, item.value.window_minutes)}`,
      status: item.value.value === null ? "unknown" : String(item.value.value),
      source: item.value.provider, at: item.value.observed_at,
    }));
    conversation.draft = {
      bound: true, activities: [], sources: [],
      usages: shown.map((item) => ({ id: item.id, observed_at: item.value.observed_at })),
    };
    const items = shown.map((item, index) => ({
      ref: index + 1, kind: "usage" as const,
      title: `${usageProviderLabel(item.value.provider)} ${usageWindowLabel(item.value.window, item.value.window_minutes)} ${formatUsageValue(item.value.metric, item.value.value)}`,
      status: item.value.stale ? "stale" : "fresh", source: item.value.provider, at: item.value.observed_at,
      ...(item.value.stale ? { stale: true } : {}),
    }));
    const lines = shown.map((item, index) => {
      const stale = item.value.stale ? " · 旧采样" : "";
      const conflict = item.value.conflict ? " · 采样有冲突" : "";
      const inner = item.value.account_label && item.value.account_label.toLowerCase() !== item.value.provider.toLowerCase()
        ? ` · ${item.value.account_label}` : "";
      return `${index + 1}. ${usageProviderLabel(item.value.provider)}${inner} · ${usageWindowLabel(item.value.window, item.value.window_minutes)} · ${formatUsageValue(item.value.metric, item.value.value)}${stale}${conflict}`;
    });
    const staleCount = matched.filter((item) => item.value.stale).length;
    const more = matched.length > shown.length ? `，先列出 ${shown.length} 条` : "";
    return {
      status: "completed",
      text: [`当前有 ${matched.length} 项用量${more}：`, ...lines].join("\n"),
      counts: { usage: matched.length, usage_stale: staleCount },
      items,
    };
  }

  private usageDetail(device: AssistantDevice, usageId: string): string {
    if (!device.scopes.includes("quota:view")) {
      throw new AssistantError("forbidden", "此设备没有查看用量的权限");
    }
    const fact = this.deps.usageForDevice(device.id).facts.find((item) => item.id === usageId);
    if (fact === undefined) return "这条用量已不在授权范围内。";
    const value = fact.value;
    return [
      `${usageProviderLabel(value.provider)} · ${usageWindowLabel(value.window, value.window_minutes)}`,
      formatUsageValue(value.metric, value.value),
      `账号：${usageAccountLabel(value.account, value.account_label)}`,
      `采样：${ago(value.observed_at, this.deps.now())}`,
      value.stale ? "旧采样 · 非实时" : "采样有效",
      value.conflict ? "多个观察源对同一窗口给出了不同数值。" : "",
    ].filter(Boolean).join("\n");
  }
}
