import { mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActivityService } from "../src/activity-service.js";
import type { GatewayConfig } from "../src/config.js";
import { validateContractAtVersion } from "../src/contracts.js";
import { EventJournal } from "../src/events.js";
import { Gateway } from "../src/gateway.js";
import { ProviderRegistry, type Provider } from "../src/providers.js";
import {
  routeActivity,
  RoutingService,
  type RoutingActivityInput,
  type RoutingDeviceInput,
} from "../src/routing.js";
import { Store } from "../src/store.js";
import type { Activity, ContextMode } from "../src/types.js";

const inventoryPath = join(process.cwd(), "devices.yaml");

const fixtureDevices: RoutingDeviceInput[] = [
  {
    id: "dev-guest-desk",
    target: "web-surface",
    scopes: ["activity:view"],
    revoked_at: null,
    presentation_cap: "summary",
    auth_class: "weak",
    occasion: "life",
  },
  {
    id: "dev-mac",
    target: "mac-notification",
    scopes: ["activity:view"],
    revoked_at: null,
    presentation_cap: "full",
    auth_class: "weak",
    occasion: "mixed",
  },
  {
    id: "dev-owner-web",
    target: "web-surface",
    scopes: ["activity:view"],
    revoked_at: null,
    presentation_cap: "full",
    auth_class: "strong",
    occasion: "mixed",
  },
];

function attrs(
  overrides: Partial<RoutingActivityInput> = {},
): RoutingActivityInput {
  return {
    urgency: "normal",
    sensitivity: "low",
    presentation_request: "full",
    actions: [],
    ...overrides,
  };
}

function providersFrom(
  inventory: ProviderRegistry,
  allowlist: Partial<Record<string, boolean>> = {},
): Provider[] {
  return inventory.inventory.providers.map((provider) =>
    Object.prototype.hasOwnProperty.call(allowlist, provider.id)
      ? { ...provider, allowlisted: allowlist[provider.id] === true }
      : provider,
  );
}

