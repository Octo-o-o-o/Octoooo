import { createHash } from "node:crypto";
import { ClientError } from "../client-error.js";
import { identityText, observationInput, type ObservationInput, type SourceIdentity, type SourceStatus } from "../source-observations.js";

/** Transport must be an explicitly selected existing app-server connection. No process spawning. */
export interface CodexReadTransport {
  request(method: "thread/read", params: { threadId: string; includeTurns: false }, signal: AbortSignal): Promise<unknown>;
  close(): void;
}
export function codexThreadObservation(identity: SourceIdentity, result: unknown, observedAt: string): ObservationInput {
  if (!result || typeof result !== "object") throw new ClientError("Codex 返回格式无效");
  const thread = (result as { thread?: Record<string, unknown> }).thread;
  if (!thread || typeof thread !== "object") throw new ClientError("Codex thread 缺失");
  const nativeId = identityText(thread.id);
  const status = thread.status as { type?: string; activeFlags?: unknown } | undefined;
  const flags = Array.isArray(status?.activeFlags) ? status.activeFlags : [];
  let state: SourceStatus = "unknown";
  if (status?.type === "active") state = flags.some((flag) => ["waitingOnApproval", "waitingOnUserInput"].includes(String(flag))) ? "needs_attention" : "running";
  else if (status?.type === "idle") state = "idle";
  else if (status?.type === "systemError") state = "failed";
  else if (status?.type !== "notLoaded") throw new ClientError("Codex 状态不受支持");
  const title = typeof thread.name === "string" ? thread.name.slice(0, 256) : "Codex 任务";
  return observationInput({ schema_version: "1.2.0", ...identity, native_id: nativeId,
    observation_id: createHash("sha256").update(JSON.stringify([identity, nativeId, observedAt, state, title])).digest("hex"),
    source_observed_at: observedAt, status: state, capability: "observe", title,
    availability: "healthy",
    reason: status?.type === "notLoaded" ? "not_loaded" : status?.type === "systemError" ? "source_failure" : null });
}
export class SupersededCodexRead extends Error {}

export class CodexObserver {
  private readonly abort = new AbortController();
  private readSequence = 0;
  private readonly currentReads = new Map<string, number>();
  constructor(private readonly identity: SourceIdentity, private readonly transport: CodexReadTransport) {}
  async read(threadId: string, timeoutMs = 5000): Promise<ObservationInput> {
    identityText(threadId);
    if (this.abort.signal.aborted) throw new ClientError("来源适配器已停止");
    const sequence = ++this.readSequence;
    this.currentReads.set(threadId, sequence);
    const observedAt = new Date().toISOString();
    const signal = AbortSignal.any([this.abort.signal, AbortSignal.timeout(timeoutMs)]);
    const result = await new Promise<unknown>((resolve, reject) => {
      const abort = () => reject(new ClientError("Codex 只读请求已取消"));
      signal.addEventListener("abort", abort, { once: true });
      void this.transport.request("thread/read", { threadId, includeTurns: false }, signal)
        .then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
    }).catch((error: unknown) => {
      if (this.currentReads.get(threadId) !== sequence) throw new SupersededCodexRead("来源读取已被替换");
      throw error;
    });
    signal.throwIfAborted();
    if (this.currentReads.get(threadId) !== sequence) throw new SupersededCodexRead("来源读取已被替换");
    const observation = codexThreadObservation(this.identity, result, observedAt);
    if (observation.native_id !== threadId) throw new ClientError("Codex 返回了不同任务");
    return observation;
  }
  get stopped(): boolean { return this.abort.signal.aborted; }
  stop(): void { if (!this.abort.signal.aborted) { this.abort.abort(); this.currentReads.clear(); this.transport.close(); } }
}
