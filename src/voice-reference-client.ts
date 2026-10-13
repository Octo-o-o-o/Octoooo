import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";

/**
 * 语音助手参考客户端：按 docs/contracts/voice-assistant.md 走完整协议（认证 → 能力协商 →
 * 分块上传 → 识别 → 助手回复 → 确认）。它证明协议兼容，不代表任何具体硬件已支持。
 */

export type Message = Record<string, unknown> & { type: string };

export interface ReferenceClientOptions {
  url: string;
  deviceId: string;
  token: string;
  timeoutMs?: number;
}

export interface AudioTurnOptions {
  sampleRate?: number;
  channels?: number;
  chunkBytes?: number;
  /** true 时按采样率节奏发送，模拟边录边传；false 为录完分块上传。 */
  realtime?: boolean;
  conversationId?: string;
  maxDurationMs?: number;
}

export interface AudioTurnResult {
  audioId: string;
  conversationId: string;
  turnId: string;
  accepted: Message | null;
  result: Message;
  reply: Message | null;
}

export class VoiceReferenceClient {
  private readonly queue: Message[] = [];
  private readonly listeners = new Set<() => void>();
  private closed = false;

  private constructor(private readonly socket: WebSocket, private readonly timeoutMs: number) {
    socket.on("message", (data) => {
      this.queue.push(JSON.parse(data.toString()) as Message);
      for (const listener of this.listeners) listener();
    });
    socket.on("close", () => {
      this.closed = true;
      for (const listener of this.listeners) listener();
    });
  }

  static async connect(options: ReferenceClientOptions): Promise<VoiceReferenceClient> {
    const wsUrl = `${options.url.replace(/^http/u, "ws").replace(/\/$/u, "")}/ws`;
    const socket = new WebSocket(wsUrl);
    const client = new VoiceReferenceClient(socket, options.timeoutMs ?? 30_000);
    await client.next((message) => message.type === "hello");
    socket.send(JSON.stringify({ type: "auth", device_id: options.deviceId, token: options.token }));
    const authenticated = await client.next((message) => message.type === "auth.ok" || message.type === "error");
    if (authenticated.type === "error") throw new Error(`认证失败：${String(authenticated.error)}`);
    return client;
  }

  /** 取出第一条满足条件的消息；未知/无关消息保留在队列里。 */
  next(predicate: (message: Message) => boolean, timeoutMs = this.timeoutMs): Promise<Message> {
    return new Promise((resolve, reject) => {
      const check = (): void => {
        const index = this.queue.findIndex(predicate);
        if (index >= 0) {
          cleanup();
          resolve(this.queue.splice(index, 1)[0]!);
        } else if (this.closed) {
          cleanup();
          reject(new Error("连接已关闭"));
        }
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("等待网关消息超时"));
      }, timeoutMs);
      const cleanup = (): void => {
        clearTimeout(timer);
        this.listeners.delete(check);
      };
      this.listeners.add(check);
      check();
    });
  }

  send(message: Message): void {
    this.socket.send(JSON.stringify(message));
  }

  async status(audio?: Record<string, unknown>): Promise<Message> {
    const requestId = randomUUID();
    this.send({ type: "assistant.status", request_id: requestId, ...(audio === undefined ? {} : { audio }) });
    return this.next((message) => (message.type === "assistant.status" && message.request_id === requestId) || message.type === "error");
  }

  async askText(text: string, conversationId: string = randomUUID()): Promise<{ conversationId: string; turnId: string; reply: Message }> {
    const turnId = randomUUID();
    this.send({ type: "assistant.turn", conversation_id: conversationId, turn_id: turnId, text });
    const reply = await this.next((message) => (message.type === "assistant.reply" && message.turn_id === turnId) || message.type === "error");
    return { conversationId, turnId, reply };
  }

  async askAudio(pcm: Buffer, options: AudioTurnOptions = {}): Promise<AudioTurnResult> {
    const sampleRate = options.sampleRate ?? 16_000;
    const channels = options.channels ?? 1;
    const chunkBytes = options.chunkBytes ?? 3_200;
    const audioId = randomUUID();
    const conversationId = options.conversationId ?? randomUUID();
    const turnId = randomUUID();
    const bytesPerMs = (sampleRate * channels * 2) / 1000;
    const durationMs = options.maxDurationMs ?? Math.max(1, Math.ceil(pcm.length / bytesPerMs));
    this.send({
      type: "audio.begin", audio_id: audioId, codec: "pcm-s16le", sample_rate: sampleRate, channels,
      duration_ms: durationMs, conversation_id: conversationId, turn_id: turnId,
    });
    const started = Date.now();
    for (let offset = 0, seq = 0; offset < pcm.length; offset += chunkBytes, seq += 1) {
      const chunk = pcm.subarray(offset, Math.min(pcm.length, offset + chunkBytes));
      if (options.realtime === true) {
        const due = started + offset / bytesPerMs;
        if (due > Date.now()) await new Promise((resolve) => setTimeout(resolve, due - Date.now()));
      }
      this.send({ type: "audio.chunk", audio_id: audioId, seq, data: chunk.toString("base64") });
    }
    this.send({ type: "audio.end", audio_id: audioId });
    const terminal = (message: Message) => message.type === "audio.result" && message.audio_id === audioId;
    const first = await this.next((message) => (message.type === "audio.accepted" && message.audio_id === audioId) || terminal(message));
    const accepted = first.type === "audio.accepted" ? first : null;
    const result = accepted === null ? first : await this.next(terminal);
    const reply = result.status === "recognized"
      ? await this.next((message) => message.type === "assistant.reply" && message.turn_id === turnId)
      : null;
    return { audioId, conversationId, turnId, accepted, result, reply };
  }

  async confirm(reply: Message, option: "confirm" | "cancel"): Promise<Message> {
    const confirmation = reply.confirmation as { id?: string } | undefined;
    if (reply.status !== "needs_confirmation" || typeof confirmation?.id !== "string") {
      throw new Error("该回复不需要确认");
    }
    this.send({
      type: "assistant.confirm", conversation_id: reply.conversation_id, turn_id: reply.turn_id,
      confirmation_id: confirmation.id, option,
    });
    return this.next((message) => message.type === "assistant.action_result" && message.confirmation_id === confirmation.id);
  }

  close(): void {
    this.socket.close();
  }
}
