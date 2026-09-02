import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { contractNames, validateContract } from "../src/contracts.js";

const now = new Date().toISOString();
const eventCorrelationId = randomUUID();

const validContracts = {
  "provider-inventory": {
    schema_version: "1.0.0",
    providers: [
      {
        id: "web-surface",
        owner: "owner",
        kind: "computer",
        always_on: "no",
        input: ["touch", "keyboard"],
        output: ["screen-large"],
        compute: "limited",
        integration_mode: "native",
        integration_reliability: "high",
        allowlisted: true,
      },
    ],
  },
  activity: {
    schema_version: "1.0.0",
    id: randomUUID(),
    owner: "owner",
    correlation_id: randomUUID(),
    title: "测试事项",
    body: "只在测试端显示",
    status: "unread",
    created_at: now,
    updated_at: now,
    read_at: null,
    dismissed_at: null,
    deliveries: [
      {
        surface_id: "web-surface",
        status: "delivered",
        updated_at: now,
        acknowledged_at: null,
      },
    ],
  },
  "event-envelope": {
    schema_version: "1.0.0",
    event_id: randomUUID(),
    correlation_id: eventCorrelationId,
    type: "activity.created",
    occurred_at: now,
    source: { id: "test-source", kind: "source" },
    subject: { kind: "activity", id: "00000000-0000-4000-8000-000000000001" },
    security: {
      source_trust: "owner",
      action_risk: "L1",
      side_effect_allowed: false,
    },
    payload: {
      kind: "inline",
      payload_version: "1.0.0",
      content_type: "application/json",
      data: {
        schema_version: "1.0.0",
        id: "00000000-0000-4000-8000-000000000001",
        owner: "owner",
        correlation_id: eventCorrelationId,
        title: "测试事项",
        body: "契约载荷",
        status: "unread",
        created_at: now,
        updated_at: now,
        read_at: null,
        dismissed_at: null,
        deliveries: [],
      },
    },
  },
} satisfies Record<(typeof contractNames)[number], unknown>;

