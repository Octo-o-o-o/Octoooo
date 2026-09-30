import type { SpeechAdapter } from "./contract.js";
export interface DeviceActor {
  id: string;
  presentation: "silent" | "summary" | "full";
  active: boolean;
  parentActive: boolean;
  generation: number;
  bindingId: string;
  authorizationKey?: string;
  authClass: "weak" | "strong";
  formFactor: string;
}

export interface AgentSpeech {
  messageId: string;
  state: string;
  result: string;
  revision: number;
}

export interface ProfileRow {
  id: string;
  revision: number;
  adapter: SpeechAdapter;
  endpoint: string;
  auth_mode: "api-key" | "bearer" | "none";
  voice: string;
  model: string;
  allow_lan: number;
  allow_loopback: number;
  credential_ref: string | null;
  revoked?: number;
}

export interface PrefsRow {
  binding_id: string;
  device_id: string;
  revision: number;
  desired_tts: number;
  desired_avatar: number;
  profile_id: string | null;
  avatar_id: string | null;
  quiet_json: string | null;
  manual_obeys_quiet: number;
  hitl: number;
}

export interface GrantRow {
  binding_id: string;
  reserved_bytes: number;
  profile_id: string;
  device_id: string;
  generation: number;
  classes: string;
  max_calls: number;
  max_bytes: number;
  used_calls: number;
  reserved_calls: number;
  used_bytes: number;
}

export interface JobRow {
  authorization_key: string;
  id: string;
  device_id: string;
  nonce: string | null;
  body_fingerprint: string;
  auto_key: string | null;
  intent: string;
  origin_json: string;
  profile_id: string;
  profile_revision: number;
  prefs_revision: number;
  content_revision: number;
  binding_generation: number;
  client_generation: number;
  projection: string;
  spoken_text: string;
  content_hash: string;
  state: string;
  playback: string;
  start_consumed: number;
  may_play_issued: number;
  fence_id: string | null;
  fence_expires_at: number | null;
  audio_rel: string | null;
  audio_bytes: number | null;
  envelope_json: string | null;
  sample_rate: number | null;
  sample_rate_source: string | null;
  cost_calls: number;
  cost_bytes: number | null;
  cost_amount: string | null;
  error_code: string | null;
  created_at: number;
  updated_at: number;
}

export interface RefRow {
  authorization_key: string;
  opaque_ref: string;
  device_id: string;
  origin_json: string;
  projection: string;
  spoken_text: string;
  content_hash: string;
  content_revision: number;
  auto_eligible: number;
  cloud_allowed: number;
  expires_at: number;
}

export interface EnergyEnvelope {
  hop_ms: number;
  sample_rate: number;
  start: 0;
  duration_ms: number;
  resource_sha256: string;
  values: number[];
}
