import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ActivityService } from "../src/activity-service.js";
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
});
