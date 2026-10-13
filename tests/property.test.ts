import { deepStrictEqual } from "node:assert/strict";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  signCallback,
  signedCallbackUrl,
  verifyCallback,
  type CallbackChannel,
} from "../src/callbacks.js";
import {
  normalizeActivity11,
  projectActivityTo10,
  projectEventTo10,
  validateContractAtVersion,
} from "../src/contracts.js";
import type { Provider } from "../src/providers.js";
import {
  routeActivity,
  type RoutingActivityInput,
  type RoutingDeviceInput,
} from "../src/routing.js";
import {
  hashToken,
  parseScopes,
  secretsEqual,
  tokenMatchesHash,
} from "../src/security.js";
import {
  activityStatuses,
  deliveryStatuses,
  deviceScopes,
  type ContextMode,
  type PresentationCap,
} from "../src/types.js";

// ---------------------------------------------------------------------------
// 共享生成器与测试侧 oracle（独立复刻档位表，不引用 src 私有常量）
// ---------------------------------------------------------------------------

const presentationRank: Record<PresentationCap, number> = {
  silent: 0,
  summary: 1,
  full: 2,
};

const channelCapOracle: Record<string, PresentationCap> = {
  "web-surface": "full",
  "mac-notification": "summary",
  "ntfy-mobile": "summary",
  "activity-inbox": "silent",
};

const contextCapOracle: Record<ContextMode, PresentationCap> = {
  home: "full",
  away: "summary",
  dnd: "silent",
};

const channelIds = [
  "web-surface",
  "mac-notification",
  "ntfy-mobile",
  "activity-inbox",
] as const;

const arbUrgency = fc.constantFrom("low", "normal", "high", "critical");
const arbSensitivity = fc.constantFrom("low", "high");
const arbPresentationRequest = fc.constantFrom("silent", "summary", "full");
const arbPresentationCap = fc.constantFrom("silent", "summary", "full");
const arbContext = fc.constantFrom("home", "away", "dnd");

// 契约 date_time 格式：带毫秒与 Z 后缀的 ISO 字符串
const arbIsoDate: fc.Arbitrary<string> = fc
  .date({
    min: new Date("2020-01-01T00:00:00.000Z"),
    max: new Date("2030-01-01T00:00:00.000Z"),
  })
  .filter((value) => !Number.isNaN(value.getTime()))
  .map((value) => value.toISOString());

const arbUuid = fc.uuid();
const arbProviderId = fc.stringMatching(/^[a-z0-9][a-z0-9-]{1,20}$/);

// 契约数据的真实输入路径是 JSON.parse（HTTP body / fixture 文件），
// 不会产出 null-prototype 对象；fc.record 偶发把 null-prototype 作为边界值生成，
// 会使 ajv 内部的 fast-deep-equal 崩溃。统一做 JSON 往返，把生成值对齐真实输入域。
function jsonRoundTrip<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

// ---------------------------------------------------------------------------
// routeActivity 生成器
// ---------------------------------------------------------------------------

const arbRoutingActivity: fc.Arbitrary<RoutingActivityInput> = fc.record({
  urgency: arbUrgency,
  sensitivity: arbSensitivity,
  presentation_request: arbPresentationRequest,
  actions: fc.uniqueArray(
    fc.record({
      id: fc.stringMatching(/^[a-z0-9-]{1,16}$/),
      label: fc.string({ minLength: 1, maxLength: 40 }),
      kind: fc.constant("choice" as const),
    }),
    { selector: (action) => action.id, maxLength: 3 },
  ),
});

const arbRoutingDevice: fc.Arbitrary<RoutingDeviceInput> = fc.record({
  id: arbProviderId,
  target: fc.constantFrom("web-surface", "mac-notification"),
  scopes: fc.subarray([...deviceScopes]),
  revoked_at: fc.option(arbIsoDate, { nil: null }),
  presentation_cap: arbPresentationCap,
  auth_class: fc.constantFrom("weak", "strong"),
  occasion: fc.constantFrom("work", "life", "mixed"),
});

