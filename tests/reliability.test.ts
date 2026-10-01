import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ActivityService } from "../src/activity-service.js";
import { EventJournal } from "../src/events.js";
import { ProviderRegistry } from "../src/providers.js";
import { RoutingService } from "../src/routing.js";
import { Store } from "../src/store.js";

const inventoryPath = join(process.cwd(), "devices.yaml");

function jsonlLines(logPath: string): string[] {
  return readFileSync(logPath, "utf8").split("\n").filter((line) => line.length > 0);
}

describe("可靠性回归（journal 增量核对 / why 缓存 / 配对清理）", () => {
  const directories: string[] = [];
  const stores: Store[] = [];

  afterEach(() => {
    for (const store of stores.splice(0)) store.close();
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  function newStack(): {
    store: Store;
    journal: EventJournal;
    service: ActivityService;
    routing: RoutingService;
    logPath: string;
  } {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-rel-"));
    directories.push(directory);
    const store = new Store(join(directory, "state.sqlite"));
    stores.push(store);
    const logPath = join(directory, "events.jsonl");
    const journal = new EventJournal(store, logPath);
    const providers = ProviderRegistry.fromFile(inventoryPath);
    return {
      store,
      journal,
      service: new ActivityService(store, journal, providers),
      routing: new RoutingService(store, journal, providers),
      logPath,
    };
  }

  it("reconcileJsonl 只补缺失事件且幂等，不重读整份日志", () => {
    const { store, journal, service, logPath } = newStack();
    service.create({ title: "rel-1", body: "正文", sourceId: "webhook" });
    service.create({ title: "rel-2", body: "正文", sourceId: "webhook" });
    const baseline = jsonlLines(logPath).length;
    expect(baseline).toBeGreaterThan(0);

    // 模拟崩溃窗口：事件已落 SQLite，JSONL 缺失
    const orphan = journal.prepare({
      schemaVersion: "1.1.0",
      correlationId: randomUUID(),
      type: "system.context_changed",
      source: { id: "owner", kind: "owner" },
      subject: { kind: "context", id: "away" },
      security: {
        sourceTrust: "owner",
        actionRisk: "L2",
        sideEffectAllowed: true,
      },
      payload: {
        kind: "inline",
        content_type: "application/json",
        data: { context: "away", changed_by: "owner" },
      },
    });
    store.appendEvent(orphan);

    journal.reconcileJsonl();
    const afterFirst = jsonlLines(logPath);
    expect(afterFirst.length).toBe(baseline + 1);
    expect(afterFirst.some((line) => line.includes(orphan.event_id))).toBe(true);

    // 二次核对：无缺失则文件不变（缓存 ID 集，不整读重写）
    journal.reconcileJsonl();
    expect(jsonlLines(logPath).length).toBe(baseline + 1);

    // 正常写入路径不产生重复行
    service.create({ title: "rel-3", body: "正文", sourceId: "webhook" });
    const finalLines = jsonlLines(logPath);
    expect(new Set(finalLines).size).toBe(finalLines.length);
  });

  it("why 缓存：重复调用返回同一解释对象，不重放事件", () => {
    const { service, routing } = newStack();
    const created = service.create({
      title: "rel-why",
      body: "正文",
      sourceId: "webhook",
    });
    const decision = routing.decide(created.activity);
    const first = routing.why(created.activity);
    const second = routing.why(created.activity);
    expect(first).not.toBeNull();
    expect(second).toBe(first);
    expect(first?.targets).toEqual(decision.targets);
    expect(first?.decided_at).toBe(decision.event.occurred_at);
  });

  it("过期未批准配对行在列举时被清除", () => {
    const { store } = newStack();
    const base = {
      label: "旧设备",
      requested_protocol_version: null,
      requested_capabilities: null,
      requested_profile: null,
      approved_at: null,
    };
    store.createPairing({
      ...base,
      code: "111111",
      device_id: "dev-expired",
      requested_at: "2026-01-01T00:00:00.000Z",
      expires_at: "2026-01-01T00:10:00.000Z",
    });
    store.createPairing({
      ...base,
      code: "222222",
      device_id: "dev-fresh",
      requested_at: "2026-01-02T00:00:00.000Z",
      expires_at: "2026-01-02T00:10:00.000Z",
    });

    const pending = store.listPendingPairings("2026-01-02T00:05:00.000Z");
    expect(pending.map((row) => row.code)).toEqual(["222222"]);
    // 过期行被物理删除而非仅过滤
    expect(store.getPairing("111111")).toBeNull();
    expect(store.getPairing("222222")).not.toBeNull();
  });
});
