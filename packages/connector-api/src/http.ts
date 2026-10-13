import { NativeRejected, ConnectorError, matchesSession, matchesTurn, type ControlCapability, type ControlConnector, type ControlHandlers, type SessionState, type TargetRef, type TurnState } from "./index.js";

export const CONNECTOR_PROTOCOL = "anyvia.connector/1";
export interface ConnectorInstance {
  protocol: typeof CONNECTOR_PROTOCOL;
  id: string;
  revision: string;
  target: TargetRef;
  capabilities: readonly ControlCapability[];
}
export interface ConnectorCall {
  protocol: typeof CONNECTOR_PROTOCOL;
  requestId: string;
  instance: string;
  revision: string;
  target: TargetRef;
  operation: ControlCapability | "prepare";
  arguments: unknown[];
}
export interface ConnectorReply {
  protocol: typeof CONNECTOR_PROTOCOL;
  requestId: string;
  instance: string;
  revision: string;
  target: TargetRef;
  outcome: "result" | "rejected";
  result?: unknown;
}
function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function target(value: unknown, expected: TargetRef): boolean {
  return record(value) && value.host === expected.host && value.instance === expected.instance && value.target === expected.target;
}
function text(value: unknown): value is string { return typeof value === "string" && value.length > 0 && value.length <= 4096; }
function turn(value: unknown): value is TurnState {
  return record(value) && text(value.id) && record(value.ref) && value.ref.id === value.id && record(value.ref.session)
    && text(value.ref.session.id) && ["running", "completed", "failed", "interrupted", "unknown"].includes(String(value.status))
    && (value.result === undefined || typeof value.result === "string");
}
function session(value: unknown): value is SessionState {
  return record(value) && text(value.id) && record(value.ref) && value.ref.id === value.id
    && ["loaded", "unloaded", "unknown"].includes(String(value.availability))
    && typeof value.busy === "boolean" && typeof value.interaction === "boolean" && typeof value.appendable === "boolean"
    && Array.isArray(value.turns) && value.turns.every(turn);
}

/** Caller pins an owner-approved instance. Discovery never grants control. */
export function httpConnector(instance: ConnectorInstance, options: {
  endpoint: string;
  token: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
}): ControlConnector {
  const binding = structuredClone(instance);
  Object.freeze(binding.target); Object.freeze(binding.capabilities); Object.freeze(binding);
  const endpoint = new URL(options.endpoint);
  if ((endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(endpoint.hostname)))
    || endpoint.username || endpoint.password || endpoint.search || endpoint.hash || endpoint.pathname !== "/") throw new Error("Connector requires HTTPS or literal loopback root");
  if (binding.protocol !== CONNECTOR_PROTOCOL || !text(binding.id) || !text(binding.revision) || !text(binding.target.host) || !text(binding.target.instance) || !text(binding.target.target)) throw new Error("Invalid pinned connector instance");
  if (!options.token || /[\r\n]/u.test(options.token)) throw new Error("Connector token required");
  const timeoutMs = options.timeoutMs ?? 30_000, maxBytes = options.maxBytes ?? 1_048_576;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000 || !Number.isSafeInteger(maxBytes) || maxBytes < 1024 || maxBytes > 4_194_304) throw new Error("Invalid connector resource limits");
  const fetcher = options.fetch ?? fetch;
  const pending = new Set<AbortController>();
  let closed = false;
  const mismatch = () => new ConnectorError("target_mismatch", "Connector instance or response changed; reconcile before retry");
  async function call(operation: ControlCapability | "prepare", args: unknown[]): Promise<unknown> {
    if (closed) throw mismatch();
    const request: ConnectorCall = { protocol: CONNECTOR_PROTOCOL, requestId: crypto.randomUUID(), instance: binding.id, revision: binding.revision, target: binding.target, operation, arguments: args };
    const body = JSON.stringify(request);
    if (new TextEncoder().encode(body).byteLength > maxBytes) throw new NativeRejected();
    const controller = new AbortController(); pending.add(controller);
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetcher(new URL("v1/connector/call", endpoint), { method: "POST", body,
        headers: { Authorization: `Bearer ${options.token}`, "Content-Type": "application/json" },
        credentials: "omit", redirect: "error", cache: "no-store", signal: controller.signal });
      if (!response.ok || !response.body) throw new Error("Connector transport failure; delivery may be unknown");
      if (Number(response.headers.get("content-length")) > maxBytes) { await response.body.cancel(); throw new Error("Connector response exceeds size limit"); }
      const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let length = 0;
      try {
        for (;;) {
          const chunk = await reader.read(); if (chunk.done) break;
          length += chunk.value.byteLength;
          if (length > maxBytes) { await reader.cancel(); throw new Error("Connector response exceeds size limit"); }
          chunks.push(chunk.value);
        }
      } finally { reader.releaseLock(); }
      const bytes = new Uint8Array(length); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      if (closed || !record(value) || value.protocol !== CONNECTOR_PROTOCOL || value.requestId !== request.requestId || value.instance !== binding.id || value.revision !== binding.revision || !target(value.target, binding.target)) throw mismatch();
      if (value.outcome === "rejected") throw new NativeRejected();
      if (value.outcome !== "result") throw mismatch();
      return value.result;
    } finally { clearTimeout(timer); pending.delete(controller); }
  }
  const handlers: Partial<ControlHandlers> = {};
  const connector: ControlConnector = { id: binding.id, target: binding.target, capabilities: binding.capabilities, handlers,
    checkTarget() { if (closed) throw mismatch(); },
    matches: (value, expected) => target(value.ref, binding.target) && (expected === undefined || value.id === expected),
    diagnostic: (value, valueTurn) => ({ session: value.diagnostic, turn: valueTurn?.diagnostic }),
    prepare: () => call("prepare", []),
    close() { closed = true; for (const controller of pending) controller.abort(); },
  };
  async function view(operation: "create" | "inspect" | "resume", id?: string): Promise<SessionState> {
    const value = await call(operation, id === undefined ? [] : [id]);
    if (!session(value) || !matchesSession(connector, value, id) || !value.turns.every(item => matchesTurn(connector, value.id, item, item.id))) throw mismatch();
    return value;
  }
  const known = new Set(["create", "inspect", "resume", "lookupTurn", "append", "steer"]);
  for (const capability of binding.capabilities) {
    if (!known.has(capability)) throw new Error("Unknown connector capability");
    if (capability === "create") handlers.create = () => view("create");
    if (capability === "inspect" || capability === "resume") handlers[capability] = id => view(capability, id);
    if (capability === "lookupTurn") handlers.lookupTurn = async (id, turnId) => {
      const value = await call("lookupTurn", [id, turnId]);
      if (value === null) return null;
      if (!turn(value) || !matchesTurn(connector, id, value, turnId)) throw mismatch();
      return value;
    };
    if (capability === "append" || capability === "steer") {
      const accept = async (id: string, args: string[]) => {
        const value = await call(capability, [id, ...args]);
        if (!record(value) || value.kind !== "accepted" || !record(value.turn) || !text(value.turn.id) || !record(value.turn.session)
          || value.turn.session.id !== id || !target(value.turn.session, binding.target)) throw mismatch();
        return { kind: "accepted" as const, turn: { id: value.turn.id, session: { ...binding.target, id } } };
      };
      if (capability === "append") handlers.append = (id, text) => accept(id, [text]);
      else handlers.steer = (id, turnId, text) => accept(id, [turnId, text]);
    }
  }
  return connector;
}

