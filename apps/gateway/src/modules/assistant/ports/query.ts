import type { Activity } from "@anyvia/contracts/types";
import type { SourceObservation, UsageView } from "@anyvia/contracts/resources";
import type { ActivityActionKind } from "../domain/records.js";
export interface AssistantDeps {
  /** 当前设备对象授权内、未读的事项投影；不得产生读态或投递副作用。 */
  unreadActivities(deviceId: string): Activity[];
  /** 当前设备授权内的某条事项投影；无权或不存在返回 null。 */
  activityForDevice(deviceId: string, activityId: string): Activity | null;
  /** 当前设备授权内的来源任务观测；未授权时 granted=false。 */
  sourceTasks(deviceId: string): { granted: boolean; observations: SourceObservation[] };
  /** 当前设备可见的用量事实；无 quota:view 时 granted=false。 */
  usageForDevice(deviceId: string): { granted: boolean; facts: Array<{ id: string; value: UsageView }> };
  /** 由网关重新校验 scope/授权后执行，返回是否真的改变了状态。 */
  executeActivityAction(deviceId: string, action: ActivityActionKind, activityId: string): { changed: boolean; activity: Activity };
  now(): number;
}
