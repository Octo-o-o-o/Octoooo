export const activityStatuses = ["unread", "read", "dismissed"] as const;

export type ActivityStatus = (typeof activityStatuses)[number];

export const deliveryStatuses = [
  "unknown",
  "pending",
  "delivered",
  "acknowledged",
  "failed",
  "read",
  "dismissed",
] as const;

export type DeliveryStatus = (typeof deliveryStatuses)[number];

export const contextModes = ["home", "away", "dnd"] as const;
export type ContextMode = (typeof contextModes)[number];

export interface ContextState {
  context: ContextMode;
  updated_at: string;
}

export interface ActivityDelivery {
  surface_id: string;
  status: DeliveryStatus;
  updated_at: string;
  acknowledged_at: string | null;
}

export const urgencyLevels = ["low", "normal", "high", "critical"] as const;
export type UrgencyLevel = (typeof urgencyLevels)[number];

export const sensitivityLevels = ["low", "high"] as const;
export type SensitivityLevel = (typeof sensitivityLevels)[number];

export const presentationRequests = ["silent", "summary", "full"] as const;
export type PresentationRequest = (typeof presentationRequests)[number];

export interface ActivityAction {
  id: string;
  label: string;
  kind: "choice";
}

export interface ActivitySource {
  id: string;
  kind: "source";
}

export interface Activity {
  schema_version: "1.1.0";
  id: string;
  owner: string;
  correlation_id: string;
  title: string;
  body: string;
  source: ActivitySource;
  urgency: UrgencyLevel;
  sensitivity: SensitivityLevel;
  presentation_request: PresentationRequest;
  actions: ActivityAction[];
  status: ActivityStatus;
  created_at: string;
  updated_at: string;
  read_at: string | null;
  dismissed_at: string | null;
  deliveries: ActivityDelivery[];
}

export const eventTypes = [
  "activity.created",
  "activity.updated",
  "activity.delivered",
  "activity.read",
  "activity.dismissed",
  "pairing.requested",
  "pairing.approved",
  "pairing.rejected",
  "device.revoked",
  "device.token_rotated",
  "reply.received",
  "routing.decided",
  "system.context_changed",
  "decision.drafted",
] as const;

export type EventType = (typeof eventTypes)[number];
export type EventSchemaVersion = "1.0.0" | "1.1.0";
export type SourceKind = "source" | "surface" | "gateway" | "owner";
export type SourceTrust = "untrusted" | "paired" | "owner";
export type ActionRisk = "L0" | "L1" | "L2" | "L3" | "L4" | "L5";

export type EventPayload =
  | {
      kind: "inline";
      payload_version: "1.0.0";
      content_type: string;
      data: unknown;
    }
  | {
      kind: "reference";
      payload_version: "1.0.0";
      content_type: string;
      uri: string;
      sha256: string;
    };

export interface EventEnvelope {
  schema_version: EventSchemaVersion;
  event_id: string;
  correlation_id: string;
  type: EventType;
  occurred_at: string;
  source: {
    id: string;
    kind: SourceKind;
  };
  subject: {
    kind: "activity" | "device" | "reply" | "context" | "system";
    id: string;
  };
  security: {
    source_trust: SourceTrust;
    action_risk: ActionRisk;
    side_effect_allowed: boolean;
  };
  payload: EventPayload;
}

export const deviceRoles = ["surface", "source", "observer"] as const;
export type DeviceRole = (typeof deviceRoles)[number];

export const deviceTargets = ["web-surface", "mac-notification"] as const;
export type DeviceTarget = (typeof deviceTargets)[number];

export const deviceScopes = [
  "activity:view",
  "activity:read",
  "reply:create",
  "event:create",
  "quota:view",
  "consumption:view",
  "consumption:glance",
] as const;
export type DeviceScope = (typeof deviceScopes)[number];

export const formFactors = [
  "computer",
  "mobile",
  "tablet",
  "wearable",
  "ambient",
  "iot",
] as const;
export type FormFactor = (typeof formFactors)[number];

export const occasions = ["work", "life", "mixed"] as const;
export type Occasion = (typeof occasions)[number];

export const mobilities = ["mobile", "fixed"] as const;
export type Mobility = (typeof mobilities)[number];

export const presentationCaps = ["silent", "summary", "full"] as const;
export type PresentationCap = (typeof presentationCaps)[number];

export const authClasses = ["weak", "strong"] as const;
export type AuthClass = (typeof authClasses)[number];

export const protocolVersions = ["1.0.0", "1.1.0"] as const;
export type ProtocolVersion = (typeof protocolVersions)[number];

export const capabilityNames = ["device_profile", "presentation_tiers", "consumption_v1"] as const;
export type CapabilityName = (typeof capabilityNames)[number];

export const profileFieldSources = [
  "owner_override",
  "requested_profile",
  "default",
] as const;
export type ProfileFieldSource = (typeof profileFieldSources)[number];

export interface DeviceProfileSource {
  form_factor: ProfileFieldSource;
  occasion: ProfileFieldSource;
  mobility: ProfileFieldSource;
  presentation_cap: ProfileFieldSource;
  auth_class: ProfileFieldSource;
}

export type EndpointId = `device:${string}` | `channel:${string}`;

export interface Device {
  id: string;
  label: string;
  role: DeviceRole;
  target: DeviceTarget;
  scopes: DeviceScope[];
  token_hash: string;
  approved_at: string;
  revoked_at: string | null;
  form_factor: FormFactor;
  occasion: Occasion;
  mobility: Mobility;
  presentation_cap: PresentationCap;
  auth_class: AuthClass;
  profile_source: DeviceProfileSource;
  protocol_version: ProtocolVersion;
  capabilities: CapabilityName[];
}

export type PublicDevice = Omit<Device, "token_hash">;

export type LegacyPublicDevice = Pick<
  PublicDevice,
  "id" | "label" | "role" | "target" | "scopes" | "approved_at" | "revoked_at"
>;

export interface PairingChallenge {
  code: string;
  device_id: string;
  label: string;
  requested_at: string;
  expires_at: string;
  approved_at: string | null;
  requested_protocol_version: string | null;
  requested_capabilities: string | null;
  requested_profile: string | null;
}

export type LegacyPairingChallenge = Pick<
  PairingChallenge,
  "code" | "device_id" | "label" | "requested_at" | "expires_at" | "approved_at"
>;

export interface ReplyRecord {
  id: string;
  correlation_id: string;
  activity_id: string | null;
  device_id: string;
  text: string;
  request_id: string | null;
  created_at: string;
}
