import { mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import { ActivityService } from "../src/activity-service.js";
import { ClientError } from "../src/client-error.js";
import type { GatewayConfig } from "../src/config.js";
import { EventJournal } from "../src/events.js";
import { Gateway } from "../src/gateway.js";
import { ProviderRegistry } from "../src/providers.js";
import { Store } from "../src/store.js";
import type { Activity } from "../src/types.js";

const inventoryPath = join(process.cwd(), "devices.yaml");

function serviceFor(store: Store, logPath: string): ActivityService {
  return new ActivityService(
    store,
    new EventJournal(store, logPath),
    ProviderRegistry.fromFile(inventoryPath),
  );
}

describe("read/dismiss 幂等", () => {
  const directories: string[] = [];
  const stores: Store[] = [];

  afterEach(() => {
    for (const store of stores.splice(0)) store.close();
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  function newService(): { service: ActivityService; store: Store } {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-idem-"));
    directories.push(directory);
    const store = new Store(join(directory, "state.sqlite"));
    stores.push(store);
    return { service: serviceFor(store, join(directory, "events.jsonl")), store };
  }

  it("重复 markRead 不产生新事件、不改 read_at、changed=false", () => {
    const { service, store } = newService();
    const created = service.create({
      title: "idem-read",
      body: "正文",
      sourceId: "webhook",
    });
    const first = service.markRead(created.activity.id, "web-test");
    if (!first.changed) throw new Error("首次 read 应产生变更");
    const eventCount = store.listEvents().length;

    const second = service.markRead(created.activity.id, "web-test");
    expect(second.changed).toBe(false);
    expect(second.event).toBeNull();
    expect(second.activity.status).toBe("read");
    expect(second.activity.read_at).toBe(first.activity.read_at);
    expect(second.activity.updated_at).toBe(first.activity.updated_at);
    expect(store.listEvents().length).toBe(eventCount);

    const third = service.markRead(created.activity.id, "other-surface");
    expect(third.changed).toBe(false);
    expect(store.listEvents().length).toBe(eventCount);
  });

  it("重复 dismiss 幂等；read 后再 dismiss 仍是真实变更；dismissed 不可恢复", () => {
    const { service, store } = newService();
    const created = service.create({
      title: "idem-dismiss",
      body: "正文",
      sourceId: "webhook",
    });
    const read = service.markRead(created.activity.id, "web-test");
    if (!read.changed) throw new Error("首次 read 应产生变更");

    const dismissed = service.dismiss(created.activity.id, "web-test");
    if (!dismissed.changed) throw new Error("read→dismiss 应产生变更");
    expect(dismissed.activity.status).toBe("dismissed");
    expect(dismissed.activity.read_at).toBe(read.activity.read_at);
    const eventCount = store.listEvents().length;

    const again = service.dismiss(created.activity.id, "web-test");
    expect(again.changed).toBe(false);
    expect(again.event).toBeNull();
    expect(again.activity.dismissed_at).toBe(dismissed.activity.dismissed_at);
    expect(store.listEvents().length).toBe(eventCount);

    expect(() => service.markRead(created.activity.id, "web-test")).toThrow(
      ClientError,
    );
  });

  it("网关层：重复 read 只广播一次，HTTP 重复 read 返回 200 且 event 为 null", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-idem-gw-"));
    directories.push(directory);
    const config: GatewayConfig = {
      host: "127.0.0.1",
      port: 0,
      databasePath: join(directory, "state.sqlite"),
      eventLogPath: join(directory, "events.jsonl"),
      providerInventoryPath: inventoryPath,
      sourceToken: "idem-source-token-0123456789ab",
      ownerToken: "idem-owner-token-0123456789abc",
      pairingTtlMs: 60_000,
      maxBodyBytes: 32 * 1024,
      callback: null,
      ntfy: null,
    };
    const gateway = new Gateway(config);
    const socketPile: WebSocket[] = [];
    try {
      const address = await gateway.start();
      const socket = new WebSocket(
        `${address.url.replace("http", "ws")}/ws`,
      );
      socketPile.push(socket);
      const messages: Array<{ type: string }> = [];
      socket.on("message", (data) => {
        messages.push(JSON.parse(data.toString()) as { type: string });
      });
      const waitFor = async (type: string, timeoutMs = 2_000): Promise<void> => {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
          if (messages.some((message) => message.type === type)) return;
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        throw new Error(`等待 ${type} 超时`);
      };

      await waitFor("hello");
      socket.send(
        JSON.stringify({ type: "pair.request", device_id: "idem-web", label: "idem-web" }),
      );
      await waitFor("pairing.required");
      const challenge = messages.find(
        (message) => message.type === "pairing.required",
      ) as { code: string } | undefined;
      const approval = await fetch(
        `${address.url}/v1/pairings/${String(challenge?.code)}/approve`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.ownerToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            role: "surface",
            scopes: ["activity:view", "activity:read"],
            target: "web-surface",
          }),
        },
      );
      const { token } = (await approval.json()) as { token: string };
      socket.send(
        JSON.stringify({ type: "auth", device_id: "idem-web", token }),
      );
      await waitFor("auth.ok");
      await waitFor("sync");

      const posted = await fetch(`${address.url}/v1/events`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.sourceToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title: "idem-gw", body: "正文" }),
      });
      const { activity } = (await posted.json()) as { activity: Activity };
      await waitFor("activity.created");

      const countUpdates = (): number =>
        messages.filter((message) => message.type === "activity.updated").length;

      // HTTP 首次 read：200 且带事件，广播一次
      messages.length = 0;
      const authHeaders = {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "x-octo-device-id": "idem-web",
      };
      const firstHttp = await fetch(
        `${address.url}/v1/activities/${activity.id}/read`,
        { method: "POST", headers: authHeaders, body: "{}" },
      );
      expect(firstHttp.status).toBe(200);
      const firstBody = (await firstHttp.json()) as { event: unknown };
      expect(firstBody.event).not.toBeNull();
      await waitFor("activity.updated");
      expect(countUpdates()).toBe(1);

      // HTTP 重复 read：200、event 为 null、无新广播
      const secondHttp = await fetch(
        `${address.url}/v1/activities/${activity.id}/read`,
        { method: "POST", headers: authHeaders, body: "{}" },
      );
      expect(secondHttp.status).toBe(200);
      const secondBody = (await secondHttp.json()) as {
        activity: Activity;
        event: unknown;
      };
      expect(secondBody.event).toBeNull();
      expect(secondBody.activity.status).toBe("read");
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(countUpdates()).toBe(1);

      // WS 重复 read：同样不产生新广播
      socket.send(JSON.stringify({ type: "activity.read", activity_id: activity.id }));
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(countUpdates()).toBe(1);
    } finally {
      for (const socket of socketPile.splice(0)) socket.terminate();
      await gateway.stop();
    }
  });
});
