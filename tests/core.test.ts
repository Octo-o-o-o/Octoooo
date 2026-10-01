import { randomUUID } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActivityService } from "../src/activity-service.js";
import { ClientError } from "../src/client-error.js";
import { validateActivityAgainstInventory, validateContractAtVersion } from "../src/contracts.js";
import { EventJournal } from "../src/events.js";
import { ProviderRegistry } from "../src/providers.js";
import { RoutingService } from "../src/routing.js";
import { hashToken, issueToken, tokenMatchesHash } from "../src/security.js";
import { Store } from "../src/store.js";
import type { DeliveryStatus, EventEnvelope } from "../src/types.js";

const inventoryPath = join(process.cwd(), "devices.yaml");
const migrationsDir = join(process.cwd(), "tests/fixtures/migrations");

function testProviders(): ProviderRegistry {
  return ProviderRegistry.fromFile(inventoryPath);
}

function pendingPairing(
  extras: {
    code: string;
    device_id: string;
    label: string;
    requested_at: string;
    expires_at: string;
    approved_at: string | null;
  },
) {
  return {
    ...extras,
    requested_protocol_version: null,
    requested_capabilities: null,
    requested_profile: null,
  };
}

function activityService(store: Store, logPath: string): ActivityService {
  return new ActivityService(store, new EventJournal(store, logPath), testProviders());
}

function writeLegacy10(databasePath: string, fixtureName?: string): void {
  const schema = readFileSync(join(migrationsDir, "legacy-1.0-schema.sql"), "utf8");
  const db = new Database(databasePath);
  db.exec(schema);
  if (fixtureName !== undefined) {
    db.exec(readFileSync(join(migrationsDir, fixtureName), "utf8"));
  }
  db.close();
  chmodSync(databasePath, 0o600);
}

function activitiesHasSourceId(databasePath: string): boolean {
  const raw = new Database(databasePath, { fileMustExist: true });
  try {
    const columns = raw.pragma("table_info(activities)") as Array<{ name: string }>;
    return columns.some((column) => column.name === "source_id");
  } finally {
    raw.close();
  }
}

function tableColumnNames(databasePath: string, table: string): string[] {
  const raw = new Database(databasePath, { fileMustExist: true });
  try {
    return (raw.pragma(`table_info(${table})`) as Array<{ name: string }>).map(
      (column) => column.name,
    );
  } finally {
    raw.close();
  }
}

function stripDevicesTargetColumn(databasePath: string): void {
  const db = new Database(databasePath);
  db.exec(`
    CREATE TABLE devices_without_target (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('surface', 'source', 'observer')),
      scopes TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      approved_at TEXT NOT NULL,
      revoked_at TEXT
    );
    INSERT INTO devices_without_target
      (id, label, role, scopes, token_hash, approved_at, revoked_at)
    SELECT id, label, role, scopes, token_hash, approved_at, revoked_at FROM devices;
    DROP TABLE devices;
    ALTER TABLE devices_without_target RENAME TO devices;
  `);
  db.close();
  chmodSync(databasePath, 0o600);
}

function countAlterTableCalls(run: () => void): number {
  const originalExec = Database.prototype.exec;
  let alters = 0;
  const spy = vi.spyOn(Database.prototype, "exec").mockImplementation(function (
    this: Database.Database,
    sql: string,
  ) {
    if (/\bALTER\s+TABLE\b/i.test(sql)) {
      alters += 1;
    }
    return originalExec.apply(this, [sql]);
  });
  try {
    run();
    return alters;
  } finally {
    spy.mockRestore();
  }
}

function captureStoreSql(run: () => void): string[] {
  const captured: string[] = [];
  const originalExec = Database.prototype.exec;
  const originalPrepare = Database.prototype.prepare;
  const execSpy = vi.spyOn(Database.prototype, "exec").mockImplementation(function (
    this: Database.Database,
    sql: string,
  ) {
    captured.push(sql);
    return originalExec.apply(this, [sql]);
  });
  const prepareSpy = vi.spyOn(Database.prototype, "prepare").mockImplementation(function (
    this: Database.Database,
    sql: string,
  ) {
    captured.push(sql);
    return originalPrepare.apply(this, [sql]);
  });
  try {
    run();
    return captured;
  } finally {
    execSpy.mockRestore();
    prepareSpy.mockRestore();
  }
}

function eventRowCount(store: Store): number {
  return (store.database.prepare("SELECT COUNT(*) AS n FROM events").get() as { n: number }).n;
}

function eventRows(store: Store): Array<{ event_id: string; envelope_json: string }> {
  return store.database
    .prepare("SELECT event_id, envelope_json FROM events ORDER BY occurred_at, event_id")
    .all() as Array<{ event_id: string; envelope_json: string }>;
}

function loadContractFixture(relative: string): EventEnvelope {
  return JSON.parse(
    readFileSync(join(process.cwd(), "tests/fixtures/contracts", relative), "utf8"),
  ) as EventEnvelope;
}

function schemaMutatingSqlCount(sqls: string[]): number {
  let count = 0;
  for (const sql of sqls) {
    const matches = sql.match(
      /\b(?:CREATE(?:\s+UNIQUE)?|ALTER|DROP)\s+(?:TEMP(?:ORARY)?\s+)?(?:TABLE|INDEX|VIEW|TRIGGER)\b/gi,
    );
    if (matches !== null) {
      count += matches.length;
    }
  }
  return count;
}

function writeLegacy10Mutated(
  databasePath: string,
  mutate: (db: Database.Database) => void,
): void {
  writeLegacy10(databasePath);
  const seed = new Database(databasePath);
  try {
    mutate(seed);
  } finally {
    seed.close();
  }
  chmodSync(databasePath, 0o600);
}