/** Transport-independent host. The process incarnation must have a new revision. */
export function connectorHost(instance: ConnectorInstance, connector: ControlConnector, capacity = 1024) {
  instance = structuredClone(instance);
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 4096 || !target(connector.target, instance.target)
    || instance.protocol !== CONNECTOR_PROTOCOL || instance.capabilities.some(capability => !connector.capabilities.includes(capability))) throw new Error("Invalid connector host registration");
  const receipts = new Map<string, { request: string; reply: Promise<ConnectorReply> }>();
  let stopped = false;
  return {
    async dispatch(input: unknown): Promise<ConnectorReply> {
      if (stopped || !record(input) || Object.keys(input).some(key => !["protocol", "requestId", "instance", "revision", "target", "operation", "arguments"].includes(key))
        || input.protocol !== CONNECTOR_PROTOCOL || !text(input.requestId) || input.instance !== instance.id || input.revision !== instance.revision
        || !target(input.target, instance.target) || !Array.isArray(input.arguments)) throw new ConnectorError("target_mismatch", "Invalid connector invocation");
      const operation = input.operation;
      if (operation !== "prepare" && !instance.capabilities.includes(operation as ControlCapability)) throw new ConnectorError("unsupported_capability", "Undeclared connector operation");
      const count: Record<string, number> = { prepare: 0, create: 0, inspect: 1, resume: 1, lookupTurn: 2, append: 2, steer: 3 };
      if (typeof operation !== "string" || !Object.hasOwn(count, operation) || input.arguments.length !== count[operation]
        || !input.arguments.every(value => typeof value === "string" && value.length > 0 && new TextEncoder().encode(value).byteLength <= 16384)) throw new NativeRejected();
      const requestId = input.requestId;
      const encoded = JSON.stringify(input);
      const prior = receipts.get(requestId);
      if (prior) {
        if (prior.request !== encoded) throw new ConnectorError("target_mismatch", "Connector request ID reused with different contents");
        return prior.reply;
      }
      if (receipts.size >= capacity) throw new NativeRejected();
      const args = input.arguments as string[];
      const reply = Promise.resolve().then(async (): Promise<ConnectorReply> => {
        connector.checkTarget();
        const envelope: Omit<ConnectorReply, "outcome" | "result"> = { protocol: CONNECTOR_PROTOCOL, requestId, instance: instance.id, revision: instance.revision, target: instance.target };
        try {
          let result: unknown;
          if (operation === "prepare") {
            if (!connector.prepare) throw new NativeRejected();
            result = await connector.prepare();
          } else {
            const invoke = connector.handlers[operation as ControlCapability];
            if (!invoke) throw new NativeRejected();
            result = await Reflect.apply(invoke, connector.handlers, args);
          }
          return { ...envelope, outcome: "result", result };
        } catch (error) {
          if (error instanceof NativeRejected) return { ...envelope, outcome: "rejected" };
          throw error;
        }
      });
      receipts.set(requestId, { request: encoded, reply });
      return reply;
    },
    async stop(): Promise<void> {
      stopped = true; connector.close();
      await Promise.allSettled([...receipts.values()].map(receipt => receipt.reply));
      await connector.stopped;
    },
  };
}
