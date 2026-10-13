import { createHash } from "node:crypto";
import { ClientError } from "../../client-error.js";

export interface FeishuConfig {
  appId: string;
  tenant: string;
  appSecret: string;
  controlAcceptancePath?: string;
  /** Explicitly authorized private test audience; no wildcard or group delivery. */
  audiences: Array<{ actor: string; chat: string }>;
}
export interface PrivateMessage {
  event: string; message: string; app: string; tenant: string; actor: string; chat: string;
  created: number; text: string; parent: string | null;
}
export const digest = (value: unknown): string => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ClientError("飞书数据格式无效");
  return value as Record<string, unknown>;
}
export function text(value: unknown, max = 256): string {
  if (typeof value !== "string" || !value.trim() || Buffer.byteLength(value) > max || [...value].some((character) => character.charCodeAt(0) < 9)) throw new ClientError("飞书字段缺失或超限");
  return value;
}
/** Accept the SDK's normalized v2 event only, whose header fields are flattened by EventDispatcher. */
export function privateMessage(value: unknown, config: FeishuConfig): PrivateMessage {
  const r = record(value), header = r, sender = record(r.sender), message = record(r.message);
  if (header.event_type !== "im.message.receive_v1" || header.app_id !== config.appId || header.tenant_key !== config.tenant || sender.tenant_key !== config.tenant || sender.sender_type !== "user" || message.chat_type !== "p2p" || message.message_type !== "text") throw new ClientError("不支持的安装、操作者或消息类型");
  const actor = text(record(sender.sender_id).open_id), chat = text(message.chat_id);
  if (!config.audiences.some((audience) => audience.actor === actor && audience.chat === chat)) throw new ClientError("测试受众未获许可", 403);
  const created = Number(text(message.create_time));
  if (!Number.isSafeInteger(created) || created > Date.now() + 60000 || created < Date.now() - 86400000) throw new ClientError("消息已过期");
  let content: Record<string, unknown>;
  try { content = record(JSON.parse(text(message.content, 20000))); } catch { throw new ClientError("仅支持有界文字消息"); }
  return { event: text(header.event_id), message: text(message.message_id), app: config.appId, tenant: config.tenant, actor, chat, created,
    text: text(content.text, 12000), parent: message.parent_id ? text(message.parent_id) : null };
}
export function parseFeishuConfig(env: NodeJS.ProcessEnv): FeishuConfig | undefined {
  if (!env.OCTO_FEISHU_APP_ID) return undefined;
  const audiences = JSON.parse(env.OCTO_FEISHU_TEST_AUDIENCES ?? "[]") as unknown;
  if (!Array.isArray(audiences) || audiences.length > 20) throw new ClientError("飞书测试受众配置无效");
  return { appId: text(env.OCTO_FEISHU_APP_ID), tenant: text(env.OCTO_FEISHU_TENANT), appSecret: text(env.OCTO_FEISHU_APP_SECRET, 4096),
    ...(env.OCTO_FEISHU_CONTROL_ACCEPTANCE ? { controlAcceptancePath: text(env.OCTO_FEISHU_CONTROL_ACCEPTANCE, 4096) } : {}),
    audiences: audiences.map((item) => { const r = record(item); return { actor: text(r.actor), chat: text(r.chat) }; }) };
}
