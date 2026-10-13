import type { Activity, PublicDevice } from "@anyvia/contracts/types";
import type { QueryAuthorization } from "../../authorization/application/service.js";
import { deviceCanReceive, presentationAllowsPublish } from "../../authorization/domain/visibility.js";
import { ApplicationError } from "../../shared/error.js";
import type { ActivityService } from "./service.js";

export class DeviceActivityQuery {
  constructor(
    private readonly activities: Pick<ActivityService, "list" | "get" | "recordDelivery">,
    private readonly authorization: Pick<QueryAuthorization, "ensure" | "captureLegacy" | "description" | "cap" | "project">,
    private readonly devices: { getDevice(id: string): PublicDevice | null },
  ) {}

  project(activity: Activity, deviceId: string): Activity {
    const projected = this.authorization.project(deviceId, activity);
    if (projected === null) throw new ApplicationError("事项不在设备授权范围内", "forbidden");
    return projected;
  }

  require(deviceId: string, activityId: string): Activity {
    const activity = this.activities.get(activityId);
    if (activity === null) throw new ApplicationError("Activity 不存在", "invalid");
    if (this.authorization.cap(deviceId, activity) === null) throw new ApplicationError("事项不在设备授权范围内", "forbidden");
    return activity;
  }

  private list(deviceId: string, options: { history: boolean; publishOnly: boolean }): Activity[] {
    this.authorization.ensure(deviceId);
    this.authorization.captureLegacy(deviceId);
    const device = this.devices.getDevice(deviceId);
    if (device === null || !deviceCanReceive(device)) {
      return [];
    }
    const projected: Activity[] = [];
    for (const activity of this.activities.list(options.history)) {
      if (this.authorization.cap(device.id, activity) === null) continue;
      const presentation = this.authorization.cap(deviceId, activity);
      if (options.publishOnly && !presentationAllowsPublish(presentation)) continue;
      let current = activity;
      if (!options.history) {
        const delivery = activity.deliveries.find(
          (item) => item.surface_id === deviceId,
        );
        if (delivery?.status !== "delivered" && delivery?.status !== "acknowledged") {
          current = this.activities.recordDelivery(activity.id, deviceId).activity;
        }
      }
      projected.push(this.project(current, deviceId));
    }
    return projected;
  }

  /** 与 WS sync 相同的可见性规则，但不记录投递，查询本身不产生副作用。 */
  unread(deviceId: string): Activity[] {
    const device = this.devices.getDevice(deviceId);
    if (device === null || !deviceCanReceive(device)) return [];
    const legacy = this.authorization.description(deviceId).mode === "legacy";
    return this.activities.list(false).flatMap((activity) => {
      if (activity.status !== "unread") return [];
      const cap = this.authorization.cap(deviceId, activity);
      if (cap === null || (legacy && !presentationAllowsPublish(cap))) return [];
      const projected = this.authorization.project(deviceId, activity);
      return projected === null ? [] : [projected];
    });
  }


  inbox(deviceId: string): Activity[] { return this.list(deviceId, { history: false, publishOnly: false }); }
  sync(deviceId: string): Activity[] { return this.list(deviceId, { history: false, publishOnly: this.authorization.description(deviceId).mode === "legacy" }); }
  history(deviceId: string): Activity[] { return this.list(deviceId, { history: true, publishOnly: false }); }
}
