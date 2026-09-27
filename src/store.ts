import { resolve } from "node:path";
import Database from "better-sqlite3";
import { ClientError } from "./client-error.js";
import { validateContractAtVersion } from "./contracts.js";
import { ProviderRegistry } from "./providers.js";
import {
  ensurePrivateSqlite,
  existingSqliteSidecarIdentities,
  finalizePrivateSqlite,
  verifyPrivateSqliteSidecars,
  type PrivateCreationTracker,
} from "./private-fs.js";
import {
  capabilityNames,
  deviceTargets,
  formFactors,
  mobilities,
  occasions,
  presentationCaps,
  protocolVersions,
  type Activity,
  type ActivityDelivery,
  type ActivityStatus,
  type AuthClass,
  type CapabilityName,
  type ContextMode,
  type ContextState,
  type Device,
  type DeviceProfileSource,
  type DeviceRole,
  type DeviceScope,
  type DeviceTarget,
  type DeliveryStatus,
  type EventEnvelope,
  type FormFactor,
  type Mobility,
  type Occasion,
  type PairingChallenge,
  type PresentationCap,
  type PresentationRequest,
  type ProtocolVersion,
  type PublicDevice,
  type ReplyRecord,
  type SensitivityLevel,
  type UrgencyLevel,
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
  source_id: string;
  urgency: UrgencyLevel;
  sensitivity: SensitivityLevel;
  presentation_request: PresentationRequest;
  actions_json: string;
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
  form_factor: FormFactor;
  occasion: Occasion;
  mobility: Mobility;
  presentation_cap: PresentationCap;
  auth_class: AuthClass;
  profile_source: string;
  protocol_version: ProtocolVersion;
  capabilities: string;
}

interface PublicDeviceRow {
  id: string;
  label: string;
  role: DeviceRole;
  target: DeviceTarget;
  scopes: string;
  approved_at: string;
  revoked_at: string | null;
  form_factor: FormFactor;
  occasion: Occasion;
  mobility: Mobility;
  presentation_cap: PresentationCap;
  auth_class: AuthClass;
  profile_source: string;
  protocol_version: ProtocolVersion;
  capabilities: string;
}

interface PairingRow {
  code: string;
  device_id: string;
  label: string;
  requested_at: string;
  expires_at: string;
  approved_at: string | null;
  requested_protocol_version: string | null;
  requested_capabilities: string | null;
  requested_profile: string | null;
}

export interface QuotaWindowRow {
  provider: string;
  account: string;
  window_key: string;
  label: string;
  title: string | null;
  window_minutes: number | null;
  used_percent: number | null;
  resets_at: string | null;
  reset_description: string | null;
  confidence: string | null;
  sampled_at: string;
  received_at: string;
}

export interface QuotaSamplerState {
  configured: boolean;
  last_attempt_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
}

interface QuotaSamplerStateRow {
  configured: number;
  last_attempt_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
}

const DEFAULT_PROFILE_SOURCE_JSON =
  '{"form_factor":"default","occasion":"default","mobility":"default","presentation_cap":"default","auth_class":"default"}';

const DEVICE_SELECT_PUBLIC =
  `id, label, role, target, scopes, approved_at, revoked_at,
   form_factor, occasion, mobility, presentation_cap, auth_class,
   profile_source, protocol_version, capabilities`;

interface CreatedEventScan {
  envelope_json: string;
}

export type StorePersistence =
  | { readonly kind: "memory" }
  | { readonly kind: "sqlite"; readonly databasePath: string };

export type StoreHooks = {
  afterMigrate?: () => void;
  deferInitializationCommit?: boolean;
  providerInventoryPath?: string;
};

export const ownerActivityStatusFilters = [
  "unread",
  "read",
  "dismissed",
  "all",
] as const;
export type OwnerActivityStatusFilter = (typeof ownerActivityStatusFilters)[number];

export function encodeOwnerCursor(createdAt: string, id: string): string {
  return Buffer.from(JSON.stringify({ t: createdAt, i: id }), "utf8").toString(
    "base64url",
  );
}

export function decodeOwnerCursor(cursor: string): { created_at: string; id: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as unknown;
  } catch {
    throw new ClientError("cursor 无效");
  }
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    typeof (parsed as { t?: unknown }).t !== "string" ||
    typeof (parsed as { i?: unknown }).i !== "string"
  ) {
    throw new ClientError("cursor 无效");
  }
  const createdAt = (parsed as { t: string }).t;
  const id = (parsed as { i: string }).i;
  if (createdAt.length === 0 || id.length === 0) {
    throw new ClientError("cursor 无效");
  }
  return { created_at: createdAt, id };
}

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

function isClosedValue<T extends string>(
  value: string,
  allowed: readonly T[],
): value is T {
  return (allowed as readonly string[]).includes(value);
}

function parseRequestedProtocol(raw: string | null): ProtocolVersion {
  if (raw === null) return "1.0.0";
  if (isClosedValue(raw, protocolVersions)) return raw;
  throw new ClientError("配对请求的协议版本无效");
}

function parseRequestedCapabilities(raw: string | null): CapabilityName[] {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new ClientError("配对请求的能力无效");
  }
  if (!Array.isArray(parsed)) {
    throw new ClientError("配对请求的能力无效");
  }
  const unique = new Set<CapabilityName>();
  for (const item of parsed) {
    if (typeof item !== "string" || !isClosedValue(item, capabilityNames)) {
      throw new ClientError("配对请求的能力无效");
    }
    unique.add(item);
  }
  return capabilityNames.filter((name) => unique.has(name));
}

