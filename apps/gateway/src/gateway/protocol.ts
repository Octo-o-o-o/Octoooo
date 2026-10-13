import type { IncomingMessage } from "node:http";
import { HttpError } from "./validation.js";
import { projectActivityTo10, projectEventTo10 } from "../contracts.js";
import { protocolVersions, capabilityNames, authClasses, formFactors, occasions, mobilities, presentationCaps,
  type ProtocolVersion, type CapabilityName, type Device, type PublicDevice, type PairingChallenge, type LegacyPairingChallenge, type LegacyPublicDevice,
  type FormFactor, type Occasion, type Mobility, type PresentationCap, type AuthClass } from "../types.js";

export const SUPPORTED_PROTOCOL_VERSIONS: ProtocolVersion[] = [...protocolVersions];

export const HELLO_CAPABILITIES: CapabilityName[] = [...capabilityNames];

export const REQUESTED_PROFILE_KEYS = [
  "form_factor",
  "occasion",
  "mobility",
  "presentation_cap",
] as const;

export const OWNER_PROFILE_KEYS = [...REQUESTED_PROFILE_KEYS, "auth_class"] as const;

export type SocketNegotiationCode =
  | "unsupported_protocol_version"
  | "unsupported_capability"
  | "capability_required"
  | "invalid_profile"
  | "capability_version_mismatch";

export const SOCKET_NEGOTIATION = {
  unsupported_protocol_version: {
    code: "unsupported_protocol_version",
    error: "不支持的协议版本",
    closeCode: 4406,
  },
  unsupported_capability: {
    code: "unsupported_capability",
    error: "不支持的能力",
    closeCode: 4400,
  },
  capability_required: {
    code: "capability_required",
    error: "缺少所需能力",
    closeCode: 4400,
  },
  invalid_profile: {
    code: "invalid_profile",
    error: "profile 无效",
    closeCode: 4400,
  },
  capability_version_mismatch: {
    code: "capability_version_mismatch",
    error: "能力与协议版本不匹配",
    closeCode: 4400,
  },
} as const;

export class SocketNegotiationError extends Error {
  readonly code: SocketNegotiationCode;
  readonly closeCode: number;

  constructor(kind: SocketNegotiationCode) {
    const spec = SOCKET_NEGOTIATION[kind];
    super(spec.error);
    this.code = spec.code;
    this.closeCode = spec.closeCode;
  }
}

export function isProtocolVersion(value: string): value is ProtocolVersion {
  return (SUPPORTED_PROTOCOL_VERSIONS as string[]).includes(value);
}

export function headerText(value: string | string[] | undefined): string | undefined {
  if (value === undefined) return undefined;
  return Array.isArray(value) ? value.join(",") : value;
}

export function firstVersionedMedia(header: string): string | undefined {
  const patterns = [
    /application\/vnd\.octoooo\+json\s*(?:;[^,]*)*?version\s*=\s*"?([0-9]+\.[0-9]+\.[0-9]+)"?/gi,
    /application\/vnd\.octoooo\.v([0-9]+\.[0-9]+\.[0-9]+)\+json/gi,
  ];
  let best: { index: number; version: string } | undefined;
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    let match = pattern.exec(header);
    while (match !== null) {
      const version = match[1];
      if (version !== undefined && (best === undefined || match.index < best.index)) {
        best = { index: match.index, version };
      }
      match = pattern.exec(header);
    }
  }
  return best?.version;
}

export function canonicalizeCapabilities(values: CapabilityName[]): CapabilityName[] {
  const unique = new Set(values);
  return HELLO_CAPABILITIES.filter((name) => unique.has(name));
}

export function projectLegacyPairing(pairing: PairingChallenge): LegacyPairingChallenge {
  return {
    code: pairing.code,
    device_id: pairing.device_id,
    label: pairing.label,
    requested_at: pairing.requested_at,
    expires_at: pairing.expires_at,
    approved_at: pairing.approved_at,
  };
}