describe("规则路由与 Decision Ledger", () => {
  const directories: string[] = [];
  const gateways: Gateway[] = [];
  const inventory = ProviderRegistry.fromFile(inventoryPath);
  const liveProviders = inventory.inventory.providers;

  afterEach(async () => {
    for (const gateway of gateways.splice(0)) await gateway.stop();
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("R-home 按 device 编址且档位为 summary/full/summary", () => {
    const decision = routeActivity(
      attrs(),
      fixtureDevices,
      "home",
      liveProviders,
    );
    expect(decision.channels).toEqual(["web-surface", "mac-notification"]);
    expect(decision.targets).toEqual([
      "device:dev-guest-desk",
      "device:dev-owner-web",
      "device:dev-mac",
    ]);
    expect(decision.presentation_by_target).toEqual({
      "device:dev-guest-desk": "summary",
      "device:dev-owner-web": "full",
      "device:dev-mac": "summary",
    });
    expect(decision.action_policy_by_target).toEqual({
      "device:dev-guest-desk": "none",
      "device:dev-owner-web": "none",
      "device:dev-mac": "none",
    });
    expect(decision.reasons).toEqual([
      "约束：context=home 仅允许 Web 与 Mac 本地呈现，排除移动推送",
      "约束：web-surface、mac-notification 通过 devices.yaml allowlist、可靠度与输出能力检查",
      "约束：事维度未改变候选通道集合",
      "约束：privacy_input_to_strong_auth 关闭，不把流量改写到仅强设备",
      "偏好：屏前优先 Web 大屏，并以 Mac 通知作为同场补充",
    ]);
    expect(decision.reasons).not.toContain(
      "约束：presentation_request=silent，外部 endpoint 不以外部呈现投递",
    );
    expect(decision.reasons).not.toContain(
      "约束：没有候选端点通过 allowlist、可靠度与能力检查",
    );
    expect(decision.reasons.some((reason) => reason.includes("已启用"))).toBe(false);
  });

  it("R-away 仅 channel:ntfy-mobile summary", () => {
    const decision = routeActivity(
      attrs(),
      fixtureDevices,
      "away",
      liveProviders,
    );
    expect(decision.channels).toEqual(["ntfy-mobile"]);
    expect(decision.targets).toEqual(["channel:ntfy-mobile"]);
    expect(decision.presentation_by_target).toEqual({
      "channel:ntfy-mobile": "summary",
    });
    expect(decision.action_policy_by_target).toEqual({
      "channel:ntfy-mobile": "none",
    });
    expect(decision.reasons).toEqual([
      "约束：context=away 排除本地屏幕，只允许 receiver-only 移动推送",
      "约束：ntfy-mobile 通过 devices.yaml allowlist、可靠度与输出能力检查",
      "约束：事维度未改变候选通道集合",
      "约束：privacy_input_to_strong_auth 关闭，不把流量改写到仅强设备",
      "偏好：离开时优先随身的 ntfy 通知",
    ]);
  });

  it("R-dnd 即使 critical 也仅 inbox silent", () => {
    const decision = routeActivity(
      attrs({ urgency: "critical" }),
      fixtureDevices,
      "dnd",
      liveProviders,
    );
    expect(decision.channels).toEqual(["activity-inbox"]);
    expect(decision.targets).toEqual(["channel:activity-inbox"]);
    expect(decision.presentation_by_target).toEqual({
      "channel:activity-inbox": "silent",
    });
    expect(decision.targets.includes("channel:ntfy-mobile")).toBe(false);
    expect(decision.reasons).toEqual([
      "约束：context=dnd 禁止所有外部呈现，只保留 Activity 收件箱",
      "约束：activity-inbox 通过 devices.yaml allowlist、可靠度与输出能力检查",
      "约束：事维度未改变候选通道集合",
      "约束：privacy_input_to_strong_auth 关闭，不把流量改写到仅强设备",
      "偏好：勿扰时仅持久化，等待 owner 主动查看",
    ]);
    expect(decision.reasons).not.toContain(
      "约束：presentation_request=silent，外部 endpoint 不以外部呈现投递",
    );
  });

  it("R-high-weak 与 R-home 相同 targets/档，且不把流量改到仅强设备", () => {
    const decision = routeActivity(
      attrs({ urgency: "high", sensitivity: "high" }),
      fixtureDevices,
      "home",
      liveProviders,
    );
    expect(decision.channels).toEqual(["web-surface", "mac-notification"]);
    expect(decision.targets).toEqual([
      "device:dev-guest-desk",
      "device:dev-owner-web",
      "device:dev-mac",
    ]);
    expect(decision.presentation_by_target).toEqual({
      "device:dev-guest-desk": "summary",
      "device:dev-owner-web": "full",
      "device:dev-mac": "summary",
    });
    expect(decision.targets).toContain("device:dev-guest-desk");
    expect(decision.targets).toContain("device:dev-mac");
    expect(decision.reasons).toEqual([
      "约束：context=home 仅允许 Web 与 Mac 本地呈现，排除移动推送",
      "约束：web-surface、mac-notification 通过 devices.yaml allowlist、可靠度与输出能力检查",
      "约束：事维度未改变候选通道集合",
      "约束：privacy_input_to_strong_auth 关闭，不把流量改写到仅强设备",
      "偏好：屏前优先 Web 大屏，并以 Mac 通知作为同场补充",
    ]);
    expect(decision.reasons).not.toContain(
      "约束：sensitivity=high 将弱认证或共享场合的外部呈现封顶为 summary",
    );
    expect(decision.reasons).not.toContain(
      "约束：presentation_request=silent，外部 endpoint 不以外部呈现投递",
    );
  });

  it("R-silent 外部 silent 移除，仅 inbox silent", () => {
    const decision = routeActivity(
      attrs({ presentation_request: "silent" }),
      fixtureDevices,
      "home",
      liveProviders,
    );
    expect(decision.channels).toEqual(["activity-inbox"]);
    expect(decision.targets).toEqual(["channel:activity-inbox"]);
    expect(decision.presentation_by_target).toEqual({
      "channel:activity-inbox": "silent",
    });
    expect(decision.reasons).toEqual([
      "约束：context=home 仅允许 Web 与 Mac 本地呈现，排除移动推送",
      "约束：web-surface、mac-notification 通过 devices.yaml allowlist、可靠度与输出能力检查",
      "约束：presentation_request=silent，外部 endpoint 不以外部呈现投递",
      "约束：privacy_input_to_strong_auth 关闭，不把流量改写到仅强设备",
      "偏好：安全回落到 Activity 收件箱，不做外部推送",
    ]);
    expect(decision.reasons).not.toContain(
      "约束：没有候选端点通过 allowlist、可靠度与能力检查",
    );
    expect(decision.reasons).not.toContain(
      "约束：设备 presentation_cap=silent，外部 endpoint 不以外部呈现投递",
    );
    expect(decision.reasons).not.toContain("约束：事维度未改变候选通道集合");
  });

  it("R-empty-inbox 仅 inbox silent", () => {
    const decision = routeActivity(
      attrs(),
      fixtureDevices,
      "home",
      providersFrom(inventory, {
        "web-surface": false,
        "mac-notification": false,
        "ntfy-mobile": false,
        "activity-inbox": true,
      }),
    );
    expect(decision.channels).toEqual(["activity-inbox"]);
    expect(decision.targets).toEqual(["channel:activity-inbox"]);
    expect(decision.presentation_by_target).toEqual({
      "channel:activity-inbox": "silent",
    });
    expect(decision.reasons).toEqual([
      "约束：context=home 仅允许 Web 与 Mac 本地呈现，排除移动推送",
      "约束：没有候选端点通过 allowlist、可靠度与能力检查",
      "约束：事维度未改变候选通道集合",
      "约束：privacy_input_to_strong_auth 关闭，不把流量改写到仅强设备",
      "偏好：安全回落到 Activity 收件箱，不做外部推送",
    ]);
    expect(decision.reasons).not.toContain(
      "约束：presentation_request=silent，外部 endpoint 不以外部呈现投递",
    );
    expect(decision.reasons).not.toContain(
      "约束：web-surface、mac-notification 没有已配对、未 revoke、含 activity:view 的设备",
    );
  });

  it("R-empty-none 全空", () => {
    const decision = routeActivity(
      attrs(),
      fixtureDevices,
      "home",
      providersFrom(inventory, {
        "web-surface": false,
        "mac-notification": false,
        "ntfy-mobile": false,
        "activity-inbox": false,
      }),
    );
    expect(decision.channels).toEqual([]);
    expect(decision.targets).toEqual([]);
    expect(decision.presentation_by_target).toEqual({});
    expect(decision.action_policy_by_target).toEqual({});
    expect(decision.reasons).toEqual([
      "约束：context=home 仅允许 Web 与 Mac 本地呈现，排除移动推送",
      "约束：没有候选端点通过检查，且 Activity 收件箱未显式 allowlist",
      "约束：事维度未改变候选通道集合",
      "约束：privacy_input_to_strong_auth 关闭，不把流量改写到仅强设备",
      "偏好：默认拒绝，不向任何 adapter 投递",
    ]);
    expect(decision.reasons).not.toContain(
      "约束：presentation_request=silent，外部 endpoint 不以外部呈现投递",
    );
    expect(decision.reasons).not.toContain(
      "约束：没有候选端点通过 allowlist、可靠度与能力检查",
    );
    expect(decision.reasons).not.toContain(
      "约束：Activity 收件箱已 allowlist，但 integration_reliability 不在 high、medium，已按可靠度淘汰",
    );
    expect(decision.reasons).not.toContain(
      "约束：Activity 收件箱已 allowlist，但 output 不含 storage，输出能力不足",
    );
  });

  it("inbox allowlisted=false 才写未显式 allowlist", () => {
    const decision = routeActivity(
      attrs(),
      fixtureDevices,
      "home",
      providersFrom(inventory, {
        "web-surface": false,
        "mac-notification": false,
        "ntfy-mobile": false,
        "activity-inbox": false,
      }),
    );
    expect(decision.targets).toEqual([]);
    expect(decision.reasons).toContain(
      "约束：没有候选端点通过检查，且 Activity 收件箱未显式 allowlist",
    );
    expect(decision.reasons).not.toContain(
      "约束：Activity 收件箱已 allowlist，但 integration_reliability 不在 high、medium，已按可靠度淘汰",
    );
    expect(decision.reasons).not.toContain(
      "约束：Activity 收件箱已 allowlist，但 output 不含 storage，输出能力不足",
    );
  });

  it("inbox 已 allowlist 但 reliability=low 写可靠度淘汰，不得写未显式 allowlist", () => {
    const providers = providersFrom(inventory, {
      "web-surface": false,
      "mac-notification": false,
      "ntfy-mobile": false,
    }).map((provider) =>
      provider.id === "activity-inbox"
        ? { ...provider, allowlisted: true, integration_reliability: "low" as const }
        : provider,
    );
    const decision = routeActivity(attrs(), fixtureDevices, "home", providers);
    expect(decision.targets).toEqual([]);
    expect(decision.reasons).toEqual([
      "约束：context=home 仅允许 Web 与 Mac 本地呈现，排除移动推送",
      "约束：Activity 收件箱已 allowlist，但 integration_reliability 不在 high、medium，已按可靠度淘汰",
      "约束：事维度未改变候选通道集合",
      "约束：privacy_input_to_strong_auth 关闭，不把流量改写到仅强设备",
      "偏好：默认拒绝，不向任何 adapter 投递",
    ]);
    expect(decision.reasons).not.toContain(
      "约束：没有候选端点通过检查，且 Activity 收件箱未显式 allowlist",
    );
    expect(decision.reasons).not.toContain(
      "约束：Activity 收件箱已 allowlist，但 output 不含 storage，输出能力不足",
    );
  });

  it("inbox 已 allowlist 且可靠度合格但缺 storage 写输出能力不足", () => {
    const providers = providersFrom(inventory, {
      "web-surface": false,
      "mac-notification": false,
      "ntfy-mobile": false,
    }).map((provider) =>
      provider.id === "activity-inbox"
        ? {
            ...provider,
            allowlisted: true,
            integration_reliability: "high" as const,
            output: ["event"],
          }
        : provider,
    );
    const decision = routeActivity(attrs(), fixtureDevices, "home", providers);
    expect(decision.targets).toEqual([]);
    expect(decision.reasons).toEqual([
      "约束：context=home 仅允许 Web 与 Mac 本地呈现，排除移动推送",
      "约束：Activity 收件箱已 allowlist，但 output 不含 storage，输出能力不足",
      "约束：事维度未改变候选通道集合",
      "约束：privacy_input_to_strong_auth 关闭，不把流量改写到仅强设备",
      "偏好：默认拒绝，不向任何 adapter 投递",
    ]);
    expect(decision.reasons).not.toContain(
      "约束：没有候选端点通过检查，且 Activity 收件箱未显式 allowlist",
    );
    expect(decision.reasons).not.toContain(
      "约束：Activity 收件箱已 allowlist，但 integration_reliability 不在 high、medium，已按可靠度淘汰",
    );
  });

  it("inbox Provider 缺失与 allowlisted=false 同为未显式 allowlist", () => {
    const providers = providersFrom(inventory, {
      "web-surface": false,
      "mac-notification": false,
      "ntfy-mobile": false,
    }).filter((provider) => provider.id !== "activity-inbox");
    const decision = routeActivity(attrs(), fixtureDevices, "home", providers);
    expect(decision.targets).toEqual([]);
    expect(decision.reasons).toContain(
      "约束：没有候选端点通过检查，且 Activity 收件箱未显式 allowlist",
    );
    expect(decision.reasons).not.toContain(
      "约束：Activity 收件箱已 allowlist，但 integration_reliability 不在 high、medium，已按可靠度淘汰",
    );
    expect(decision.reasons).not.toContain(
      "约束：Activity 收件箱已 allowlist，但 output 不含 storage，输出能力不足",
    );
  });

  it("request=full 且设备 cap=silent 不误写成 request=silent", () => {
    const silentDevices = fixtureDevices.map((device) => ({
      ...device,
      presentation_cap: "silent" as const,
    }));
    const decision = routeActivity(attrs(), silentDevices, "home", liveProviders);
    expect(decision.channels).toEqual(["activity-inbox"]);
    expect(decision.targets).toEqual(["channel:activity-inbox"]);
    expect(decision.reasons).toEqual([
      "约束：context=home 仅允许 Web 与 Mac 本地呈现，排除移动推送",
      "约束：web-surface、mac-notification 通过 devices.yaml allowlist、可靠度与输出能力检查",
      "约束：设备 presentation_cap=silent，外部 endpoint 不以外部呈现投递",
      "约束：事维度未改变候选通道集合",
      "约束：privacy_input_to_strong_auth 关闭，不把流量改写到仅强设备",
      "偏好：安全回落到 Activity 收件箱，不做外部推送",
    ]);
    expect(decision.reasons).not.toContain(
      "约束：presentation_request=silent，外部 endpoint 不以外部呈现投递",
    );
    expect(decision.reasons).not.toContain(
      "约束：没有候选端点通过 allowlist、可靠度与能力检查",
    );
  });

  it("Provider 合格但无 viewable device 不误称 allowlist 失败", () => {
    const decision = routeActivity(attrs(), [], "home", liveProviders);
    expect(decision.channels).toEqual(["activity-inbox"]);
    expect(decision.targets).toEqual(["channel:activity-inbox"]);
    expect(decision.reasons).toEqual([
      "约束：context=home 仅允许 Web 与 Mac 本地呈现，排除移动推送",
      "约束：web-surface、mac-notification 通过 devices.yaml allowlist、可靠度与输出能力检查",
      "约束：web-surface、mac-notification 没有已配对、未 revoke、含 activity:view 的设备",
      "约束：事维度未改变候选通道集合",
      "约束：privacy_input_to_strong_auth 关闭，不把流量改写到仅强设备",
      "偏好：安全回落到 Activity 收件箱，不做外部推送",
    ]);
    expect(decision.reasons).not.toContain(
      "约束：没有候选端点通过 allowlist、可靠度与能力检查",
    );
    expect(decision.reasons).not.toContain(
      "约束：presentation_request=silent，外部 endpoint 不以外部呈现投递",
    );
  });

  it("weak-full 被 sensitivity=high 从 full 降到 summary 时必须写封顶 reason", () => {
    const decision = routeActivity(
      attrs({ sensitivity: "high" }),
      [
        {
          id: "dev-weak-full",
          target: "web-surface",
          scopes: ["activity:view"],
          revoked_at: null,
          presentation_cap: "full",
          auth_class: "weak",
          occasion: "mixed",
        },
      ],
      "home",
      liveProviders,
    );
    expect(decision.targets).toEqual(["device:dev-weak-full"]);
    expect(decision.presentation_by_target).toEqual({
      "device:dev-weak-full": "summary",
    });
    expect(decision.reasons).toContain(
      "约束：sensitivity=high 将弱认证或共享场合的外部呈现封顶为 summary",
    );
    expect(decision.reasons).not.toContain("约束：事维度未改变候选通道集合");
  });

  it("strong-only full 不得冒领 sensitivity 封顶", () => {
    const decision = routeActivity(
      attrs({ sensitivity: "high" }),
      [fixtureDevices[2]!],
      "home",
      liveProviders,
    );
    expect(decision.targets).toEqual(["device:dev-owner-web"]);
    expect(decision.presentation_by_target).toEqual({
      "device:dev-owner-web": "full",
    });
    expect(decision.reasons).toContain("约束：事维度未改变候选通道集合");
    expect(decision.reasons).not.toContain(
      "约束：sensitivity=high 将弱认证或共享场合的外部呈现封顶为 summary",
    );
  });

  it("sensitivity=high 但无 viewable device 不得写封顶 reason", () => {
    const decision = routeActivity(
      attrs({ sensitivity: "high" }),
      [],
      "home",
      liveProviders,
    );
    expect(decision.targets).toEqual(["channel:activity-inbox"]);
    expect(decision.reasons).toContain("约束：事维度未改变候选通道集合");
    expect(decision.reasons).not.toContain(
      "约束：sensitivity=high 将弱认证或共享场合的外部呈现封顶为 summary",
    );
  });

  it("channel/device cap 已是 summary 时 sensitivity=high 不得冒领", () => {
    const alreadySummary = routeActivity(
      attrs({ sensitivity: "high" }),
      [
        {
          id: "dev-guest-desk",
          target: "web-surface",
          scopes: ["activity:view"],
          revoked_at: null,
          presentation_cap: "summary",
          auth_class: "weak",
          occasion: "life",
        },
      ],
      "home",
      liveProviders,
    );
    expect(alreadySummary.presentation_by_target).toEqual({
      "device:dev-guest-desk": "summary",
    });
    expect(alreadySummary.reasons).toContain("约束：事维度未改变候选通道集合");
    expect(alreadySummary.reasons).not.toContain(
      "约束：sensitivity=high 将弱认证或共享场合的外部呈现封顶为 summary",
    );

    const away = routeActivity(
      attrs({ sensitivity: "high" }),
      fixtureDevices,
      "away",
      liveProviders,
    );
    expect(away.presentation_by_target).toEqual({
      "channel:ntfy-mobile": "summary",
    });
    expect(away.reasons).toContain("约束：事维度未改变候选通道集合");
    expect(away.reasons).not.toContain(
      "约束：sensitivity=high 将弱认证或共享场合的外部呈现封顶为 summary",
    );
  });

  it("无 actions 为 none，有 actions 为 draft_only，从不产出 execute", () => {
    const none = routeActivity(attrs(), fixtureDevices, "home", liveProviders);
    expect(Object.values(none.action_policy_by_target)).toEqual([
      "none",
      "none",
      "none",
    ]);
    const drafted = routeActivity(
      attrs({
        actions: [{ id: "a1", label: "确认", kind: "choice" }],
      }),
      fixtureDevices,
      "home",
      liveProviders,
    );
    expect(Object.values(drafted.action_policy_by_target)).toEqual([
      "draft_only",
      "draft_only",
      "draft_only",
    ]);
    expect(JSON.stringify(drafted)).not.toContain("execute");
  });

  it("撤销或缺少 activity:view 的设备不进入 targets", () => {
    const decision = routeActivity(
      attrs(),
      [
        { ...fixtureDevices[0]!, revoked_at: "2026-09-04T00:00:00Z" },
        { ...fixtureDevices[1]!, scopes: ["reply:create"] },
        fixtureDevices[2]!,
      ],
      "home",
      liveProviders,
    );
    expect(decision.targets).toEqual(["device:dev-owner-web"]);
  });

  it("context 与 routing.decided 跨重启持久化，why 可解释完整字段", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-ledger-"));
    directories.push(directory);
    const databasePath = join(directory, "state.sqlite");
    const logPath = join(directory, "events.jsonl");
    const registry = ProviderRegistry.fromFile(inventoryPath);
    const store = new Store(databasePath);
    const journal = new EventJournal(store, logPath);
    const activities = new ActivityService(store, journal, registry);
    const routing = new RoutingService(store, journal, registry);

    expect(routing.getContext().context).toBe("home");
    store.database.exec("CREATE TEMP TRIGGER reject_context_event BEFORE INSERT ON events WHEN NEW.type = 'system.context_changed' BEGIN SELECT RAISE(ABORT, 'routing event unavailable'); END");
    expect(() => routing.setContext("away")).toThrow("routing event unavailable");
    expect(routing.getContext().context).toBe("home");
    store.database.exec("DROP TRIGGER reject_context_event");
    routing.setContext("away");
    const created = activities.create({
      title: "路由解释",
      body: "测试 Ledger",
      sourceId: "webhook",
    });
    const decision = routing.decide(created.activity);
    expect(decision.event.schema_version).toBe("1.1.0");
    expect(
      validateContractAtVersion("event-envelope", "1.1.0", decision.event).valid,
    ).toBe(true);
    expect(
      validateContractAtVersion("event-envelope", "1.0.0", decision.event).valid,
    ).toBe(false);
    expect(decision.targets).toEqual(["channel:ntfy-mobile"]);
    expect(decision.channels).toEqual(["ntfy-mobile"]);
    expect(routing.why(created.activity)).toMatchObject({
      activity_id: created.activity.id,
      correlation_id: created.activity.correlation_id,
      channels: ["ntfy-mobile"],
      targets: ["channel:ntfy-mobile"],
      presentation_by_target: { "channel:ntfy-mobile": "summary" },
      action_policy_by_target: { "channel:ntfy-mobile": "none" },
    });
    routing.setContext("dnd");
    const sameCorrelation = activities.create({
      correlationId: created.activity.correlation_id,
      title: "同一关联下的第二条 Activity",
      body: "不得污染第一条 why",
      sourceId: "webhook",
    });
    routing.decide(sameCorrelation.activity);
    expect(routing.why(created.activity)?.targets).toEqual(["channel:ntfy-mobile"]);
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
    const send = async (
      title: string,
      protocol = "1.0.0",
    ): Promise<{
      activity: Activity;
      routing: {
        channels?: string[];
        targets: string[];
        reasons: string[];
        presentation_by_target?: Record<string, string>;
      };
    }> => {
      const response = await fetch(`${address.url}/v1/events`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.sourceToken}`,
          "Content-Type": "application/json",
          "Octoooo-Protocol-Version": protocol,
        },
        body: JSON.stringify({ title, body: `${title} body-full` }),
      });
      expect(response.status).toBe(201);
      return (await response.json()) as {
        activity: Activity;
        routing: {
          channels?: string[];
          targets: string[];
          reasons: string[];
          presentation_by_target?: Record<string, string>;
        };
      };
    };

    const home = await send("home fixture");
    expect(home.routing.targets).toEqual(["activity-inbox"]);
    expect(home.routing).not.toHaveProperty("presentation_by_target");
    expect(ntfyFetch).not.toHaveBeenCalled();

    await setContext("away");
    const away = await send("away fixture");
    expect(away.routing.targets).toEqual(["ntfy-mobile"]);
    expect(ntfyFetch).toHaveBeenCalledTimes(1);
    const ntfyBody = JSON.parse(String(ntfyFetch.mock.calls[0]?.[1]?.body)) as {
      title?: string;
      message?: string;
    };
    // 默认 sensitivity=high：summary 通道（ntfy）标题与正文均被遮蔽，只传达"有敏感事项"
    expect(ntfyBody.title).toBe("有敏感事项");
    expect(ntfyBody.message).toBeUndefined();
    expect(JSON.stringify(ntfyBody)).not.toContain("away fixture");
    expect(JSON.stringify(ntfyBody)).not.toContain("away fixture body-full");

    await setContext("dnd");
    const dnd = await send("dnd fixture");
    expect(dnd.routing.targets).toEqual(["activity-inbox"]);
    expect(dnd.activity.deliveries).toEqual([]);
    expect(ntfyFetch).toHaveBeenCalledTimes(1);

    const why10 = await fetch(
      `${address.url}/v1/activities/${away.activity.id}/why`,
      { headers: { Authorization: `Bearer ${config.ownerToken}` } },
    );
    expect(why10.status).toBe(200);
    const why10Body = (await why10.json()) as Record<string, unknown>;
    expect(why10Body).toMatchObject({
      activity_id: away.activity.id,
      targets: ["ntfy-mobile"],
      reasons: expect.arrayContaining([
        expect.stringMatching(/^约束：/),
        expect.stringMatching(/^偏好：/),
      ]),
    });
    expect(why10Body).not.toHaveProperty("presentation_by_target");
    expect(why10Body).not.toHaveProperty("channels");

    const why11 = await fetch(
      `${address.url}/v1/activities/${away.activity.id}/why`,
      {
        headers: {
          Authorization: `Bearer ${config.ownerToken}`,
          "Octoooo-Protocol-Version": "1.1.0",
        },
      },
    );
    expect(why11.status).toBe(200);
    expect(await why11.json()).toMatchObject({
      channels: ["ntfy-mobile"],
      targets: ["channel:ntfy-mobile"],
      presentation_by_target: { "channel:ntfy-mobile": "summary" },
      action_policy_by_target: { "channel:ntfy-mobile": "none" },
    });
  });
});
