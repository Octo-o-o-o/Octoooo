import { resolve } from "node:path";
import Database from "better-sqlite3";
import { ClientError } from "./client-error.js";
import {
  ensurePrivateSqlite,
  existingSqliteSidecarIdentities,
  finalizePrivateSqlite,
  verifyPrivateSqliteSidecars,
  type PrivateCreationTracker,
} from "./private-fs.js";
import {
  deviceTargets,
  type Activity,
  type ActivityDelivery,
  type ActivityStatus,
  type ContextMode,
  type ContextState,
  type Device,
  type DeviceRole,
  type DeviceScope,
  type DeviceTarget,
  type DeliveryStatus,
  type EventEnvelope,
  type PairingChallenge,
  type PublicDevice,
  type ReplyRecord,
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
  target: DeviceTarget;
  scopes: string;
  token_hash: string;
  approved_at: string;
  revoked_at: string | null;
}

interface PublicDeviceRow {
  id: string;
  label: string;
  role: DeviceRole;
  target: DeviceTarget;
  scopes: string;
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

export type StorePersistence =
  | { readonly kind: "memory" }
  | { readonly kind: "sqlite"; readonly databasePath: string };

export type StoreHooks = {
  afterMigrate?: () => void;
  deferInitializationCommit?: boolean;
};

const SQLITE_JOURNAL_MODES = new Set([
  "delete",
  "truncate",
  "persist",
  "memory",
  "wal",
  "off",
]);

function readSqliteJournalMode(database: Database.Database): string {
  const mode = database.pragma("journal_mode", { simple: true });
  if (typeof mode !== "string") {
    throw new Error("SQLite journal_mode 读取失败");
  }
  const normalized = mode.toLowerCase();
  if (!SQLITE_JOURNAL_MODES.has(normalized)) {
    throw new Error("SQLite journal_mode 读取失败");
  }
  return normalized;
}

function assertDeviceTarget(target: string): asserts target is DeviceTarget {
  if (!(deviceTargets as readonly string[]).includes(target)) {
    throw new ClientError("设备 target 无效");
  }
}

function restoreSqliteJournalMode(
  database: Database.Database,
  previous: string,
): void {
  const current = readSqliteJournalMode(database);
  if (current === previous) {
    return;
  }
  if (!SQLITE_JOURNAL_MODES.has(previous)) {
    throw new Error("SQLite journal_mode 恢复失败");
  }
  const restored = database.pragma(`journal_mode = ${previous}`, { simple: true });
  if (typeof restored !== "string" || restored.toLowerCase() !== previous) {
    throw new Error("SQLite journal_mode 恢复失败");
  }
}

export class Store {
  readonly database: Database.Database;
  readonly persistence: StorePersistence;
  private pendingInitialization: { previousJournalMode: string | null } | null =
    null;

  constructor(
    filename: string,
    tracker?: PrivateCreationTracker,
    hooks: StoreHooks = {},
  ) {
    if (filename === ":memory:") {
      this.persistence = { kind: "memory" };
      const database = new Database(filename);
      this.database = database;
      try {
        database.pragma("foreign_keys = ON");
        if (hooks.deferInitializationCommit === true) {
          database.exec("BEGIN IMMEDIATE");
          this.migrate();
          this.pendingInitialization = { previousJournalMode: null };
        } else {
          const migrate = database.transaction(() => this.migrate());
          migrate();
        }
      } catch (error) {
        const recoveryErrors: unknown[] = [];
        if (database.inTransaction) {
          try {
            database.exec("ROLLBACK");
          } catch (rollbackError) {
            recoveryErrors.push(
              new Error("SQLite 初始化事务回滚失败", { cause: rollbackError }),
            );
          }
        }
        try {
          database.close();
        } catch (closeError) {
          recoveryErrors.push(
            new Error("SQLite 关闭失败", { cause: closeError }),
          );
        }
        if (recoveryErrors.length > 0) {
          throw new AggregateError(
            [error, ...recoveryErrors],
            "SQLite 初始化回滚失败",
            { cause: error },
          );
        }
        throw error;
      }
      return;
    }

    const databasePath = resolve(filename);
    this.persistence = { kind: "sqlite", databasePath };
    ensurePrivateSqlite(databasePath, tracker);
    const previousSidecars = existingSqliteSidecarIdentities(databasePath);
    const previousUmask = process.umask(0o077);
    let database: Database.Database | null = null;
    let previousJournalMode: string | null = null;
    try {
      const openedDatabase = new Database(databasePath);
      database = openedDatabase;
      this.database = openedDatabase;
      openedDatabase.pragma("foreign_keys = ON");
      previousJournalMode = readSqliteJournalMode(openedDatabase);
      if (openedDatabase.pragma("journal_mode = WAL", { simple: true }) !== "wal") {
        throw new Error("SQLite WAL 初始化失败");
      }
      const initialize = (): void => {
        this.migrate();
        const sidecars = finalizePrivateSqlite(
          databasePath,
          previousSidecars,
          tracker,
          ["-wal", "-shm"],
        );
        hooks.afterMigrate?.();
        if (openedDatabase.pragma("journal_mode", { simple: true }) !== "wal") {
          throw new Error("SQLite WAL 初始化失败");
        }
        verifyPrivateSqliteSidecars(databasePath, sidecars);
      };
      if (hooks.deferInitializationCommit === true) {
        openedDatabase.exec("BEGIN IMMEDIATE");
        initialize();
        this.pendingInitialization = { previousJournalMode };
      } else {
        const migrate = openedDatabase.transaction(initialize);
        migrate();
      }
    } catch (error) {
      const recoveryErrors: unknown[] = [];
      if (database?.inTransaction === true) {
        try {
          database.exec("ROLLBACK");
        } catch (rollbackError) {
          recoveryErrors.push(
            new Error("SQLite 初始化事务回滚失败", { cause: rollbackError }),
          );
        }
      }
      if (database !== null && previousJournalMode !== null) {
        try {
          restoreSqliteJournalMode(database, previousJournalMode);
        } catch (restoreError) {
          recoveryErrors.push(
            new Error("SQLite journal_mode 恢复失败", { cause: restoreError }),
          );
        }
      }
      if (database !== null) {
        try {
          database.close();
        } catch (closeError) {
          recoveryErrors.push(
            new Error("SQLite 关闭失败", { cause: closeError }),
          );
        }
      }
      if (recoveryErrors.length > 0) {
        throw new AggregateError(
          [error, ...recoveryErrors],
          "SQLite 初始化回滚失败",
          { cause: error },
        );
      }
      throw error;
    } finally {
      process.umask(previousUmask);
    }
  }

