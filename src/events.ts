import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import {
  appendPrivateFile,
  assertPersistentPathCollisions,
  createPrivateFileIfAbsent,
  ensurePrivateDirectory,
  readRegularFileBuffer,
  readRegularFileSync,
  truncatePrivateFile,
  type PrivateCreationTracker,
  type PrivateFtruncateSync,
  type PrivateWriteSync,
} from "./private-fs.js";
import { validateContractAtVersion } from "./contracts.js";
import type { Store } from "./store.js";
import type {
  ActionRisk,
  EventEnvelope,
  EventSchemaVersion,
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

export type EventJournalHooks = {
  beforeJsonl?(envelope: EventEnvelope): void;
  afterSqlite?(envelope: EventEnvelope): void;
  appendWriteSync?: PrivateWriteSync;
  appendFtruncateSync?: PrivateFtruncateSync;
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

function isEventSchemaVersion(value: unknown): value is EventSchemaVersion {
  return value === "1.0.0" || value === "1.1.0";
}

export class EventJournal {
  private readonly logPath: string;
  private readonly hooks: EventJournalHooks;
  // 进程内缓存 JSONL 已有 event_id：写路径不再每事件整读文件
  private jsonlIds: Set<string> | null = null;

  constructor(
    private readonly store: Store,
    logPath: string,
    tracker?: PrivateCreationTracker,
    hooks: EventJournalHooks = {},
  ) {
    this.logPath = resolve(logPath);
    this.hooks = hooks;
    if (this.store.persistence.kind === "sqlite") {
      assertPersistentPathCollisions({
        databasePath: this.store.persistence.databasePath,
        eventLogPath: this.logPath,
      });
    }
    ensurePrivateDirectory(dirname(this.logPath), tracker);
    createPrivateFileIfAbsent(this.logPath, tracker);
  }

  prepare(input: NewEvent): EventEnvelope {
    if (!isEventSchemaVersion(input.schemaVersion)) {
      throw new Error("事件信封 schema_version 缺失或未知");
    }
    const envelope: EventEnvelope = {
      schema_version: input.schemaVersion,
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
    const validation = validateContractAtVersion(
      "event-envelope",
      input.schemaVersion,
      envelope,
    );
    if (!validation.valid) {
      throw new Error(
        `事件信封违反契约: ${validation.errors
          .map((error) => `${error.instancePath} ${error.message ?? "校验失败"}`)
          .join("; ")}`,
      );
    }
    return envelope;
  }

  afterSqliteCommit(envelope: EventEnvelope): void {
    this.hooks.afterSqlite?.(envelope);
  }

  append(input: NewEvent): EventEnvelope {
    const envelope = this.prepare(input);
    this.store.appendEvent(envelope);
    this.hooks.afterSqlite?.(envelope);
    this.writeJsonl(envelope);
    return envelope;
  }

  writeJsonl(envelope: EventEnvelope): void {
    this.hooks.beforeJsonl?.(envelope);
    this.discardIncompleteJsonlTail();
    if (this.jsonlEventIds().has(envelope.event_id)) {
      return;
    }
    appendPrivateFile(this.logPath, `${JSON.stringify(envelope)}\n`, {
      ...(this.hooks.appendWriteSync === undefined
        ? {}
        : { writeSync: this.hooks.appendWriteSync }),
      ...(this.hooks.appendFtruncateSync === undefined
        ? {}
        : { ftruncateSync: this.hooks.appendFtruncateSync }),
    });
    this.jsonlEventIds().add(envelope.event_id);
  }

  reconcileJsonl(): void {
    this.discardIncompleteJsonlTail();
    const known = this.jsonlEventIds();
    for (const id of this.store.listEventIds()) {
      if (known.has(id)) continue;
      const event = this.store.getEvent(id);
      if (event !== null) this.writeJsonl(event);
    }
  }

  private discardIncompleteJsonlTail(): void {
    const content = readRegularFileBuffer(this.logPath);
    if (content.length === 0 || content.at(-1) === 0x0a) {
      return;
    }
    const newline = content.lastIndexOf(0x0a);
    truncatePrivateFile(this.logPath, newline < 0 ? 0 : newline + 1);
    this.jsonlIds = null;
  }

  private jsonlEventIds(): Set<string> {
    if (this.jsonlIds !== null) return this.jsonlIds;
    const ids = new Set<string>();
    const content = readRegularFileSync(this.logPath);
    if (content.length > 0) {
      for (const line of content.split("\n")) {
        if (line.length === 0) continue;
        try {
          const parsed = JSON.parse(line) as { event_id?: unknown };
          if (typeof parsed.event_id === "string") {
            ids.add(parsed.event_id);
          }
        } catch {
          continue;
        }
      }
    }
    this.jsonlIds = ids;
    return ids;
  }
}
