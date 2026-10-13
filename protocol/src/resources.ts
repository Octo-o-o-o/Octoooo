export type SourceStatus = "running" | "needs_attention" | "idle" | "completed" | "failed" | "unknown";
export type SourceHealth = "healthy" | "unconfigured" | "authentication_failed" | "partial_failure" | "unreachable" | "stale";
export interface SourceObservation {
  schema_version: "1.2.0";
  source_id: string;
  instance_id: string;
  host_id: string;
  native_id: string;
  parent_native_id?: string;
  /** Hook evidence only; never a native response handle. */
  attention?: { kind: "question" | "unclassified" | "permission" | "plan" | "elicitation"; phase: "observed" | "ended" | "unknown" | "session_ended"; tool_use_id?: string; request_id?: string };
  source_observed_at: string;
  received_at: string;
  observation_id: string;
  status: SourceStatus;
  capability: "observe";
  availability: SourceHealth;
  reason: string | null;
  title: string;
}
export type ObservationInput = Omit<SourceObservation, "received_at">;

export type UsageMetric = "used_percent" | "token_count";
export interface UsageFact {
  provider: string; account: string; window: string; metric: UsageMetric;
  observer: string; observed_at: string; received_at: string;
  value: number | null; resets_at: string | null; window_minutes: number | null;
  account_label?: string;
}
export interface UsageView extends UsageFact { conflict: boolean; observers: string[]; stale: boolean; account_label?: string }

export type ConsumptionTool = string;
export type Coverage = "complete" | "partial" | "unknown";
export interface ConsumptionDay {
  day: string;
  input_tokens: number | null;
  output_tokens: number | null;
  total_tokens: number | null;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  reasoning_tokens: number | null;
  reference_cost_microusd: string | null;
}
export interface ConsumptionSnapshot {
  schema_version: "consumption/1";
  tool: ConsumptionTool;
  reader: "codexbar-cost" | "yousage-ledger";
  reader_version: "0.60.5" | "ledger";
  observed_at: string;
  from: string;
  to: string;
  day_basis: "source_calendar";
  time_zone: string;
  scope: "local_native_logs" | "reader_reported";
  day_boundary?: string;
  history_coverage: Coverage;
  cost_coverage: Coverage;
  cost_basis: "list_price_estimate" | "source_reported";
  days: ConsumptionDay[];
}

export interface ConsumptionView {
  key: string; dataset_id: string; tool: string; reader: ConsumptionSnapshot["reader"] | null;
  reader_version: ConsumptionSnapshot["reader_version"] | null; scope: ConsumptionSnapshot["scope"];
  day_boundary?: string; account_id: null; environment_id: string; token_quality: "source_reported";
  cost_basis: ConsumptionSnapshot["cost_basis"] | "unknown"; day_basis: "source_calendar"; time_zone: string;
  from: string; to: string; days: ConsumptionDay[];
  summary: Pick<ConsumptionDay, "input_tokens" | "output_tokens" | "total_tokens" | "reference_cost_microusd">;
  revision: number; observed_at: string | null; last_success_at: string | null; last_attempt_at: string | null; failure: string | null;
  state: "available" | "error" | "initializing"; stale: boolean;
  source_coverage: { history: Coverage; cost: Coverage }; requested_range_coverage: { history: Coverage; cost: Coverage };
}
export interface ConsumptionResponse { schema_version: "consumption/1"; configured: boolean; facts: ConsumptionView[] }

export type AssistantIntent =
  | { kind: "tasks.in_progress" }
  | { kind: "tasks.needs_attention" }
  | { kind: "tasks.history" }
  | { kind: "tasks.overview" }
  | { kind: "usage.overview" }
  | { kind: "activities.unread" }
  | { kind: "item.detail"; ordinal: number | null }
  | { kind: "activity.mark_read"; ordinal: number | null }
  | { kind: "activity.dismiss"; ordinal: number | null }
  | { kind: "confirm.spoken" }
  | { kind: "cancel" }
  | { kind: "help" }
  | { kind: "unknown" };

export type ActivityActionKind = "activity.read" | "activity.dismiss";

export interface AssistantItem {
  ref: number;
  kind: "task" | "activity" | "usage";
  title: string;
  status: string;
  source: string;
  at: string;
  stale?: boolean;
}

export interface AssistantConfirmation {
  id: string;
  action: ActivityActionKind;
  target: { kind: "activity"; id: string; title: string };
  prompt: string;
  options: Array<{ id: "confirm" | "cancel"; label: string }>;
  expires_at: string;
}

export interface AssistantReply {
  type: "assistant.reply";
  conversation_id: string;
  turn_id: string;
  status: "completed" | "needs_confirmation" | "failed" | "cancelled";
  intent: AssistantIntent["kind"] | null;
  text: string;
  scope?: { task_sources: "granted" | "not_granted"; unread_activities: number; reporting_sources?: string[] };
  counts?: Record<string, number>;
  items?: AssistantItem[];
  confirmation?: AssistantConfirmation;
  error?: { code: string; message: string };
  replayed?: true;
  speech?: string;
}

export interface AssistantActionResult {
  type: "assistant.action_result";
  conversation_id: string;
  turn_id: string;
  confirmation_id: string;
  status: "executed" | "already_done" | "cancelled" | "expired" | "failed";
  text: string;
  code?: string;
  duplicate?: true;
  speech?: string;
}


