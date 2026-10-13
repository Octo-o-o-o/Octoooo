import type { PairingChallenge } from "./pairing.js";
import { capabilityNames, deviceTargets, formFactors, mobilities, occasions, presentationCaps, protocolVersions, type DeviceTarget, type CapabilityName, type ProtocolVersion, type DeviceProfileSource, type FormFactor, type Occasion, type Mobility, type PresentationCap, type AuthClass } from "@anyvia/contracts/types";
import { ClientError } from "../../shared/client-error.js";
export function assertDeviceTarget(target: string): asserts target is DeviceTarget {
  if (!(deviceTargets as readonly string[]).includes(target)) {
    throw new ClientError("设备 target 无效");
  }
}

function isClosedValue<T extends string>(
  value: string,
  allowed: readonly T[],
): value is T {
  return (allowed as readonly string[]).includes(value);
}

function parseRequestedProtocol(raw: string | null): ProtocolVersion {
  if (raw === null) return "1.0.0";
  if (isClosedValue(raw, protocolVersions)) return raw;
  throw new ClientError("配对请求的协议版本无效");
}

function parseRequestedCapabilities(raw: string | null): CapabilityName[] {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new ClientError("配对请求的能力无效");
  }
  if (!Array.isArray(parsed)) {
    throw new ClientError("配对请求的能力无效");
  }
  const unique = new Set<CapabilityName>();
  for (const item of parsed) {
    if (typeof item !== "string" || !isClosedValue(item, capabilityNames)) {
      throw new ClientError("配对请求的能力无效");
    }
    unique.add(item);
  }
  return capabilityNames.filter((name) => unique.has(name));
}

export function resolveApprovedDeviceProfile(
  pairing: PairingChallenge,
  target: DeviceTarget,
): {
  protocol_version: ProtocolVersion;
  capabilities: CapabilityName[];
  form_factor: FormFactor;
  occasion: Occasion;
  mobility: Mobility;
  presentation_cap: PresentationCap;
  auth_class: AuthClass;
  profile_source: DeviceProfileSource;
} {
  void target;
  const profile: {
    protocol_version: ProtocolVersion;
    capabilities: CapabilityName[];
    form_factor: FormFactor;
    occasion: Occasion;
    mobility: Mobility;
    presentation_cap: PresentationCap;
    auth_class: AuthClass;
    profile_source: DeviceProfileSource;
  } = {
    protocol_version: parseRequestedProtocol(pairing.requested_protocol_version),
    capabilities: parseRequestedCapabilities(pairing.requested_capabilities),
    form_factor: "computer",
    occasion: "mixed",
    mobility: "fixed",
    presentation_cap: "full",
    auth_class: "weak",
    profile_source: {
      form_factor: "default",
      occasion: "default",
      mobility: "default",
      presentation_cap: "default",
      auth_class: "default",
    },
  };
  if (pairing.requested_profile === null) return profile;
  let requested: unknown;
  try {
    requested = JSON.parse(pairing.requested_profile) as unknown;
  } catch {
    throw new ClientError("配对请求的 profile 无效");
  }
  if (typeof requested !== "object" || requested === null || Array.isArray(requested)) {
    throw new ClientError("配对请求的 profile 无效");
  }
  const record = requested as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(record, "auth_class")) {
    throw new ClientError("配对请求的 profile 无效");
  }
  const allowedKeys = new Set([
    "form_factor",
    "occasion",
    "mobility",
    "presentation_cap",
  ]);
  for (const key of Object.keys(record)) {
    if (!allowedKeys.has(key)) {
      throw new ClientError("配对请求的 profile 无效");
    }
  }
  const overlay = <K extends keyof DeviceProfileSource>(
    key: K,
    allowed: readonly string[],
    assign: (value: string) => void,
  ): void => {
    if (!Object.prototype.hasOwnProperty.call(record, key)) return;
    const value = record[key];
    if (typeof value !== "string" || !allowed.includes(value)) {
      throw new ClientError("配对请求的 profile 无效");
    }
    assign(value);
    profile.profile_source[key] = "requested_profile";
  };
  overlay("form_factor", formFactors, (value) => {
    profile.form_factor = value as FormFactor;
  });
  overlay("occasion", occasions, (value) => {
    profile.occasion = value as Occasion;
  });
  overlay("mobility", mobilities, (value) => {
    profile.mobility = value as Mobility;
  });
  overlay("presentation_cap", presentationCaps, (value) => {
    profile.presentation_cap = value as PresentationCap;
  });
  return profile;
}


export type ApprovedProfile = ReturnType<typeof resolveApprovedDeviceProfile>;
