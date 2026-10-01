import { SOURCE_DELIVERY_PROTOCOL, SourceDeliveryError, sourceDeliveryJcs, type SourceDeliveryRequest, type SourceDeliveryReceipt } from "@anyvia/contracts/source-delivery";
import { createHash } from "node:crypto";
import type { ActivityService } from "../../activity/application/service.js";
import type { SourceDeliveryRepository } from "../ports/repository.js";
import type { Activity, EventEnvelope } from "@anyvia/contracts/types";
export const SOURCE_DELIVERY_LIMITS = { ratePerSecond: 10, burst: 20, capacity: 10000 } as const;
export class SourceDeliveryService {
  private pumping: Promise<void> | null = null;
  private stopped = false;
  private readonly buckets = new Map<string, { tokens: number; at: number }>();
  constructor(private readonly repository: SourceDeliveryRepository, private readonly activities: ActivityService,
    private readonly enabled: (sourceId: string) => boolean,
    private readonly publish: (activity: Activity, event: EventEnvelope) => Promise<void>,
    private readonly now: () => number = Date.now) {}
  check(source: string, epoch: string): string {
    if (this.stopped) throw new SourceDeliveryError("temporarily_unavailable");
    if (!this.enabled(source)) throw new SourceDeliveryError("source_disabled");
    let state;
    try { state = this.repository.epoch(); } catch { throw new SourceDeliveryError("history_unavailable"); }
    if (epoch !== state.epoch) throw new SourceDeliveryError("receiver_epoch_mismatch");
    if (!state.available) throw new SourceDeliveryError("history_unavailable");
    return state.epoch;
  }
  get(source: string, epoch: string, id: string): SourceDeliveryReceipt {
    this.check(source, epoch); let row;
    try { row = this.repository.find(source, id); } catch { throw new SourceDeliveryError("history_unavailable"); }
    if (!row) throw new SourceDeliveryError("delivery_not_found"); return row.receipt;
  }
  accept(source: string, epoch: string, id: string, body: SourceDeliveryRequest): { status: number; receipt: SourceDeliveryReceipt } {
    const digest = `sha256:${createHash("sha256").update(sourceDeliveryJcs(body), "utf8").digest("hex")}`;
    return this.repository.transaction(() => {
      const receiverEpoch = this.check(source, epoch), old = this.repository.find(source, id);
      if (old) {
        if (old.receipt.payloadDigest !== digest) throw new SourceDeliveryError("idempotency_conflict");
        return { status: 200, receipt: old.receipt };
      }
      if (this.now() >= Date.parse(body.acceptBefore)) throw new SourceDeliveryError("acceptance_expired");
      if (this.repository.count() >= SOURCE_DELIVERY_LIMITS.capacity) throw new SourceDeliveryError("capacity_exhausted");
      this.take(source);
      const n = body.notice;
      const created = this.activities.createInTransaction({ sourceId: source, title: n.title, body: n.body,
        urgency: n.urgency, sensitivity: n.sensitivity, presentationRequest: n.presentation_request, actions: [] });
      const receipt: SourceDeliveryReceipt = { protocol: SOURCE_DELIVERY_PROTOCOL, sourceId: source, receiverEpoch, deliveryId: id,
        payloadDigest: digest, activityId: created.activity.id, acceptedAt: new Date(this.now()).toISOString(), status: "accepted" };
      this.repository.insert(receipt, created.event.event_id);
      return { status: 201, receipt };
    });
  }
  private take(source: string): void {
    const at = this.now(), old = this.buckets.get(source) ?? { tokens: SOURCE_DELIVERY_LIMITS.burst, at };
    const tokens = Math.min(SOURCE_DELIVERY_LIMITS.burst, old.tokens + Math.max(0, at - old.at) * SOURCE_DELIVERY_LIMITS.ratePerSecond / 1000);
    if (tokens < 1) throw new SourceDeliveryError("rate_limited");
    this.buckets.set(source, { tokens: tokens - 1, at });
  }
  pump(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.pumping) return this.pumping;
    this.pumping = this.drain().finally(() => { this.pumping = null; }); return this.pumping;
  }
  private async drain(): Promise<void> {
    const excluded = new Set<string>();
    let candidates: ReturnType<SourceDeliveryRepository["pending"]>;
    while (true) {
      if (this.stopped || !this.repository.epoch().available) return;
      const pending = this.repository.pending([...excluded]);
      candidates = pending.filter(row => {
        if (this.enabled(row.receipt.sourceId)) return true;
        excluded.add(row.receipt.sourceId); return false;
      });
      if (candidates.length || !pending.length) break;
    }
    for (const row of candidates) {
      if (this.stopped || !this.enabled(row.receipt.sourceId) || !this.repository.epoch().available) continue;
      // Claim commits before any side effect. Interrupted claims stay unknown on restart.
      if (!this.repository.claim(row.receipt.sourceId, row.receipt.deliveryId)) continue;
      try {
        const activity = this.activities.get(row.receipt.activityId), event = this.repository.event(row.eventId);
        if (!activity || !event) throw new Error("missing presentation reference");
        if (activity.status === "unread") {
          this.activities.publishCreated({ changed: true, activity, event });
          await this.publish(activity, event);
        }
        this.repository.finish(row.receipt.sourceId, row.receipt.deliveryId, "published");
      } catch { this.repository.finish(row.receipt.sourceId, row.receipt.deliveryId, "unknown"); }
    }
  }
  async stop(): Promise<void> { this.stopped = true; await this.pumping; }
}