export interface AudioResult {
  type: "audio.result";
  audio_id: string;
  status: "recognized" | "failed" | "cancelled" | "unconfigured";
  text?: string;
  error?: string;
  code?: string;
  request_id?: string;
  conversation_id?: string;
  turn_id?: string;
}

export interface SpeechActivityDep {
  id: string;
  updated_at: string;
  presentation: string;
}

export interface SpeechSourceDep {
  key: string;
  observed_at: string;
  status: string;
}

export interface SpeechUsageDep {
  id: string;
  observed_at: string;
}

export type SpeechOrigin =
  | {
      kind: "assistant_reply";
      conversation: string;
      turn: string;
      result_kind: "reply" | "action_result";
      revision: number;
      bound: boolean;
      confirmation_id?: string;
      confirmation_phase?: "pending" | "settled";
      confirmation_expires_at?: number;
      activity_ids?: string[];
      activities?: SpeechActivityDep[];
      sources?: SpeechSourceDep[];
      usages?: SpeechUsageDep[];
    }
  | { kind: "agent_result"; message_id: string; result_revision: number }
  | { kind: "attention"; source_identity_key: string; episode_id: string; activity_id?: string }
  | { kind: "preview"; phrase_id: "preview" };

export type ContentClass = "assistant_reply" | "action_result" | "agent_result" | "attention" | "preview";

export const AVATAR_TIER_LIMITS = {
  rich: { edge: 2048, pixels: 2048 * 2048 },
  phone: { edge: 1024, pixels: 1024 * 1024 * 4 },
  linuxfb: { edge: 512, pixels: 512 * 512 * 2 },
  mcu: { edge: 256, pixels: 256 * 256 },
} as const;
export type AvatarTier = "rich" | "phone" | "linuxfb" | "mcu";

export interface SpriteManifest {
  schema: "sprite-v1";
  id: string;
  version: number;
  tier: AvatarTier;
  poster: string;
  poster_rgb565?: string;
  canvas: { w: number; h: number };
  assets: Array<{ path: string; sha256: string; w: number; h: number }>;
  states: Record<string, { asset: string; fallback: "image" | "static" }>;
  anchors: { eyes: [number, number]; mouth: [number, number] };
  license: string;
}


export interface PresentationPolicyState { configured: boolean; desired_enabled: boolean; effective_enabled: boolean; reason: string }
export interface PresentationAvatarState extends PresentationPolicyState { id: string | null; version: number; variant: string }
export interface PresentationBootstrap {
  contract: "anyvia.presentation/1"; stt: "unchanged"; preferences_writable: boolean;
  tts: PresentationPolicyState; avatar: PresentationAvatarState; generation: number;
  provider: { doubao_sample_rate: string; real_service: "pending_probe" }; cubism: false; ai_studio: false;
}
export interface PresentationPreferences extends PresentationPolicyState { revision: number; preferences_writable: boolean; desired_avatar: boolean; avatar: PresentationAvatarState }
export interface SpeechJob {
  id: string; state: string; playback: string; intent: string;
  cost: { calls: number; bytes: number | null; amount: "unknown" | null };
  error: string | null; sample_rate_source: string | null; real_service: "pending_probe";
}
export interface OpenSpeechJob extends SpeechJob { client_generation: number; origin: SpeechOrigin }
export interface SpeechReference { opaque_ref: string; origin: SpeechOrigin; expires_at: number }
export interface PlaybackPermit { fence_id: string | null; expires_at: number | null; issued_at?: number; may_play: boolean; playback: string }
export interface PlaybackRenewal { fence_id: string; expires_at: number; issued_at: number }
export type PresentationSpeech = { type: "presentation.speech"; generation: number } & (
  { intent: "auto"; opaque_ref: string; origin: { kind: "assistant_reply"; conversation: string; turn: string; result_kind: "reply" | "action_result" } }
  | { intent: "hitl"; job_id: string; client_generation: number; origin: { kind: "attention"; episode_id: string; source_identity_key: string } }
);

export interface QuotaWindowView {
  key: string;
  title: string | null;
  window_minutes: number | null;
  used_percent: number | null;
  resets_at: string | null;
  reset_description: string | null;
  confidence: string | null;
  sampled_at: string;
  received_at: string;
  stale: boolean;
}

export interface QuotaAccountView {
  provider: string;
  account: string;
  label: string;
  windows: QuotaWindowView[];
}

export interface QuotaSamplerStatus {
  configured: boolean;
  interval_ms: number;
  last_attempt_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
}

export interface QuotaProjection {
  schema_version: "1.1.0";
  generated_at: string;
  sampler: QuotaSamplerStatus;
  accounts: QuotaAccountView[];
}


export interface AgentProjectView { id: string; name: string; provider: string; host: string; workspace_revision: string }
export interface AgentSessionView { id: string; project_id: string; native_id: string | null; source_key: string | null; title: string; paused: number }
export interface AgentMessageView { id: string; session_id: string; text: string; state: string; position: number; revision: number; native_turn: string | null; result: string; reason: string; expires_at: number }
export interface AgentCatalog { protocol: "anyvia-agent-input/1"; projects: AgentProjectView[]; sessions: Array<AgentSessionView & { steer: boolean }> }
export interface AgentQueue { session: AgentSessionView; messages: AgentMessageView[]; steer: boolean }
