import { digest, type FeishuConfig } from "./protocol.js";
export type SendResult = { state: "confirmed"; messageId: string } | { state: "rejected" | "unknown"; reason: string };
export interface FeishuTransport {
  start(receive: (value: unknown) => void): Promise<void>;
  send(chat: string, anchor: string | null, content: string, requestId: string): Promise<SendResult>;
  close(): void;
  status(): string;
}

/** SDK import and network initialization happen only after an explicit owner enable. */
export async function feishuTransport(config: FeishuConfig): Promise<FeishuTransport> {
  const sdk = await import("@larksuiteoapi/node-sdk");
  const logger = { trace() {}, debug() {}, info() {}, warn() {}, error() {} };
  const abort = new AbortController();
  const httpInstance = sdk.defaultHttpInstance.create({ timeout: 10000, signal: abort.signal });
  httpInstance.interceptors.response.use((response) => response.data);
  const options = { httpInstance: httpInstance as unknown as NonNullable<ConstructorParameters<typeof sdk.Client>[0]["httpInstance"]>, handshakeTimeoutMs: 5000, appId: config.appId, appSecret: config.appSecret, domain: sdk.Domain.Feishu, logger };
  const client = new sdk.Client(options);
  const socket = new sdk.WSClient(options);
  let closed = false;
  return {
    async start(receive) {
      await socket.start({ eventDispatcher: new sdk.EventDispatcher({ logger }).register({ "im.message.receive_v1": (value) => { receive(value); } }) });
    },
    async send(chat, anchor, content, requestId) {
      if (closed) return { state: "rejected", reason: "channel_disabled" };
      try {
        const data = { msg_type: "text" as const, content: JSON.stringify({ text: content }), uuid: digest(requestId).slice(0, 32) };
        const result = anchor
          ? await client.im.message.reply({ path: { message_id: anchor }, data })
          : await client.im.message.create({ params: { receive_id_type: "chat_id" }, data: { ...data, receive_id: chat } });
        if (!Number.isSafeInteger(result.code)) return { state: "unknown", reason: "invalid_platform_code" };
        if (result.code !== 0) return { state: "rejected", reason: `platform_code_${result.code}` };
        const id = result.data?.message_id;
        return typeof id === "string" && id.trim().length > 0 && id.length <= 256 && !/\s|\0/.test(id) ? { state: "confirmed", messageId: id } : { state: "unknown", reason: "missing_message_id" };
      } catch { return { state: "unknown", reason: "transport_result_unknown" }; }
    },
    close() { closed = true; abort.abort(); socket.close({ force: true }); },
    status() { return closed ? "disabled" : socket.getConnectionStatus().state; },
  };
}
