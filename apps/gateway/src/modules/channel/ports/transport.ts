export type SendResult = { state: "confirmed"; messageId: string } | { state: "rejected" | "unknown"; reason: string };
export interface FeishuTransport {
  start(receive: (value: unknown) => void): Promise<void>;
  send(chat: string, anchor: string | null, content: string, requestId: string): Promise<SendResult>;
  close(): void;
  status(): string;
}
