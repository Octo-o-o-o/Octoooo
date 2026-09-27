import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "../src/test-support/fs-fixtures.js";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import {
  contractNames,
  normalizeActivity11,
  projectEventTo10,
  validateActivityAgainstInventory,
  validateContract,
  validateContractAtVersion,
} from "../src/contracts.js";

const now = new Date().toISOString();
const eventCorrelationId = randomUUID();

describe("frozen 1.0 contract and current quota scopes", () => {
  it.each([
    ["activity", "d25ed012c7ef32ab6a8e9abc7163f5c3de7fcd1871c2ca082cd5f83e2a5d90fc"],
    ["event-envelope", "9c6771bbb8b18712f2c97857ae9959ab5ada532872be509a330c7a0c9c508a77"],
    ["provider-inventory", "07c4c801be4559880295763a8043d580b3dcec106cc232724ca6936369113279"],
  ])("%s preserves the frozen bytes", (name, expected) => {
    const bytes = readFileSync(join(process.cwd(), `docs/contracts/history/${name}.1.0.0.schema.json`));
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(expected);
  });
  it("quota:view is a current scope, projected out for the frozen 1.0 event", () => {
    const event = {
      schema_version: "1.1.0", event_id: randomUUID(), correlation_id: randomUUID(), type: "pairing.approved", occurred_at: now,
      source: { id: "owner", kind: "owner" }, subject: { kind: "device", id: "quota-phone" },
      security: { source_trust: "owner", action_risk: "L2", side_effect_allowed: true },
      payload: { kind: "inline", payload_version: "1.0.0", content_type: "application/json", data: {
        device_id: "quota-phone", role: "surface", target: "web-surface", scopes: ["activity:view", "quota:view"], approved_by: "owner",
      } },
    };
    expect(validateContractAtVersion("event-envelope", "1.1.0", event).valid).toBe(true);
    expect(validateContractAtVersion("event-envelope", "1.0.0", { ...event, schema_version: "1.0.0" }).valid).toBe(false);
    const projected = projectEventTo10(event);
    expect(validateContractAtVersion("event-envelope", "1.0.0", projected).valid).toBe(true);
    expect(JSON.stringify(projected)).not.toContain("quota:view");
    expect(event.payload.data.scopes).toContain("quota:view");
  });
});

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
  quota: {
    schema_version: "1.1.0",
    generated_at: now,
    sampler: {
      configured: true,
      interval_ms: 300_000,
      last_attempt_at: now,
      last_success_at: now,
      last_error: null,
    },
    accounts: [
      {
        provider: "codex",
        account: "x@y.z",
        label: "codex · plus",
        windows: [
          {
            key: "primary",
            title: null,
            window_minutes: 300,
            used_percent: 100,
            resets_at: "2026-09-18T00:46:47Z",
            reset_description: "tomorrow, 1:01 AM",
            confidence: "exact",
            sampled_at: now,
            received_at: now,
            stale: false,
          },
          {
            key: "extra:codex-base-model-inference",
            title: "gpt-reserve",
            window_minutes: 10080,
            used_percent: 15,
            resets_at: null,
            reset_description: null,
            confidence: "exact",
            sampled_at: now,
            received_at: now,
            stale: true,
          },
        ],
      },
    ],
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

function loadFixture(relative: string): unknown {
  return JSON.parse(
    readFileSync(join(import.meta.dirname, "fixtures/contracts", relative), "utf8"),
  ) as unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function inventorySnapshot(
  allowlistedId: string,
  extras: Array<{ id: string; allowlisted: boolean }> = [],
): Record<string, unknown> {
  const provider = (id: string, allowlisted: boolean): Record<string, unknown> => ({
    id,
    owner: "owner",
    kind: "cloud",
    always_on: "yes",
    input: ["event"],
    output: ["event"],
    compute: "limited",
    integration_mode: "native",
    integration_reliability: "high",
    allowlisted,
  });
  return {
    schema_version: "1.1.0",
    providers: [
      provider(allowlistedId, true),
      ...extras.map((entry) => provider(entry.id, entry.allowlisted)),
    ],
  };
}

function activity11WithSource(sourceId: string): Record<string, unknown> {
  const defaults = loadFixture("1.1.0/activity-defaults.json");
  if (!isRecord(defaults)) throw new Error("activity-defaults fixture 不是对象");
  return {
    ...defaults,
    source: { id: sourceId, kind: "source" },
  };
}

describe("S1 双版本契约", () => {
  it("activity-1.0.0-unread：1.0 绿且 1.1 因 schema_version 红", () => {
    const value = loadFixture("1.0.0/activity-unread.json");
    expect(validateContractAtVersion("activity", "1.0.0", value).valid).toBe(true);
    expect(validateContractAtVersion("activity", "1.1.0", value).valid).toBe(false);
    expect(validateContract("activity", value).valid).toBe(true);
  });

  it("activity-1.1.0-defaults oracle: 无 normalizer 红、normalize 精确四缺省后绿", () => {
    const input = loadFixture("1.1.0/activity-defaults.json");
    expect(validateContractAtVersion("activity", "1.1.0", input).valid).toBe(false);
    const normalized = normalizeActivity11(input);
    if (!isRecord(normalized)) throw new Error("normalizeActivity11 应返回对象");
    expect(normalized.urgency).toBe("normal");
    expect(normalized.sensitivity).toBe("high");
    expect(normalized.presentation_request).toBe("full");
    expect(Array.isArray(normalized.actions) && normalized.actions.length === 0).toBe(true);
    expect(normalized.schema_version).toBe("1.1.0");
    expect(validateContractAtVersion("activity", "1.1.0", normalized).valid).toBe(true);
  });

  it("normalizeActivity11 不发明 source、不把 1.0.0 升成 1.1.0", () => {
    const unread = loadFixture("1.0.0/activity-unread.json");
    const normalized = normalizeActivity11(unread);
    if (!isRecord(normalized)) throw new Error("normalizeActivity11 应返回对象");
    expect(normalized.schema_version).toBe("1.0.0");
    expect(normalized).not.toHaveProperty("source");
  });

  it("activity-1.1.0-summary-high-sens-actions 1.1 绿", () => {
    const value = loadFixture("1.1.0/activity-summary-high-sens-actions.json");
    expect(validateContractAtVersion("activity", "1.1.0", value).valid).toBe(true);
  });

  it("activity-1.1.0-status-acknowledged 1.1 红（D2=A）", () => {
    const value = loadFixture("1.1.0/activity-status-acknowledged.json");
    expect(validateContractAtVersion("activity", "1.1.0", value).valid).toBe(false);
  });

  it("inventory oracle: allowlisted source 绿且未 allowlist 语法绿语义红", () => {
    const allowlistedId = `src-oracle-${randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const snapshotA = inventorySnapshot(allowlistedId, [
      { id: `src-blocked-${randomUUID().replaceAll("-", "").slice(0, 8)}`, allowlisted: false },
    ]);
    const allowed = activity11WithSource(allowlistedId);
    expect(validateActivityAgainstInventory(allowed, snapshotA).valid).toBe(true);

    const absentId = `src-absent-${randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const notAllowlisted = activity11WithSource(absentId);
    const normalized = normalizeActivity11(notAllowlisted);
    expect(validateContractAtVersion("activity", "1.1.0", normalized).valid).toBe(true);
    const againstInventory = validateActivityAgainstInventory(notAllowlisted, snapshotA);
    expect(againstInventory.valid).toBe(false);
    expect(againstInventory.errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ keyword: "sourceNotAllowlisted" })]),
    );
  });

  it("activity-1.1.0-duplicate-action-ids：semantic uniqueBy 必须红", () => {
    const value = loadFixture("1.1.0/activity-duplicate-action-ids.json");
    const result = validateContractAtVersion("activity", "1.1.0", value);
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ keyword: "uniqueBy" })]),
    );
  });

  it("activity-1.0.0-extra-key 1.0 红", () => {
    const value = loadFixture("1.0.0/activity-extra-key.json");
    expect(validateContractAtVersion("activity", "1.0.0", value).valid).toBe(false);
  });

  it("activity-1.1.0-on-1.0-validator 带新字段用 1.0 校验器红", () => {
    const value = loadFixture("1.1.0/activity-summary-high-sens-actions.json");
    expect(validateContractAtVersion("activity", "1.0.0", value).valid).toBe(false);
  });

  it("delivery-1.1.0-read-keeps-acknowledged_at 1.1 绿", () => {
    const value = loadFixture("1.1.0/delivery-read-keeps-acknowledged_at.json");
    expect(validateContractAtVersion("activity", "1.1.0", value).valid).toBe(true);
  });

  it("delivery-1.1.0-read-without-ack 1.1 绿", () => {
    const value = loadFixture("1.1.0/delivery-read-without-ack.json");
    expect(validateContractAtVersion("activity", "1.1.0", value).valid).toBe(true);
  });

  it("delivery-1.1.0-dismissed-keeps-acknowledged_at C2-P2-1 正例 1.1 绿", () => {
    const value = loadFixture("1.1.0/delivery-dismissed-keeps-acknowledged_at.json");
    expect(validateContractAtVersion("activity", "1.1.0", value).valid).toBe(true);
  });

  it("delivery-1.1.0-delivered-with-acknowledged_at 1.1 红", () => {
    const value = loadFixture("1.1.0/delivery-delivered-with-acknowledged_at.json");
    expect(validateContractAtVersion("activity", "1.1.0", value).valid).toBe(false);
  });

  it("delivery-1.0.0-read-with-acknowledged_at 1.0 红", () => {
    const value = loadFixture("1.0.0/delivery-read-with-acknowledged_at.json");
    expect(validateContractAtVersion("activity", "1.0.0", value).valid).toBe(false);
  });

  it("event-routing-decided-1.1.0 1.1 绿", () => {
    const value = loadFixture("1.1.0/event-routing-decided.json");
    expect(validateContractAtVersion("event-envelope", "1.1.0", value).valid).toBe(true);
  });

  it("event-routing-decided-1.1.0-keyset-mismatch semantic 红", () => {
    const value = loadFixture("1.1.0/event-routing-decided-keyset-mismatch.json");
    const result = validateContractAtVersion("event-envelope", "1.1.0", value);
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ keyword: "keysetEqualsTargets" })]),
    );
  });

  it("event-decision-drafted-1.1.0 side_effect_allowed=false 1.1 绿", () => {
    const value = loadFixture("1.1.0/event-decision-drafted.json");
    expect(validateContractAtVersion("event-envelope", "1.1.0", value).valid).toBe(true);
  });

  it("event-decision-drafted-1.1.0-side-effect-true 红", () => {
    const value = loadFixture("1.1.0/event-decision-drafted-side-effect-true.json");
    expect(validateContractAtVersion("event-envelope", "1.1.0", value).valid).toBe(false);
  });

  it("event-activity-acknowledged-1.1.0 红（类型已删）", () => {
    const value = loadFixture("1.1.0/event-activity-acknowledged.json");
    expect(validateContractAtVersion("event-envelope", "1.1.0", value).valid).toBe(false);
  });

  it("1.0 历史仍接受 activity.acknowledged 与旧 routing 三字段", () => {
    expect(
      validateContractAtVersion(
        "event-envelope",
        "1.0.0",
        loadFixture("1.0.0/event-activity-acknowledged.json"),
      ).valid,
    ).toBe(true);
    expect(
      validateContractAtVersion(
        "event-envelope",
        "1.0.0",
        loadFixture("1.0.0/event-routing-decided.json"),
      ).valid,
    ).toBe(true);
  });

  it("1.1 拒绝旧 routing 三字段", () => {
    const legacy = loadFixture("1.0.0/event-routing-decided.json");
    if (!isRecord(legacy)) throw new Error("routing fixture 不是对象");
    const as11 = { ...legacy, schema_version: "1.1.0" };
    expect(validateContractAtVersion("event-envelope", "1.1.0", as11).valid).toBe(false);
  });

  it("actions-kind-tool 与 http-exec 红", () => {
    expect(
      validateContractAtVersion(
        "activity",
        "1.1.0",
        loadFixture("1.1.0/activity-actions-kind-tool.json"),
      ).valid,
    ).toBe(false);
    expect(
      validateContractAtVersion(
        "activity",
        "1.1.0",
        loadFixture("1.1.0/activity-actions-kind-http-exec.json"),
      ).valid,
    ).toBe(false);
  });

  it("inventory-1.1.0-devices-yaml 1.1 绿", () => {
    const yaml = parseYaml(readFileSync(join(process.cwd(), "devices.yaml"), "utf8")) as unknown;
    expect(validateContractAtVersion("provider-inventory", "1.1.0", yaml).valid).toBe(true);
    expect(validateContract("provider-inventory", yaml).valid).toBe(true);
  });

  it("inventory 双向半升版均失败、1.1 配对成功", () => {
    const yaml11 = parseYaml(readFileSync(join(process.cwd(), "devices.yaml"), "utf8")) as unknown;
    if (!isRecord(yaml11)) throw new Error("devices.yaml 不是对象");
    const yaml10 = { ...yaml11, schema_version: "1.0.0" };
    expect(validateContractAtVersion("provider-inventory", "1.1.0", yaml10).valid).toBe(false);
    expect(validateContractAtVersion("provider-inventory", "1.0.0", yaml11).valid).toBe(false);
    expect(validateContractAtVersion("provider-inventory", "1.1.0", yaml11).valid).toBe(true);
    expect(validateContractAtVersion("provider-inventory", "1.0.0", yaml10).valid).toBe(true);
  });

  it("未知 schema_version 2.0.0 红", () => {
    const unread = loadFixture("1.0.0/activity-unread.json");
    if (!isRecord(unread)) throw new Error("unread fixture 不是对象");
    expect(validateContract("activity", { ...unread, schema_version: "2.0.0" }).valid).toBe(false);
  });

  it("weak-channel-action-policy-execute 红", () => {
    const value = loadFixture("1.1.0/event-routing-execute-policy.json");
    expect(validateContractAtVersion("event-envelope", "1.1.0", value).valid).toBe(false);
  });
});

describe("voice-assistant 契约增量", () => {
  it("§8 记录 HTTP 文本入口与 speech 字段", () => {
    const text = readFileSync(join(process.cwd(), "docs/contracts/voice-assistant.md"), "utf8");
    expect(text).toContain("2026-09-16");
    expect(text).toContain("POST /v1/assistant/turns");
    expect(text).toContain("POST /v1/assistant/confirmations");
    expect(text).toMatch(/`speech`/);
    expect(text).toContain("每台设备每分钟最多 30 轮");
    expect(text).toContain("usage.overview");
  });
});
