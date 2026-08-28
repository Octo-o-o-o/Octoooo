import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type {
  Activity,
  ActivityDelivery,
  ActivityStatus,
  ContextMode,
  ContextState,
  Device,
  DeviceRole,
  DeviceScope,
  DeliveryStatus,
  EventEnvelope,
  PairingChallenge,
  ReplyRecord,
} from "./types.js";

interface ActivityRow {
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
}

interface DeliveryRow {
  surface_id: string;
  status: DeliveryStatus;
  updated_at: string;
  acknowledged_at: string | null;
}

interface DeviceRow {
  id: string;
  label: string;
  role: DeviceRole;
  scopes: string;
  token_hash: string;
  approved_at: string;
  revoked_at: string | null;
}

interface PairingRow {
  code: string;
  device_id: string;
  label: string;
  requested_at: string;
  expires_at: string;
  approved_at: string | null;
}

export class Store {
  readonly database: Database.Database;

  constructor(filename: string) {
    if (filename !== ":memory:") {
      mkdirSync(dirname(filename), { recursive: true });
    }
    this.database = new Database(filename);
    this.database.pragma("foreign_keys = ON");
    if (filename !== ":memory:") {
      this.database.pragma("journal_mode = WAL");
    }
    this.migrate();
  }

  close(): void {
    this.database.close();
  }

