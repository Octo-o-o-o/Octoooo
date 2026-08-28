import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { contractNames, validateContract } from "../src/contracts.js";

const now = new Date().toISOString();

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
        integration: { mode: "native", reliability: "high" },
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
    deliveries: [
      {
        surface_id: "web-surface",
        status: "delivered",
        updated_at: now,
      },
    ],
  },
  "event-envelope": {
    schema_version: "1.0.0",
    event_id: randomUUID(),
    correlation_id: randomUUID(),
    type: "activity.created",
    occurred_at: now,
    source: { id: "test-source", kind: "source" },
    security: {
      source_trust: "owner",
      action_risk: "L1",
      side_effect_allowed: false,
    },
    payload: {
      kind: "inline",
      content_type: "application/json",
      data: { title: "测试事项" },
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
        content_type: "text/plain",
        uri: "file:///tmp/secret",
      },
    };
    expect(validateContract("event-envelope", invalid).valid).toBe(false);
  });
});
