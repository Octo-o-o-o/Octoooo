import type { EventEnvelope } from "@anyvia/contracts/types";
export interface AttentionIntent { id: string; observation_json: string; activity_id: string | null; event_id: string | null }
export interface LegacyAttentionIntent { observation_json: string; activity_id: string | null; event_id: string | null; delivery_state: string }
export interface AttentionRepository {
  transaction<T>(operation: () => T): T;
  legacy(): LegacyAttentionIntent[];
  endedAt(source: string): string | undefined;
  requestState(id: string): string | undefined;
  insertRequest(id: string, source: string, state: string, observedAt: string): boolean;
  insertIntent(id: string, observationId: string, json: string, activityId: string | null, eventId: string | null, state: string, adoptLegacy?: boolean): void;
  endSession(source: string, observedAt: string): void;
  endRequest(id: string, source: string, state: string, observedAt: string): void;
  hasRecentRequest(source: string, after: string): boolean;
  activityFor(observationId: string): { activity_id: string } | null;
  expireRequests(before: string): void;
  pending(): AttentionIntent[];
  intentState(id: string): string | undefined;
  setIntentState(id: string, state: string): void;
  materialize(id: string, activityId: string, eventId: string): void;
  event(id: string): EventEnvelope | null;
  publish(id: string): void;
}
