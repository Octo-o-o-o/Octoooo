import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  SENSITIVE_SUMMARY_TITLE,
  SUMMARY_BODY,
  activityForPresentation,
  eventForPresentation,
} from "../src/presentation.js";
import type { Activity, EventEnvelope } from "../src/types.js";

function makeActivity(overrides: Partial<Activity> = {}): Activity {
  return {
    schema_version: "1.1.0",
    id: randomUUID(),
    owner: "owner",
    correlation_id: randomUUID(),
    title: "私密标题",
    body: "私密正文",
    source: { id: "webhook", kind: "source" },
    urgency: "normal",
    sensitivity: "low",
    presentation_request: "full",
    actions: [{ id: "snooze", label: "稍后再看", kind: "choice" }],
    status: "unread",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    read_at: null,
    dismissed_at: null,
    deliveries: [],
    ...overrides,
  };
}

function makeEvent(data: unknown): EventEnvelope {
  return {
    schema_version: "1.1.0",
    event_id: randomUUID(),
    correlation_id: randomUUID(),
    type: "activity.created",
    occurred_at: new Date().toISOString(),
    source: { id: "webhook", kind: "source" },
    subject: { kind: "activity", id: randomUUID() },
    security: {
      source_trust: "owner",
      action_risk: "L1",
      side_effect_allowed: false,
    },
    payload: {
      kind: "inline",
      payload_version: "1.0.0",
      content_type: "application/json",
      data,
    },
  };
}

describe("呈现投影", () => {
  it("full 档原样返回，不做任何替换", () => {
    const activity = makeActivity({ sensitivity: "high" });
    expect(activityForPresentation(activity, "full")).toBe(activity);
    const event = makeEvent({ title: "t", body: "b", sensitivity: "high" });
    expect(eventForPresentation(event, "full")).toBe(event);
  });

  it("summary 档非 high：保留公开 title，不下发选项标签", () => {
    const activity = makeActivity();
    const projected = activityForPresentation(activity, "summary");
    expect(projected.body).toBe(SUMMARY_BODY);
    expect(projected.title).toBe(activity.title);
    expect(projected.actions).toEqual([]);
    expect(activity.body).toBe("私密正文");
  });

  it("summary 档 high：title/body 占位且 actions 清空", () => {
    const activity = makeActivity({ sensitivity: "high" });
    const projected = activityForPresentation(activity, "summary");
    expect(projected.title).toBe(SENSITIVE_SUMMARY_TITLE);
    expect(projected.body).toBe(SUMMARY_BODY);
    expect(projected.actions).toEqual([]);
    const serialized = JSON.stringify(projected);
    expect(serialized).not.toContain("私密标题");
    expect(serialized).not.toContain("私密正文");
    expect(serialized).not.toContain("稍后再看");
    expect(activity.title).toBe("私密标题");
  });

  it("事件 inline 数据 high：body/title 占位、actions 置空", () => {
    const event = makeEvent({
      activity_id: "a1",
      title: "私密标题",
      body: "私密正文",
      sensitivity: "high",
      actions: [{ id: "snooze", label: "稍后再看", kind: "choice" }],
    });
    const projected = eventForPresentation(event, "summary");
    const data = (projected.payload as { data: Record<string, unknown> }).data;
    expect(data.body).toBe(SUMMARY_BODY);
    expect(data.title).toBe(SENSITIVE_SUMMARY_TITLE);
    expect(data.actions).toEqual([]);
    expect(JSON.stringify(projected)).not.toContain("私密标题");
  });

  it("事件 inline 数据非 high：替换 body 并移除选项", () => {
    const event = makeEvent({
      activity_id: "a1",
      title: "公开标题",
      body: "私密正文",
      sensitivity: "low",
      actions: [{ id: "snooze", label: "稍后再看", kind: "choice" }],
    });
    const projected = eventForPresentation(event, "summary");
    const data = (projected.payload as { data: Record<string, unknown> }).data;
    expect(data.body).toBe(SUMMARY_BODY);
    expect(data.title).toBe("公开标题");
    expect(data.actions).toEqual([]);
  });

  it("无 body 事件保留状态，reference 不泄露路径", () => {
    const noBody = makeEvent({ activity_id: "a1", status: "acknowledged" });
    expect(eventForPresentation(noBody, "summary")).toEqual(noBody);
    const reference = makeEvent(null);
    reference.payload = {
      kind: "reference",
      payload_version: "1.0.0",
      content_type: "application/json",
      uri: "file:///tmp/x",
      sha256: "0".repeat(64),
    };
    expect(JSON.stringify(eventForPresentation(reference, "summary"))).not.toContain("file:///tmp/x");
  });
});
