import { ApplicationError } from "../modules/shared/error.js";
import { ClientError } from "../client-error.js";
import { type SourceIdentity, type SourceObservations } from "../source-observations.js";
import { SupersededCodexRead, type CodexObserver } from "./codex-observer.js";
import { builtinSources } from "./source-connectors.js";

export async function observeCodexTask(store: SourceObservations, identity: SourceIdentity, observer: CodexObserver | null, threadId: string): Promise<boolean> {
  const attemptAt = new Date().toISOString();
  if (observer === null) { store.setHealth(identity, "unconfigured"); return false; }
  try {
    const observation = await observer.read(threadId);
    if (observation.source_id !== identity.source_id || observation.host_id !== identity.host_id || observation.instance_id !== identity.instance_id) throw new ClientError("来源实例不匹配");
    const result = store.ingest(observation);
    if (result.changed) store.setHealth(identity, "healthy", attemptAt);
    return true;
  } catch (error) {
    if (observer.stopped || error instanceof SupersededCodexRead) return false;
    store.setHealth(identity, ((error instanceof ClientError && [401, 403].includes(error.status)) || (error instanceof ApplicationError && error.code === "forbidden")) ? "authentication_failed" : "unreachable", attemptAt);
    return false;
  }
}
export function observeClaudeHook(store: SourceObservations, identity: SourceIdentity, input: unknown, observedAt: string, eventId: string): boolean {
  if (!Number.isFinite(Date.parse(observedAt)) || Date.parse(observedAt) > Date.now() + 300000) return false;
  try {
    const observation = builtinSources.handler("claude-hooks", "observe")(input, { identity, observedAt, eventId });
    const result = store.ingest(observation);
    if (result.changed) store.setHealth(identity, "healthy", observation.source_observed_at);
    return true;
  } catch {
    store.setHealth(identity, "partial_failure", observedAt); return false;
  }
}
