import { validR6Contract } from "@anyvia/contracts/r6";
import type { ObservationInput, UsageFact } from "@anyvia/contracts/resources";

export const SOURCE_PROTOCOL = "anyvia.sources/1";
export interface SourceInstance {
  protocol: typeof SOURCE_PROTOCOL;
  id: string;
  revision: string;
  identity: { source_id: string; instance_id: string; host_id: string };
  capabilities: readonly ("observe" | "usage")[];
  usage: readonly { provider: string; account: string; observer: string }[];
}
export interface SourceBatch { observations: ObservationInput[]; usage: UsageFact[] }
export interface SourceReply extends SourceBatch { protocol: typeof SOURCE_PROTOCOL; instance: string; revision: string; requestId: string }
function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function exact(value: Record<string, unknown>, keys: string[]): boolean { return Object.keys(value).every(key => keys.includes(key)); }
export function validateSourceInstance(value: SourceInstance): void {
  if (!record(value) || !exact(value, ["protocol", "id", "revision", "identity", "capabilities", "usage"]) || value.protocol !== SOURCE_PROTOCOL
    || ![value.id, value.revision].every(item => typeof item === "string" && /^[A-Za-z0-9_.:-]{1,256}$/.test(item))
    || !record(value.identity) || !exact(value.identity, ["source_id", "instance_id", "host_id"])
    || ![value.identity.source_id, value.identity.instance_id, value.identity.host_id].every(item => typeof item === "string" && /^[A-Za-z0-9_.:-]{1,256}$/.test(item))
    || !Array.isArray(value.capabilities) || !value.capabilities.length || new Set(value.capabilities).size !== value.capabilities.length
    || value.capabilities.some(item => item !== "observe" && item !== "usage") || !Array.isArray(value.usage) || value.usage.length > 32
    || value.usage.some(item => !record(item) || !exact(item, ["provider", "account", "observer"]) || ![item.provider, item.account, item.observer].every(text => typeof text === "string" && text.length > 0 && text.length <= 512))
    || (!value.capabilities.includes("usage") && value.usage.length > 0)) throw new Error("Invalid source instance pin");
}
export function validateSourceBatch(instance: SourceInstance, value: unknown): asserts value is SourceBatch {
  if (!record(value) || !exact(value, ["observations", "usage"]) || !Array.isArray(value.observations) || !Array.isArray(value.usage)
    || value.observations.length > 200 || value.usage.length > 200
    || (!instance.capabilities.includes("observe") && value.observations.length > 0) || (!instance.capabilities.includes("usage") && value.usage.length > 0)) throw new Error("Invalid source batch");
  for (const item of value.observations) {
    if (!validR6Contract("source-observation-input", item) || !record(item)
      || Object.entries(instance.identity).some(([key, expected]) => item[key] !== expected)) throw new Error("Source observation escaped its pin");
  }
  for (const item of value.usage) {
    if (!record(item) || !exact(item, ["provider", "account", "window", "metric", "observer", "observed_at", "received_at", "value", "resets_at", "window_minutes", "account_label"])
      || !validR6Contract("usage-view", { ...item, conflict: false, observers: [item.observer], stale: false })
      || !instance.usage.some(scope => scope.provider === item.provider && scope.account === item.account && scope.observer === item.observer)) throw new Error("Usage fact escaped its pin");
  }
}

/** Read-only calls can be sampled again; they never dispatch native control. */
export function httpSource(instance: SourceInstance, options: { endpoint: string; token: string; timeoutMs?: number; maxBytes?: number; fetch?: typeof fetch }) {
  const pin = structuredClone(instance); validateSourceInstance(pin);
  const endpoint = new URL(options.endpoint), timeoutMs = options.timeoutMs ?? 15_000, maxBytes = options.maxBytes ?? 1_048_576;
  if ((endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(endpoint.hostname)))
    || endpoint.username || endpoint.password || endpoint.search || endpoint.hash || endpoint.pathname !== "/"
    || !options.token || /[\r\n]/.test(options.token) || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000
    || !Number.isSafeInteger(maxBytes) || maxBytes < 1024 || maxBytes > 4_194_304) throw new Error("Invalid source transport configuration");
  let closed = false, flight: Promise<SourceBatch> | null = null;
  const controller = new AbortController();
  async function poll(): Promise<SourceBatch> {
    if (closed) throw new Error("Source connector stopped");
    const requestId = crypto.randomUUID(), signal = AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)]);
    const url = new URL("v1/source/snapshot", endpoint); url.searchParams.set("requestId", requestId);
    const response = await (options.fetch ?? fetch)(url, { headers: { Authorization: `Bearer ${options.token}` }, credentials: "omit", redirect: "error", cache: "no-store", signal });
    if (!response.ok || !response.body) { await response.body?.cancel(); throw new Error("Source connector unavailable"); }
    if (Number(response.headers.get("content-length")) > maxBytes) { await response.body.cancel(); throw new Error("Source response too large"); }
    const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let length = 0;
    try {
      for (;;) {
        const part = await reader.read(); if (part.done) break;
        length += part.value.byteLength; if (length > maxBytes) { await reader.cancel(); throw new Error("Source response too large"); } chunks.push(part.value);
      }
    } finally { reader.releaseLock(); }
    if (closed || signal.aborted) throw new Error("Source connector stopped or timed out");
    const bytes = new Uint8Array(length); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!record(value) || !exact(value, ["protocol", "requestId", "instance", "revision", "observations", "usage"]) || value.protocol !== SOURCE_PROTOCOL
      || value.requestId !== requestId || value.instance !== pin.id || value.revision !== pin.revision) throw new Error("Source connector incarnation changed");
    const batch = { observations: value.observations, usage: value.usage }; validateSourceBatch(pin, batch); return batch;
  }
  return {
    sample(): Promise<SourceBatch> { if (!flight) flight = poll().finally(() => { flight = null; }); return flight; },
    async stop(): Promise<void> { closed = true; controller.abort(); await flight?.catch(() => undefined); },
  };
}

/** Host callbacks receive cancellation and must not retain Gateway credentials or storage. */
export function sourceHost(instance: SourceInstance, sample: (signal: AbortSignal) => Promise<SourceBatch>) {
  const pin = structuredClone(instance); validateSourceInstance(pin);
  let stopped = false;
  const controller = new AbortController();
  const pending = new Set<Promise<SourceBatch>>();
  return {
    async snapshot(requestId: string, signal: AbortSignal): Promise<SourceReply> {
      if (stopped || !/^[0-9a-f-]{36}$/.test(requestId) || pending.size >= 32) throw new Error("Source host unavailable");
      const combined = AbortSignal.any([controller.signal, signal]);
      const job = Promise.resolve().then(() => sample(combined)); pending.add(job);
      try {
        const batch = await job;
        if (stopped || combined.aborted) throw new Error("Source sample cancelled");
        validateSourceBatch(pin, batch);
        return { protocol: SOURCE_PROTOCOL, instance: pin.id, revision: pin.revision, requestId, ...batch };
      } finally { pending.delete(job); }
    },
    async stop(): Promise<void> { stopped = true; controller.abort(); await Promise.allSettled(pending); },
  };
}