// 设备 id 唯一（Store 层主键语义）；空数组、缺 scope、已撤销均在覆盖范围内
const arbRoutingDevices: fc.Arbitrary<RoutingDeviceInput[]> = fc.uniqueArray(
  arbRoutingDevice,
  { selector: (device) => device.id, maxLength: 4 },
);

const arbProvider = (id: string): fc.Arbitrary<Provider> =>
  fc.record({
    id: fc.constant(id),
    owner: fc.constant("owner"),
    kind: fc.constant("computer" as const),
    always_on: fc.constant("yes" as const),
    input: fc.constant<string[]>([]),
    output: fc.subarray(["screen-large", "notification", "storage", "event"]),
    compute: fc.constant("limited" as const),
    integration_mode: fc.constantFrom(
      "native",
      "official-api",
      "bridge",
      "automation",
      "receiver-only",
      "hack",
      "TBD",
    ),
    integration_reliability: fc.constantFrom(
      "high",
      "medium",
      "low",
      "unverified",
      "TBD",
    ),
    allowlisted: fc.boolean(),
  });

// 每条通道的 Provider 可缺席，且字段全枚举扰动
const arbProviders: fc.Arbitrary<Provider[]> = fc
  .tuple(
    ...channelIds.map((id) => fc.option(arbProvider(id), { nil: undefined })),
  )
  .map((entries) => entries.filter((entry): entry is Provider => entry !== undefined));

// 默认拒绝场景：Provider 全部缺席或全部 allowlisted=false
const arbDeniedProviders: fc.Arbitrary<Provider[]> = fc
  .tuple(
    ...channelIds.map((id) =>
      fc.option(arbProvider(id).map((p) => ({ ...p, allowlisted: false })), {
        nil: undefined,
      }),
    ),
  )
  .map((entries) => entries.filter((entry): entry is Provider => entry !== undefined));

function deviceOfTarget(
  target: string,
  devices: readonly RoutingDeviceInput[],
): RoutingDeviceInput | undefined {
  if (!target.startsWith("device:")) return undefined;
  return devices.find((device) => device.id === target.slice("device:".length));
}

