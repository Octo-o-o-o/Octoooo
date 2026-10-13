import type { QueryAuthorization } from "../../authorization/application/service.js";
import type { DeviceActivityQuery } from "../../activity/application/device-query.js";
import type { ActivityService } from "../../activity/application/service.js";
import type { SourceObservations } from "../../sources/application/service.js";
import { sourceIdentityKey } from "../../sources/domain/identity.js";
import type { UsageFacts } from "../../usage/application/service.js";
import type { IdentityRepository } from "../../identity/ports/repository.js";
import { ApplicationError } from "../../shared/error.js";

export class DeviceChannelQuery {
  constructor(
    private readonly authorization: QueryAuthorization,
    private readonly devices: Pick<IdentityRepository, "getDevice">,
    private readonly activities: Pick<ActivityService, "get">,
    private readonly activityQuery: Pick<DeviceActivityQuery, "unread">,
    private readonly observations: Pick<SourceObservations, "list" | "observedStatus">,
    private readonly usage: UsageFacts,
  ) {}

  query(device: string, command: string, page: number): string {
    if (!this.authorization.active(device)) throw new ApplicationError("授权已失效", "forbidden");
    let rows: unknown[];
    if (command === "/usage") {
      if (!this.devices.getDevice(device)?.scopes.includes("quota:view")) throw new ApplicationError("设备缺少 scope: quota:view", "forbidden");
      rows = this.usage.forDevice(device, this.authorization);
    } else if (command === "/unread") rows = this.activityQuery.unread(device).map(({ id, title, status }) => ({ id, title, status }));
    else rows = this.observations.list(device).filter(item => command !== "/attention" || item.status === "needs_attention")
      .map(item => ({ key: sourceIdentityKey(item, item.native_id), title: item.title, status: item.status, availability: item.availability }));
    const selected = rows.slice((page - 1) * 5, page * 5);
    return selected.length ? `第 ${page} 页，每页最多5项。\n${JSON.stringify(selected)}` : "当前授权范围内暂无可显示记录。";
  }

  notification(device: string, kind: string, target: string, version: string): { state: string; text: string; deliver?: boolean } | null {
    if (kind === "activity") {
      const raw = this.activities.get(target), item = raw && this.authorization.project(device, raw);
      if (!item || item.status !== "unread") return null;
      return { state: item.status, text: `事项 ${item.id}：${item.title}。可用 /read 或 /dismiss 加事项ID处理。` };
    }
    const state = this.observations.observedStatus(device, target, version);
    if (state === null) return null;
    return { state, deliver: ["needs_attention", "completed", "failed"].includes(state), text: `授权任务状态：${state}。请 /tasks 或 /attention 查询当前状态。` };
  }
}