export function projectLegacyPublicDevice(
  device: PublicDevice | Device | Record<string, unknown>,
): LegacyPublicDevice {
  const record = device as PublicDevice;
  return {
    id: record.id,
    label: record.label,
    role: record.role,
    target: record.target,
    scopes: record.scopes.filter((scope) => scope !== "quota:view" && scope !== "consumption:view" && scope !== "consumption:glance"),
    approved_at: record.approved_at,
    revoked_at: record.revoked_at,
  };
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isRoutingView(value: unknown): value is Record<string, unknown> {
  if (!isPlainRecord(value)) return false;
  if (!Array.isArray(value.targets) || !Array.isArray(value.reasons)) return false;
  return (
    Object.prototype.hasOwnProperty.call(value, "channels") ||
    Object.prototype.hasOwnProperty.call(value, "presentation_by_target") ||
    Object.prototype.hasOwnProperty.call(value, "action_policy_by_target")
  );
}

export function projectRoutingTo10(value: unknown): unknown {
  if (!isPlainRecord(value)) return value;
  const next: Record<string, unknown> = { ...value };
  if (Array.isArray(next.channels)) {
    next.targets = [...next.channels];
  }
  delete next.channels;
  delete next.presentation_by_target;
  delete next.action_policy_by_target;
  return next;
}

export function projectRoutingEventTo10(value: unknown): unknown {
  if (!isPlainRecord(value) || value.type !== "routing.decided") return value;
  const next: Record<string, unknown> = { ...value, schema_version: "1.0.0" };
  const payload = isPlainRecord(next.payload) ? { ...next.payload } : null;
  if (payload === null || payload.kind !== "inline" || !isPlainRecord(payload.data)) {
    return next;
  }
  const data = payload.data;
  payload.data = {
    activity_id: data.activity_id,
    targets: Array.isArray(data.channels) ? [...data.channels] : data.targets,
    reasons: data.reasons,
  };
  next.payload = payload;
  return next;
}

export function projectOutbound(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value.map((item) => projectOutbound(item));
    }
    if (typeof value !== "object" || value === null) return value;
    const record = value as Record<string, unknown>;
    if (isRoutingView(record)) {
      return projectRoutingTo10(record);
    }
    const next: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(record)) {
      if (key === "scopes" && Array.isArray(item)) {
        next[key] = item.filter((scope) => scope !== "quota:view" && scope !== "consumption:view" && scope !== "consumption:glance");
      } else if (key === "activity") {
        next[key] = projectActivityTo10(item);
      } else if (key === "event") {
        next[key] = projectEventTo10(projectRoutingEventTo10(item));
      } else if (key === "routing") {
        next[key] = projectRoutingTo10(item);
      } else if (key === "activities" && Array.isArray(item)) {
        next[key] = item.map((activity) => projectActivityTo10(activity));
      } else if (key === "pairings" && Array.isArray(item)) {
        next[key] = item.map((pairing) =>
          projectLegacyPairing(pairing as PairingChallenge),
        );
      } else if (key === "devices" && Array.isArray(item)) {
        next[key] = item.map((device) =>
          projectLegacyPublicDevice(device as PublicDevice),
        );
      } else if (key === "device" && typeof item === "object" && item !== null) {
        next[key] = projectLegacyPublicDevice(item as PublicDevice);
      } else {
        next[key] = item;
      }
    }
    return next;
  }

export function unsupportedProtocol(requested: string): HttpError {
    return new HttpError(406, "不支持的协议版本", {
      code: "unsupported_protocol_version",
      requested,
      supported: [...SUPPORTED_PROTOCOL_VERSIONS],
    });
  }

export function assertContentTypeMatchesProtocol(
    request: IncomingMessage,
    selected: ProtocolVersion,
  ): void {
    const contentType = headerText(request.headers["content-type"]);
    if (contentType === undefined) return;
    const versioned = firstVersionedMedia(contentType);
    if (versioned === undefined) return;
    if (versioned !== selected) {
      throw new HttpError(400, "Content-Type 版本与所选协议不一致");
    }
  }

export function selectWsSession(
    message: Record<string, unknown>,
    device: Device | null,
    allowProfileField: boolean,
  ): { protocol: ProtocolVersion; capabilities: CapabilityName[] } {
    const hasProtocol = Object.prototype.hasOwnProperty.call(message, "protocol_version");
    const hasCaps = Object.prototype.hasOwnProperty.call(message, "capabilities");
    let requestedVersion: ProtocolVersion;
    if (hasProtocol) {
      const value = message.protocol_version;
      if (typeof value !== "string" || !isProtocolVersion(value)) {
        throw new SocketNegotiationError("unsupported_protocol_version");
      }
      requestedVersion = value;
    } else if (device !== null) {
      requestedVersion = device.protocol_version;
    } else {
      requestedVersion = "1.0.0";
    }

    let requestedCaps: CapabilityName[];
    if (hasCaps) {
      requestedCaps = parseCapabilityList(message.capabilities);
    } else if (device !== null) {
      requestedCaps = canonicalizeCapabilities(device.capabilities);
    } else {
      requestedCaps = [];
    }

    if (requestedVersion === "1.0.0" && requestedCaps.length > 0) {
      throw new SocketNegotiationError("capability_version_mismatch");
    }
    if (
      allowProfileField &&
      Object.prototype.hasOwnProperty.call(message, "profile") &&
      !requestedCaps.includes("device_profile")
    ) {
      throw new SocketNegotiationError("capability_required");
    }
    return { protocol: requestedVersion, capabilities: requestedCaps };
  }

