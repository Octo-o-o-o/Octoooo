import type { Activity, EventEnvelope, PresentationCap } from "@anyvia/contracts/types";

export const SUMMARY_BODY = "有更新";
export const SENSITIVE_SUMMARY_TITLE = "有敏感事项";

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function notificationForPresentation(
  activity: { title: string; body: string; sensitivity?: string }, presentation: PresentationCap,
): { title: string; body: string } {
  if (presentation === "full") return { title: activity.title, body: activity.body };
  return { title: activity.sensitivity === "low" ? activity.title : SENSITIVE_SUMMARY_TITLE, body: SUMMARY_BODY };
}

export function activityForPresentation(
  activity: Activity,
  presentation: PresentationCap,
): Activity {
  if (presentation === "full") return activity;
  return {
    schema_version: activity.schema_version, id: activity.id, owner: activity.owner,
    correlation_id: activity.correlation_id,
    title: activity.sensitivity === "high" ? SENSITIVE_SUMMARY_TITLE : activity.title,
    body: SUMMARY_BODY, source: { id: activity.source.id, kind: activity.source.kind },
    urgency: activity.urgency, sensitivity: activity.sensitivity,
    presentation_request: activity.presentation_request, actions: [], status: activity.status,
    created_at: activity.created_at, updated_at: activity.updated_at,
    read_at: activity.read_at, dismissed_at: activity.dismissed_at,
    deliveries: activity.deliveries.map((delivery) => ({ surface_id: delivery.surface_id,
      status: delivery.status, updated_at: delivery.updated_at, acknowledged_at: delivery.acknowledged_at })),
  };
}

const publicScalarKeys = new Set([
  "schema_version", "id", "activity_id", "surface_id", "status", "owner",
  "correlation_id", "created_at", "updated_at", "read_at", "dismissed_at",
  "acknowledged_at", "sensitivity", "urgency", "presentation_request", "kind",
]);

function projectData(data: unknown, high: boolean): unknown {
  if (Array.isArray(data)) return data.map((item) => projectData(item, high));
  if (!isPlainRecord(data)) return null;
  const sensitive = high || data.sensitivity === "high";
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (key === "title") next.title = sensitive || typeof value !== "string" ? SENSITIVE_SUMMARY_TITLE : value;
    else if (key === "body") next.body = SUMMARY_BODY;
    else if (key === "actions") next.actions = [];
    else if (["activity", "data", "deliveries", "source"].includes(key)) {
      next[key] = projectData(value, sensitive);
    } else if (publicScalarKeys.has(key) && (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean")) {
      next[key] = value;
    }
  }
  return next;
}

export function eventForPresentation(
  event: EventEnvelope,
  presentation: PresentationCap,
  activity?: Activity,
): EventEnvelope {
  if (presentation === "full") return event;
  const data = event.payload.kind === "inline"
    ? projectData(event.payload.data, activity?.sensitivity === "high")
    : { activity_id: event.subject.id };
  return {
    schema_version: event.schema_version, event_id: event.event_id,
    correlation_id: event.correlation_id, type: event.type, occurred_at: event.occurred_at,
    source: { id: event.source.id, kind: event.source.kind },
    subject: { id: event.subject.id, kind: event.subject.kind },
    security: { source_trust: event.security.source_trust, action_risk: event.security.action_risk,
      side_effect_allowed: event.security.side_effect_allowed },
    payload: {
      kind: "inline",
      payload_version: "1.0.0",
      content_type: "application/json",
      data,
    },
  };
}

export const PUBLIC_HIGH_TITLE = SENSITIVE_SUMMARY_TITLE;
export const PUBLIC_HIGH_BODY = SUMMARY_BODY;
