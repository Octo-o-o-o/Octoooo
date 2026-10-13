import type { ActionRisk, EventEnvelope, EventSchemaVersion, EventType, SourceKind, SourceTrust } from "@anyvia/contracts/types";

type NewEventPayload =
  | { kind: "inline"; content_type: string; data: unknown }
  | {
      kind: "reference";
      content_type: string;
      uri: string;
      sha256: string;
    };

export interface NewEvent {
  schemaVersion: EventSchemaVersion;
  correlationId: string;
  type: EventType;
  source: { id: string; kind: SourceKind };
  subject: {
    kind: "activity" | "device" | "reply" | "context" | "system";
    id: string;
  };
  security: {
    sourceTrust: SourceTrust;
    actionRisk: ActionRisk;
    sideEffectAllowed: boolean;
  };
  payload: NewEventPayload;
  occurredAt?: string;
}

export interface ActivityJournalPort {
  prepare(input: NewEvent): EventEnvelope;
  afterSqliteCommit(event: EventEnvelope): void;
  writeJsonl(event: EventEnvelope): void;
  reportExportFailure(error: unknown): void;
}
