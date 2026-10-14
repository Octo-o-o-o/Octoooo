import { validDeviceHttpContract } from "@anyvia/contracts/browser";
import { createRequestId } from "./request-id.js";

interface InputTransport {
  request<T>(path: string, options?: RequestInit): Promise<T>;
}

export interface PersonalInputBoundary {
  nodeId: string; authorityEpoch: number; vaultGeneration: number; restrictionSequence: number;
}
export interface PersonalInputPermission {
  id: string; revision: number; label: string; spaceId: string; expected: PersonalInputBoundary;
  target: { hostId: string; connectionId: string; connectionRevision: number; connectionEpoch: number; provider: "claude" | "opencode";
    modelTarget?: { kind: string; providerId: string; modelId: string; variant: string; origin: string; path: string; recipientId: string; credentialReferenceDigest: string; accountEvidence: string;
      billing: { kind: string; priceVersion: string; expiresAt: number; maxRequests: number; maxInputTokens: number; maxOutputTokens: number; maxCostMicros: number } } };
  caseScope: { caseId: string; caseRevision: number; controlGeneration: number; hardConstraintsRevision: number };
  expiresAt: number; maxSubmissions: number; perSubmission: { maxRequests: number; maxCostMicros: number; costUnit: string };
  allowedParts?: Array<"text" | "transcription" | "image">;
}
export interface PersonalInputSubmission {
  id: string; permissionId: string; requestId: string; draftId: string; draftRevision: number; text: string;
  route: { hostId: string; connectionId: string };
}
export interface PersonalInputReceipt {
  version: 1; requestId: string; submissionId: string; permissionId: string;
  state: "prepared" | "pending" | "admitted" | "acknowledged" | "unknown" | "cancelled" | "failed";
  dispatchId: string | null; execution: "not_attested";
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu;
function permissionValid(permission: PersonalInputPermission): void {
  if (!validDeviceHttpContract("personal-device-input", { version: 1, permissions: [permission] }) || permission.expiresAt <= Date.now()
      || (permission.target.modelTarget && permission.target.modelTarget.billing.expiresAt <= Date.now())) throw new Error("个人输入许可已过期或不完整，请重新读取。");
}
function bindReceipt(value: PersonalInputReceipt, original: PersonalInputSubmission): PersonalInputReceipt {
  if (value.requestId !== original.requestId || value.submissionId !== original.id || value.permissionId !== original.permissionId
      || (value.dispatchId !== null && value.dispatchId !== original.id) || value.execution !== "not_attested") throw new Error("回执与原请求不匹配；结果未知。");
  return value;
}
/** v3 has its own exact permission and boundary; no v2 scope or Owner credential substitution. */
export class PersonalInputClient {
  constructor(private readonly device: InputTransport) {}
  private request<T>(body: unknown, signal?: AbortSignal): Promise<T> {
    return this.device.request<T>("/v3/device/personal/input", { method: "POST", body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000) });
  }
  async catalog(signal?: AbortSignal): Promise<PersonalInputPermission[]> {
    const value = await this.request<{ version: 1; permissions: PersonalInputPermission[] }>({ action: "catalog" }, signal);
    if (!Array.isArray(value.permissions) || new Set(value.permissions.map(p => p.id)).size !== value.permissions.length) throw new Error("个人输入目录不匹配。");
    for (const permission of value.permissions) permissionValid(permission);
    return value.permissions;
  }
  prepare(permission: PersonalInputPermission, draft: { id: string; revision: number; text: string }): PersonalInputSubmission {
    permissionValid(permission);
    if (!uuid.test(draft.id) || !Number.isSafeInteger(draft.revision) || draft.revision < 1 || !draft.text.trim()
      || new TextEncoder().encode(draft.text).length > 16384 || (permission.allowedParts && !permission.allowedParts.includes("text"))) throw new Error("草稿不符合当前许可。");
    return { id: createRequestId(), requestId: createRequestId(), permissionId: permission.id, draftId: draft.id,
      draftRevision: draft.revision, text: draft.text, route: { hostId: permission.target.hostId, connectionId: permission.target.connectionId } };
  }
  async submit(original: PersonalInputSubmission, permission: PersonalInputPermission, signal?: AbortSignal): Promise<PersonalInputReceipt> {
    permissionValid(permission);
    if (original.permissionId !== permission.id || original.route.hostId !== permission.target.hostId || original.route.connectionId !== permission.target.connectionId)
      throw new Error("接收方已变化，原草稿未发送。");
    return bindReceipt(await this.request<PersonalInputReceipt>({ action: "submit", input: original, expected: permission.expected }, signal), original);
  }
  async status(original: PersonalInputSubmission, expected: PersonalInputBoundary, signal?: AbortSignal): Promise<PersonalInputReceipt> {
    // Query the original boundary even if its permission has expired. Never create a new submission while reconciling.
    return bindReceipt(await this.request<PersonalInputReceipt>({ action: "status", requestId: original.requestId, expected }, signal), original);
  }
}
