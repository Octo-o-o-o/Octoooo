import type { IncomingMessage } from "node:http";
import { deviceRoles, deviceTargets, contextModes, urgencyLevels, sensitivityLevels, presentationRequests, type DeviceRole, type DeviceTarget, type ContextMode, type UrgencyLevel, type SensitivityLevel, type PresentationRequest, type ActivityAction } from "@anyvia/contracts/types";
import { ownerActivityStatusFilters, type OwnerActivityStatusFilter } from "../modules/activity/domain/query.js";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly payload: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export function parseRole(value: unknown): DeviceRole {
    if (typeof value !== "string" || !deviceRoles.includes(value as DeviceRole)) {
      throw new HttpError(400, "role 无效");
    }
    return value as DeviceRole;
  }

export function parseTarget(value: unknown): DeviceTarget {
    if (typeof value !== "string" || !deviceTargets.includes(value as DeviceTarget)) {
      throw new HttpError(400, "target 无效");
    }
    return value as DeviceTarget;
  }

export function parseContext(value: unknown): ContextMode {
    if (
      typeof value !== "string" ||
      !contextModes.includes(value as ContextMode)
    ) {
      throw new HttpError(400, "context 必须是 home、away 或 dnd");
    }
    return value as ContextMode;
  }

export function parseOwnerStatus(value: string | null): OwnerActivityStatusFilter {
    if (value === null || value.length === 0) return "unread";
    if (
      (ownerActivityStatusFilters as readonly string[]).includes(value)
    ) {
      return value as OwnerActivityStatusFilter;
    }
    throw new HttpError(400, "status 必须是 unread、read、dismissed 或 all");
  }

export function parseOwnerLimit(value: string | null): number {
    if (value === null || value.length === 0) return 50;
    if (!/^[0-9]+$/.test(value)) {
      throw new HttpError(400, "limit 必须是 1-100 的整数");
    }
    const limit = Number.parseInt(value, 10);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new HttpError(400, "limit 必须是 1-100 的整数");
    }
    return limit;
  }

export function bearerToken(request: IncomingMessage): string | null {
    const header = request.headers.authorization;
    if (header === undefined || !header.startsWith("Bearer ")) {
      return null;
    }
    const token = header.slice("Bearer ".length);
    return token.length === 0 ? null : token;
  }

export function parseJsonBytes(raw: Buffer): unknown {
    try {
      return JSON.parse(raw.toString("utf8")) as unknown;
    } catch {
      throw new HttpError(400, "请求体不是合法 JSON");
    }
  }

export function requireObject(value: unknown): Record<string, unknown> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new HttpError(400, "消息必须是 JSON object");
    }
    return value as Record<string, unknown>;
  }

export function assertOnlyKeys(
    value: Record<string, unknown>,
    allowed: string[],
  ): void {
    const allowedSet = new Set(allowed);
    if (Object.keys(value).some((key) => !allowedSet.has(key))) {
      throw new HttpError(400, "消息含未知字段");
    }
  }

export function requireText(value: unknown, name: string, maxLength: number): string {
    if (typeof value !== "string" || value.length === 0 || value.length > maxLength) {
      throw new HttpError(400, `${name} 必须是 1-${maxLength} 字符文本`);
    }
    return value;
  }

export function requireInteger(value: unknown, name: string, min: number, max: number): number {
    if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
      throw new HttpError(400, `${name} 必须是 ${min}-${max} 的整数`);
    }
    return value;
  }

export function requireDeviceId(value: unknown): string {
    const deviceId = requireText(value, "device_id", 63);
    if (!/^[a-z0-9][a-z0-9-]{1,62}$/.test(deviceId)) {
      throw new HttpError(400, "device_id 格式无效");
    }
    return deviceId;
  }

export function requireUuid(value: unknown, name: string): string {
    const result = optionalUuid(value, name);
    if (result === undefined) {
      throw new HttpError(400, `${name} 必填`);
    }
    return result;
  }

export function optionalUuid(value: unknown, name: string): string | undefined {
    if (value === undefined) {
      return undefined;
    }
    if (
      typeof value !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        value,
      )
    ) {
      throw new HttpError(400, `${name} 必须是 UUID`);
    }
    return value;
  }

export function parseUrgency(value: unknown): UrgencyLevel {
    if (typeof value !== "string" || !urgencyLevels.includes(value as UrgencyLevel)) {
      throw new HttpError(400, "urgency 无效");
    }
    return value as UrgencyLevel;
  }

export function parseSensitivity(value: unknown): SensitivityLevel {
    if (typeof value !== "string" || !sensitivityLevels.includes(value as SensitivityLevel)) {
      throw new HttpError(400, "sensitivity 无效");
    }
    return value as SensitivityLevel;
  }

export function parsePresentationRequest(value: unknown): PresentationRequest {
    if (
      typeof value !== "string" ||
      !presentationRequests.includes(value as PresentationRequest)
    ) {
      throw new HttpError(400, "presentation_request 无效");
    }
    return value as PresentationRequest;
  }

export function parseActivityActions(value: unknown): ActivityAction[] {
    if (!Array.isArray(value) || value.length > 3) {
      throw new HttpError(400, "actions 无效");
    }
    const ids = new Set<string>();
    const actions: ActivityAction[] = [];
    for (const item of value) {
      if (typeof item !== "object" || item === null || Array.isArray(item)) {
        throw new HttpError(400, "actions 无效");
      }
      const record = item as Record<string, unknown>;
      assertOnlyKeys(record, ["id", "label", "kind"]);
      const id = requireText(record.id, "actions.id", 32);
      if (!/^[a-z0-9-]{1,32}$/.test(id) || ids.has(id)) {
        throw new HttpError(400, "actions 无效");
      }
      const label = requireText(record.label, "actions.label", 40);
      if (record.kind !== "choice") {
        throw new HttpError(400, "actions 无效");
      }
      ids.add(id);
      actions.push({ id, label, kind: "choice" });
    }
    return actions;
  }
