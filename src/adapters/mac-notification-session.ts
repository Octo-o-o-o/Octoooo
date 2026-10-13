import type { Activity } from "../types.js";
import type { MacNotifier, MacNotificationResult } from "./mac-notifier.js";

const skipped: MacNotificationResult = { backend: "skipped", interactive: false };

export class MacNotificationSession {
  private epoch = 0;
  private active = false;
  private readonly activities = new Map<string, Activity>();
  private readonly pending = new Map<string, AbortController>();
  private readonly removable = new Set<string>();
  constructor(private readonly notifier: MacNotifier) {}

  activate(): void { this.active = true; }
  async invalidate(): Promise<void> {
    this.active = false; this.epoch += 1;
    this.activities.clear();
    for (const controller of this.pending.values()) controller.abort();
    const ids = new Set([...this.pending.keys(), ...this.removable]);
    this.pending.clear(); this.removable.clear();
    await Promise.all([...ids].map((id) => this.notifier.remove(id)));
  }
  async policyChanged(): Promise<void> {
    const active = this.active;
    const cleared = this.invalidate();
    if (active) this.activate();
    await cleared;
  }
  async synchronize(activities: Activity[]): Promise<void> {
    if (!this.active) return;
    const ids = new Set(activities.map((activity) => activity.id));
    const updates = [...this.activities.values()].filter((activity) => !ids.has(activity.id))
      .map((activity) => this.update({ ...activity, status: "dismissed" }));
    updates.push(...activities.map((activity) => this.update(activity)));
    await Promise.all(updates);
  }
  async update(activity: Activity): Promise<void> {
    if (!this.active) return;
    if (activity.status !== "read" && activity.status !== "dismissed") {
      this.activities.set(activity.id, activity); return;
    }
    this.activities.delete(activity.id);
    const pending = this.pending.get(activity.id);
    pending?.abort(); this.pending.delete(activity.id);
    const removable = this.removable.delete(activity.id);
    if (removable || pending) await this.notifier.remove(activity.id);
  }
  async present(activity: Activity): Promise<MacNotificationResult> {
    if (!this.active || activity.status === "read" || activity.status === "dismissed") return skipped;
    this.activities.set(activity.id, activity);
    this.pending.get(activity.id)?.abort();
    const controller = new AbortController(); this.pending.set(activity.id, controller);
    const epoch = this.epoch;
    try {
      const result = await this.notifier.notify(activity, "summary", () =>
        this.active && epoch === this.epoch ? this.activities.get(activity.id) ?? null : null, controller.signal);
      if (controller.signal.aborted || epoch !== this.epoch) {
        if (result.backend === "terminal-notifier") await this.notifier.remove(activity.id);
        return skipped;
      }
      if (result.backend === "terminal-notifier") this.removable.add(activity.id);
      else this.removable.delete(activity.id);
      return result;
    } finally {
      if (this.pending.get(activity.id) === controller) this.pending.delete(activity.id);
    }
  }
}
