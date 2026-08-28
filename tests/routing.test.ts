import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActivityService } from "../src/activity-service.js";
import type { GatewayConfig } from "../src/config.js";
import { EventJournal } from "../src/events.js";
import { Gateway } from "../src/gateway.js";
import { ProviderRegistry } from "../src/providers.js";
import { routeActivity, RoutingService } from "../src/routing.js";
import { Store } from "../src/store.js";
import type { Activity, ContextMode } from "../src/types.js";

const inventoryPath = join(process.cwd(), "devices.yaml");

describe("规则路由与 Decision Ledger", () => {
  const directories: string[] = [];
  const gateways: Gateway[] = [];

  afterEach(async () => {
    for (const gateway of gateways.splice(0)) await gateway.stop();
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it.each(
    [
      ["home", ["web-surface", "mac-notification"]],
      ["away", ["ntfy-mobile"]],
      ["dnd", ["activity-inbox"]],
    ] satisfies Array<[ContextMode, string[]]>,
  )(
    "%s fixture 先过约束过滤，再按偏好得到预期目标",
    (context, expected) => {
      const registry = ProviderRegistry.fromFile(inventoryPath);
      const decision = routeActivity(context, registry.inventory.providers);
      expect(decision.targets).toEqual(expected);
      expect(decision.reasons.some((reason) => reason.startsWith("约束："))).toBe(
        true,
      );
      expect(decision.reasons.some((reason) => reason.startsWith("偏好："))).toBe(
        true,
      );
    },
  );

  it("Provider 未显式 allowlist 时默认拒绝并安全回落收件箱", () => {
    const registry = ProviderRegistry.fromFile(inventoryPath);
    const providers = registry.inventory.providers.map((provider) =>
      provider.id === "web-surface" || provider.id === "mac-notification"
        ? { ...provider, allowlisted: false }
        : provider,
    );
    const decision = routeActivity("home", providers);
    expect(decision.targets).toEqual(["activity-inbox"]);
    expect(decision.reasons).toContain(
      "偏好：安全回落到 Activity 收件箱，不做外部推送",
    );
  });

  it("context 与 routing.decided 跨重启持久化，why 可解释", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-ledger-"));
    directories.push(directory);
    const databasePath = join(directory, "state.sqlite");
    const logPath = join(directory, "events.jsonl");
    const registry = ProviderRegistry.fromFile(inventoryPath);
    const store = new Store(databasePath);
    const journal = new EventJournal(store, logPath);
    const activities = new ActivityService(store, journal);
    const routing = new RoutingService(store, journal, registry);

    expect(routing.getContext().context).toBe("home");
    routing.setContext("away");
    const created = activities.create({
      title: "路由解释",
      body: "测试 Ledger",
      sourceId: "webhook",
    });
    const decision = routing.decide(created.activity);
    expect(decision.targets).toEqual(["ntfy-mobile"]);
    expect(routing.why(created.activity)).toMatchObject({
      activity_id: created.activity.id,
      correlation_id: created.activity.correlation_id,
      targets: ["ntfy-mobile"],
    });
    routing.setContext("dnd");
    const sameCorrelation = activities.create({
      correlationId: created.activity.correlation_id,
      title: "同一关联下的第二条 Activity",
      body: "不得污染第一条 why",
      sourceId: "webhook",
    });
    routing.decide(sameCorrelation.activity);
    expect(routing.why(created.activity)?.targets).toEqual(["ntfy-mobile"]);
    store.close();

    const reopened = new Store(databasePath);
    expect(reopened.getContext().context).toBe("dnd");
    expect(
      reopened
        .listEvents(created.activity.correlation_id)
        .map((event) => event.type),
    ).toContain("routing.decided");
    reopened.close();
  });

  it("HTTP 全链按三个 context 执行，并由 why 返回同一 Ledger", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-routing-http-"));
    directories.push(directory);
    const ntfyFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ id: "sent" }), { status: 200 }),
    );
    const callbackSecret = "callback-secret-0123456789abcdef";
    const config: GatewayConfig = {
      host: "127.0.0.1",
      port: 0,
      databasePath: join(directory, "state.sqlite"),
      eventLogPath: join(directory, "events.jsonl"),
      providerInventoryPath: inventoryPath,
      sourceToken: "source-token-0123456789abcdef",
      ownerToken: "owner-token-0123456789abcdefg",
      pairingTtlMs: 60_000,
      maxBodyBytes: 32 * 1024,
      callback: {
        baseUrl: "http://127.0.0.1:0",
        secret: callbackSecret,
      },
      ntfy: {
        serverUrl: "https://ntfy.sh",
        topic: "routing-fixture-topic",
        callbackBaseUrl: "http://127.0.0.1:0",
        callbackSecret,
      },
    };
    const gateway = new Gateway(config, { fetch: ntfyFetch });
    gateways.push(gateway);
    const address = await gateway.start();
    if (config.callback === null || config.ntfy === null) {
      throw new Error("测试路由配置缺失");
    }
    config.callback.baseUrl = address.url;
    config.ntfy.callbackBaseUrl = address.url;

    const setContext = async (context: ContextMode): Promise<void> => {
      const response = await fetch(`${address.url}/v1/context`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ context }),
      });
      expect(response.status).toBe(200);
    };
    const send = async (title: string): Promise<{
      activity: Activity;
      routing: { targets: string[]; reasons: string[] };
    }> => {
      const response = await fetch(`${address.url}/v1/events`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.sourceToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title, body: title }),
      });
      expect(response.status).toBe(201);
      return (await response.json()) as {
        activity: Activity;
        routing: { targets: string[]; reasons: string[] };
      };
    };

    const home = await send("home fixture");
    expect(home.routing.targets).toEqual(["web-surface", "mac-notification"]);
    expect(ntfyFetch).not.toHaveBeenCalled();

    await setContext("away");
    const away = await send("away fixture");
    expect(away.routing.targets).toEqual(["ntfy-mobile"]);
    expect(ntfyFetch).toHaveBeenCalledTimes(1);

    await setContext("dnd");
    const dnd = await send("dnd fixture");
    expect(dnd.routing.targets).toEqual(["activity-inbox"]);
    expect(dnd.activity.deliveries).toEqual([]);
    expect(ntfyFetch).toHaveBeenCalledTimes(1);

    const why = await fetch(
      `${address.url}/v1/activities/${away.activity.id}/why`,
      { headers: { Authorization: `Bearer ${config.ownerToken}` } },
    );
    expect(why.status).toBe(200);
    expect(await why.json()).toMatchObject({
      activity_id: away.activity.id,
      targets: ["ntfy-mobile"],
      reasons: expect.arrayContaining([
        expect.stringMatching(/^约束：/),
        expect.stringMatching(/^偏好：/),
      ]),
    });
  });
});
