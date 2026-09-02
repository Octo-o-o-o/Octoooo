export const activityStatuses = [
  "unread",
  "read",
  "acknowledged",
  "dismissed",
] as const;

export type ActivityStatus = (typeof activityStatuses)[number];

export const deliveryStatuses = [
  "unknown",
  "pending",
  "delivered",
  "acknowledged",
  "failed",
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

export interface Activity {
  schema_version: "1.0.0";
  id: string;
  owner: string;
  correlation_id: string;
  title: string;
  body: string;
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
  "activity.acknowledged",
  "activity.dismissed",
  "pairing.requested",
  "pairing.approved",
  "pairing.rejected",
  "device.revoked",
  "device.token_rotated",
  "reply.received",
  "routing.decided",
  "system.context_changed",
] as const;

export type EventType = (typeof eventTypes)[number];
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
  schema_version: "1.0.0";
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
] as const;
export type DeviceScope = (typeof deviceScopes)[number];

export interface Device {
  id: string;
  label: string;
  role: DeviceRole;
  target: DeviceTarget;
  scopes: DeviceScope[];
  token_hash: string;
  approved_at: string;
  revoked_at: string | null;
}

export type PublicDevice = Omit<Device, "token_hash">;

export interface PairingChallenge {
  code: string;
  device_id: string;
  label: string;
  requested_at: string;
  expires_at: string;
  approved_at: string | null;
}

export interface ReplyRecord {
  id: string;
  correlation_id: string;
  activity_id: string | null;
  device_id: string;
  text: string;
  created_at: string;
}