describe("核心契约", () => {
  for (const name of contractNames) {
    it(`${name} 接受合法 v1 实例`, () => {
      expect(validateContract(name, validContracts[name])).toEqual({
        valid: true,
        errors: [],
      });
    });

    it(`${name} 拒绝未知版本`, () => {
      const invalid = { ...validContracts[name], schema_version: "2.0.0" };
      expect(validateContract(name, invalid).valid).toBe(false);
    });

    it(`${name} 拒绝未声明字段`, () => {
      const invalid = { ...validContracts[name], unexpected: true };
      expect(validateContract(name, invalid).valid).toBe(false);
    });
  }

  it("Provider 默认拒绝语义要求显式 allowlisted", () => {
    const provider = validContracts["provider-inventory"].providers[0];
    const invalid = {
      ...validContracts["provider-inventory"],
      providers: [{ ...provider, allowlisted: undefined }],
    };
    expect(validateContract("provider-inventory", invalid).valid).toBe(false);
  });

  it("事件信封要求安全元数据", () => {
    const invalid = Object.fromEntries(
      Object.entries(validContracts["event-envelope"]).filter(
        ([key]) => key !== "security",
      ),
    );
    expect(validateContract("event-envelope", invalid).valid).toBe(false);
  });

  it("事件信封拒绝 payload correlation_id 与信封不一致", () => {
    const envelope = validContracts["event-envelope"];
    const invalid = {
      ...envelope,
      payload: {
        ...envelope.payload,
        data: {
          ...envelope.payload.data,
          correlation_id: randomUUID(),
        },
      },
    };
    const result = validateContract("event-envelope", invalid);
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ keyword: "correlationMatchesEnvelope" }),
      ]),
    );
  });

  it("receiver-only acknowledged 可独立于 Activity read", () => {
    const value = {
      ...validContracts.activity,
      status: "unread",
      deliveries: [
        {
          surface_id: "ntfy-mobile",
          status: "acknowledged",
          updated_at: now,
          acknowledged_at: now,
        },
      ],
    };
    expect(validateContract("activity", value).valid).toBe(true);
    expect(value.status).toBe("unread");
  });

  it("弱认证 Surface 不能声明副作用或高风险动作", () => {
    const invalid = {
      ...validContracts["event-envelope"],
      source: { id: "tab5-desk", kind: "surface" },
      security: {
        source_trust: "paired",
        action_risk: "L2",
        side_effect_allowed: true,
      },
    };
    expect(validateContract("event-envelope", invalid).valid).toBe(false);
  });

  it("Surface 不能伪报 owner trust 或批准配对", () => {
    const invalid = {
      ...validContracts["event-envelope"],
      type: "pairing.approved",
      source: { id: "tab5-desk", kind: "surface" },
      subject: { kind: "device", id: "tab5-desk" },
      security: {
        source_trust: "owner",
        action_risk: "L1",
        side_effect_allowed: false,
      },
      payload: {
        kind: "inline",
        payload_version: "1.0.0",
        content_type: "application/json",
        data: {
          device_id: "tab5-desk",
          role: "surface",
          target: "web-surface",
          scopes: ["activity:view"],
          approved_by: "owner",
        },
      },
    };
    expect(validateContract("event-envelope", invalid).valid).toBe(false);
  });

  it("device.revoked 与 device.token_rotated 要求 owner 审计且 subject 对齐 device_id", () => {
    const deviceId = "web-surface";
    const revoked = {
      ...validContracts["event-envelope"],
      type: "device.revoked",
      source: { id: "owner", kind: "owner" },
      subject: { kind: "device", id: deviceId },
      security: {
        source_trust: "owner",
        action_risk: "L2",
        side_effect_allowed: true,
      },
      payload: {
        kind: "inline",
        payload_version: "1.0.0",
        content_type: "application/json",
        data: {
          device_id: deviceId,
          action: "revoke",
          owner: "owner",
          revoked_at: now,
        },
      },
    };
    expect(validateContract("event-envelope", revoked).valid).toBe(true);

    const rotated = {
      ...revoked,
      type: "device.token_rotated",
      payload: {
        ...revoked.payload,
        data: {
          device_id: deviceId,
          action: "rotate",
          owner: "owner",
          rotated_at: now,
        },
      },
    };
    expect(validateContract("event-envelope", rotated).valid).toBe(true);

    const mismatched = {
      ...revoked,
      subject: { kind: "device", id: "other-device" },
    };
    expect(validateContract("event-envelope", mismatched).valid).toBe(false);

    const leaked = {
      ...rotated,
      payload: {
        ...rotated.payload,
        data: {
          device_id: deviceId,
          action: "rotate",
          owner: "owner",
          rotated_at: now,
          token: "plaintext-token",
        },
      },
    };
    expect(validateContract("event-envelope", leaked).valid).toBe(false);
  });

  it("不可信来源不能声明副作用", () => {
    const invalid = {
      ...validContracts["event-envelope"],
      security: {
        source_trust: "untrusted",
        action_risk: "L0",
        side_effect_allowed: true,
      },
    };
    expect(validateContract("event-envelope", invalid).valid).toBe(false);
  });

  it("引用载荷拒绝本地文件 URI", () => {
    const invalid = {
      ...validContracts["event-envelope"],
      payload: {
        kind: "reference",
        payload_version: "1.0.0",
        content_type: "text/plain",
        uri: "file:///tmp/secret",
        sha256: "a".repeat(64),
      },
    };
    expect(validateContract("event-envelope", invalid).valid).toBe(false);
  });

  it("Provider id 与 delivery surface_id 必须分别唯一", () => {
    const provider = validContracts["provider-inventory"].providers[0];
    expect(
      validateContract("provider-inventory", {
        ...validContracts["provider-inventory"],
        providers: [provider, { ...provider, allowlisted: false }],
      }).valid,
    ).toBe(false);

    const delivery = validContracts.activity.deliveries[0];
    expect(
      validateContract("activity", {
        ...validContracts.activity,
        deliveries: [delivery, { ...delivery, status: "unknown" }],
      }).valid,
    ).toBe(false);
  });

  it("Activity 状态与时间戳必须一致", () => {
    expect(
      validateContract("activity", {
        ...validContracts.activity,
        status: "read",
        read_at: null,
      }).valid,
    ).toBe(false);
    expect(
      validateContract("activity", {
        ...validContracts.activity,
        status: "unread",
        read_at: now,
      }).valid,
    ).toBe(false);
  });

  it("事件 type 必须携带对应目标与 payload，且二者 id 一致", () => {
    const base = validContracts["event-envelope"];
    expect(
      validateContract("event-envelope", {
        ...base,
        type: "activity.read",
        payload: {
          kind: "inline",
          payload_version: "1.0.0",
          content_type: "application/json",
          data: null,
        },
      }).valid,
    ).toBe(false);
    expect(
      validateContract("event-envelope", {
        ...base,
        subject: { kind: "activity", id: "00000000-0000-4000-8000-000000000009" },
      }).valid,
    ).toBe(false);
  });
});
