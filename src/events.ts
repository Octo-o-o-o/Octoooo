import { randomUUID } from "node:crypto";
import { appendFileSync, chmodSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { validateContract } from "./contracts.js";
import type { Store } from "./store.js";
import type {
  ActionRisk,
  EventEnvelope,
  EventType,
  SourceKind,
  SourceTrust,
} from "./types.js";

type NewEventPayload =
  | { kind: "inline"; content_type: string; data: unknown }
  | {
      kind: "reference";
      content_type: string;
      uri: string;
      sha256: string;
    };

export interface NewEvent {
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

export class EventJournal {
  constructor(
    private readonly store: Store,
    private readonly logPath: string,
  ) {}

  append(input: NewEvent): EventEnvelope {
    const envelope: EventEnvelope = {
      schema_version: "1.0.0",
      event_id: randomUUID(),
      correlation_id: input.correlationId,
      type: input.type,
      occurred_at: input.occurredAt ?? new Date().toISOString(),
      source: input.source,
      subject: input.subject,
      security: {
        source_trust: input.security.sourceTrust,
        action_risk: input.security.actionRisk,
        side_effect_allowed: input.security.sideEffectAllowed,
      },
      payload: { payload_version: "1.0.0", ...input.payload },
    };

    const validation = validateContract("event-envelope", envelope);
    if (!validation.valid) {
      throw new Error(
        `事件信封违反契约: ${validation.errors
          .map((error) => `${error.instancePath} ${error.message ?? "校验失败"}`)
          .join("; ")}`,
      );
    }

    mkdirSync(dirname(this.logPath), { recursive: true });
    appendFileSync(this.logPath, `${JSON.stringify(envelope)}\n`, {
      encoding: "utf8",
      flag: "a",
      mode: 0o600,
    });
    chmodSync(this.logPath, 0o600);
    this.store.appendEvent(envelope);
    return envelope;
  }
}
