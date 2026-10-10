/** Canonical persisted identity. Legacy Codex arrays MUST remain byte-for-byte unchanged. */
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid native identity");
  return value as Record<string, unknown>;
}
function text(value: unknown, maximum = 65536): string {
  if (typeof value !== "string" || !value || value.length > maximum) throw new Error("Invalid native identity string");
  return value;
}
function positive(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) throw new Error("Invalid native identity revision");
  return value;
}
export function nativeHumanSourceIdentity(registrationId: string, value: unknown): unknown[] {
  text(registrationId, 128);
  const ref = object(value);
  const epoch = text(ref.instanceEpoch);
  const id = ref.requestId;
  if (!(typeof id === "string" && id && id.length <= 256) && !(typeof id === "number" && Number.isSafeInteger(id))) throw new Error("Invalid native JSON-RPC request ID");
  positive(ref.revision);
  if (ref.protocol === "openclaw-gateway") {
    if(typeof id!=="string"||["threadId","turnId","itemId","toolCallId","toolUseId","local","sessionId"].some(k=>k in ref))throw new Error("OpenClaw must retain its actual nullable native identity");
    const nativeSession=ref.nativeSessionId===null?null:text(ref.nativeSessionId,256);
    return ["human-openclaw-v1",registrationId,epoch,"string",id,text(ref.bootId,256),text(ref.socketConnectionId,256),text(ref.deviceId,256),text(ref.sessionKey,256),nativeSession,text(ref.runId,256)];
  }
  if (ref.protocol === "opencode-server") {
    if(typeof id!=="string"||!["permission","question"].includes(String(ref.kind))||["threadId","turnId","itemId","toolCallId","toolUseId","local"].some(k=>k in ref))throw new Error("OpenCode must retain only its actual native identity");
    const session=text(ref.sessionId,200);if(!/^ses[a-zA-Z0-9_-]*$/.test(session)||!(ref.kind==="permission"?/^per[a-zA-Z0-9_-]*$/:/^que[a-zA-Z0-9_-]*$/).test(id))throw new Error("OpenCode native ID invalid");
    return ["human-opencode-v1",registrationId,epoch,"string",id,session,ref.kind];
  }
  if (ref.protocol === "claude-agent-sdk") {
    if(typeof id!=="string"||"threadId" in ref||"turnId" in ref||"itemId" in ref||"toolCallId" in ref)throw new Error("Claude must retain its own native identities");
    const local=object(ref.local);return ["human-claude-sdk-v1",registrationId,epoch,"string",id,text(ref.sessionId,256),text(ref.toolUseId,256),text(local.invocationId,256)];
  }
  if (ref.protocol === "acp-v1") {
    const local = object(ref.local);
    if ("threadId" in ref || "turnId" in ref || "itemId" in ref) throw new Error("ACP cannot claim Codex native identities");
    return ["human-acp-v1", registrationId, epoch, typeof id, id, text(ref.sessionId, 256), text(ref.toolCallId, 256), text(local.invocationId, 256), positive(local.requestOrdinal)];
  }
  if (ref.protocol !== undefined && ref.protocol !== "codex-app-server") throw new Error("Unsupported native identity protocol");
  return ["human-native-v1", registrationId, epoch, typeof id, id, text(ref.threadId), text(ref.turnId), text(ref.itemId)];
}
export function nativeHumanSession(value: unknown): string {
  const ref = object(value);
  if (ref.protocol === "openclaw-gateway") return text(ref.sessionKey,256);
  if (ref.protocol === "acp-v1" || ref.protocol === "claude-agent-sdk" || ref.protocol === "opencode-server") return text(ref.sessionId);
  if (ref.protocol !== undefined && ref.protocol !== "codex-app-server") throw new Error("Unsupported native identity protocol");
  return text(ref.threadId);
}
export function humanBindingSession(value: unknown): string {
  const binding = object(value);
  if (binding.protocol === "openclaw-gateway") return text(binding.nativeSessionKey,256);
  if (binding.protocol === "acp-v1" || binding.protocol === "claude-agent-sdk" || binding.protocol === "opencode-server") return text(binding.nativeSessionId, 256);
  if (binding.protocol !== undefined && binding.protocol !== "codex-app-server") throw new Error("Unsupported native binding protocol");
  return text(binding.threadId);
}
export function assertNativeHumanCanonical(registrationId: string, canonical: string): void {
  const value: unknown = JSON.parse(canonical);
  if (!Array.isArray(value) || value[1] !== registrationId) throw new Error("Invalid fixed native source suppression input");
  const common = { instanceEpoch: value[2], requestId: value[4], revision: 1 };
  let reconstructed: unknown[];
  if (value[0] === "human-native-v1" && value.length === 8) {
    reconstructed = nativeHumanSourceIdentity(registrationId, { ...common, threadId: value[5], turnId: value[6], itemId: value[7] });
  } else if (value[0] === "human-acp-v1" && value.length === 9) {
    reconstructed = nativeHumanSourceIdentity(registrationId, { ...common, protocol: "acp-v1", sessionId: value[5], toolCallId: value[6], local: { invocationId: value[7], requestOrdinal: value[8] } });
  } else if (value[0] === "human-claude-sdk-v1" && value.length === 8) {
    reconstructed=nativeHumanSourceIdentity(registrationId,{...common,protocol:"claude-agent-sdk",sessionId:value[5],toolUseId:value[6],local:{invocationId:value[7]}});
  } else if(value[0] === "human-opencode-v1" && value.length === 7) {
    reconstructed=nativeHumanSourceIdentity(registrationId,{...common,protocol:"opencode-server",sessionId:value[5],kind:value[6]});
  } else if(value[0] === "human-openclaw-v1" && value.length === 11) {
    reconstructed=nativeHumanSourceIdentity(registrationId,{...common,protocol:"openclaw-gateway",bootId:value[5],socketConnectionId:value[6],deviceId:value[7],sessionKey:value[8],nativeSessionId:value[9],runId:value[10]});
  } else throw new Error("Invalid fixed native source suppression input");
  if (JSON.stringify(reconstructed) !== canonical) throw new Error("Native source canonical identity mismatch");
}