export function parseCapabilityList(value: unknown): CapabilityName[] {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
      throw new SocketNegotiationError("unsupported_capability");
    }
    const unique = new Set<CapabilityName>();
    for (const item of value) {
      if (
        !HELLO_CAPABILITIES.includes(item as CapabilityName) ||
        !capabilityNames.includes(item as CapabilityName)
      ) {
        throw new SocketNegotiationError("unsupported_capability");
      }
      unique.add(item as CapabilityName);
    }
    return canonicalizeCapabilities([...unique]);
  }

export function parseRequestedProfile(value: unknown): string | null {
    const record = requireProfileObject(value, "ws");
    if (Object.prototype.hasOwnProperty.call(record, "auth_class")) {
      const authClass = record.auth_class;
      if (typeof authClass !== "string" || !authClasses.includes(authClass as AuthClass)) {
        throw new SocketNegotiationError("invalid_profile");
      }
    }
    const canonical: Record<string, string> = {};
    for (const key of REQUESTED_PROFILE_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(record, key)) continue;
      canonical[key] = record[key] as string;
    }
    if (Object.keys(canonical).length === 0) return null;
    return JSON.stringify(canonical);
  }

export function parseOwnerProfile(
    value: unknown,
  ): Partial<Record<(typeof OWNER_PROFILE_KEYS)[number], string>> {
    const record = requireProfileObject(value, "http");
    const parsed: Partial<Record<(typeof OWNER_PROFILE_KEYS)[number], string>> = {};
    for (const key of OWNER_PROFILE_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(record, key)) continue;
      parsed[key] = record[key] as string;
    }
    return parsed;
  }

export function requireProfileObject(
    value: unknown,
    channel: "ws" | "http",
  ): Record<string, unknown> {
    const invalid = (): never => {
      if (channel === "ws") throw new SocketNegotiationError("invalid_profile");
      throw new HttpError(400, "profile 无效", { code: "invalid_profile" });
    };
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return invalid();
    }
    const record = value as Record<string, unknown>;
    const allowed = new Set<string>(OWNER_PROFILE_KEYS);
    for (const key of Object.keys(record)) {
      if (!allowed.has(key)) return invalid();
    }
    const closed: Record<string, readonly string[]> = {
      form_factor: formFactors,
      occasion: occasions,
      mobility: mobilities,
      presentation_cap: presentationCaps,
      auth_class: authClasses,
    };
    for (const key of Object.keys(record)) {
      const expected = closed[key];
      const field = record[key];
      if (expected === undefined || typeof field !== "string" || !expected.includes(field)) {
        return invalid();
      }
    }
    return record;
  }

export function pairingRequestTuple(input: {
    deviceId: string;
    label: string;
    protocol: ProtocolVersion;
    capabilities: CapabilityName[];
    profileJson: string | null;
  }): string {
    return JSON.stringify([
      input.deviceId,
      input.label,
      input.protocol,
      input.capabilities,
      input.profileJson,
    ]);
  }

export function storedPairingTuple(pairing: PairingChallenge): string {
    let capabilities: CapabilityName[] = [];
    if (pairing.requested_capabilities !== null) {
      try {
        capabilities = parseCapabilityList(JSON.parse(pairing.requested_capabilities));
      } catch {
        capabilities = [];
      }
    }
    const protocol =
      pairing.requested_protocol_version !== null &&
      isProtocolVersion(pairing.requested_protocol_version)
        ? pairing.requested_protocol_version
        : "1.0.0";
    return pairingRequestTuple({
      deviceId: pairing.device_id,
      label: pairing.label,
      protocol,
      capabilities,
      profileJson: pairing.requested_profile,
    });
  }

export function pairing11View(pairing: PairingChallenge): Record<string, unknown> {
    return {
      ...projectLegacyPairing(pairing),
      requested_protocol_version: pairing.requested_protocol_version,
      requested_capabilities:
        pairing.requested_capabilities === null
          ? null
          : (JSON.parse(pairing.requested_capabilities) as unknown),
      requested_profile:
        pairing.requested_profile === null
          ? null
          : (JSON.parse(pairing.requested_profile) as unknown),
    };
  }

export function deviceProfile(device: Device | PublicDevice): {
    form_factor: FormFactor;
    occasion: Occasion;
    mobility: Mobility;
    presentation_cap: PresentationCap;
    auth_class: AuthClass;
  } {
    return {
      form_factor: device.form_factor,
      occasion: device.occasion,
      mobility: device.mobility,
      presentation_cap: device.presentation_cap,
      auth_class: device.auth_class,
    };
  }
