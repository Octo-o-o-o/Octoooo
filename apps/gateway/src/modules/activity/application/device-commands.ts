import { randomUUID } from "node:crypto";
import type { DeviceScope } from "@anyvia/contracts/types";
import type { Device } from "../../identity/domain/device.js";
import type { QueryAuthorization } from "../../authorization/application/service.js";
import { ApplicationError } from "../../shared/error.js";
import type { ActivityService, ActivityChangedResult } from "./service.js";
import type { DeviceActivityQuery } from "./device-query.js";

export class DeviceActivityCommands {
  constructor(
    private readonly activities: Pick<ActivityService, "markRead" | "dismiss" | "recordReply">,
    private readonly query: Pick<DeviceActivityQuery, "require">,
    private readonly devices: { getDevice(id: string): Device | null },
    private readonly authorization: Pick<QueryAuthorization, "active">,
    private readonly publish: (result: ActivityChangedResult) => void,
  ) {}

  private authorize(id: string, scope: DeviceScope): Device {
    const device = this.devices.getDevice(id);
    if (device === null || device.revoked_at !== null || !this.authorization.active(id)) {
      throw new ApplicationError("设备认证失败", "unauthorized");
    }
    if (!device.scopes.includes(scope)) throw new ApplicationError(`设备缺少 scope: ${scope}`, "forbidden");
    return device;
  }

  change(deviceId: string, activityId: string, action: "read" | "dismiss"): ActivityChangedResult {
    this.authorize(deviceId, "activity:read");
    this.query.require(deviceId, activityId);
    const result = action === "read" ? this.activities.markRead(activityId, deviceId) : this.activities.dismiss(activityId, deviceId);
    if (result.changed) this.publish(result);
    return result;
  }

  reply(deviceId: string, input: { text: string; activityId?: string; requestId?: string }): ReturnType<ActivityService["recordReply"]> {
    this.authorize(deviceId, "reply:create");
    const activity = input.activityId === undefined ? null : this.query.require(deviceId, input.activityId);
    return this.activities.recordReply({ ...input, deviceId, correlationId: activity?.correlation_id ?? randomUUID() });
  }
}
