export type * from "./personal-onboarding.js";
export type * from "./personal-workspace.js";
import type {PersonalWriteBoundary,PersonalDispatchState,PersonalDataPrincipal} from "./personal-node.js";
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

export const capabilityNames = ["device_profile", "presentation_tiers", "consumption_v1", "paged_sync_v1"] as const;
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

export interface PublicDevice {
  id: string;
  label: string;
  role: DeviceRole;
  target: DeviceTarget;
  scopes: DeviceScope[];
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

export type LegacyPublicDevice = Pick<
  PublicDevice,
  "id" | "label" | "role" | "target" | "scopes" | "approved_at" | "revoked_at"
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
export type * from "./personal-node.js";

// Owned connection lifecycle observations; not action authority.
export type ConnectionState="configured"|"authentication_required"|"verified_transport"|"available"|"paused"|"removed"|"incompatible"|"unavailable";
export interface ConnectionEvidence {operation:string;state:"passed"|"not_run"|"unsupported"|"blocked_external"|"failed";observedAt:number;detail:string}
export interface ConnectionDiagnostic {executionScope?:"linux_public_empty_v1";authentication?:{methods:Array<{id:string;name:string;mode:"agent"|"terminal";supported:boolean}>;lastResult:"not_attempted"|"protocol_completed";storage:"provider_private_profile"};binaryVersion:string;binarySHA256:string|null;schemaDigest:string;experimental:true;account:{state:"missing"|"present"|"unknown";mode:string|null;vendorAccountId:string|null;label:string|null};policy:{readOnly:boolean|null;toolsDisabled:boolean|null;networkDisabled:boolean|null};evidence:ConnectionEvidence[]}
export interface PersonalConnection {id:string;spaceId:string;revision:number;connectionEpoch:number;nodeId:string;hostId:string;instanceId:string;accountBindingId:string;profileId:string;provider:"codex"|"generic-acp"|"antigravity-cli-acp"|"gemini-cli-acp"|"cursor-cli-acp"|"hermes-acp"|"grok-build-acp"|"opencode-server"|"openclaw-gateway"|"claude-agent-sdk"|"saydo-local-pipe";label:string;state:ConnectionState;expected:PersonalWriteBoundary;createdAt:number;updatedAt:number;diagnostic:ConnectionDiagnostic|null;defaultForQuestions:false;memoryAccess:"none";historyImport:"none"}
export interface ConnectionCreate {clientId:string;spaceId:string;profileId:string;label:string}
export interface ConnectionTicket {id:string;connectionId:string;connectionRevision:number;connectionEpoch:number;instanceId:string;expected:PersonalWriteBoundary;expiresAt:number;kind:"diagnose"|"pair"|"authenticate";state:"pending"|"completed"|"cancelled";createdAt:number}
export interface TrustedConnectionProfile {executionScope?:"linux_public_empty_v1";id:string;provider:"codex"|"generic-acp"|"antigravity-cli-acp"|"gemini-cli-acp"|"cursor-cli-acp"|"hermes-acp"|"grok-build-acp"|"opencode-server"|"openclaw-gateway"|"claude-agent-sdk"|"saydo-local-pipe";hostId:string;mode:"local_personal"|"external_gateway";experimental:true;binaryVersion:string;binarySHA256:string|null;schemaDigest:string}
export interface ConnectionPairingPrompt {loginId:string;verificationUrl:string;userCode:string;storage:"ephemeral";expiresAt:number}
export interface PersonalConnectionList {connections:Array<{connection:PersonalConnection;quarantined:boolean;runtime:{state:"running"|"stopped"|"unknown";credentials:"ephemeral"}}> ;nextCursor:string|null}

export interface PersonalConnectionModels {models:Array<{id:string;label:string}>;entitlement:"unverified"}
export type PersonalConnectionTrialPayload={modelId:string;prompt:string;maxRequests:1;outputLimit:null;currencyAmount:null;costUnit:"subscription-request";costMicrounits:1000000}&({operation:"codex_isolated_trial_v1"}|{operation:"codex_user_input_start_v1";source:{caseId:string;caseRevision:number;controlGeneration:number;hardConstraintsRevision:number;expected:PersonalWriteBoundary}});
export interface PersonalConnectionTrialPreview {id:string;spaceId:string;connectionId:string;connectionRevision:number;accountBindingId:string;accountObservation:ConnectionDiagnostic["account"]|null;instanceId:string;previewDigest:string;expiresAt:number;payload:PersonalConnectionTrialPayload;pricing:{unit:"subscription-request";requests:1;currencyAmount:null;certainty:"unknown";hardOutputLimit:null};notice:string}
export interface PersonalConnectionTrialResult extends PersonalConnectionTrialPreview {state:"preview"|"queued";accepted:{threadId:string;turnId:string;projectId:string;sessionId:string;binding:{instanceId:string;accountEpoch:number;profileDigest:string;processGeneration:string};humanSourceRegistrationId?:string}|null;observation:{threadId:string;turnId:string;state:"running"|"completed"|"failed"|"interrupted"|"unknown";outputDigest:string|null;messages:Array<{itemId:string;text:string}>;truncated:boolean;expectedMarker:boolean}|null;dispatch:{id:string;state:PersonalDispatchState;revision:number}|null}

export interface PersonalConnectionHistory {connectionId:string;versions:Array<{historical:true;connection:PersonalConnection}>;nextCursor:string|null}

export type ProductProfileId="chatgpt-dot-plugin"|"grok-personal-bot-mcp"|"grok-team-bot-mcp"|"meta-muse-connector"|"claude-duet-connector";
export interface PersonalProductProfile {id:ProductProfileId;name:string;officialUrl:string;direction:string;accountStep:string;verification:"blocked_external"}
export interface PersonalProductConnection {id:string;spaceId:string;profileId:ProductProfileId;label:string;revision:number;epoch:number;state:"linked"|"paused"|"removed";installationId:string;familyId:string;principal:PersonalDataPrincipal;expected:PersonalWriteBoundary;createdAt:number;updatedAt:number;officialIdentity:"unverified";defaultAgent:false;memorySharing:"none";historyImport:"none";receiptObservation:null|{contextId:string;checkedAt:number;reports:Array<{id:string;report:"received"|"used";principalId:string;observedAt:number;evidence:"authenticated_principal_report"}>;disclosure:"not_sent"|"queued"|"unknown"|"handed_to_host";businessCompletion:"not_attested"}}
export interface PersonalProductConnectionView {connection:PersonalProductConnection;localOAuth:{available:boolean;scope:string;expiresAt:number;resource:string;installationLabel:string};officialProductIdentity:"unverified";remoteTaskControl:"unverified";recipientSelfReport:"not_observed"|"historical_authenticated_principal_report"}
export interface PersonalProductConnectionList {profiles:PersonalProductProfile[];connections:Array<PersonalProductConnectionView&{quarantined:boolean}>;nextCursor:string|null}
export interface PersonalProductConnectionHistory {connectionId:string;versions:Array<{historical:true;connection:PersonalProductConnection}>;nextCursor:string|null}
export interface PersonalProductRouteView {id:string;connectionId:string;target:string;mode:'grok'|'dot'|'manual';available:boolean;stopped:boolean;officialIdentity:'unverified';remoteCancel:'unsupported'}
export interface PersonalProductQuestionView {id:string;routeId:string;delivery:'pending'|'accepted'|'rejected'|'unknown'|'manual';claimed:boolean;stopped:boolean;expiresAt:number;result:null|{text:string;outcome:'answered'|'failed';receivedAt:number;evidence:'authenticated_principal_report'};officialIdentity:'unverified';businessCompletion:'not_attested';remoteCancel:'unsupported'}
export interface PersonalProductBridgeView {routes:PersonalProductRouteView[];requests:PersonalProductQuestionView[]}

export type * from "./personal-saydo-events.js";
export type * from "./personal-attention.js";
export type * from "./personal-artifacts.js";

export type * from "./personal-saydo-business.js";
