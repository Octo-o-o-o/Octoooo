import { randomUUID } from "node:crypto";
import { controlMessageView, controlText, type AgentInput, type ControlMessage } from "../agent-input.js";
import { ClientError } from "../client-error.js";

export interface VoiceBinding {
  readonly deviceId: string;
  readonly sessionId: string;
  readonly connectionEpoch: string;
  readonly authorizationRevision: string;
}

export interface ConfirmedVoiceInput {
  readonly turnId: string;
  readonly requestId: string;
  readonly text: string;
}

export interface VoiceSessionDeps {
  input: Pick<AgentInput, "submit" | "get">;
  /** Trusted host checks connection, device binding, selected target and grants. */
  isCurrent(binding: Readonly<VoiceBinding>): boolean;
}

export interface SpeechWindow {
  userSpeaking: boolean;
  responsePending: boolean;
  confirmationPending: boolean;
  foreground: boolean;
}

/** Internal host boundary; never expose confirmInput to model tools or wire JSON. */
export class BoundVoiceSession {
  readonly binding: Readonly<VoiceBinding>;
  private closed = false;
  private readonly confirmed = new Map<string, Readonly<ConfirmedVoiceInput>>();

  constructor(binding: VoiceBinding, private readonly deps: VoiceSessionDeps) {
    for (const value of Object.values(binding)) controlText(value);
    this.binding = Object.freeze({ ...binding });
  }

  private assertCurrent(epoch: string): void {
    if (this.closed || epoch !== this.binding.connectionEpoch || !this.deps.isCurrent(this.binding)) {
      throw new ClientError("语音连接或目标授权已变化，请重新选择", 409);
    }
  }

  /** Called only by the authenticated host after explicit text confirmation. */
  confirmInput(epoch: string, turnId: string, text: string): Readonly<ConfirmedVoiceInput> {
    this.assertCurrent(epoch);
    controlText(turnId);
    controlText(text, 16384);
    const prior = this.confirmed.get(turnId);
    if (prior) {
      if (prior.text !== text) throw new ClientError("已确认话轮正文冲突，请新建话轮", 409);
      return prior;
    }
    // Do not evict idempotency evidence to make room for another turn.
    if (this.confirmed.size >= 32) throw new ClientError("语音会话已达轮次上限，请重新连接", 429);
    const input = Object.freeze({ turnId, requestId: randomUUID(), text });
    this.confirmed.set(turnId, input);
    return input;
  }

  submitConfirmed(epoch: string, turnId: string): ReturnType<typeof controlMessageView> {
    this.assertCurrent(epoch);
    const input = this.confirmed.get(turnId);
    if (!input) throw new ClientError("本轮正文尚未确认", 409);
    // AgentInput persists and deduplicates before dispatch; no second task queue.
    const receipt = this.deps.input.submit(this.binding.deviceId, {
      request_id: input.requestId,
      session_id: this.binding.sessionId,
      text: input.text,
    });
    return controlMessageView(receipt);
  }

  status(epoch: string, requestId: string): ReturnType<typeof controlMessageView> {
    this.assertCurrent(epoch);
    const receipt = this.deps.input.get(this.binding.deviceId, requestId);
    this.assertTarget(receipt);
    return controlMessageView(receipt);
  }

  /** Only selects a result; PresentationService still authorizes and owns playback. */
  resultForSpeech(epoch: string, requestId: string, revision: number, window: SpeechWindow): { messageId: string; resultRevision: number } | null {
    const receipt = this.status(epoch, requestId);
    if (receipt.revision !== revision || receipt.state !== "completed" || !receipt.result.trim()) return null;
    if (!window.foreground || window.userSpeaking || window.responsePending || window.confirmationPending) return null;
    return { messageId: receipt.id, resultRevision: receipt.revision };
  }

  private assertTarget(receipt: ControlMessage): void {
    if (receipt.session_id !== this.binding.sessionId) throw new ClientError("请求不属于当前语音目标", 404);
  }

  /** Media shutdown has no AgentInput stop/cancel capability. */
  close(): void {
    this.closed = true;
    this.confirmed.clear();
  }
}
