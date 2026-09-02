import { randomUUID } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActivityService } from "../src/activity-service.js";
import { ClientError } from "../src/client-error.js";
import { EventJournal } from "../src/events.js";
import { hashToken, issueToken, tokenMatchesHash } from "../src/security.js";
import { Store } from "../src/store.js";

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
    store.createPairing({
      code: "123456",
      device_id: "web-test",
      label: "测试网页",
      requested_at: requestedAt,
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      approved_at: null,
    });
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

  it("拒绝过期配对码", () => {
    const store = new Store(databasePath);
    store.createPairing({
      code: "654321",
      device_id: "expired-test",
      label: "过期设备",
      requested_at: new Date(Date.now() - 120_000).toISOString(),
      expires_at: new Date(Date.now() - 60_000).toISOString(),
      approved_at: null,
    });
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
    const service = new ActivityService(store, new EventJournal(store, logPath));
    const correlationId = randomUUID();
    const created = service.create({
      correlationId,
      title: "统一已读",
      body: "测试消息",
      sourceId: "test-source",
    });
    service.recordDelivery(created.activity.id, "ntfy-mobile");
    const acknowledged = service.acknowledgeDelivery(
      created.activity.id,
      "ntfy-mobile",
    );
    expect(acknowledged.activity.status).toBe("unread");
    expect(acknowledged.activity.deliveries[0]?.status).toBe("acknowledged");

    const read = service.markRead(created.activity.id, "web-test");
    expect(read.activity.status).toBe("read");
    expect(read.activity.read_at).not.toBeNull();
    expect(read.activity.deliveries[0]?.status).toBe("acknowledged");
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
    const service = new ActivityService(store, new EventJournal(store, logPath));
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

  function approveSurface(
    store: Store,
    deviceId: string,
    target: "web-surface" | "mac-notification" = "web-surface",
    role: "surface" | "source" | "observer" = "surface",
  ): { token: string; tokenHash: string } {
    store.createPairing({
      code: deviceId.slice(0, 6).padEnd(6, "0"),
      device_id: deviceId,
      label: deviceId,
      requested_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      approved_at: null,
    });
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
});