describe("routeActivity 属性", () => {
  it("已撤销或缺少 activity:view 的设备绝不出现在 targets", () => {
    fc.assert(
      fc.property(
        arbRoutingActivity,
        arbRoutingDevices,
        arbContext,
        arbProviders,
        (activity, devices, context, providers) => {
          const decision = routeActivity(activity, devices, context, providers);
          for (const target of decision.targets) {
            if (!target.startsWith("device:")) continue;
            const device = deviceOfTarget(target, devices);
            expect(device, `target ${target} 必须来自输入设备`).toBeDefined();
            if (device === undefined) return;
            expect(device.revoked_at).toBeNull();
            expect(device.scopes).toContain("activity:view");
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it("context=dnd 时 targets 只含 channel:activity-inbox", () => {
    fc.assert(
      fc.property(
        arbRoutingActivity,
        arbRoutingDevices,
        arbProviders,
        (activity, devices, providers) => {
          const decision = routeActivity(activity, devices, "dnd", providers);
          for (const target of decision.targets) {
            expect(target).toBe("channel:activity-inbox");
          }
          for (const channel of decision.channels) {
            expect(channel).toBe("activity-inbox");
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it("sensitivity=high 且弱认证或生活场合的设备 endpoint 封顶 summary", () => {
    fc.assert(
      fc.property(
        arbRoutingActivity,
        arbRoutingDevices,
        arbContext,
        arbProviders,
        (activity, devices, context, providers) => {
          fc.pre(activity.sensitivity === "high");
          const decision = routeActivity(activity, devices, context, providers);
          for (const target of decision.targets) {
            const device = deviceOfTarget(target, devices);
            if (device === undefined) continue;
            if (device.auth_class === "weak" || device.occasion === "life") {
              const presentation = decision.presentation_by_target[target];
              expect(
                presentationRank[presentation ?? "full"],
                `target ${target}（weak/life）不得高于 summary`,
              ).toBeLessThanOrEqual(presentationRank.summary);
            }
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it("任何 target 的 presentation 不超过请求、通道、context、设备 cap 的最小值", () => {
    fc.assert(
      fc.property(
        arbRoutingActivity,
        arbRoutingDevices,
        arbContext,
        arbProviders,
        (activity, devices, context, providers) => {
          const decision = routeActivity(activity, devices, context, providers);
          for (const target of decision.targets) {
            const presentation = decision.presentation_by_target[target];
            expect(presentation, `target ${target} 必须有 presentation`).toBeDefined();
            const caps: PresentationCap[] = [
              activity.presentation_request,
              contextCapOracle[context],
            ];
            const device = deviceOfTarget(target, devices);
            let channel: string;
            if (device !== undefined) {
              channel = device.target;
              caps.push(device.presentation_cap);
            } else {
              channel = target.slice("channel:".length);
            }
            const channelLimit = channelCapOracle[channel];
            expect(channelLimit, `未知通道 ${channel}`).toBeDefined();
            if (channelLimit === undefined) return;
            caps.push(channelLimit);
            const ceiling = Math.min(
              ...caps.map((cap) => presentationRank[cap]),
            );
            expect(presentationRank[presentation ?? "full"]).toBeLessThanOrEqual(
              ceiling,
            );
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it("确定性：同一输入两次调用结果深度相等", () => {
    fc.assert(
      fc.property(
        arbRoutingActivity,
        arbRoutingDevices,
        arbContext,
        arbProviders,
        (activity, devices, context, providers) => {
          const first = routeActivity(activity, devices, context, providers);
          const second = routeActivity(activity, devices, context, providers);
          deepStrictEqual(second, first);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("默认拒绝：无 allowlisted Provider 时 targets 为空或仅含 activity-inbox", () => {
    fc.assert(
      fc.property(
        arbRoutingActivity,
        arbRoutingDevices,
        arbContext,
        arbDeniedProviders,
        (activity, devices, context, providers) => {
          const decision = routeActivity(activity, devices, context, providers);
          for (const target of decision.targets) {
            expect(target).toBe("channel:activity-inbox");
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it("targets 无重复且两张映射表的键集合与 targets 一致", () => {
    fc.assert(
      fc.property(
        arbRoutingActivity,
        arbRoutingDevices,
        arbContext,
        arbProviders,
        (activity, devices, context, providers) => {
          const decision = routeActivity(activity, devices, context, providers);
          expect(new Set(decision.targets).size).toBe(decision.targets.length);
          const sortedTargets = [...decision.targets].sort();
          expect(
            Object.keys(decision.presentation_by_target).sort(),
          ).toEqual(sortedTargets);
          expect(
            Object.keys(decision.action_policy_by_target).sort(),
          ).toEqual(sortedTargets);
        },
      ),
      { numRuns: 200 },
    );
  });
});

// ---------------------------------------------------------------------------
// 契约投影生成器：在 1.1.0 合法样例形状上做字段扰动
// ---------------------------------------------------------------------------

const arbAction11 = fc.record({
  id: fc.stringMatching(/^[a-z0-9-]{1,32}$/),
  label: fc.string({ minLength: 1, maxLength: 40 }),
  kind: fc.constant("choice" as const),
});

// delivery 状态机约束：acknowledged 必有 acknowledged_at；
// unknown/pending/delivered/failed 必无；read/dismissed 两者皆可
const arbDelivery11 = fc
  .tuple(
    arbProviderId,
    fc.constantFrom(...deliveryStatuses),
    arbIsoDate,
    fc.option(arbIsoDate, { nil: null }),
  )
  .map(([surfaceId, status, updatedAt, maybeAck]) => ({
    surface_id: surfaceId,
    status,
    updated_at: updatedAt,
    acknowledged_at:
      status === "acknowledged"
        ? (maybeAck ?? updatedAt)
        : status === "read" || status === "dismissed"
          ? maybeAck
          : null,
  }));

// Activity 状态机约束：read 必有 read_at 且 dismissed_at 为 null；
// dismissed 必有 dismissed_at（read_at 任意）；unread 两者皆 null
const arbActivity11 = fc
  .tuple(
    arbUuid,
    arbUuid,
    fc.string({ minLength: 1, maxLength: 200 }),
    fc.string({ minLength: 1, maxLength: 200 }),
    arbProviderId,
    arbUrgency,
    arbSensitivity,
    arbPresentationRequest,
    fc.uniqueArray(arbAction11, {
      selector: (action) => action.id,
      maxLength: 3,
    }),
    fc.constantFrom(...activityStatuses),
    arbIsoDate,
    arbIsoDate,
    arbIsoDate,
    arbIsoDate,
    fc.boolean(),
    fc.uniqueArray(arbDelivery11, {
      selector: (delivery) => delivery.surface_id,
      maxLength: 3,
    }),
  )
  .map(
    ([
      id,
      correlationId,
      title,
      body,
      sourceId,
      urgency,
      sensitivity,
      presentationRequest,
      actions,
      status,
      createdAt,
      updatedAt,
      readAtRaw,
      dismissedAtRaw,
      keepReadAtWhenDismissed,
      deliveries,
    ]) => ({
      schema_version: "1.1.0",
      id,
      owner: "owner",
      correlation_id: correlationId,
      title,
      body,
      source: { id: sourceId, kind: "source" },
      urgency,
      sensitivity,
      presentation_request: presentationRequest,
      actions,
      status,
      created_at: createdAt,
      updated_at: updatedAt,
      read_at:
        status === "read" || (status === "dismissed" && keepReadAtWhenDismissed)
          ? readAtRaw
          : null,
      dismissed_at: status === "dismissed" ? dismissedAtRaw : null,
      deliveries,
    }),
  )
  .map(jsonRoundTrip);

const arbInlinePayload = (data: unknown): Record<string, unknown> => ({
  kind: "inline",
  payload_version: "1.0.0",
  content_type: "application/json",
  data,
});

// activity.created / activity.updated：subject.id 与 correlation_id 对齐语义约束
const arbActivityWriteEvent11 = fc
  .tuple(
    arbActivity11,
    fc.constantFrom("activity.created", "activity.updated"),
    arbUuid,
    arbIsoDate,
  )
  .map(([activity, type, eventId, occurredAt]) => ({
    schema_version: "1.1.0",
    event_id: eventId,
    correlation_id: activity.correlation_id,
    type,
    occurred_at: occurredAt,
    source: { id: "webhook", kind: "source" },
    subject: { kind: "activity", id: activity.id },
    security: {
      source_trust: "owner",
      action_risk: "L1",
      side_effect_allowed: false,
    },
    payload: arbInlinePayload(activity),
  }))
  .map(jsonRoundTrip);

// activity.delivered：覆盖 read/dismissed 状态的 delivery 投影路径
const arbDeliveryEvent11 = fc
  .tuple(
    arbUuid,
    arbUuid,
    arbProviderId,
    fc.constantFrom(...deliveryStatuses),
    arbIsoDate,
    arbIsoDate,
  )
  .map(([eventId, activityId, surfaceId, status, occurredAt, correlationSeed]) => ({
    schema_version: "1.1.0",
    event_id: eventId,
    correlation_id: correlationSeed,
    type: "activity.delivered",
    occurred_at: occurredAt,
    source: { id: "webhook", kind: "source" },
    subject: { kind: "activity", id: activityId },
    security: {
      source_trust: "owner",
      action_risk: "L1",
      side_effect_allowed: false,
    },
    payload: arbInlinePayload({
      activity_id: activityId,
      surface_id: surfaceId,
      status,
    }),
  }))
  .map(jsonRoundTrip);

describe("契约投影属性", () => {
  it("projectActivityTo10：合法 1.1 Activity 投影后必通过 1.0.0 schema", () => {
    fc.assert(
      fc.property(arbActivity11, (activity) => {
        fc.pre(validateContractAtVersion("activity", "1.1.0", activity).valid);
        const projected = projectActivityTo10(activity);
        const result = validateContractAtVersion("activity", "1.0.0", projected);
        expect(
          result.valid,
          `投影后必须合法：${JSON.stringify(result.errors)}`,
        ).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("projectEventTo10：合法 1.1 事件投影后必通过 1.0.0 schema", () => {
    fc.assert(
      fc.property(
        fc.oneof(arbActivityWriteEvent11, arbDeliveryEvent11),
        (event) => {
          fc.pre(
            validateContractAtVersion("event-envelope", "1.1.0", event).valid,
          );
          const projected = projectEventTo10(event);
          const result = validateContractAtVersion(
            "event-envelope",
            "1.0.0",
            projected,
          );
          expect(
            result.valid,
            `投影后必须合法：${JSON.stringify(result.errors)}`,
          ).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("normalizeActivity11 幂等：应用两次等于应用一次", () => {
    fc.assert(
      fc.property(fc.anything({ maxDepth: 4 }), (input) => {
        const once = normalizeActivity11(input);
        const twice = normalizeActivity11(once);
        expect(twice).toEqual(once);
      }),
      { numRuns: 200 },
    );
  });

  it("normalizeActivity11 只补缺省，不改写已有字段", () => {
    fc.assert(
      fc.property(
        fc.record({
          urgency: arbUrgency,
          sensitivity: arbSensitivity,
          presentation_request: arbPresentationRequest,
          actions: fc.array(fc.jsonValue(), { maxLength: 3 }),
        }),
        fc.dictionary(
          fc.string({ minLength: 1, maxLength: 8 }),
          fc.jsonValue(),
          { maxKeys: 3 },
        ),
        (fields, extras) => {
          const input = { ...extras, ...fields };
          expect(normalizeActivity11(input)).toEqual(input);
        },
      ),
      { numRuns: 100 },
    );
  });
});

// ---------------------------------------------------------------------------
// 回调签名生成器与属性
// ---------------------------------------------------------------------------

const arbSecret = fc.string({ minLength: 1, maxLength: 128 });
const arbChannel: fc.Arbitrary<CallbackChannel> = fc.constantFrom("mac", "ntfy");
const arbHexSignature = fc.stringMatching(/^[a-f0-9]{64}$/);

describe("回调签名属性", () => {
  it("sign→verify 往返成功", () => {
    fc.assert(
      fc.property(
        arbSecret,
        arbChannel,
        arbUuid,
        (secret, channel, activityId) => {
          const signature = signCallback(secret, channel, activityId);
          expect(verifyCallback(secret, channel, activityId, signature)).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("篡改 activityId 或渠道的签名必须被拒", () => {
    fc.assert(
      fc.property(
        arbSecret,
        arbChannel,
        arbUuid,
        arbUuid,
        (secret, channel, activityId, otherActivityId) => {
          fc.pre(activityId !== otherActivityId);
          const signature = signCallback(secret, channel, activityId);
          expect(
            verifyCallback(secret, channel, otherActivityId, signature),
          ).toBe(false);
          const otherChannel: CallbackChannel = channel === "mac" ? "ntfy" : "mac";
          expect(
            verifyCallback(secret, otherChannel, activityId, signature),
          ).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("与真签名不同的 64 位十六进制串必须被拒", () => {
    fc.assert(
      fc.property(
        arbSecret,
        arbChannel,
        arbUuid,
        arbHexSignature,
        (secret, channel, activityId, forged) => {
          const real = signCallback(secret, channel, activityId);
          fc.pre(forged !== real);
          expect(verifyCallback(secret, channel, activityId, forged)).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("错误 secret 必须被拒", () => {
    fc.assert(
      fc.property(
        arbSecret,
        arbSecret,
        arbChannel,
        arbUuid,
        (secret, wrongSecret, channel, activityId) => {
          fc.pre(secret !== wrongSecret);
          const signature = signCallback(secret, channel, activityId);
          expect(
            verifyCallback(wrongSecret, channel, activityId, signature),
          ).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("signedCallbackUrl 解析回 channel/activityId/signature 后 verify 成功", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(
          "http://127.0.0.1:8787",
          "https://gateway.example.com",
          "https://gateway.example.com/",
          "https://gateway.example.com/base/",
        ),
        arbSecret,
        arbChannel,
        arbUuid,
        (baseUrl, secret, channel, activityId) => {
          const url = new URL(
            signedCallbackUrl(baseUrl, secret, channel, activityId),
          );
          const segments = url.pathname.split("/").filter(Boolean);
          const signature = segments.at(-1);
          const parsedActivityId = segments.at(-2);
          const parsedChannel = segments.at(-3);
          expect(parsedChannel).toBe(channel);
          expect(parsedActivityId).toBe(activityId);
          expect(signature).toBeDefined();
          if (
            parsedChannel === undefined ||
            parsedActivityId === undefined ||
            signature === undefined
          ) {
            return;
          }
          expect(
            verifyCallback(
              secret,
              parsedChannel as CallbackChannel,
              parsedActivityId,
              signature,
            ),
          ).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });
});

// ---------------------------------------------------------------------------
// security 属性
// ---------------------------------------------------------------------------

describe("security 属性", () => {
  it("hashToken→tokenMatchesHash 往返成功", () => {
    fc.assert(
      fc.property(fc.string(), (token) => {
        expect(tokenMatchesHash(token, hashToken(token))).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("不同 token 不匹配他人哈希", () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (token, otherToken) => {
        fc.pre(token !== otherToken);
        expect(tokenMatchesHash(otherToken, hashToken(token))).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("非 64 位小写十六进制的 expectedHash 一律不匹配", () => {
    fc.assert(
      fc.property(
        fc.string(),
        fc.oneof(
          fc.string({ maxLength: 63 }),
          fc
            .stringMatching(/^[a-f0-9]{64}$/)
            .map((value) => value.toUpperCase())
            .filter((value) => !/^[a-f0-9]{64}$/.test(value)),
          fc.stringMatching(/^[a-f0-9]{65}$/),
          fc.stringMatching(/^[g-z0-9]{64}$/),
        ),
        (token, malformedHash) => {
          expect(tokenMatchesHash(token, malformedHash)).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it("secretsEqual：相同串相等、不同串不等", () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (left, right) => {
        expect(secretsEqual(left, left)).toBe(true);
        fc.pre(left !== right);
        expect(secretsEqual(left, right)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("parseScopes：合法非空数组返回保序去重的字符串数组", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...deviceScopes), {
          minLength: 1,
          maxLength: 8,
        }),
        (input) => {
          const result = parseScopes(input);
          for (const scope of result) expect(typeof scope).toBe("string");
          expect(result).toEqual([...new Set(input)]);
        },
      ),
      { numRuns: 100 },
    );
  });

  // 读实现后确认的真实契约：parseScopes 对非法输入是抛错的，
  // 因此性质改为「要么抛出 Error，要么返回合法的 DeviceScope 数组」，不存在第三种结果。
  it("parseScopes：任意输入要么抛出业务异常，要么返回合法 scope 数组", () => {
    fc.assert(
      fc.property(fc.anything({ maxDepth: 3 }), (input) => {
        let result: unknown;
        try {
          result = parseScopes(input);
        } catch (error) {
          expect(error).toBeInstanceOf(Error);
          return;
        }
        expect(Array.isArray(result)).toBe(true);
        if (!Array.isArray(result)) return;
        expect(result.length).toBeGreaterThan(0);
        expect(new Set(result).size).toBe(result.length);
        for (const scope of result) {
          expect(deviceScopes).toContain(scope);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("parseScopes：空数组、非数组、含未知权限一律拒绝", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.constant([]),
          fc.jsonValue().filter((value) => !Array.isArray(value)),
          fc
            .array(
              fc.oneof(fc.constantFrom(...deviceScopes), fc.string()),
              { minLength: 1, maxLength: 6 },
            )
            .filter((items) =>
              items.some(
                (item) =>
                  !(deviceScopes as readonly string[]).includes(item),
              ),
            ),
        ),
        (input) => {
          expect(() => parseScopes(input)).toThrow();
        },
      ),
      { numRuns: 200 },
    );
  });
});
