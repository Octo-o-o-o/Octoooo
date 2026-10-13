import { ClientError } from "../../client-error.js";
import { record, text, type ChannelIdentity } from "../../modules/channel/domain/protocol.js";
export { digest, record, text, privateMessage } from "../../modules/channel/domain/protocol.js";
export type { PrivateMessage } from "../../modules/channel/domain/protocol.js";
export interface FeishuConfig extends ChannelIdentity { appSecret: string; controlAcceptancePath?: string }
export function parseFeishuConfig(env: NodeJS.ProcessEnv): FeishuConfig | undefined {
  if (!env.OCTO_FEISHU_APP_ID) return undefined;
  const audiences = JSON.parse(env.OCTO_FEISHU_TEST_AUDIENCES ?? "[]") as unknown;
  if (!Array.isArray(audiences) || audiences.length > 20) throw new ClientError("飞书测试受众配置无效");
  return { appId: text(env.OCTO_FEISHU_APP_ID), tenant: text(env.OCTO_FEISHU_TENANT), appSecret: text(env.OCTO_FEISHU_APP_SECRET, 4096),
    ...(env.OCTO_FEISHU_CONTROL_ACCEPTANCE ? { controlAcceptancePath: text(env.OCTO_FEISHU_CONTROL_ACCEPTANCE, 4096) } : {}),
    audiences: audiences.map((item) => { const r = record(item); return { actor: text(r.actor), chat: text(r.chat) }; }) };
}
