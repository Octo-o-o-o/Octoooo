import { presentationCapForChannel, type RoutingExplanation } from "../../routing/domain/policy.js";
import type { Activity, PublicDevice as Device, PresentationCap } from "@anyvia/contracts/types";

export function deviceEndpointId(deviceId: string): string {
  return `device:${deviceId}`;
}

export function isLegacyChannelTarget(target: string): boolean {
  return !target.startsWith("device:") && !target.startsWith("channel:");
}

export function deviceCanReceive(device: Device): boolean {
  return device.revoked_at === null && device.scopes.includes("activity:view");
}

export function deviceEligibleForActivity(
  device: Device,
  activity: Activity,
  explanation: RoutingExplanation | null,
  authorizationStartedAt: string = device.approved_at,
): boolean {
  void activity;
  if (!deviceCanReceive(device)) return false;
  if (explanation === null) return false;
  const endpoint = deviceEndpointId(device.id);
  if (explanation.targets.includes(endpoint)) return true;
  const legacyTargets = explanation.targets.filter(isLegacyChannelTarget);
  if (legacyTargets.length === 0) return false;
  return (
    legacyTargets.includes(device.target) &&
    authorizationStartedAt <= explanation.decided_at
  );
}

const presentationRank: Record<PresentationCap, number> = {
  silent: 0,
  summary: 1,
  full: 2,
};

function minPresentation(...caps: PresentationCap[]): PresentationCap {
  return caps.reduce((lowest, cap) =>
    presentationRank[cap] < presentationRank[lowest] ? cap : lowest,
  );
}

function currentSensitivityCap(activity: Activity, device: Device): PresentationCap {
  if (activity.sensitivity !== "high") return "full";
  if (device.auth_class === "weak" || device.occasion === "life") return "summary";
  return "full";
}

function currentPresentationCeiling(activity: Activity, device: Device): PresentationCap {
  return minPresentation(
    device.presentation_cap,
    presentationCapForChannel(device.target) ?? "summary",
    currentSensitivityCap(activity, device),
  );
}

export function presentationCapForDeviceActivity(
  activity: Activity,
  device: Device,
  explanation: RoutingExplanation | null,
  authorizationStartedAt: string = device.approved_at,
): PresentationCap | null {
  if (
    !deviceEligibleForActivity(device, activity, explanation, authorizationStartedAt) ||
    explanation === null
  ) {
    return null;
  }
  const endpoint = deviceEndpointId(device.id);
  const recorded =
    explanation.presentation_by_target[endpoint] ??
    explanation.presentation_by_target[device.target] ??
    explanation.presentation_by_target[`channel:${device.target}`];
  const current = currentPresentationCeiling(activity, device);
  return recorded === undefined ? current : minPresentation(recorded, current);
}

export function presentationAllowsPublish(
  presentation: PresentationCap | null,
): boolean {
  return presentation === "summary" || presentation === "full";
}