describe("网关核心持久化", () => {
  let directory: string;
  let databasePath: string;
  let logPath: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "octoooo-core-"));
    databasePath = join(directory, "state.sqlite");
    logPath = join(directory, "events.jsonl");
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it("配对批准持久化 role/scope，token 只存哈希", () => {
    const store = new Store(databasePath);
    const requestedAt = new Date().toISOString();
    store.createPairing(
      pendingPairing({
        code: "123456",
        device_id: "web-test",
        label: "测试网页",
        requested_at: requestedAt,
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        approved_at: null,
      }),
    );
    const token = issueToken();
    const device = store.approvePairing(
      "123456",
      "surface",
      "web-surface",
      ["activity:view", "activity:read", "reply:create"],
      hashToken(token),
      new Date().toISOString(),
    );
    expect(device.token_hash).not.toBe(token);
    expect(tokenMatchesHash(token, device.token_hash)).toBe(true);
    store.close();

    const reopened = new Store(databasePath);
    expect(reopened.getDevice("web-test")).toMatchObject({
      role: "surface",
      target: "web-surface",
      scopes: ["activity:view", "activity:read", "reply:create"],
    });
    reopened.close();
  });

  it("approvePairing 复制已校验的 1.1 协议、两项能力与 profile", () => {
    const store = new Store(databasePath);
    store.createPairing({
      code: "112233",
      device_id: "web-11-copy",
      label: "手机",
      requested_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      approved_at: null,
      requested_protocol_version: "1.1.0",
      requested_capabilities: JSON.stringify(["presentation_tiers", "device_profile"]),
      requested_profile: JSON.stringify({
        form_factor: "mobile",
        occasion: "life",
        mobility: "mobile",
        presentation_cap: "summary",
      }),
    });
    const device = store.approvePairing(
      "112233",
      "surface",
      "web-surface",
      ["activity:view"],
      hashToken(issueToken()),
      new Date().toISOString(),
    );
    const expected = {
      protocol_version: "1.1.0",
      capabilities: ["device_profile", "presentation_tiers"],
      form_factor: "mobile",
      occasion: "life",
      mobility: "mobile",
      presentation_cap: "summary",
      auth_class: "weak",
      profile_source: {
        form_factor: "requested_profile",
        occasion: "requested_profile",
        mobility: "requested_profile",
        presentation_cap: "requested_profile",
        auth_class: "default",
      },
    };
    expect(device).toMatchObject(expected);
    store.close();
    const reopened = new Store(databasePath);
    expect(reopened.getDevice("web-11-copy")).toMatchObject(expected);
    reopened.close();
  });

  it("approvePairing 对非法存储协议/能力/profile fail-closed 并回滚事务", () => {
    const store = new Store(databasePath);
    const cases: Array<{
      device_id: string;
      code: string;
      requested_protocol_version: string | null;
      requested_capabilities: string | null;
      requested_profile: string | null;
      message: RegExp;
    }> = [
      {
        device_id: "bad-protocol",
        code: "100001",
        requested_protocol_version: "2.0.0",
        requested_capabilities: JSON.stringify(["device_profile"]),
        requested_profile: null,
        message: /配对请求的协议版本无效/,
      },
      {
        device_id: "bad-capability",
        code: "100002",
        requested_protocol_version: "1.1.0",
        requested_capabilities: JSON.stringify(["enrollment"]),
        requested_profile: null,
        message: /配对请求的能力无效/,
      },
      {
        device_id: "bad-capabilities-json",
        code: "100003",
        requested_protocol_version: "1.1.0",
        requested_capabilities: "not-json",
        requested_profile: null,
        message: /配对请求的能力无效/,
      },
      {
        device_id: "bad-profile-json",
        code: "100004",
        requested_protocol_version: "1.1.0",
        requested_capabilities: JSON.stringify(["device_profile"]),
        requested_profile: "{",
        message: /配对请求的 profile 无效/,
      },
    ];
    for (const item of cases) {
      store.createPairing({
        code: item.code,
        device_id: item.device_id,
        label: item.device_id,
        requested_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        approved_at: null,
        requested_protocol_version: item.requested_protocol_version,
        requested_capabilities: item.requested_capabilities,
        requested_profile: item.requested_profile,
      });
      expect(() =>
        store.approvePairing(
          item.code,
          "surface",
          "web-surface",
          ["activity:view"],
          hashToken(issueToken()),
          new Date().toISOString(),
        ),
      ).toThrow(item.message);
      expect(store.getDevice(item.device_id)).toBeNull();
      expect(store.getPairing(item.code)?.approved_at).toBeNull();
    }
    store.close();
  });

  it("approvePairing 对持久 requested_profile.auth_class fail-closed 并回滚事务", () => {
    const store = new Store(databasePath);
    const cases: Array<{ device_id: string; code: string; auth_class: unknown }> = [
      { device_id: "bad-auth-weak", code: "100011", auth_class: "weak" },
      { device_id: "bad-auth-strong", code: "100012", auth_class: "strong" },
    ];
    for (const item of cases) {
      store.createPairing({
        code: item.code,
        device_id: item.device_id,
        label: item.device_id,
        requested_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        approved_at: null,
        requested_protocol_version: "1.1.0",
        requested_capabilities: JSON.stringify(["device_profile"]),
        requested_profile: JSON.stringify({
          occasion: "work",
          auth_class: item.auth_class,
        }),
      });
      expect(() =>
        store.approvePairing(
          item.code,
          "surface",
          "web-surface",
          ["activity:view"],
          hashToken(issueToken()),
          new Date().toISOString(),
        ),
      ).toThrow(/配对请求的 profile 无效/);
      expect(store.getDevice(item.device_id)).toBeNull();
      expect(store.getPairing(item.code)?.approved_at).toBeNull();
    }
    store.close();
  });

  it("拒绝过期配对码", () => {
    const store = new Store(databasePath);
    store.createPairing(
      pendingPairing({
        code: "654321",
        device_id: "expired-test",
        label: "过期设备",
        requested_at: new Date(Date.now() - 120_000).toISOString(),
        expires_at: new Date(Date.now() - 60_000).toISOString(),
        approved_at: null,
      }),
    );
    expect(() =>
      store.approvePairing(
        "654321",
        "observer",
        "web-surface",
        ["activity:view"],
        hashToken(issueToken()),
        new Date().toISOString(),
      ),
    ).toThrow("配对码已过期");
    store.close();
  });

  it("Activity 权威 read 与 delivery acknowledged 独立持久化", () => {
    const store = new Store(databasePath);
    const service = activityService(store, logPath);
    const correlationId = randomUUID();
    const created = service.create({
      correlationId,
      title: "统一已读",
      body: "测试消息",
      sourceId: "webhook",
    });
    service.recordDelivery(created.activity.id, "ntfy-mobile");
    const acknowledged = service.acknowledgeDelivery(
      created.activity.id,
      "ntfy-mobile",
    );
    expect(acknowledged.changed).toBe(true);
    expect(acknowledged.activity.status).toBe("unread");
    expect(acknowledged.activity.deliveries[0]?.status).toBe("acknowledged");
    expect(acknowledged.deliveryStatus).toBe("acknowledged");
    const acknowledgedAt = acknowledged.activity.deliveries[0]?.acknowledged_at;
    expect(acknowledgedAt).not.toBeNull();

    const read = service.markRead(created.activity.id, "web-test");
    expect(read.changed).toBe(true);
    expect(read.activity.status).toBe("read");
    expect(read.activity.read_at).not.toBeNull();
    expect(read.activity.deliveries[0]?.status).toBe("read");
    expect(read.activity.deliveries[0]?.acknowledged_at).toBe(acknowledgedAt);
    expect(store.listEvents(correlationId).every((event) => event.correlation_id === correlationId)).toBe(
      true,
    );

    const jsonl = readFileSync(logPath, "utf8").trim().split("\n");
    expect(jsonl).toHaveLength(4);
    expect(jsonl.map((line) => JSON.parse(line) as { correlation_id: string })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ correlation_id: correlationId }),
      ]),
    );
    store.close();
  });

  it("回程只写无工具测试收件箱，事件明确禁止副作用", () => {
    const store = new Store(databasePath);
    const service = activityService(store, logPath);
    const correlationId = randomUUID();
    const result = service.recordReply({
      correlationId,
      deviceId: "web-test",
      text: "这只是测试文本",
    });
    expect(service.listReplies()).toEqual([result.reply]);
    expect(result.event).toMatchObject({
      type: "reply.received",
      security: {
        source_trust: "untrusted",
        action_risk: "L0",
        side_effect_allowed: false,
      },
      payload: {
        data: { destination: "test-inbox" },
      },
    });
    store.close();
  });

  it("appendEvent 失败时看不到 reply 行（同一事务回滚）", () => {
    const store = new Store(databasePath);
    const service = activityService(store, logPath);
    const spy = vi.spyOn(store, "appendEvent").mockImplementation(() => {
      throw new Error("injected-append-event");
    });
    try {
      expect(() =>
        service.recordReply({
          correlationId: randomUUID(),
          deviceId: "web-test",
          text: "双写失败应整体回滚",
          requestId: randomUUID(),
        }),
      ).toThrow("injected-append-event");
      expect(service.listReplies()).toHaveLength(0);
      expect(store.listEvents()).toHaveLength(0);
    } finally {
      spy.mockRestore();
      store.close();
    }
  });

  it("同 (device_id, request_id) 重复提交返回原 reply 且无新事件", () => {
    const store = new Store(databasePath);
    const service = activityService(store, logPath);
    const requestId = randomUUID();
    const first = service.recordReply({
      correlationId: randomUUID(),
      deviceId: "web-test",
      text: "幂等回发",
      requestId,
    });
    if (!first.changed) throw new Error("首次提交应产生变更");
    const eventCount = store.listEvents().length;

    const second = service.recordReply({
      correlationId: randomUUID(),
      deviceId: "web-test",
      text: "幂等回发",
      requestId,
    });
    expect(second.changed).toBe(false);
    expect(second.event).toBeNull();
    expect(second.reply).toEqual(first.reply);
    expect(service.listReplies()).toHaveLength(1);
    expect(store.listEvents().length).toBe(eventCount);
    store.close();
  });

  it("同 request_id 不同文本返回 409 冲突且不新增行", () => {
    const store = new Store(databasePath);
    const service = activityService(store, logPath);
    const requestId = randomUUID();
    service.recordReply({
      correlationId: randomUUID(),
      deviceId: "web-test",
      text: "原文本",
      requestId,
    });
    let thrown: unknown;
    try {
      service.recordReply({
        correlationId: randomUUID(),
        deviceId: "web-test",
        text: "被改写的文本",
        requestId,
      });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ClientError);
    expect((thrown as ClientError).status).toBe(409);
    expect((thrown as ClientError).message).toContain("request_id");
    expect(service.listReplies()).toHaveLength(1);
    expect(
      store.listEvents().filter((event) => event.type === "reply.received"),
    ).toHaveLength(1);
    store.close();
  });

  it("不同设备可复用同一 request_id，无 request_id 时不去重", () => {
    const store = new Store(databasePath);
    const service = activityService(store, logPath);
    const requestId = randomUUID();
    service.recordReply({
      correlationId: randomUUID(),
      deviceId: "web-a",
      text: "同文",
      requestId,
    });
    const other = service.recordReply({
      correlationId: randomUUID(),
      deviceId: "web-b",
      text: "同文",
      requestId,
    });
    expect(other.changed).toBe(true);
    service.recordReply({
      correlationId: randomUUID(),
      deviceId: "web-a",
      text: "同文",
    });
    service.recordReply({
      correlationId: randomUUID(),
      deviceId: "web-a",
      text: "同文",
    });
    expect(service.listReplies()).toHaveLength(4);
    store.close();
  });

  it("旧 test_inbox（无 request_id 列）迁移后补列、建唯一索引且保留旧行", () => {
    writeLegacy10(databasePath);
    const legacyId = randomUUID();
    const raw = new Database(databasePath);
    raw
      .prepare(
        `INSERT INTO test_inbox (id, correlation_id, activity_id, device_id, text, created_at)
         VALUES (?, ?, NULL, ?, ?, ?)`,
      )
      .run(legacyId, randomUUID(), "web-legacy", "旧行", new Date().toISOString());
    raw.close();
    chmodSync(databasePath, 0o600);

    const store = new Store(databasePath);
    expect(tableColumnNames(databasePath, "test_inbox")).toContain("request_id");
    const verify = new Database(databasePath, { fileMustExist: true });
    try {
      const index = verify
        .prepare(
          "SELECT name, [unique] AS unique_flag FROM pragma_index_list('test_inbox') WHERE name = 'test_inbox_device_request'",
        )
        .get() as { name: string; unique_flag: number } | undefined;
      expect(index?.unique_flag).toBe(1);
    } finally {
      verify.close();
    }
    const replies = store.listReplies();
    expect(replies).toHaveLength(1);
    expect(replies[0]).toMatchObject({
      id: legacyId,
      device_id: "web-legacy",
      text: "旧行",
      request_id: null,
    });
    store.close();
  });

  function approveSurface(
    store: Store,
    deviceId: string,
    target: "web-surface" | "mac-notification" = "web-surface",
    role: "surface" | "source" | "observer" = "surface",
  ): { token: string; tokenHash: string } {
    store.createPairing(
      pendingPairing({
        code: deviceId.slice(0, 6).padEnd(6, "0"),
        device_id: deviceId,
        label: deviceId,
        requested_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        approved_at: null,
      }),
    );
    const token = issueToken();
    const tokenHash = hashToken(token);
    store.approvePairing(
      deviceId.slice(0, 6).padEnd(6, "0"),
      role,
      target,
      ["activity:view"],
      tokenHash,
      new Date().toISOString(),
    );
    return { token, tokenHash };
  }

  it("listDevices 不含 token_hash", () => {
    const store = new Store(databasePath);
    const { tokenHash } = approveSurface(store, "web-list");
    const listed = store.listDevices();
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      id: "web-list",
      role: "surface",
      target: "web-surface",
      revoked_at: null,
    });
    expect(listed[0]).not.toHaveProperty("token_hash");
    expect(JSON.stringify(listed)).not.toContain(tokenHash);
    store.close();
  });

  it("revoke 后旧 token 失效且状态为已撤销", () => {
    const store = new Store(databasePath);
    const { token, tokenHash } = approveSurface(store, "web-revoke");
    expect(tokenMatchesHash(token, tokenHash)).toBe(true);
    const revokedAt = new Date().toISOString();
    const revoked = store.revokeDevice("web-revoke", revokedAt);
    expect(revoked.revoked_at).toBe(revokedAt);
    expect(revoked).not.toHaveProperty("token_hash");
    const stored = store.getDevice("web-revoke");
    expect(stored?.revoked_at).toBe(revokedAt);
    expect(tokenMatchesHash(token, stored?.token_hash ?? "")).toBe(true);
    store.close();
  });

  it("rotate 更新 token_hash 并保持 active，旧 token 不再匹配", () => {
    const store = new Store(databasePath);
    const { token: oldToken } = approveSurface(store, "web-rotate");
    const newToken = issueToken();
    const rotatedAt = new Date().toISOString();
    const rotated = store.rotateDevice("web-rotate", hashToken(newToken), rotatedAt);
    expect(rotated.revoked_at).toBeNull();
    expect(rotated.approved_at).toBe(rotatedAt);
    expect(rotated).not.toHaveProperty("token_hash");
    const stored = store.getDevice("web-rotate");
    expect(stored?.revoked_at).toBeNull();
    expect(stored?.approved_at).toBe(rotatedAt);
    expect(tokenMatchesHash(oldToken, stored?.token_hash ?? "")).toBe(false);
    expect(tokenMatchesHash(newToken, stored?.token_hash ?? "")).toBe(true);
    store.close();
  });

  it("revoke/rotate 对不存在、已撤销、非 surface 返回稳定 ClientError", () => {
    const store = new Store(databasePath);
    approveSurface(store, "web-once");
    store.revokeDevice("web-once", new Date().toISOString());
    approveSurface(store, "src-device", "web-surface", "source");
    const now = new Date().toISOString();
    const missingRevoke = (() => {
      try {
        store.revokeDevice("no-such-device", now);
        throw new Error("应当拒绝");
      } catch (error) {
        return error;
      }
    })();
    const revokedRevoke = (() => {
      try {
        store.revokeDevice("web-once", now);
        throw new Error("应当拒绝");
      } catch (error) {
        return error;
      }
    })();
    const sourceRevoke = (() => {
      try {
        store.revokeDevice("src-device", now);
        throw new Error("应当拒绝");
      } catch (error) {
        return error;
      }
    })();
    const missingRotate = (() => {
      try {
        store.rotateDevice("no-such-device", hashToken(issueToken()), now);
        throw new Error("应当拒绝");
      } catch (error) {
        return error;
      }
    })();
    const revokedRotate = (() => {
      try {
        store.rotateDevice("web-once", hashToken(issueToken()), now);
        throw new Error("应当拒绝");
      } catch (error) {
        return error;
      }
    })();
    const sourceRotate = (() => {
      try {
        store.rotateDevice("src-device", hashToken(issueToken()), now);
        throw new Error("应当拒绝");
      } catch (error) {
        return error;
      }
    })();
    for (const error of [
      missingRevoke,
      revokedRevoke,
      sourceRevoke,
      missingRotate,
      revokedRotate,
      sourceRotate,
    ]) {
      expect(error).toBeInstanceOf(ClientError);
    }
    expect((missingRevoke as Error).message).toBe("设备不存在");
    expect((revokedRevoke as Error).message).toBe("设备已撤销");
    expect((sourceRevoke as Error).message).toBe("设备不是 surface");
    expect((missingRotate as Error).message).toBe("设备不存在");
    expect((revokedRotate as Error).message).toBe("设备已撤销");
    expect((sourceRotate as Error).message).toBe("设备不是 surface");
    store.close();
  });

  it("文件 SQLite 关闭重开后 target/revoke/rotate 持久", () => {
    const store = new Store(databasePath);
    const { token: oldToken } = approveSurface(store, "web-persist", "web-surface");
    approveSurface(store, "mac-persist", "mac-notification");
    const rotatedAt = new Date().toISOString();
    const newToken = issueToken();
    store.rotateDevice("web-persist", hashToken(newToken), rotatedAt);
    const revokedAt = new Date().toISOString();
    store.revokeDevice("mac-persist", revokedAt);
    store.close();

    const reopened = new Store(databasePath);
    expect(reopened.getDevice("web-persist")).toMatchObject({
      target: "web-surface",
      approved_at: rotatedAt,
      revoked_at: null,
    });
    expect(tokenMatchesHash(oldToken, reopened.getDevice("web-persist")?.token_hash ?? "")).toBe(
      false,
    );
    expect(tokenMatchesHash(newToken, reopened.getDevice("web-persist")?.token_hash ?? "")).toBe(
      true,
    );
    expect(reopened.getDevice("mac-persist")).toMatchObject({
      target: "mac-notification",
      revoked_at: revokedAt,
    });
    const listed = reopened.listDevices();
    expect(listed.map((device) => device.id).sort()).toEqual(["mac-persist", "web-persist"]);
    expect(listed.every((device) => !("token_hash" in device))).toBe(true);
    reopened.close();
  });

  it("无 target 旧库按 id 回填 mac-notification 与 web-surface", () => {
    const legacy = new Database(databasePath);
    legacy.exec(`
      CREATE TABLE devices (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('surface', 'source', 'observer')),
        scopes TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        approved_at TEXT NOT NULL,
        revoked_at TEXT
      );
    `);
    legacy
      .prepare(
        `INSERT INTO devices (id, label, role, scopes, token_hash, approved_at, revoked_at)
         VALUES (?, ?, 'surface', ?, ?, ?, NULL)`,
      )
      .run("mac-notification", "Mac", JSON.stringify(["activity:view"]), "hash-mac", "2026-01-01T00:00:00.000Z");
    legacy
      .prepare(
        `INSERT INTO devices (id, label, role, scopes, token_hash, approved_at, revoked_at)
         VALUES (?, ?, 'surface', ?, ?, ?, NULL)`,
      )
      .run("web-old", "Web", JSON.stringify(["activity:view"]), "hash-web", "2026-01-01T00:00:01.000Z");
    legacy.close();
    chmodSync(databasePath, 0o600);

    const migrated = new Store(databasePath);
    expect(migrated.getDevice("mac-notification")?.target).toBe("mac-notification");
    expect(migrated.getDevice("web-old")?.target).toBe("web-surface");
    const targetCol = (
      migrated.database.prepare("PRAGMA table_info(devices)").all() as Array<{
        name: string;
        notnull: number;
      }>
    ).find((column) => column.name === "target");
    expect(targetCol?.notnull).toBe(1);
    const master = migrated.database
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'devices'")
      .get() as { sql: string };
    expect(master.sql).toMatch(
      /CHECK \(target IN \('web-surface', 'mac-notification'\)\)/,
    );
    expect(() =>
      migrated.database
        .prepare(
          `INSERT INTO devices (id, label, role, target, scopes, token_hash, approved_at)
           VALUES ('bad-null', 'x', 'surface', NULL, '[]', 'h', 't')`,
        )
        .run(),
    ).toThrow();
    expect(() =>
      migrated.database
        .prepare(
          `INSERT INTO devices (id, label, role, target, scopes, token_hash, approved_at)
           VALUES ('bad-target', 'x', 'surface', 'desktop', '[]', 'h', 't')`,
        )
        .run(),
    ).toThrow();
    expect(() =>
      migrated.database
        .prepare("UPDATE devices SET target = 'desktop' WHERE id = 'web-old'")
        .run(),
    ).toThrow();
    migrated.close();
  });

  it("devices target 迁移失败会回滚且重启后仍可完成 canonical 迁移", () => {
    const legacy = new Database(databasePath);
    legacy.exec(`
      CREATE TABLE devices (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('surface', 'source', 'observer')),
        scopes TEXT NOT NULL,
        token_hash TEXT NOT NULL,
        approved_at TEXT NOT NULL,
        revoked_at TEXT
      );
    `);
    legacy
      .prepare(
        `INSERT INTO devices (id, label, role, scopes, token_hash, approved_at, revoked_at)
         VALUES (?, ?, 'surface', ?, ?, ?, NULL)`,
      )
      .run("web-old", "Web", JSON.stringify(["activity:view"]), "hash-web", "2026-01-01T00:00:01.000Z");
    legacy.close();
    chmodSync(databasePath, 0o600);

    const originalExec = Database.prototype.exec;
    const spy = vi.spyOn(Database.prototype, "exec").mockImplementation(function (
      this: Database.Database,
      sql: string,
    ) {
      if (sql.includes("ALTER TABLE devices_new RENAME TO devices")) {
        throw new Error("injected-devices-rebuild");
      }
      return originalExec.apply(this, [sql]);
    });
    try {
      expect(() => new Store(databasePath)).toThrow("injected-devices-rebuild");
    } finally {
      spy.mockRestore();
    }

    const raw = new Database(databasePath, { fileMustExist: true });
    try {
      const names = (
        raw.prepare("PRAGMA table_info(devices)").all() as Array<{ name: string }>
      ).map((column) => column.name);
      expect(names).not.toContain("target");
      expect(
        raw.prepare("SELECT id FROM devices ORDER BY id").all() as Array<{ id: string }>,
      ).toEqual([{ id: "web-old" }]);
    } finally {
      raw.close();
    }

    const migrated = new Store(databasePath);
    expect(migrated.getDevice("web-old")?.target).toBe("web-surface");
    const targetCol = (
      migrated.database.prepare("PRAGMA table_info(devices)").all() as Array<{
        name: string;
        notnull: number;
      }>
    ).find((column) => column.name === "target");
    expect(targetCol?.notnull).toBe(1);
    migrated.close();
  });

  it("create 产出 1.1 Activity 与同事务 created 事件，缺字段才 defaults", () => {
    const store = new Store(databasePath);
    const service = activityService(store, logPath);
    const created = service.create({
      title: "默认事属性",
      body: "缺字段",
      sourceId: "webhook",
    });
    expect(created.activity.schema_version).toBe("1.1.0");
    expect(created.activity.source).toEqual({ id: "webhook", kind: "source" });
    expect(created.activity.urgency).toBe("normal");
    expect(created.activity.sensitivity).toBe("high");
    expect(created.activity.presentation_request).toBe("full");
    expect(created.activity.actions).toEqual([]);
    expect(created.event.schema_version).toBe("1.1.0");
    expect(created.event.type).toBe("activity.created");
    expect(created.event.source.id).toBe(created.activity.source.id);
    const inline = created.event.payload.kind === "inline" ? created.event.payload.data : null;
    expect(inline).toMatchObject({
      schema_version: "1.1.0",
      urgency: "normal",
      sensitivity: "high",
      presentation_request: "full",
      actions: [],
    });
    expect(validateActivityAgainstInventory(created.activity, testProviders().inventory).valid).toBe(
      true,
    );
    const createdEvents = store
      .listEvents(created.activity.correlation_id)
      .filter((event) => event.type === "activity.created");
    expect(createdEvents).toHaveLength(1);
    expect(createdEvents[0]?.schema_version).toBe("1.1.0");
    expect(store.getActivity(created.activity.id)).toMatchObject({
      urgency: "normal",
      sensitivity: "high",
      presentation_request: "full",
      actions: [],
      source: { id: "webhook", kind: "source" },
    });
    store.close();
  });

  it("CreateActivityInput 非默认事属性在 DB、created event、hydrate 精确保留", () => {
    const store = new Store(databasePath);
    const service = activityService(store, logPath);
    const actions = [{ id: "a1", label: "确认", kind: "choice" as const }];
    const created = service.create({
      title: "非默认",
      body: "调用方已给",
      sourceId: "webhook",
      urgency: "critical",
      sensitivity: "low",
      presentationRequest: "summary",
      actions,
    });
    const expected = {
      urgency: "critical",
      sensitivity: "low",
      presentation_request: "summary",
      actions,
    };
    expect(created.activity).toMatchObject(expected);
    const inline = created.event.payload.kind === "inline" ? created.event.payload.data : null;
    expect(inline).toMatchObject(expected);
    expect(store.getActivity(created.activity.id)).toMatchObject(expected);
    store.close();
  });

  it("重复 action id 不得落库", () => {
    const store = new Store(databasePath);
    const service = activityService(store, logPath);
    expect(() =>
      service.create({
        title: "重复 action",
        body: "应失败",
        sourceId: "webhook",
        actions: [
          { id: "a1", label: "一", kind: "choice" },
          { id: "a1", label: "二", kind: "choice" },
        ],
      }),
    ).toThrow(/Activity 违反契约|uniqueBy/);
    expect(store.listActivities(true)).toHaveLength(0);
    expect(store.listEvents()).toHaveLength(0);
    store.close();
  });

  it("appendEvent 失败时看不到 Activity 行", () => {
    const store = new Store(databasePath);
    const service = activityService(store, logPath);
    const spy = vi.spyOn(store, "appendEvent").mockImplementation(() => {
      throw new Error("injected-append-event");
    });
    try {
      expect(() =>
        service.create({ title: "双写失败", body: "回滚", sourceId: "webhook" }),
      ).toThrow("injected-append-event");
      expect(store.listActivities(true)).toHaveLength(0);
    } finally {
      spy.mockRestore();
      store.close();
    }
  });

  it("RoutingService.decide 信封显式 1.1 且 1.0 校验失败", () => {
    const store = new Store(databasePath);
    const journal = new EventJournal(store, logPath);
    const providers = testProviders();
    const activities = new ActivityService(store, journal, providers);
    const routing = new RoutingService(store, journal, providers);
    const created = activities.create({
      title: "routing 1.1",
      body: "endpoint 编址",
      sourceId: "webhook",
    });
    const decided = routing.decide(created.activity);
    expect(decided.event.schema_version).toBe("1.1.0");
    expect(validateContractAtVersion("event-envelope", "1.1.0", decided.event).valid).toBe(true);
    expect(validateContractAtVersion("event-envelope", "1.0.0", decided.event).valid).toBe(false);
    expect(decided.event.payload.kind).toBe("inline");
    if (decided.event.payload.kind === "inline") {
      const data = decided.event.payload.data as Record<string, unknown>;
      expect(data).toHaveProperty("channels");
      expect(data).toHaveProperty("targets");
      expect(data).toHaveProperty("presentation_by_target");
      expect(data).toHaveProperty("action_policy_by_target");
      expect(JSON.stringify(data)).not.toContain("execute");
    }
    store.close();
  });

  it("s1-count-eq-1 迁移后 source_id 等于唯一 created 的 source.id", () => {
    writeLegacy10(databasePath, "s1-count-eq-1.sql");
    const migrated = new Store(databasePath);
    const activity = migrated.getActivity("00000000-0000-4000-8000-000000000001");
    expect(activity?.source).toEqual({ id: "webhook", kind: "source" });
    expect(activitiesHasSourceId(databasePath)).toBe(true);
    migrated.close();
  });

  it.each([
    ["s1-count-eq-0.sql", "missing_created_event"],
    ["s1-count-gt-1-same-source.sql", "duplicate_created_event"],
    ["s1-count-gt-1-diff-source.sql", "duplicate_created_event"],
  ] as const)("%s 在任何 DDL 前失败且无 source_id", (fixture, reason) => {
    writeLegacy10(databasePath, fixture);
    expect(() => new Store(databasePath)).toThrow(reason);
    expect(activitiesHasSourceId(databasePath)).toBe(false);
  });

  it.each([
    ["s1-count-eq-0.sql", "missing_created_event"],
    ["s1-count-gt-1-same-source.sql", "duplicate_created_event"],
    ["s1-count-gt-1-diff-source.sql", "duplicate_created_event"],
  ] as const)(
    "无 target 旧库 %s 失败时 ALTER 计数为 0 且无 source_id",
    (fixture, reason) => {
      writeLegacy10(databasePath, fixture);
      stripDevicesTargetColumn(databasePath);
      expect(tableColumnNames(databasePath, "devices")).not.toContain("target");
      const alterCalls = countAlterTableCalls(() => {
        expect(() => new Store(databasePath)).toThrow(reason);
      });
      expect(alterCalls).toBe(0);
      expect(activitiesHasSourceId(databasePath)).toBe(false);
      expect(tableColumnNames(databasePath, "devices")).not.toContain("target");
      expect(tableColumnNames(databasePath, "activities")).not.toContain("source_id");
    },
  );

  it("缺 source / 非 source / 非 allowlisted / acknowledged status 均 fail-closed 且无 source_id", () => {
    const cases: Array<{ reason: string; mutate: (db: Database.Database) => void }> = [
      {
        reason: "missing_source_id",
        mutate: (db) => {
          db.exec(readFileSync(join(migrationsDir, "s1-count-eq-1.sql"), "utf8"));
          db.prepare(
            "UPDATE events SET envelope_json = json_remove(envelope_json, '$.source.id')",
          ).run();
        },
      },
      {
        reason: "source_kind_not_source",
        mutate: (db) => {
          db.exec(readFileSync(join(migrationsDir, "s1-count-eq-1.sql"), "utf8"));
          db.prepare(
            "UPDATE events SET envelope_json = json_set(envelope_json, '$.source.kind', 'gateway')",
          ).run();
        },
      },
      {
        reason: "source_not_allowlisted",
        mutate: (db) => {
          db.exec(readFileSync(join(migrationsDir, "s1-count-eq-1.sql"), "utf8"));
          db.prepare(
            "UPDATE events SET envelope_json = json_set(envelope_json, '$.source.id', 'not-allowlisted-src')",
          ).run();
        },
      },
      {
        reason: "acknowledged_status",
        mutate: (db) => {
          db.exec(readFileSync(join(migrationsDir, "s1-count-eq-1.sql"), "utf8"));
          db.prepare("UPDATE activities SET status = 'acknowledged'").run();
        },
      },
    ];
    for (const item of cases) {
      rmSync(databasePath, { force: true });
      writeLegacy10(databasePath);
      const seed = new Database(databasePath);
      try {
        item.mutate(seed);
      } finally {
        seed.close();
      }
      chmodSync(databasePath, 0o600);
      expect(() => new Store(databasePath)).toThrow(item.reason);
      expect(activitiesHasSourceId(databasePath)).toBe(false);
    }
  });

  it.each([
    {
      name: "count=0",
      reason: "missing_created_event",
      setup: (path: string) => writeLegacy10(path, "s1-count-eq-0.sql"),
    },
    {
      name: "count>1",
      reason: "duplicate_created_event",
      setup: (path: string) => writeLegacy10(path, "s1-count-gt-1-same-source.sql"),
    },
    {
      name: "非法 source",
      reason: "missing_source_id",
      setup: (path: string) =>
        writeLegacy10Mutated(path, (db) => {
          db.exec(readFileSync(join(migrationsDir, "s1-count-eq-1.sql"), "utf8"));
          db.prepare(
            "UPDATE events SET envelope_json = json_remove(envelope_json, '$.source.id')",
          ).run();
        }),
    },
  ])("正式 Store 路径 $name 失败前 schema-mutating SQL 数为 0", ({ reason, setup }) => {
    setup(databasePath);
    const sqls = captureStoreSql(() => {
      expect(() => new Store(databasePath)).toThrow(reason);
    });
    expect(schemaMutatingSqlCount(sqls)).toBe(0);
    expect(activitiesHasSourceId(databasePath)).toBe(false);
  });

  it("新空库跳过旧库预扫描并正常初始化", () => {
    const sqls = captureStoreSql(() => {
      const store = new Store(databasePath);
      store.close();
    });
    expect(activitiesHasSourceId(databasePath)).toBe(true);
    expect(schemaMutatingSqlCount(sqls)).toBeGreaterThan(0);
    expect(sqls.some((sql) => /status\s*=\s*'acknowledged'/i.test(sql))).toBe(false);
  });

  it("合法 1.0 旧库在只读预扫描之后才发出 schema mutation 且迁移成功", () => {
    writeLegacy10(databasePath, "s1-count-eq-1.sql");
    const sqls = captureStoreSql(() => {
      const migrated = new Store(databasePath);
      expect(migrated.getActivity("00000000-0000-4000-8000-000000000001")?.source).toEqual({
        id: "webhook",
        kind: "source",
      });
      migrated.close();
    });
    const firstScan = sqls.findIndex(
      (sql) =>
        /PRAGMA table_info\s*\(\s*activities\s*\)/i.test(sql) || /FROM\s+activities\b/i.test(sql),
    );
    const firstMutation = sqls.findIndex((sql) => schemaMutatingSqlCount([sql]) > 0);
    expect(firstScan).toBeGreaterThanOrEqual(0);
    expect(firstMutation).toBeGreaterThan(firstScan);
    expect(activitiesHasSourceId(databasePath)).toBe(true);
  });

  it("已有 1.1 库正常打开且不跑旧库预扫描", () => {
    const created = new Store(databasePath);
    created.close();
    expect(activitiesHasSourceId(databasePath)).toBe(true);
    const sqls = captureStoreSql(() => {
      const reopened = new Store(databasePath);
      reopened.close();
    });
    expect(activitiesHasSourceId(databasePath)).toBe(true);
    expect(sqls.some((sql) => /status\s*=\s*'acknowledged'/i.test(sql))).toBe(false);
  });

  it("s2-hist-read-ack-keeps-ts：read 吸收 acknowledged 且时间戳原样、无新事件", () => {
    writeLegacy10(databasePath, "s2-hist-read-ack-keeps-ts.sql");
    const before = new Database(databasePath);
    const eventCountBefore = (
      before.prepare("SELECT COUNT(*) AS n FROM events").get() as { n: number }
    ).n;
    before.close();
    const migrated = new Store(databasePath);
    const activity = migrated.getActivity("00000000-0000-4000-8000-000000000101");
    expect(activity?.status).toBe("read");
    expect(activity?.deliveries[0]).toMatchObject({
      status: "read",
      acknowledged_at: "2026-09-04T12:00:03.000Z",
    });
    expect(eventRowCount(migrated)).toBe(eventCountBefore);
    migrated.close();
  });

  it("s2-hist-dismissed-pending-null：dismissed 吸收 pending 且 null 时间戳、无新事件", () => {
    writeLegacy10(databasePath, "s2-hist-dismissed-pending-null.sql");
    const before = new Database(databasePath);
    const eventCountBefore = (
      before.prepare("SELECT COUNT(*) AS n FROM events").get() as { n: number }
    ).n;
    before.close();
    const migrated = new Store(databasePath);
    const activity = migrated.getActivity("00000000-0000-4000-8000-000000000102");
    expect(activity?.deliveries[0]).toMatchObject({
      status: "dismissed",
      acknowledged_at: null,
    });
    expect(eventRowCount(migrated)).toBe(eventCountBefore);
    migrated.close();
  });

  it("s2-hist-terminal-failed-stays：failed 不改、无新事件", () => {
    writeLegacy10(databasePath, "s2-hist-terminal-failed-stays.sql");
    const migrated = new Store(databasePath);
    const activity = migrated.getActivity("00000000-0000-4000-8000-000000000103");
    expect(activity?.deliveries[0]).toMatchObject({
      status: "failed",
      acknowledged_at: null,
    });
    expect(eventRowCount(migrated)).toBe(1);
    migrated.close();
  });

  it("s2-hist-migrate-twice-idempotent：再跑 migrate 终态不变", () => {
    writeLegacy10(databasePath, "s2-hist-read-ack-keeps-ts.sql");
    const first = new Store(databasePath);
    const afterFirst = first.getActivity("00000000-0000-4000-8000-000000000101");
    const eventsFirst = eventRows(first);
    first.close();
    const second = new Store(databasePath);
    expect(second.getActivity("00000000-0000-4000-8000-000000000101")).toEqual(afterFirst);
    expect(eventRows(second)).toEqual(eventsFirst);
    second.close();
  });

  it("upsertDelivery dismissed 保留 acknowledged_at，破坏性清空会触发不变量", () => {
    const store = new Store(databasePath);
    const service = activityService(store, logPath);
    const created = service.create({
      title: "ack ts",
      body: "C2",
      sourceId: "webhook",
    });
    const ack = store.upsertDelivery(
      created.activity.id,
      "ntfy-mobile",
      "acknowledged",
      "2026-09-04T12:00:03.000Z",
    );
    expect(ack.acknowledged_at).toBe("2026-09-04T12:00:03.000Z");
    const dismissed = store.upsertDelivery(
      created.activity.id,
      "ntfy-mobile",
      "dismissed",
      "2026-09-04T12:00:09.000Z",
    );
    expect(dismissed.status).toBe("dismissed");
    expect(dismissed.acknowledged_at).toBe("2026-09-04T12:00:03.000Z");
    store.assertDeliveryAckTimestampInvariant(created.activity.id);
    store.database
      .prepare("UPDATE deliveries SET acknowledged_at = NULL WHERE activity_id = ?")
      .run(created.activity.id);
    expect(() => store.assertDeliveryAckTimestampInvariant(created.activity.id)).toThrow(
      "delivery acknowledged_at 不变量失败",
    );
    store.close();
  });

  it("跳过历史 delivery backfill 时终态不变量失败", () => {
    writeLegacy10(databasePath, "s2-hist-read-ack-keeps-ts.sql");
    const migrated = new Store(databasePath);
    migrated.database
      .prepare("UPDATE deliveries SET status = 'acknowledged' WHERE activity_id = ?")
      .run("00000000-0000-4000-8000-000000000101");
    expect(() =>
      migrated.assertHistoricalDeliveryTerminalInvariant(
        "00000000-0000-4000-8000-000000000101",
      ),
    ).toThrow("历史 delivery 终态不变量失败");
    migrated.close();
  });

  it("backfill 清空曾非 null 的 acknowledged_at 时时间戳不变量失败", () => {
    writeLegacy10(databasePath, "s2-hist-read-ack-keeps-ts.sql");
    const migrated = new Store(databasePath);
    migrated.database
      .prepare("UPDATE deliveries SET acknowledged_at = NULL WHERE activity_id = ?")
      .run("00000000-0000-4000-8000-000000000101");
    expect(() =>
      migrated.assertDeliveryAckTimestampInvariant("00000000-0000-4000-8000-000000000101"),
    ).toThrow("delivery acknowledged_at 不变量失败");
    migrated.close();
  });

  it("markRead/dismiss 新事件为 1.1，failed delivery 不 fan-out，写失败回滚", () => {
    const store = new Store(databasePath);
    const service = activityService(store, logPath);
    const created = service.create({
      title: "s3-terminal",
      body: "fan-out",
      sourceId: "webhook",
    });
    service.recordDelivery(created.activity.id, "ntfy-mobile", "failed");
    service.recordDelivery(created.activity.id, "mac-notification");
    const read = service.markRead(created.activity.id, "web-test");
    expect(read.changed).toBe(true);
    if (!read.changed) throw new Error("read 应产生变更");
    expect(read.event.schema_version).toBe("1.1.0");
    expect(read.event.type).toBe("activity.read");
    expect(validateContractAtVersion("event-envelope", "1.1.0", read.event).valid).toBe(true);
    expect(read.activity.status).toBe("read");
    expect(read.activity.deliveries.find((item) => item.surface_id === "ntfy-mobile")?.status).toBe(
      "failed",
    );
    expect(
      read.activity.deliveries.find((item) => item.surface_id === "mac-notification")?.status,
    ).toBe("read");

    const created2 = service.create({
      title: "s3-dismiss",
      body: "fan-out",
      sourceId: "webhook",
    });
    service.recordDelivery(created2.activity.id, "mac-notification", "pending");
    const dismissed = service.dismiss(created2.activity.id, "web-test");
    expect(dismissed.changed).toBe(true);
    if (!dismissed.changed) throw new Error("dismiss 应产生变更");
    expect(dismissed.event.schema_version).toBe("1.1.0");
    expect(dismissed.event.type).toBe("activity.dismissed");
    expect(validateContractAtVersion("event-envelope", "1.1.0", dismissed.event).valid).toBe(true);
    expect(dismissed.activity.status).toBe("dismissed");
    expect(dismissed.activity.deliveries[0]?.status).toBe("dismissed");

    const created3 = service.create({
      title: "s3-rollback",
      body: "append 失败",
      sourceId: "webhook",
    });
    service.recordDelivery(created3.activity.id, "ntfy-mobile");
    const spy = vi.spyOn(store, "appendEvent").mockImplementation(() => {
      throw new Error("injected-append-event");
    });
    try {
      expect(() => service.markRead(created3.activity.id, "web-test")).toThrow(
        "injected-append-event",
      );
      const rolledBack = store.getActivity(created3.activity.id);
      expect(rolledBack?.status).toBe("unread");
      expect(rolledBack?.deliveries[0]?.status).toBe("delivered");
      expect(
        store.listEvents(created3.activity.correlation_id).some((event) => event.type === "activity.read"),
      ).toBe(false);
    } finally {
      spy.mockRestore();
      store.close();
    }
  });

  it.each(["delivered", "pending", "unknown"] as const)(
    "首次 ack %s 写恰好一条 1.1 activity.delivered 且 Activity 仍 unread",
    (status: DeliveryStatus) => {
      const store = new Store(databasePath);
      const service = activityService(store, logPath);
      const created = service.create({
        title: "s3-first-ack",
        body: status,
        sourceId: "webhook",
      });
      store.upsertDelivery(
        created.activity.id,
        "ntfy-mobile",
        status,
        "2026-09-04T12:00:01.000Z",
      );
      const beforeCount = store
        .listEvents(created.activity.correlation_id)
        .filter((event) => event.type === "activity.delivered").length;
      const result = service.acknowledgeDelivery(created.activity.id, "ntfy-mobile");
      expect(result.changed).toBe(true);
      expect(result.event).not.toBeNull();
      expect(result.event?.schema_version).toBe("1.1.0");
      expect(result.event?.type).toBe("activity.delivered");
      expect(result.deliveryStatus).toBe("acknowledged");
      expect(result.activity.status).toBe("unread");
      expect(result.activity.deliveries[0]?.status).toBe("acknowledged");
      expect(validateContractAtVersion("event-envelope", "1.1.0", result.event).valid).toBe(true);
      const delivered = store
        .listEvents(created.activity.correlation_id)
        .filter((event) => event.type === "activity.delivered");
      expect(delivered).toHaveLength(beforeCount + 1);
      const ackEvents = delivered.filter(
        (event) =>
          event.payload.kind === "inline" &&
          (event.payload.data as { status?: string }).status === "acknowledged",
      );
      expect(ackEvents).toHaveLength(1);
      expect(ackEvents[0]?.schema_version).toBe("1.1.0");
      expect(
        store
          .listEvents(created.activity.correlation_id)
          .some((event) => (event.type as string) === "activity.acknowledged"),
      ).toBe(false);
      store.close();
    },
  );

  it("terminal late-ack 与重复 acknowledged 不写不改时间戳；无 Activity 仍抛 ClientError", () => {
    const store = new Store(databasePath);
    const service = activityService(store, logPath);
    const created = service.create({
      title: "s3-noop",
      body: "late ack",
      sourceId: "webhook",
    });
    const first = service.acknowledgeDelivery(created.activity.id, "ntfy-mobile");
    expect(first.changed).toBe(true);
    const acknowledgedAt = first.activity.deliveries[0]?.acknowledged_at;
    expect(acknowledgedAt).not.toBeNull();
    const afterFirst = store.listEvents(created.activity.correlation_id).length;

    const repeated = service.acknowledgeDelivery(created.activity.id, "ntfy-mobile");
    expect(repeated.changed).toBe(false);
    expect(repeated.event).toBeNull();
    expect(repeated.deliveryStatus).toBe("acknowledged");
    expect(repeated.activity.status).toBe("unread");
    expect(repeated.activity.deliveries[0]?.acknowledged_at).toBe(acknowledgedAt);
    expect(store.listEvents(created.activity.correlation_id)).toHaveLength(afterFirst);

    const read = service.markRead(created.activity.id, "web-test");
    expect(read.activity.deliveries[0]?.status).toBe("read");
    const afterRead = store.listEvents(created.activity.correlation_id).length;
    const deliveryAfterRead = store.getActivity(created.activity.id)?.deliveries[0];
    const lateRead = service.acknowledgeDelivery(created.activity.id, "ntfy-mobile");
    expect(lateRead.changed).toBe(false);
    expect(lateRead.event).toBeNull();
    expect(lateRead.deliveryStatus).toBe("read");
    expect(lateRead.activity.status).toBe("read");
    expect(lateRead.activity.deliveries[0]).toEqual(deliveryAfterRead);
    expect(store.listEvents(created.activity.correlation_id)).toHaveLength(afterRead);

    const created2 = service.create({
      title: "s3-dismiss-late",
      body: "late ack",
      sourceId: "webhook",
    });
    service.recordDelivery(created2.activity.id, "mac-notification");
    service.dismiss(created2.activity.id, "web-test");
    const afterDismiss = store.listEvents(created2.activity.correlation_id).length;
    const deliveryAfterDismiss = store.getActivity(created2.activity.id)?.deliveries[0];
    const lateDismiss = service.acknowledgeDelivery(created2.activity.id, "mac-notification");
    expect(lateDismiss.changed).toBe(false);
    expect(lateDismiss.event).toBeNull();
    expect(lateDismiss.deliveryStatus).toBe("dismissed");
    expect(lateDismiss.activity.status).toBe("dismissed");
    expect(lateDismiss.activity.deliveries[0]).toEqual(deliveryAfterDismiss);
    expect(store.listEvents(created2.activity.correlation_id)).toHaveLength(afterDismiss);

    expect(() => service.acknowledgeDelivery(randomUUID(), "ntfy-mobile")).toThrow("Activity 不存在");
    store.close();
  });

  it("listEvents 按行 schema_version 重放 1.0 历史与 1.1 新行，缺失或未知 fail-closed", () => {
    const store = new Store(databasePath);
    const service = activityService(store, logPath);
    const created = service.create({
      title: "s3-list-events",
      body: "mixed versions",
      sourceId: "webhook",
    });
    const read = service.markRead(created.activity.id, "web-test");
    if (!read.changed) throw new Error("read 应产生变更");
    expect(read.event.schema_version).toBe("1.1.0");
    store.appendEvent(loadContractFixture("1.0.0/event-activity-acknowledged.json"));
    store.appendEvent(loadContractFixture("1.0.0/event-routing-decided.json"));

    const events = store.listEvents();
    const acknowledged = events.find(
      (event) => (event.type as string) === "activity.acknowledged",
    );
    const routing = events.find((event) => event.type === "routing.decided");
    const createdEvent = events.find((event) => event.type === "activity.created");
    expect(createdEvent?.schema_version).toBe("1.1.0");
    expect(read.event.schema_version).toBe("1.1.0");
    expect(acknowledged?.schema_version).toBe("1.0.0");
    expect(routing?.schema_version).toBe("1.0.0");
    expect(validateContractAtVersion("event-envelope", "1.0.0", acknowledged).valid).toBe(true);
    expect(validateContractAtVersion("event-envelope", "1.0.0", routing).valid).toBe(true);
    expect(validateContractAtVersion("event-envelope", "1.1.0", createdEvent).valid).toBe(true);
    expect(validateContractAtVersion("event-envelope", "1.1.0", read.event).valid).toBe(true);

    store.database
      .prepare(
        `INSERT INTO events
          (event_id, correlation_id, type, occurred_at, envelope_json, subject_kind, subject_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        "00000000-0000-4000-8000-000000000099",
        created.activity.correlation_id,
        "activity.read",
        "2026-09-04T12:00:09.000Z",
        JSON.stringify({ schema_version: "9.9.9", type: "activity.read" }),
        "activity",
        created.activity.id,
      );
    expect(() => store.listEvents()).toThrow("事件信封 schema_version 缺失或未知");
    store.database
      .prepare("DELETE FROM events WHERE event_id = ?")
      .run("00000000-0000-4000-8000-000000000099");
    store.database
      .prepare(
        `INSERT INTO events
          (event_id, correlation_id, type, occurred_at, envelope_json, subject_kind, subject_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        "00000000-0000-4000-8000-000000000098",
        created.activity.correlation_id,
        "activity.read",
        "2026-09-04T12:00:10.000Z",
        JSON.stringify({ type: "activity.read" }),
        "activity",
        created.activity.id,
      );
    expect(() => store.listEvents()).toThrow("事件信封 schema_version 缺失或未知");
    store.close();
  });
});
