import { ClientError } from "../../shared/client-error.js";
import type { IdentityRepository } from "../ports/repository.js";
import type { QueryAuthorization } from "../../authorization/application/service.js";
import { parseQueryGrant } from "../../authorization/domain/grant.js";
import { consumptionEligible, consumptionGlanceEligible } from "../../consumption/domain/authorization.js";
import { assertRoleScopes, parseScopes } from "../domain/scopes.js";

export function manageDevice(id: string, body: Record<string, unknown>, devices: Pick<IdentityRepository, "getDevice" | "runInTransaction">, authorization: QueryAuthorization): void {
  const device = devices.getDevice(id);
  if (!device) throw new ClientError("设备不存在", 404);
  if (device.revoked_at !== null) throw new ClientError("已撤销设备须重新配对", 409);
  const current = authorization.description(id);
  if (body.binding_id !== current.binding_id || body.generation !== current.generation) throw new ClientError("授权已变化，请刷新后重试", 409);
  const scopes = body.scopes === undefined ? device.scopes : parseScopes(body.scopes);
  assertRoleScopes(device.role, scopes);
  if (current.parent_id !== null && scopes.some(scope => !["activity:view", "quota:view"].includes(scope) || !devices.getDevice(current.parent_id!)?.scopes.includes(scope))) throw new ClientError("子设备不得扩张父端权限");
  const grant = body.grant === undefined ? undefined : parseQueryGrant(body.grant);
  const expandsConsumption = scopes.includes("consumption:view") && (!device.scopes.includes("consumption:view") || body.enabled === true || grant?.source_keys.some(key => key.startsWith("consumption:") && !current.grant.source_keys.includes(key)));
  const expandsGlance = scopes.includes("consumption:glance") && (!device.scopes.includes("consumption:glance") || body.enabled === true || grant?.source_keys.some(key => key.startsWith("consumption:") && !current.grant.source_keys.includes(key)));
  if (expandsGlance && !consumptionGlanceEligible(device, current.parent_id)) throw new ClientError("当前设备不允许查看消耗概览");
  if (expandsConsumption && !consumptionEligible(device, current.parent_id)) throw new ClientError("AI消耗仅可授权支持该功能的工作场景强认证完整显示端");
  if (body.enabled === undefined && body.scopes === undefined && grant === undefined) throw new ClientError("没有管理变更");
  if (body.enabled !== undefined && typeof body.enabled !== "boolean") throw new ClientError("enabled 必须为布尔值");
  devices.runInTransaction(() => {
    if (body.enabled !== undefined) authorization.setEnabled("device", id, body.enabled as boolean);
    if (body.scopes !== undefined) authorization.replaceScopes(id, scopes);
    if (grant !== undefined) authorization.replace(id, grant);
  });
}