function resolveApprovedDeviceProfile(
  pairing: PairingChallenge,
  target: DeviceTarget,
): {
  protocol_version: ProtocolVersion;
  capabilities: CapabilityName[];
  form_factor: FormFactor;
  occasion: Occasion;
  mobility: Mobility;
  presentation_cap: PresentationCap;
  auth_class: AuthClass;
  profile_source: DeviceProfileSource;
} {
  void target;
  const profile: {
    protocol_version: ProtocolVersion;
    capabilities: CapabilityName[];
    form_factor: FormFactor;
    occasion: Occasion;
    mobility: Mobility;
    presentation_cap: PresentationCap;
    auth_class: AuthClass;
    profile_source: DeviceProfileSource;
  } = {
    protocol_version: parseRequestedProtocol(pairing.requested_protocol_version),
    capabilities: parseRequestedCapabilities(pairing.requested_capabilities),
    form_factor: "computer",
    occasion: "mixed",
    mobility: "fixed",
    presentation_cap: "full",
    auth_class: "weak",
    profile_source: {
      form_factor: "default",
      occasion: "default",
      mobility: "default",
      presentation_cap: "default",
      auth_class: "default",
    },
  };
  if (pairing.requested_profile === null) return profile;
  let requested: unknown;
  try {
    requested = JSON.parse(pairing.requested_profile) as unknown;
  } catch {
    throw new ClientError("配对请求的 profile 无效");
  }
  if (typeof requested !== "object" || requested === null || Array.isArray(requested)) {
    throw new ClientError("配对请求的 profile 无效");
  }
  const record = requested as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(record, "auth_class")) {
    throw new ClientError("配对请求的 profile 无效");
  }
  const allowedKeys = new Set([
    "form_factor",
    "occasion",
    "mobility",
    "presentation_cap",
  ]);
  for (const key of Object.keys(record)) {
    if (!allowedKeys.has(key)) {
      throw new ClientError("配对请求的 profile 无效");
    }
  }
  const overlay = <K extends keyof DeviceProfileSource>(
    key: K,
    allowed: readonly string[],
    assign: (value: string) => void,
  ): void => {
    if (!Object.prototype.hasOwnProperty.call(record, key)) return;
    const value = record[key];
    if (typeof value !== "string" || !allowed.includes(value)) {
      throw new ClientError("配对请求的 profile 无效");
    }
    assign(value);
    profile.profile_source[key] = "requested_profile";
  };
  overlay("form_factor", formFactors, (value) => {
    profile.form_factor = value as FormFactor;
  });
  overlay("occasion", occasions, (value) => {
    profile.occasion = value as Occasion;
  });
  overlay("mobility", mobilities, (value) => {
    profile.mobility = value as Mobility;
  });
  overlay("presentation_cap", presentationCaps, (value) => {
    profile.presentation_cap = value as PresentationCap;
  });
  return profile;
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
  readonly providerInventoryPath: string;
  private pendingInitialization: { previousJournalMode: string | null } | null =
    null;

  constructor(
    filename: string,
    tracker?: PrivateCreationTracker,
    hooks: StoreHooks = {},
  ) {
    this.providerInventoryPath = resolve(
      hooks.providerInventoryPath ?? "devices.yaml",
    );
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
    // 已有 1.0 activities（缺 source_id）必须在任何 CREATE/ALTER/DROP/索引前只读预扫描。
    const activityColumns = this.tableColumns("activities");
    if (activityColumns.size > 0 && !activityColumns.has("source_id")) {
      this.assertLegacyActivitiesMigratable();
    }
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS attention_intents (
        transition_key TEXT PRIMARY KEY,
        observation_json TEXT NOT NULL,
        activity_id TEXT,
        event_id TEXT,
        delivery_state TEXT NOT NULL DEFAULT 'pending'
          CHECK (delivery_state IN ('pending','sending','completed','uncertain'))
      );
      CREATE INDEX IF NOT EXISTS attention_pending ON attention_intents(delivery_state);
      CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('surface', 'source', 'observer')),
        target TEXT NOT NULL CHECK (target IN ('web-surface', 'mac-notification')),
        scopes TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        approved_at TEXT NOT NULL,
        revoked_at TEXT,
        protocol_version TEXT NOT NULL DEFAULT '1.0.0' CHECK (protocol_version IN ('1.0.0', '1.1.0')),
        capabilities TEXT NOT NULL DEFAULT '[]',
        form_factor TEXT NOT NULL DEFAULT 'computer' CHECK (form_factor IN ('computer', 'mobile', 'tablet', 'wearable', 'ambient', 'iot')),
        occasion TEXT NOT NULL DEFAULT 'mixed' CHECK (occasion IN ('work', 'life', 'mixed')),
        mobility TEXT NOT NULL DEFAULT 'fixed' CHECK (mobility IN ('mobile', 'fixed')),
        presentation_cap TEXT NOT NULL DEFAULT 'full' CHECK (presentation_cap IN ('silent', 'summary', 'full')),
        auth_class TEXT NOT NULL DEFAULT 'weak' CHECK (auth_class IN ('weak', 'strong')),
        profile_source TEXT NOT NULL DEFAULT '{"form_factor":"default","occasion":"default","mobility":"default","presentation_cap":"default","auth_class":"default"}'
      );

      CREATE TABLE IF NOT EXISTS pairings (
        code TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        label TEXT NOT NULL,
        requested_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        approved_at TEXT,
        requested_protocol_version TEXT,
        requested_capabilities TEXT,
        requested_profile TEXT
      );
      CREATE INDEX IF NOT EXISTS pairings_device_id ON pairings(device_id);

      CREATE TABLE IF NOT EXISTS activities (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        correlation_id TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('unread', 'read', 'dismissed')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        read_at TEXT,
        dismissed_at TEXT,
        source_id TEXT NOT NULL,
        urgency TEXT NOT NULL DEFAULT 'normal' CHECK (urgency IN ('low', 'normal', 'high', 'critical')),
        sensitivity TEXT NOT NULL DEFAULT 'high' CHECK (sensitivity IN ('low', 'high')),
        presentation_request TEXT NOT NULL DEFAULT 'full' CHECK (presentation_request IN ('silent', 'summary', 'full')),
        actions_json TEXT NOT NULL DEFAULT '[]'
      );
      CREATE INDEX IF NOT EXISTS activities_status_updated ON activities(status, updated_at);
      CREATE INDEX IF NOT EXISTS activities_correlation ON activities(correlation_id);

      CREATE TABLE IF NOT EXISTS deliveries (
        activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
        surface_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('unknown', 'pending', 'delivered', 'acknowledged', 'failed', 'read', 'dismissed')),
        updated_at TEXT NOT NULL,
        acknowledged_at TEXT,
        acknowledged_at_retained TEXT,
        PRIMARY KEY (activity_id, surface_id)
      );

      CREATE TABLE IF NOT EXISTS test_inbox (
        id TEXT PRIMARY KEY,
        correlation_id TEXT NOT NULL,
        activity_id TEXT,
        device_id TEXT NOT NULL,
        text TEXT NOT NULL,
        request_id TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS events (
        event_id TEXT PRIMARY KEY,
        correlation_id TEXT NOT NULL,
        type TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        envelope_json TEXT NOT NULL,
        subject_kind TEXT NOT NULL,
        subject_id TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS events_correlation ON events(correlation_id, occurred_at);

      CREATE TABLE IF NOT EXISTS context_state (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        context TEXT NOT NULL CHECK (context IN ('home', 'away', 'dnd')),
        updated_at TEXT NOT NULL
      );
      INSERT OR IGNORE INTO context_state (singleton, context, updated_at)
      VALUES (1, 'home', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

      CREATE TABLE IF NOT EXISTS quota_windows (
        provider TEXT NOT NULL,
        account TEXT NOT NULL,
        window_key TEXT NOT NULL,
        label TEXT NOT NULL,
        title TEXT,
        window_minutes INTEGER,
        used_percent REAL,
        resets_at TEXT,
        reset_description TEXT,
        confidence TEXT,
        sampled_at TEXT NOT NULL,
        received_at TEXT NOT NULL,
        PRIMARY KEY (provider, account, window_key)
      );

      CREATE TABLE IF NOT EXISTS quota_sampler_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        configured INTEGER NOT NULL DEFAULT 0,
        last_attempt_at TEXT,
        last_success_at TEXT,
        last_error TEXT
      );
    `);
    this.ensureCanonicalDevicesTarget();
    this.migrateContract11();
    this.migrateTestInboxRequestId();
    if (this.hasActivitiesSourceId()) {
      this.database.exec(
        "CREATE INDEX IF NOT EXISTS activities_source_id ON activities(source_id)",
      );
    }
    if (this.tableColumns("events").has("subject_id")) {
      this.database.exec(
        "CREATE INDEX IF NOT EXISTS events_type_subject ON events(type, subject_id)",
      );
    }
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

  private tableColumns(table: string): Set<string> {
    const rows = this.database.prepare(`PRAGMA table_info(${table})`).all() as Array<{
      name: string;
    }>;
    return new Set(rows.map((row) => row.name));
  }

  private tableSql(table: string): string {
    const row = this.database
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(table) as { sql: string | null } | undefined;
    return row?.sql ?? "";
  }

  private hasActivitiesSourceId(): boolean {
    return this.tableColumns("activities").has("source_id");
  }

  private addColumnIfMissing(table: string, column: string, definition: string): void {
    if (this.tableColumns(table).has(column)) return;
    this.database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }

  private migrateContract11(): void {
    const upgrading = !this.hasActivitiesSourceId();
    if (upgrading) {
      this.migrateEventsSubjectColumns();
      this.migrateActivities11();
      this.migrateDeliveries11();
      this.backfillHistoricalDeliveryTerminals();
      this.migrateDevices11();
      this.migratePairings11();
      return;
    }
    this.ensureEventsSubjectColumns();
    this.ensureDeliveries11();
    this.migrateDevices11();
    this.migratePairings11();
  }

  private failLegacyActivity(
    activityId: string,
    reason: string,
    createdEventCount: number,
    sourceIds: Array<string | null>,
  ): never {
    const report = {
      activity_id: activityId,
      reason,
      created_event_count: createdEventCount,
      source_ids: sourceIds,
    };
    console.error(JSON.stringify(report));
    throw new Error(`Activity 1.1 迁移失败: ${reason}`);
  }

  private createdEventsForActivity(activityId: string): CreatedEventScan[] {
    return this.database
      .prepare(
        `SELECT envelope_json FROM events
         WHERE type = 'activity.created'
           AND json_extract(envelope_json, '$.subject.id') = ?`,
      )
      .all(activityId) as CreatedEventScan[];
  }

  private parseCreatedSource(envelopeJson: string): {
    id: string | null;
    kind: string | null;
  } {
    try {
      const envelope = JSON.parse(envelopeJson) as unknown;
      if (typeof envelope !== "object" || envelope === null || Array.isArray(envelope)) {
        return { id: null, kind: null };
      }
      const source = (envelope as { source?: unknown }).source;
      if (typeof source !== "object" || source === null || Array.isArray(source)) {
        return { id: null, kind: null };
      }
      const id = (source as { id?: unknown }).id;
      const kind = (source as { kind?: unknown }).kind;
      return {
        id: typeof id === "string" ? id : null,
        kind: typeof kind === "string" ? kind : null,
      };
    } catch {
      return { id: null, kind: null };
    }
  }

  private assertLegacyActivitiesMigratable(): void {
    const acknowledged = this.database
      .prepare("SELECT id FROM activities WHERE status = 'acknowledged'")
      .all() as Array<{ id: string }>;
    if (acknowledged[0] !== undefined) {
      const events = this.createdEventsForActivity(acknowledged[0].id);
      this.failLegacyActivity(
        acknowledged[0].id,
        "acknowledged_status",
        events.length,
        events.map((event) => this.parseCreatedSource(event.envelope_json).id),
      );
    }

    let registry: ProviderRegistry;
    try {
      registry = ProviderRegistry.fromFile(this.providerInventoryPath);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "unknown";
      throw new Error(`Activity 1.1 迁移失败: inventory_unreadable (${detail})`, {
        cause: error,
      });
    }
    const allowlisted = new Set(
      registry.inventory.providers
        .filter((provider) => provider.allowlisted)
        .map((provider) => provider.id),
    );
    const activities = this.database.prepare("SELECT id FROM activities").all() as Array<{
      id: string;
    }>;
    for (const activity of activities) {
      const events = this.createdEventsForActivity(activity.id);
      const sourceIds = events.map((event) => this.parseCreatedSource(event.envelope_json).id);
      if (events.length === 0) {
        this.failLegacyActivity(activity.id, "missing_created_event", 0, []);
      }
      if (events.length > 1) {
        this.failLegacyActivity(
          activity.id,
          "duplicate_created_event",
          events.length,
          sourceIds,
        );
      }
      const source = this.parseCreatedSource(events[0]!.envelope_json);
      if (source.id === null) {
        this.failLegacyActivity(activity.id, "missing_source_id", 1, sourceIds);
      }
      if (source.kind !== "source") {
        this.failLegacyActivity(activity.id, "source_kind_not_source", 1, sourceIds);
      }
      if (!allowlisted.has(source.id)) {
        this.failLegacyActivity(activity.id, "source_not_allowlisted", 1, sourceIds);
      }
    }
  }

  private migrateEventsSubjectColumns(): void {
    this.addColumnIfMissing("events", "subject_kind", "TEXT");
    this.addColumnIfMissing("events", "subject_id", "TEXT");
    this.database.exec(`
      UPDATE events
      SET
        subject_kind = json_extract(envelope_json, '$.subject.kind'),
        subject_id = json_extract(envelope_json, '$.subject.id')
      WHERE subject_kind IS NULL OR subject_id IS NULL
    `);
    const leftover = this.database
      .prepare("SELECT event_id FROM events WHERE subject_kind IS NULL OR subject_id IS NULL")
      .get() as { event_id: string } | undefined;
    if (leftover !== undefined) {
      throw new Error("events subject 列回填失败");
    }
    this.database.exec(
      "CREATE INDEX IF NOT EXISTS events_type_subject ON events(type, subject_id)",
    );
  }

  private ensureEventsSubjectColumns(): void {
    if (
      this.tableColumns("events").has("subject_kind") &&
      this.tableColumns("events").has("subject_id")
    ) {
      this.database.exec(
        "CREATE INDEX IF NOT EXISTS events_type_subject ON events(type, subject_id)",
      );
      return;
    }
    this.migrateEventsSubjectColumns();
  }

  private migrateActivities11(): void {
    this.addColumnIfMissing("activities", "urgency", "TEXT NOT NULL DEFAULT 'normal'");
    this.addColumnIfMissing("activities", "sensitivity", "TEXT NOT NULL DEFAULT 'high'");
    this.addColumnIfMissing(
      "activities",
      "presentation_request",
      "TEXT NOT NULL DEFAULT 'full'",
    );
    this.addColumnIfMissing("activities", "actions_json", "TEXT NOT NULL DEFAULT '[]'");
    this.addColumnIfMissing("activities", "source_id", "TEXT");
    this.database.exec(`
      UPDATE activities
      SET source_id = (
        SELECT json_extract(envelope_json, '$.source.id')
        FROM events
        WHERE type = 'activity.created'
          AND json_extract(envelope_json, '$.subject.id') = activities.id
      )
      WHERE source_id IS NULL
    `);
    const missing = this.database
      .prepare("SELECT id FROM activities WHERE source_id IS NULL")
      .get() as { id: string } | undefined;
    if (missing !== undefined) {
      throw new Error("activities source_id 回填失败");
    }
    this.database.exec(`
      CREATE TABLE activities_new (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        correlation_id TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('unread', 'read', 'dismissed')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        read_at TEXT,
        dismissed_at TEXT,
        source_id TEXT NOT NULL,
        urgency TEXT NOT NULL DEFAULT 'normal' CHECK (urgency IN ('low', 'normal', 'high', 'critical')),
        sensitivity TEXT NOT NULL DEFAULT 'high' CHECK (sensitivity IN ('low', 'high')),
        presentation_request TEXT NOT NULL DEFAULT 'full' CHECK (presentation_request IN ('silent', 'summary', 'full')),
        actions_json TEXT NOT NULL DEFAULT '[]'
      );
      INSERT INTO activities_new
        (id, owner, correlation_id, title, body, status, created_at, updated_at, read_at, dismissed_at,
         source_id, urgency, sensitivity, presentation_request, actions_json)
      SELECT
        id, owner, correlation_id, title, body, status, created_at, updated_at, read_at, dismissed_at,
        source_id, urgency, sensitivity, presentation_request, actions_json
      FROM activities;
    `);
    this.database.exec(`
      CREATE TABLE deliveries_hold (
        activity_id TEXT NOT NULL,
        surface_id TEXT NOT NULL,
        status TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        acknowledged_at TEXT,
        PRIMARY KEY (activity_id, surface_id)
      );
      INSERT INTO deliveries_hold
        (activity_id, surface_id, status, updated_at, acknowledged_at)
      SELECT activity_id, surface_id, status, updated_at, acknowledged_at FROM deliveries;
      DROP TABLE deliveries;
      DROP TABLE activities;
      ALTER TABLE activities_new RENAME TO activities;
      CREATE INDEX IF NOT EXISTS activities_status_updated ON activities(status, updated_at);
      CREATE INDEX IF NOT EXISTS activities_correlation ON activities(correlation_id);
      CREATE INDEX IF NOT EXISTS activities_source_id ON activities(source_id);
      CREATE TABLE deliveries (
        activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
        surface_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('unknown', 'pending', 'delivered', 'acknowledged', 'failed')),
        updated_at TEXT NOT NULL,
        acknowledged_at TEXT,
        PRIMARY KEY (activity_id, surface_id)
      );
      INSERT INTO deliveries
        (activity_id, surface_id, status, updated_at, acknowledged_at)
      SELECT activity_id, surface_id, status, updated_at, acknowledged_at FROM deliveries_hold;
      DROP TABLE deliveries_hold;
    `);
  }

  private migrateDeliveries11(): void {
    this.database.exec(`
      CREATE TABLE deliveries_new (
        activity_id TEXT NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
        surface_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('unknown', 'pending', 'delivered', 'acknowledged', 'failed', 'read', 'dismissed')),
        updated_at TEXT NOT NULL,
        acknowledged_at TEXT,
        acknowledged_at_retained TEXT,
        PRIMARY KEY (activity_id, surface_id)
      );
      INSERT INTO deliveries_new
        (activity_id, surface_id, status, updated_at, acknowledged_at, acknowledged_at_retained)
      SELECT
        activity_id,
        surface_id,
        status,
        updated_at,
        acknowledged_at,
        acknowledged_at
      FROM deliveries;
      DROP TABLE deliveries;
      ALTER TABLE deliveries_new RENAME TO deliveries;
    `);
  }

  private ensureDeliveries11(): void {
    const sql = this.tableSql("deliveries");
    if (
      this.tableColumns("deliveries").has("acknowledged_at_retained") &&
      /'read'/.test(sql) &&
      /'dismissed'/.test(sql)
    ) {
      return;
    }
    this.migrateDeliveries11();
  }

  private backfillHistoricalDeliveryTerminals(): void {
    this.database.exec(`
      UPDATE deliveries
      SET status = 'read'
      WHERE status != 'failed'
        AND activity_id IN (SELECT id FROM activities WHERE status = 'read');
      UPDATE deliveries
      SET status = 'dismissed'
      WHERE status != 'failed'
        AND activity_id IN (SELECT id FROM activities WHERE status = 'dismissed');
    `);
  }

  private devices11Canonical(): boolean {
    const columns = this.tableColumns("devices");
    const sql = this.tableSql("devices");
    return (
      columns.has("form_factor") &&
      columns.has("occasion") &&
      columns.has("mobility") &&
      columns.has("presentation_cap") &&
      columns.has("auth_class") &&
      columns.has("profile_source") &&
      columns.has("protocol_version") &&
      columns.has("capabilities") &&
      /CHECK\s*\(\s*form_factor\s+IN/i.test(sql) &&
      /CHECK\s*\(\s*occasion\s+IN/i.test(sql) &&
      /CHECK\s*\(\s*mobility\s+IN/i.test(sql) &&
      /CHECK\s*\(\s*presentation_cap\s+IN/i.test(sql) &&
      /CHECK\s*\(\s*auth_class\s+IN/i.test(sql)
    );
  }

  private migrateDevices11(): void {
    this.addColumnIfMissing(
      "devices",
      "protocol_version",
      "TEXT NOT NULL DEFAULT '1.0.0'",
    );
    this.addColumnIfMissing("devices", "capabilities", "TEXT NOT NULL DEFAULT '[]'");
    this.addColumnIfMissing("devices", "form_factor", "TEXT NOT NULL DEFAULT 'computer'");
    this.addColumnIfMissing("devices", "occasion", "TEXT NOT NULL DEFAULT 'mixed'");
    this.addColumnIfMissing("devices", "mobility", "TEXT NOT NULL DEFAULT 'fixed'");
    this.addColumnIfMissing(
      "devices",
      "presentation_cap",
      "TEXT NOT NULL DEFAULT 'full'",
    );
    this.addColumnIfMissing("devices", "auth_class", "TEXT NOT NULL DEFAULT 'weak'");
    this.addColumnIfMissing(
      "devices",
      "profile_source",
      `TEXT NOT NULL DEFAULT '${DEFAULT_PROFILE_SOURCE_JSON}'`,
    );
    if (this.devices11Canonical()) return;
    this.database.exec(`
      CREATE TABLE devices_new (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('surface', 'source', 'observer')),
        target TEXT NOT NULL CHECK (target IN ('web-surface', 'mac-notification')),
        scopes TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        approved_at TEXT NOT NULL,
        revoked_at TEXT,
        protocol_version TEXT NOT NULL DEFAULT '1.0.0' CHECK (protocol_version IN ('1.0.0', '1.1.0')),
        capabilities TEXT NOT NULL DEFAULT '[]',
        form_factor TEXT NOT NULL DEFAULT 'computer' CHECK (form_factor IN ('computer', 'mobile', 'tablet', 'wearable', 'ambient', 'iot')),
        occasion TEXT NOT NULL DEFAULT 'mixed' CHECK (occasion IN ('work', 'life', 'mixed')),
        mobility TEXT NOT NULL DEFAULT 'fixed' CHECK (mobility IN ('mobile', 'fixed')),
        presentation_cap TEXT NOT NULL DEFAULT 'full' CHECK (presentation_cap IN ('silent', 'summary', 'full')),
        auth_class TEXT NOT NULL DEFAULT 'weak' CHECK (auth_class IN ('weak', 'strong')),
        profile_source TEXT NOT NULL DEFAULT '${DEFAULT_PROFILE_SOURCE_JSON}'
      );
      INSERT INTO devices_new
        (id, label, role, target, scopes, token_hash, approved_at, revoked_at,
         protocol_version, capabilities, form_factor, occasion, mobility,
         presentation_cap, auth_class, profile_source)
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
        revoked_at,
        protocol_version,
        capabilities,
        form_factor,
        occasion,
        mobility,
        presentation_cap,
        auth_class,
        profile_source
      FROM devices;
      DROP TABLE devices;
      ALTER TABLE devices_new RENAME TO devices;
    `);
    if (!this.devices11Canonical()) {
      throw new Error("SQLite devices 1.1 约束迁移失败");
    }
  }

  private migratePairings11(): void {
    this.addColumnIfMissing("pairings", "requested_protocol_version", "TEXT");
    this.addColumnIfMissing("pairings", "requested_capabilities", "TEXT");
    this.addColumnIfMissing("pairings", "requested_profile", "TEXT");
  }

  private migrateTestInboxRequestId(): void {
    // request_id 允许 NULL；SQLite 唯一索引天然容许多个 NULL（无键旧行不参与去重）
    this.addColumnIfMissing("test_inbox", "request_id", "TEXT");
    this.database.exec(
      `CREATE UNIQUE INDEX IF NOT EXISTS test_inbox_device_request
       ON test_inbox(device_id, request_id)`,
    );
  }

  runInTransaction<T>(fn: () => T): T {
    return this.database.transaction(fn)();
  }

  assertDeliveryAckTimestampInvariant(activityId: string): void {
    const rows = this.database
      .prepare(
        `SELECT surface_id, acknowledged_at, acknowledged_at_retained
         FROM deliveries WHERE activity_id = ?`,
      )
      .all(activityId) as Array<{
      surface_id: string;
      acknowledged_at: string | null;
      acknowledged_at_retained: string | null;
    }>;
    for (const row of rows) {
      if (row.acknowledged_at_retained !== null && row.acknowledged_at === null) {
        throw new Error("delivery acknowledged_at 不变量失败");
      }
    }
  }

  assertHistoricalDeliveryTerminalInvariant(activityId: string): void {
    const activity = this.getActivity(activityId);
    if (activity === null) {
      throw new Error("Activity 不存在");
    }
    if (activity.status !== "read" && activity.status !== "dismissed") return;
    for (const delivery of activity.deliveries) {
      if (delivery.status === "failed") continue;
      if (delivery.status !== activity.status) {
        throw new Error("历史 delivery 终态不变量失败");
      }
    }
  }

  createPairing(challenge: PairingChallenge): void {
    const transaction = this.database.transaction(() => {
      this.database
        .prepare("DELETE FROM pairings WHERE device_id = ? AND approved_at IS NULL")
        .run(challenge.device_id);
      // 顺手清理过期未批准行，避免 pairings 表无界增长
      this.database
        .prepare("DELETE FROM pairings WHERE approved_at IS NULL AND expires_at <= ?")
        .run(challenge.requested_at);
      this.database
        .prepare(
          `INSERT INTO pairings
            (code, device_id, label, requested_at, expires_at, approved_at,
             requested_protocol_version, requested_capabilities, requested_profile)
           VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        )
        .run(
          challenge.code,
          challenge.device_id,
          challenge.label,
          challenge.requested_at,
          challenge.expires_at,
          challenge.requested_protocol_version,
          challenge.requested_capabilities,
          challenge.requested_profile,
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
    this.database
      .prepare("DELETE FROM pairings WHERE approved_at IS NULL AND expires_at <= ?")
      .run(now);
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

      const profile = resolveApprovedDeviceProfile(pairing, target);
      this.database
        .prepare(
          `INSERT INTO devices
            (id, label, role, target, scopes, token_hash, approved_at, revoked_at,
             protocol_version, capabilities, form_factor, occasion, mobility,
             presentation_cap, auth_class, profile_source)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             label = excluded.label,
             role = excluded.role,
             target = excluded.target,
             scopes = excluded.scopes,
             token_hash = excluded.token_hash,
             approved_at = excluded.approved_at,
             revoked_at = NULL,
             protocol_version = excluded.protocol_version,
             capabilities = excluded.capabilities,
             form_factor = excluded.form_factor,
             occasion = excluded.occasion,
             mobility = excluded.mobility,
             presentation_cap = excluded.presentation_cap,
             auth_class = excluded.auth_class,
             profile_source = excluded.profile_source`,
        )
        .run(
          pairing.device_id,
          pairing.label,
          role,
          target,
          JSON.stringify(scopes),
          tokenHash,
          approvedAt,
          profile.protocol_version,
          JSON.stringify(profile.capabilities),
          profile.form_factor,
          profile.occasion,
          profile.mobility,
          profile.presentation_cap,
          profile.auth_class,
          JSON.stringify(profile.profile_source),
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
        `SELECT ${DEVICE_SELECT_PUBLIC}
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

  authorizationStartedAt(deviceId: string): string | null {
    const lastRevoke = this.database
      .prepare(
        `SELECT occurred_at FROM events
         WHERE type = 'device.revoked' AND subject_kind = 'device' AND subject_id = ?
         ORDER BY occurred_at DESC
         LIMIT 1`,
      )
      .get(deviceId) as { occurred_at: string } | undefined;
    const revokeAt = lastRevoke?.occurred_at ?? null;
    const pairingRows = this.database
      .prepare(
        `SELECT approved_at FROM pairings
         WHERE device_id = ? AND approved_at IS NOT NULL`,
      )
      .all(deviceId) as Array<{ approved_at: string }>;
    const eventRows = this.database
      .prepare(
        `SELECT occurred_at FROM events
         WHERE type = 'pairing.approved' AND subject_kind = 'device' AND subject_id = ?`,
      )
      .all(deviceId) as Array<{ occurred_at: string }>;
    const candidates = [
      ...pairingRows.map((row) => row.approved_at),
      ...eventRows.map((row) => row.occurred_at),
    ].filter((stamp) => revokeAt === null || stamp > revokeAt);
    if (candidates.length === 0) return null;
    return candidates.reduce((latest, stamp) => (stamp > latest ? stamp : latest));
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
        `SELECT ${DEVICE_SELECT_PUBLIC}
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
      id: row.id,
      label: row.label,
      role: row.role,
      target: row.target,
      scopes: JSON.parse(row.scopes) as DeviceScope[],
      token_hash: row.token_hash,
      approved_at: row.approved_at,
      revoked_at: row.revoked_at,
      form_factor: row.form_factor,
      occasion: row.occasion,
      mobility: row.mobility,
      presentation_cap: row.presentation_cap,
      auth_class: row.auth_class,
      profile_source: JSON.parse(row.profile_source) as DeviceProfileSource,
      protocol_version: row.protocol_version,
      capabilities: JSON.parse(row.capabilities) as CapabilityName[],
    };
  }

  private hydratePublicDevice(row: PublicDeviceRow): PublicDevice {
    const { token_hash: _tokenHash, ...device } = this.hydrateDevice({
      ...row,
      token_hash: "",
    });
    void _tokenHash;
    return device;
  }

  createActivity(activity: Activity): void {
    this.database
      .prepare(
        `INSERT INTO activities
          (id, owner, correlation_id, title, body, status, created_at, updated_at, read_at, dismissed_at,
           source_id, urgency, sensitivity, presentation_request, actions_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        activity.source.id,
        activity.urgency,
        activity.sensitivity,
        activity.presentation_request,
        JSON.stringify(activity.actions),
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

  listOwnerActivities(filter: {
    status: OwnerActivityStatusFilter;
    limit: number;
    cursor: string | null;
  }): { activities: Activity[]; next_cursor: string | null } {
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filter.status !== "all") {
      clauses.push("status = ?");
      params.push(filter.status);
    }
    if (filter.cursor !== null) {
      const cursor = decodeOwnerCursor(filter.cursor);
      clauses.push("(created_at < ? OR (created_at = ? AND id < ?))");
      params.push(cursor.created_at, cursor.created_at, cursor.id);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = this.database
      .prepare(
        `SELECT * FROM activities ${where} ORDER BY created_at DESC, id DESC LIMIT ?`,
      )
      .all(...params, filter.limit + 1) as ActivityRow[];
    const hasMore = rows.length > filter.limit;
    const page = hasMore ? rows.slice(0, filter.limit) : rows;
    const activities = page.map((row) => this.hydrateActivity(row));
    const last = activities[activities.length - 1];
    return {
      activities,
      next_cursor:
        hasMore && last !== undefined
          ? encodeOwnerCursor(last.created_at, last.id)
          : null,
    };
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
    const current = this.database
      .prepare(
        "SELECT surface_id, status, updated_at, acknowledged_at FROM deliveries WHERE activity_id = ? AND surface_id = ?",
      )
      .get(activityId, surfaceId) as DeliveryRow | undefined;
    if (
      current !== undefined &&
      (current.status === "read" || current.status === "dismissed") &&
      status === "acknowledged"
    ) {
      return current;
    }
    const acknowledgedAt = status === "acknowledged" ? updatedAt : null;
    this.database
      .prepare(
        `INSERT INTO deliveries
          (activity_id, surface_id, status, updated_at, acknowledged_at, acknowledged_at_retained)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(activity_id, surface_id) DO UPDATE SET
           status = excluded.status,
           updated_at = excluded.updated_at,
           acknowledged_at = CASE
             WHEN excluded.status = 'acknowledged' THEN excluded.acknowledged_at
             ELSE deliveries.acknowledged_at
           END,
           acknowledged_at_retained = COALESCE(
             deliveries.acknowledged_at_retained,
             excluded.acknowledged_at_retained
           )`,
      )
      .run(
        activityId,
        surfaceId,
        status,
        updatedAt,
        acknowledgedAt,
        acknowledgedAt,
      );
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
          (id, correlation_id, activity_id, device_id, text, request_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        reply.id,
        reply.correlation_id,
        reply.activity_id,
        reply.device_id,
        reply.text,
        reply.request_id,
        reply.created_at,
      );
  }

  findReplyByRequestId(deviceId: string, requestId: string): ReplyRecord | null {
    const row = this.database
      .prepare(
        "SELECT * FROM test_inbox WHERE device_id = ? AND request_id = ?",
      )
      .get(deviceId, requestId) as ReplyRecord | undefined;
    return row ?? null;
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
          (event_id, correlation_id, type, occurred_at, envelope_json, subject_kind, subject_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        envelope.event_id,
        envelope.correlation_id,
        envelope.type,
        envelope.occurred_at,
        JSON.stringify(envelope),
        envelope.subject.kind,
        envelope.subject.id,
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
    return rows.map((row) => this.hydrateEventEnvelope(row.envelope_json));
  }

  listEventIds(): string[] {
    const rows = this.database
      .prepare("SELECT event_id FROM events")
      .all() as Array<{ event_id: string }>;
    return rows.map((row) => row.event_id);
  }

  getEvent(eventId: string): EventEnvelope | null {
    const row = this.database
      .prepare("SELECT envelope_json FROM events WHERE event_id = ?")
      .get(eventId) as { envelope_json: string } | undefined;
    return row === undefined ? null : this.hydrateEventEnvelope(row.envelope_json);
  }

  ping(): boolean {
    try {
      this.database.prepare("SELECT 1").get();
      return true;
    } catch {
      return false;
    }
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

  replaceQuotaWindowsFromSample(rows: QuotaWindowRow[]): void {
    if (rows.length === 0) return;
    const providers = [...new Set(rows.map((row) => row.provider))];
    const keep = new Set(rows.map((row) => `${row.provider}\0${row.account}\0${row.window_key}`));
    this.runInTransaction(() => {
      const stale = this.database.prepare(
        `SELECT provider, account, window_key FROM quota_windows WHERE provider IN (${providers.map(() => "?").join(",")})`,
      ).all(...providers) as Array<{ provider: string; account: string; window_key: string }>;
      const del = this.database.prepare(
        "DELETE FROM quota_windows WHERE provider=? AND account=? AND window_key=?",
      );
      for (const row of stale) {
        if (!keep.has(`${row.provider}\0${row.account}\0${row.window_key}`)) {
          del.run(row.provider, row.account, row.window_key);
        }
      }
      this.upsertQuotaWindows(rows);
    });
  }

  upsertQuotaWindows(rows: QuotaWindowRow[]): void {
    if (rows.length === 0) return;
    const upsert = this.database.prepare(
      `INSERT INTO quota_windows
        (provider, account, window_key, label, title, window_minutes, used_percent,
         resets_at, reset_description, confidence, sampled_at, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (provider, account, window_key) DO UPDATE SET
        label = excluded.label,
        title = excluded.title,
        window_minutes = excluded.window_minutes,
        used_percent = excluded.used_percent,
        resets_at = excluded.resets_at,
        reset_description = excluded.reset_description,
        confidence = excluded.confidence,
        sampled_at = excluded.sampled_at,
        received_at = excluded.received_at
       WHERE julianday(excluded.sampled_at) >= julianday(quota_windows.sampled_at)
          OR julianday(quota_windows.sampled_at) IS NULL`,
    );
    const transaction = this.database.transaction(() => {
      for (const row of rows) {
        upsert.run(
          row.provider,
          row.account,
          row.window_key,
          row.label,
          row.title,
          row.window_minutes,
          row.used_percent,
          row.resets_at,
          row.reset_description,
          row.confidence,
          row.sampled_at,
          row.received_at,
        );
      }
    });
    transaction();
  }

  listQuotaWindows(): QuotaWindowRow[] {
    return this.database
      .prepare(
        `SELECT provider, account, window_key, label, title, window_minutes, used_percent,
                resets_at, reset_description, confidence, sampled_at, received_at
         FROM quota_windows`,
      )
      .all() as QuotaWindowRow[];
  }

  setQuotaSamplerConfigured(configured: boolean): void {
    this.database
      .prepare(
        `INSERT INTO quota_sampler_state (id, configured)
         VALUES (1, ?)
         ON CONFLICT (id) DO UPDATE SET configured = excluded.configured`,
      )
      .run(configured ? 1 : 0);
  }

  recordQuotaAttempt(attemptedAt: string): void {
    this.database
      .prepare(
        `INSERT INTO quota_sampler_state (id, configured, last_attempt_at)
         VALUES (1, 0, ?)
         ON CONFLICT (id) DO UPDATE SET last_attempt_at = excluded.last_attempt_at`,
      )
      .run(attemptedAt);
  }

  recordQuotaSuccess(succeededAt: string): void {
    this.database
      .prepare(
        `INSERT INTO quota_sampler_state (id, configured, last_attempt_at, last_success_at, last_error)
         VALUES (1, 0, ?, ?, NULL)
         ON CONFLICT (id) DO UPDATE SET
          last_attempt_at = excluded.last_attempt_at,
          last_success_at = excluded.last_success_at,
          last_error = NULL`,
      )
      .run(succeededAt, succeededAt);
  }

  recordQuotaFailure(failedAt: string, error: string): void {
    this.database
      .prepare(
        `INSERT INTO quota_sampler_state (id, configured, last_attempt_at, last_error)
         VALUES (1, 0, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
          last_attempt_at = excluded.last_attempt_at,
          last_error = excluded.last_error`,
      )
      .run(failedAt, error);
  }

  quotaSamplerState(): QuotaSamplerState {
    const row = this.database
      .prepare(
        `SELECT configured, last_attempt_at, last_success_at, last_error
         FROM quota_sampler_state WHERE id = 1`,
      )
      .get() as QuotaSamplerStateRow | undefined;
    if (row === undefined) {
      return {
        configured: false,
        last_attempt_at: null,
        last_success_at: null,
        last_error: null,
      };
    }
    return {
      configured: row.configured === 1,
      last_attempt_at: row.last_attempt_at,
      last_success_at: row.last_success_at,
      last_error: row.last_error,
    };
  }

  private hydrateEventEnvelope(envelopeJson: string): EventEnvelope {
    let parsed: unknown;
    try {
      parsed = JSON.parse(envelopeJson) as unknown;
    } catch {
      throw new Error("事件信封 schema_version 缺失或未知");
    }
    const version =
      typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? (parsed as { schema_version?: unknown }).schema_version
        : undefined;
    if (version !== "1.0.0" && version !== "1.1.0") {
      throw new Error("事件信封 schema_version 缺失或未知");
    }
    const validation = validateContractAtVersion("event-envelope", version, parsed);
    if (!validation.valid) {
      throw new Error(
        `事件信封违反契约: ${validation.errors
          .map((error) => `${error.instancePath} ${error.message ?? "校验失败"}`)
          .join("; ")}`,
      );
    }
    return parsed as EventEnvelope;
  }

  private hydrateActivity(row: ActivityRow): Activity {
    const deliveries = this.database
      .prepare(
        "SELECT surface_id, status, updated_at, acknowledged_at FROM deliveries WHERE activity_id = ? ORDER BY surface_id",
      )
      .all(row.id) as DeliveryRow[];
    return {
      schema_version: "1.1.0",
      id: row.id,
      owner: row.owner,
      correlation_id: row.correlation_id,
      title: row.title,
      body: row.body,
      source: { id: row.source_id, kind: "source" },
      urgency: row.urgency,
      sensitivity: row.sensitivity,
      presentation_request: row.presentation_request,
      actions: JSON.parse(row.actions_json) as Activity["actions"],
      status: row.status,
      created_at: row.created_at,
      updated_at: row.updated_at,
      read_at: row.read_at,
      dismissed_at: row.dismissed_at,
      deliveries,
    };
  }
}
