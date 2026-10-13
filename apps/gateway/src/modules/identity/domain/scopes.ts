import { deviceScopes, type DeviceScope, type DeviceRole } from "@anyvia/contracts/types";
import { ClientError } from "../../shared/client-error.js";

export function parseScopes(value: unknown): DeviceScope[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("scopes 必须是非空数组");
  }

  const validScopes = new Set<string>(deviceScopes);
  const scopes = [...new Set(value)];
  if (
    scopes.some(
      (scope): boolean => typeof scope !== "string" || !validScopes.has(scope),
    )
  ) {
    throw new Error("scopes 含未知权限");
  }

  return scopes as DeviceScope[];
}

export function assertRoleScopes(role: DeviceRole, scopes: DeviceScope[]): void {
  const allowed: Record<DeviceRole, ReadonlySet<DeviceScope>> = {
    surface: new Set(["activity:view", "activity:read", "reply:create", "quota:view", "consumption:view", "consumption:glance"]),
    source: new Set(["event:create"]), observer: new Set(["activity:view"]),
  };
  if (scopes.some(scope => !allowed[role].has(scope))) throw new ClientError(`role ${role} 不允许请求给定 scopes`);
}
