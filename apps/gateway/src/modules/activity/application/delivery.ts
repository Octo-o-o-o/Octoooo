import type { Activity, EventEnvelope, PresentationCap } from "@anyvia/contracts/types";
import type { ActivityService, ActivityCreatedResult, CreateActivityInput } from "./service.js";
import type { RoutingService } from "../../routing/application/service.js";

export interface ActivityDeliveryPorts {
  captureLegacy(): void;
  broadcast(activity: Activity, event: EventEnvelope, targets: string[]): Activity;
  push(activity: Activity, eventId: string): Promise<void>;
  channel: null | { publish(activity: Activity, presentation: PresentationCap): Promise<unknown> };
  safeError(error: unknown, fallback: string): string;
}
/** The activity and route are durable before publishing through any transport. */
export class ActivityDelivery {
  constructor(private readonly activities: ActivityService, private readonly routing: RoutingService, private readonly ports: ActivityDeliveryPorts) {}
  async create(input: CreateActivityInput) {
    return this.deliver(this.activities.create(input));
  }
  async deliver(result: ActivityCreatedResult) {
    const routing = this.routing.decide(result.activity);
    this.ports.captureLegacy();
    let delivered = this.ports.broadcast(result.activity, result.event, routing.targets);
    await this.ports.push(result.activity, result.event.event_id);
    const warnings: string[] = [];
    const endpoint = "channel:ntfy-mobile";
    if (this.ports.channel !== null && routing.targets.includes(endpoint)) {
      try {
        await this.ports.channel.publish(delivered, routing.presentation_by_target[endpoint] ?? "summary");
        delivered = this.activities.recordDelivery(delivered.id, "ntfy-mobile").activity;
      } catch (error) {
        delivered = this.activities.recordDelivery(delivered.id, "ntfy-mobile", "failed").activity;
        warnings.push(this.ports.safeError(error, "ntfy 发布失败"));
      }
    }
    return { delivered, result, routing, warnings };
  }
}