  private migrate(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('surface', 'source', 'observer')),
        scopes TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        approved_at TEXT NOT NULL,
        revoked_at TEXT
      );

      CREATE TABLE IF NOT EXISTS pairings (
        code TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        label TEXT NOT NULL,
        requested_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        approved_at TEXT
      );
      CREATE INDEX IF NOT EXISTS pairings_device_id ON pairings(device_id);

      CREATE TABLE IF NOT EXISTS activities (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        correlation_id TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('unread', 'read', 'acknowledged', 'dismissed')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        read_at TEXT,
        dismissed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS activities_status_updated ON activities(status, updated_at);
      CREATE INDEX IF NOT EXISTS activities_correlation ON activities(correlation_id);

      CREATE TABLE IF NOT EXISTS deliveries (
        activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
        surface_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('unknown', 'pending', 'delivered', 'acknowledged', 'failed')),
        updated_at TEXT NOT NULL,
        acknowledged_at TEXT,
        PRIMARY KEY (activity_id, surface_id)
      );

      CREATE TABLE IF NOT EXISTS test_inbox (
        id TEXT PRIMARY KEY,
        correlation_id TEXT NOT NULL,
        activity_id TEXT,
        device_id TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS events (
        event_id TEXT PRIMARY KEY,
        correlation_id TEXT NOT NULL,
        type TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        envelope_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS events_correlation ON events(correlation_id, occurred_at);

      CREATE TABLE IF NOT EXISTS context_state (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        context TEXT NOT NULL CHECK (context IN ('home', 'away', 'dnd')),
        updated_at TEXT NOT NULL
      );
      INSERT OR IGNORE INTO context_state (singleton, context, updated_at)
      VALUES (1, 'home', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
    `);
  }

  createPairing(challenge: PairingChallenge): void {
    const transaction = this.database.transaction(() => {
      this.database
        .prepare("DELETE FROM pairings WHERE device_id = ? AND approved_at IS NULL")
        .run(challenge.device_id);
      this.database
        .prepare(
          `INSERT INTO pairings
            (code, device_id, label, requested_at, expires_at, approved_at)
           VALUES (?, ?, ?, ?, ?, NULL)`,
        )
        .run(
          challenge.code,
          challenge.device_id,
          challenge.label,
          challenge.requested_at,
          challenge.expires_at,
        );
    });
    transaction();
  }

  getPairing(code: string): PairingChallenge | null {
    const row = this.database
      .prepare("SELECT * FROM pairings WHERE code = ?")
      .get(code) as PairingRow | undefined;
    return row ?? null;
  }

  approvePairing(
    code: string,
    role: DeviceRole,
    scopes: DeviceScope[],
    tokenHash: string,
    approvedAt: string,
  ): Device {
    const transaction = this.database.transaction(() => {
      const pairing = this.getPairing(code);
      if (pairing === null) {
        throw new Error("配对码不存在");
      }
      if (pairing.approved_at !== null) {
        throw new Error("配对码已使用");
      }
      if (Date.parse(pairing.expires_at) <= Date.parse(approvedAt)) {
        throw new Error("配对码已过期");
      }

      this.database
        .prepare(
          `INSERT INTO devices
            (id, label, role, scopes, token_hash, approved_at, revoked_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL)
           ON CONFLICT(id) DO UPDATE SET
             label = excluded.label,
             role = excluded.role,
             scopes = excluded.scopes,
             token_hash = excluded.token_hash,
             approved_at = excluded.approved_at,
             revoked_at = NULL`,
        )
        .run(
          pairing.device_id,
          pairing.label,
          role,
          JSON.stringify(scopes),
          tokenHash,
          approvedAt,
        );
      this.database
        .prepare("UPDATE pairings SET approved_at = ? WHERE code = ?")
        .run(approvedAt, code);
      return this.getDevice(pairing.device_id);
    });

    const device = transaction();
    if (device === null) {
      throw new Error("配对批准后设备未写入");
    }
    return device;
  }

  getDevice(id: string): Device | null {
    const row = this.database
      .prepare("SELECT * FROM devices WHERE id = ?")
      .get(id) as DeviceRow | undefined;
    if (row === undefined) {
      return null;
    }
    return {
      ...row,
      scopes: JSON.parse(row.scopes) as DeviceScope[],
    };
  }

  createActivity(activity: Activity): void {
    this.database
      .prepare(
        `INSERT INTO activities
          (id, owner, correlation_id, title, body, status, created_at, updated_at, read_at, dismissed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        activity.id,
        activity.owner,
        activity.correlation_id,
        activity.title,
        activity.body,
        activity.status,
        activity.created_at,
        activity.updated_at,
        activity.read_at,
        activity.dismissed_at,
      );
  }

  getActivity(id: string): Activity | null {
    const row = this.database
      .prepare("SELECT * FROM activities WHERE id = ?")
      .get(id) as ActivityRow | undefined;
    return row === undefined ? null : this.hydrateActivity(row);
  }

  listActivities(includeTerminal = false): Activity[] {
    const sql = includeTerminal
      ? "SELECT * FROM activities ORDER BY created_at DESC"
      : "SELECT * FROM activities WHERE status NOT IN ('read', 'dismissed') ORDER BY created_at DESC";
    const rows = this.database.prepare(sql).all() as ActivityRow[];
    return rows.map((row) => this.hydrateActivity(row));
  }

  updateActivityStatus(
    id: string,
    status: ActivityStatus,
    updatedAt: string,
  ): Activity {
    const current = this.getActivity(id);
    if (current === null) {
      throw new Error("Activity 不存在");
    }
    if (current.status === "dismissed" && status !== "dismissed") {
      throw new Error("已 dismissed 的 Activity 不能恢复");
    }

    const readAt = status === "read" ? (current.read_at ?? updatedAt) : current.read_at;
    const dismissedAt =
      status === "dismissed" ? (current.dismissed_at ?? updatedAt) : current.dismissed_at;
    this.database
      .prepare(
        `UPDATE activities
         SET status = ?, updated_at = ?, read_at = ?, dismissed_at = ?
         WHERE id = ?`,
      )
      .run(status, updatedAt, readAt, dismissedAt, id);

    const updated = this.getActivity(id);
    if (updated === null) {
      throw new Error("Activity 更新后丢失");
    }
    return updated;
  }

  upsertDelivery(
    activityId: string,
    surfaceId: string,
    status: DeliveryStatus,
    updatedAt: string,
  ): ActivityDelivery {
    const acknowledgedAt = status === "acknowledged" ? updatedAt : null;
    this.database
      .prepare(
        `INSERT INTO deliveries
          (activity_id, surface_id, status, updated_at, acknowledged_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(activity_id, surface_id) DO UPDATE SET
           status = excluded.status,
           updated_at = excluded.updated_at,
           acknowledged_at = CASE
             WHEN excluded.status = 'acknowledged' THEN excluded.acknowledged_at
             ELSE deliveries.acknowledged_at
           END`,
      )
      .run(activityId, surfaceId, status, updatedAt, acknowledgedAt);
    const row = this.database
      .prepare(
        "SELECT surface_id, status, updated_at, acknowledged_at FROM deliveries WHERE activity_id = ? AND surface_id = ?",
      )
      .get(activityId, surfaceId) as DeliveryRow | undefined;
    if (row === undefined) {
      throw new Error("delivery 写入失败");
    }
    return row;
  }

  recordReply(reply: ReplyRecord): void {
    this.database
      .prepare(
        `INSERT INTO test_inbox
          (id, correlation_id, activity_id, device_id, text, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        reply.id,
        reply.correlation_id,
        reply.activity_id,
        reply.device_id,
        reply.text,
        reply.created_at,
      );
  }

  listReplies(): ReplyRecord[] {
    return this.database
      .prepare("SELECT * FROM test_inbox ORDER BY created_at DESC")
      .all() as ReplyRecord[];
  }

  appendEvent(envelope: EventEnvelope): void {
    this.database
      .prepare(
        `INSERT INTO events
          (event_id, correlation_id, type, occurred_at, envelope_json)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        envelope.event_id,
        envelope.correlation_id,
        envelope.type,
        envelope.occurred_at,
        JSON.stringify(envelope),
      );
  }

  listEvents(correlationId?: string): EventEnvelope[] {
    const rows = (
      correlationId === undefined
        ? this.database.prepare("SELECT envelope_json FROM events ORDER BY occurred_at").all()
        : this.database
            .prepare(
              "SELECT envelope_json FROM events WHERE correlation_id = ? ORDER BY occurred_at",
            )
            .all(correlationId)
    ) as Array<{ envelope_json: string }>;
    return rows.map((row) => JSON.parse(row.envelope_json) as EventEnvelope);
  }

  getContext(): ContextState {
    const row = this.database
      .prepare("SELECT context, updated_at FROM context_state WHERE singleton = 1")
      .get() as ContextState | undefined;
    if (row === undefined) {
      throw new Error("context 状态不存在");
    }
    return row;
  }

  setContext(context: ContextMode, updatedAt: string): ContextState {
    this.database
      .prepare(
        "UPDATE context_state SET context = ?, updated_at = ? WHERE singleton = 1",
      )
      .run(context, updatedAt);
    return this.getContext();
  }

  private hydrateActivity(row: ActivityRow): Activity {
    const deliveries = this.database
      .prepare(
        "SELECT surface_id, status, updated_at, acknowledged_at FROM deliveries WHERE activity_id = ? ORDER BY surface_id",
      )
      .all(row.id) as DeliveryRow[];
    return {
      schema_version: "1.0.0",
      ...row,
      deliveries,
    };
  }
}