  commitInitialization(): void {
    if (this.pendingInitialization === null) {
      return;
    }
    this.database.exec("COMMIT");
    this.pendingInitialization = null;
  }

  rollbackInitialization(originalError: unknown): never {
    const pending = this.pendingInitialization;
    if (pending === null) {
      throw originalError;
    }
    const recoveryErrors: unknown[] = [];
    if (this.database.inTransaction) {
      try {
        this.database.exec("ROLLBACK");
      } catch (rollbackError) {
        recoveryErrors.push(
          new Error("SQLite 初始化事务回滚失败", { cause: rollbackError }),
        );
      }
    }
    if (
      this.persistence.kind === "sqlite" &&
      pending.previousJournalMode !== null
    ) {
      try {
        restoreSqliteJournalMode(this.database, pending.previousJournalMode);
      } catch (restoreError) {
        recoveryErrors.push(
          new Error("SQLite journal_mode 恢复失败", { cause: restoreError }),
        );
      }
    }
    try {
      this.database.close();
    } catch (closeError) {
      recoveryErrors.push(new Error("SQLite 关闭失败", { cause: closeError }));
    }
    this.pendingInitialization = null;
    if (recoveryErrors.length > 0) {
      throw new AggregateError(
        [originalError, ...recoveryErrors],
        "SQLite 初始化回滚失败",
        { cause: originalError },
      );
    }
    throw originalError;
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
        target TEXT NOT NULL CHECK (target IN ('web-surface', 'mac-notification')),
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
    this.ensureCanonicalDevicesTarget();
  }

  private devicesTargetSql(): string | undefined {
    const row = this.database
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'devices'",
      )
      .get() as { sql: string | null } | undefined;
    return row?.sql ?? undefined;
  }

  private devicesTargetCanonical(): boolean {
    const columns = this.database.prepare("PRAGMA table_info(devices)").all() as Array<{
      name: string;
      notnull: number;
    }>;
    const target = columns.find((column) => column.name === "target");
    if (target === undefined || target.notnull !== 1) {
      return false;
    }
    const sql = this.devicesTargetSql() ?? "";
    return /CHECK\s*\(\s*target\s+IN\s*\(\s*'web-surface'\s*,\s*'mac-notification'\s*\)\s*\)/i.test(
      sql,
    );
  }

