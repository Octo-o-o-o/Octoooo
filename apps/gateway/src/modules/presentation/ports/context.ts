import type { DeviceActor, AgentSpeech } from "../domain/records.js";
export interface SpeechTransportResult {
  status: number;
  contentType: string;
  body: Buffer;
}

export interface PresentationContext {
  now(): number;
  device(id: string): DeviceActor | null;
  listAgent?: (deviceId: string) => AgentSpeech[];
  getAgent?: (deviceId: string, messageId: string) => AgentSpeech | null;
  activityVisible?: (deviceId: string, activityId: string) => boolean;
  activityEvidence?: (deviceId: string, activityId: string) => { updated_at: string; presentation: string } | null;
  sourceEvidence?: (deviceId: string, sourceKey: string) => { observed_at: string; status: string } | null;
  usageEvidence?: (deviceId: string, usageId: string) => { observed_at: string } | null;
  confirmationState?: (deviceId: string, conversationId: string, confirmationId: string) => { phase: "pending" | "settled"; superseded: boolean; expiresAt: number } | null;
  deviceReady?: (deviceId: string) => boolean;
  sourceAllowed?: (deviceId: string, sourceKey: string) => boolean;
  onSpeech?: (deviceId: string, event: Record<string, unknown>) => void;
}
