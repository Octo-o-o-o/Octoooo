import { randomUUID } from "node:crypto";
import { ConnectorError, NativeRejected } from "@anyvia/connector-api";

/** Official OpenCode HTTP API. The caller owns the server, model and workspace. */
export function openCodeConnector(options) {
  options = Object.freeze({ ...options, model: Object.freeze({ ...options.model }), target: Object.freeze({ ...options.target }) });
  const endpoint = new URL(options.endpoint), target = Object.freeze({ ...options.target });
  if (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(endpoint.hostname))) throw new Error("Secure OpenCode endpoint required");
  if (endpoint.pathname !== "/" || endpoint.search || endpoint.hash || endpoint.username || endpoint.password
    || !options.password || !options.directory?.startsWith("/") || !options.model?.providerID || !options.model?.modelID
    || !options.instance || !options.revision || typeof options.version !== "string" || !options.version) throw new Error("Explicit server, workspace, instance and model required");
  const binding = `${options.instance}:${options.revision}`;
  const pending = new Set(); let closed = false;
  const mismatch = () => new ConnectorError("target_mismatch", "OpenCode session or workspace binding changed");
  function checkTarget() { if (closed) throw mismatch(); }
  function sessionPath(id) { if (!/^ses[a-zA-Z0-9_-]{1,200}$/.test(id)) throw new NativeRejected(); return `/session/${encodeURIComponent(id)}`; }
  async function call(path, body) {
    checkTarget(); const controller = new globalThis.AbortController(); pending.add(controller);
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const url = new URL(path, endpoint); url.searchParams.set("directory", options.directory);
      const response = await (options.fetch ?? fetch)(url, { method: body === undefined ? "GET" : "POST", redirect: "error", signal: controller.signal,
        headers: { Authorization: `Basic ${Buffer.from(`opencode:${options.password}`).toString("base64")}`, "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      // Only documented pre-execution validation/authentication refusals are definite.
      if ([400, 401, 403, 404].includes(response.status)) { await response.body?.cancel(); throw new NativeRejected(); }
      if (!response.ok) { await response.body?.cancel(); throw new Error("OpenCode delivery unconfirmed; do not retry automatically"); }
      if (response.status === 204) { checkTarget(); return null; }
      if (!response.body) throw new Error("Missing OpenCode response");
      const chunks = []; let size = 0;
      for await (const chunk of response.body) { size += chunk.length; if (size > 1_048_576) throw new Error("OpenCode response exceeds limit"); chunks.push(chunk); }
      checkTarget(); return JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } finally { clearTimeout(timer); pending.delete(controller); }
  }
  function bound(value, id) {
    if (!value || typeof value.id !== "string" || (id !== undefined && value.id !== id) || value.directory !== options.directory
      || value.metadata?.anyviaConnector !== binding) throw mismatch();
    sessionPath(value.id); return value;
  }
  const ref = (id) => ({ ...target, id });
  function turn(id, message, messages, busy) {
    const answers = messages.filter((item) => item.info.role === "assistant" && item.info.parentID === message.info.id);
    const answer = answers.at(-1), info = answer?.info;
    if (info && (info.path?.cwd !== options.directory || info.providerID !== options.model.providerID || info.modelID !== options.model.modelID)) throw mismatch();
    const finished = Number.isFinite(info?.time?.completed) && typeof info?.finish === "string" && !["tool-calls", "unknown"].includes(info.finish);
    return { id: message.info.id, ref: { session: ref(id), id: message.info.id },
      status: info?.error ? (info.error.name === "MessageAbortedError" ? "interrupted" : "failed") : finished ? "completed" : busy ? "running" : "unknown",
      ...(finished ? { result: answer.parts.filter((part) => part.type === "text" && typeof part.text === "string").map((part) => part.text).join("\n") } : {}),
      diagnostic: { provider: "opencode", nativeMessageId: info?.id ?? null, acceptedUserMessageId: message.info.id } };
  }
  async function verifyServer() {
    const health = await call("/global/health"), path = await call("/path");
    if (health?.healthy !== true || health.version !== options.version || path?.directory !== options.directory) throw mismatch();
    return { version: health.version };
  }
  async function inspect(id) {
    await verifyServer();
    bound(await call(sessionPath(id)), id);
    const statuses = await call("/session/status"), messages = await call(`${sessionPath(id)}/message?limit=100`);
    if (!statuses || Array.isArray(statuses) || !Array.isArray(messages) || messages.some((item) => !item?.info || item.info.sessionID !== id
      || !/^msg[a-zA-Z0-9_-]{1,200}$/.test(item.info.id) || !["user", "assistant"].includes(item.info.role) || !Array.isArray(item.parts))) throw mismatch();
    const state = statuses[id]?.type ?? "idle";
    if (!["idle", "busy", "retry"].includes(state)) throw mismatch();
    const busy = state !== "idle";
    return { id, ref: ref(id), availability: "loaded", busy, interaction: false, appendable: !busy,
      policy: { filesystem: "unknown", approval: "unknown", network: "unknown", source: "resume-receipt" },
      turns: messages.filter((item) => item.info.role === "user").map((item) => turn(id, item, messages, busy)),
      diagnostic: { provider: "opencode", binding, directory: options.directory } };
  }
  return { id: options.instance, target, capabilities: ["create", "inspect", "resume", "lookupTurn", "append"], checkTarget,
    prepare: verifyServer,
    matches(session, id) { return (!id || session.id === id) && session.diagnostic?.binding === binding && session.diagnostic.directory === options.directory; },
    diagnostic(session, state) { return { session: session.diagnostic, turn: state?.diagnostic ?? null }; },
    handlers: {
      async create() { await verifyServer(); const native = bound(await call("/session", { title: "Anyvia owned session", metadata: { anyviaConnector: binding }, permission: [{ permission: "*", pattern: "*", action: "deny" }], model: { id: options.model.modelID, providerID: options.model.providerID } })); return inspect(native.id); },
      inspect, resume: inspect,
      async lookupTurn(id, message) { const value = (await inspect(id)).turns.find((item) => item.id === message); if (!value) throw new Error("Turn absent from bounded history; delivery remains unknown"); return value; },
      async append(id, text) {
        if (typeof text !== "string" || !text.trim() || Buffer.byteLength(text) > 65_536) throw new NativeRejected();
        if (!(await inspect(id)).appendable) throw new NativeRejected();
        const messageID = `msg_${randomUUID().replaceAll("-", "")}`;
        const receipt = await call(`${sessionPath(id)}/prompt_async`, { messageID, model: { ...options.model }, parts: [{ type: "text", text }] });
        if (receipt !== null) throw new Error("Unexpected native receipt; delivery remains unknown");
        return { kind: "accepted", turn: { session: ref(id), id: messageID } };
      },
    },
    close() { closed = true; for (const controller of pending) controller.abort(); pending.clear(); },
  };
}