  private ensureCanonicalDevicesTarget(): void {
    const columns = this.database.prepare("PRAGMA table_info(devices)").all() as Array<{
      name: string;
    }>;
    if (!columns.some((column) => column.name === "target")) {
      this.database.exec("ALTER TABLE devices ADD COLUMN target TEXT");
    }
    this.database.exec(`
      UPDATE devices
      SET target = CASE
        WHEN target IN ('web-surface', 'mac-notification') THEN target
        WHEN id = 'mac-notification' THEN 'mac-notification'
        ELSE 'web-surface'
      END
      WHERE target IS NULL OR target NOT IN ('web-surface', 'mac-notification')
    `);
    if (this.devicesTargetCanonical()) {
      return;
    }
    this.database.exec(`
      CREATE TABLE devices_new (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('surface', 'source', 'observer')),
        target TEXT NOT NULL CHECK (target IN ('web-surface', 'mac-notification')),
        scopes TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        approved_at TEXT NOT NULL,
        revoked_at TEXT
      );
      INSERT INTO devices_new
        (id, label, role, target, scopes, token_hash, approved_at, revoked_at)
      SELECT
        id,
        label,
        role,
        CASE
          WHEN target IN ('web-surface', 'mac-notification') THEN target
          WHEN id = 'mac-notification' THEN 'mac-notification'
          ELSE 'web-surface'
        END,
        scopes,
        token_hash,
        approved_at,
        revoked_at
      FROM devices;
      DROP TABLE devices;
      ALTER TABLE devices_new RENAME TO devices;
    `);
    if (!this.devicesTargetCanonical()) {
      throw new Error("SQLite devices target 约束迁移失败");
    }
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

  listPendingPairings(now: string): PairingChallenge[] {
    const rows = this.database
      .prepare(
        `SELECT * FROM pairings
         WHERE approved_at IS NULL AND expires_at > ?
         ORDER BY requested_at DESC`,
      )
      .all(now) as PairingRow[];
    return rows;
  }

  approvePairing(
    code: string,
    role: DeviceRole,
    target: DeviceTarget,
    scopes: DeviceScope[],
    tokenHash: string,
    approvedAt: string,
  ): Device {
    assertDeviceTarget(target);
    const transaction = this.database.transaction(() => {
      const pairing = this.getPairing(code);
      if (pairing === null) {
        throw new ClientError("配对码不存在");
      }
      if (pairing.approved_at !== null) {
        throw new ClientError("配对码已使用");
      }
      if (Date.parse(pairing.expires_at) <= Date.parse(approvedAt)) {
        throw new ClientError("配对码已过期");
      }

      this.database
        .prepare(
          `INSERT INTO devices
            (id, label, role, target, scopes, token_hash, approved_at, revoked_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
           ON CONFLICT(id) DO UPDATE SET
             label = excluded.label,
             role = excluded.role,
             target = excluded.target,
             scopes = excluded.scopes,
             token_hash = excluded.token_hash,
             approved_at = excluded.approved_at,
             revoked_at = NULL`,
        )
        .run(
          pairing.device_id,
          pairing.label,
          role,
          target,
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
    return this.hydrateDevice(row);
  }

  listDevices(): PublicDevice[] {
    const rows = this.database
      .prepare(
        `SELECT id, label, role, target, scopes, approved_at, revoked_at
         FROM devices
         ORDER BY approved_at, id`,
      )
      .all() as PublicDeviceRow[];
    return rows.map((row) => this.hydratePublicDevice(row));
  }

  revokeDevice(id: string, revokedAt: string, audit?: EventEnvelope): PublicDevice {
    const transaction = this.database.transaction(() => {
      this.requireActiveSurface(id);
      this.database
        .prepare("UPDATE devices SET revoked_at = ? WHERE id = ?")
        .run(revokedAt, id);
      if (audit !== undefined) {
        this.appendEvent(audit);
      }
      return this.getPublicDevice(id);
    });
    const device = transaction();
    if (device === null) {
      throw new Error("设备撤销后丢失");
    }
    return device;
  }

  rotateDevice(
    id: string,
    newTokenHash: string,
    rotatedAt: string,
    audit?: EventEnvelope,
  ): PublicDevice {
    const transaction = this.database.transaction(() => {
      this.requireActiveSurface(id);
      this.database
        .prepare(
          "UPDATE devices SET token_hash = ?, approved_at = ? WHERE id = ?",
        )
        .run(newTokenHash, rotatedAt, id);
      if (audit !== undefined) {
        this.appendEvent(audit);
      }
      return this.getPublicDevice(id);
    });
    const device = transaction();
    if (device === null) {
      throw new Error("设备轮换后丢失");
    }
    return device;
  }

  private requireActiveSurface(id: string): Device {
    const device = this.getDevice(id);
    if (device === null) {
      throw new ClientError("设备不存在");
    }
    if (device.revoked_at !== null) {
      throw new ClientError("设备已撤销");
    }
    if (device.role !== "surface") {
      throw new ClientError("设备不是 surface");
    }
    return device;
  }

  private getPublicDevice(id: string): PublicDevice | null {
    const row = this.database
      .prepare(
        `SELECT id, label, role, target, scopes, approved_at, revoked_at
         FROM devices
         WHERE id = ?`,
      )
      .get(id) as PublicDeviceRow | undefined;
    if (row === undefined) {
      return null;
    }
    return this.hydratePublicDevice(row);
  }

  private hydrateDevice(row: DeviceRow): Device {
    return {
      ...row,
      scopes: JSON.parse(row.scopes) as DeviceScope[],
    };
  }

  private hydratePublicDevice(row: PublicDeviceRow): PublicDevice {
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
      throw new ClientError("Activity 不存在");
    }
    if (current.status === "dismissed" && status !== "dismissed") {
      throw new ClientError("已 dismissed 的 Activity 不能恢复");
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
