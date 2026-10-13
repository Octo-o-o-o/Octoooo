import type { DeviceScope } from "@anyvia/contracts/types";
import type { AssistantReply, AssistantConfirmation, AssistantActionResult } from "@anyvia/contracts/resources";
export type { ActivityActionKind, AssistantItem, AssistantConfirmation, AssistantReply, AssistantActionResult } from "@anyvia/contracts/resources";
export interface AssistantDevice {
  id: string;
  tokenHash: string;
  fingerprint: string;
  scopes: DeviceScope[];
}

export interface SpeechEvidence {
  bound: boolean;
  activities: Array<{ id: string; updated_at: string }>;
  sources: Array<{ key: string; observed_at: string; status: string }>;
  usages: Array<{ id: string; observed_at: string }>;
  confirmation?: { id: string; expiresAt: number; phase: "pending" | "settled" };
}

export interface SpeechConfirmationState {
  activityId: string;
  expiresAt: number;
  phase: "pending" | "settled";
  superseded: boolean;
}

export function unboundEvidence(): SpeechEvidence {
  return { bound: false, activities: [], sources: [], usages: [] };
}

export interface PendingConfirmation {
  record: AssistantConfirmation;
  turnId: string;
  expiresAtMs: number;
  superseded: boolean;
  result: AssistantActionResult | null;
  evidence: SpeechEvidence;
}

export interface ListRef {
  kind: "task" | "activity" | "usage";
  id: string;
  title: string;
  status: string;
  source: string;
  at: string;
}

export interface Conversation {
  deviceId: string;
  tokenHash: string;
  fingerprint: string;
  conversationId: string;
  createdAtMs: number;
  updatedAtMs: number;
  turns: Map<string, { textHash: string; reply: AssistantReply; evidence: SpeechEvidence }>;
  lastList: ListRef[];
  confirmations: Map<string, PendingConfirmation>;
  draft: SpeechEvidence;
}
