import type { NativeHumanRequest } from "@anyvia/contracts/types";
/** Call only after the live channel validates the exact response against its source options. */
export function nativeHumanResponseNeedsStepUp(native: NativeHumanRequest, response: unknown): boolean {
  if (!response || typeof response !== "object" || Array.isArray(response)) return true;
  if(native.ref.protocol === "openclaw-gateway")return !(native.method === "exec.approval.requested" && "decision" in response && response.decision === "deny");
  if(native.ref.protocol === "opencode-server")return !("action" in response && response.action === "reject");
  if(native.ref.protocol === "claude-agent-sdk")return !(native.method === "can_use_tool" && "behavior" in response && response.behavior === "deny");
  if (native.ref.protocol !== "acp-v1") {
    return !(["item/commandExecution/requestApproval", "item/fileChange/requestApproval"].includes(native.method)
      && "decision" in response && ["decline", "cancel"].includes(String(response.decision)));
  }
  if (native.method !== "session/request_permission" || !("outcome" in response)) return true;
  const outcome = response.outcome;
  if (!outcome || typeof outcome !== "object" || Array.isArray(outcome) || !("outcome" in outcome)) return true;
  if (outcome.outcome === "cancelled") return false;
  if (outcome.outcome !== "selected" || !("optionId" in outcome) || !Array.isArray(native.params.options)) return true;
  const option: unknown = native.params.options.find((item: unknown) => !!item && typeof item === "object" && "optionId" in item && item.optionId === outcome.optionId);
  return !(option && typeof option === "object" && "kind" in option && ["reject_once", "reject_always"].includes(String(option.kind)));
}
