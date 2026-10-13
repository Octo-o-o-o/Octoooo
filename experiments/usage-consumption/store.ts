import type Database from "better-sqlite3";
import { addDays, dayInZone, summarize, type ConsumptionSnapshot, type ConsumptionTool } from "./contract.js";

/** Isolated P0 store. Never open the gateway or YoUsage database here. */
export class ConsumptionStore {
  constructor(private db: Database.Database, private dataset: string) {
    db.exec(`CREATE TABLE IF NOT EXISTS consumption_snapshot (
      dataset TEXT NOT NULL, tool TEXT NOT NULL, observed_at TEXT NOT NULL, payload TEXT NOT NULL,
      PRIMARY KEY(dataset, tool))`);
  }

  replace(snapshot: ConsumptionSnapshot): "updated" | "unchanged" | "older" {
    return this.db.transaction(() => {
      const previous = this.get(snapshot.tool);
      const payload = JSON.stringify(snapshot);
      if (previous) {
        if (previous.observed_at > snapshot.observed_at) return "older" as const;
        if (previous.observed_at === snapshot.observed_at) {
          if (JSON.stringify(previous) !== payload) throw new Error("snapshot_conflict");
          return "unchanged" as const;
        }
      }
      this.db.prepare(`INSERT INTO consumption_snapshot VALUES (?, ?, ?, ?)
        ON CONFLICT(dataset, tool) DO UPDATE SET observed_at=excluded.observed_at, payload=excluded.payload`)
        .run(this.dataset, snapshot.tool, snapshot.observed_at, payload);
      return "updated" as const;
    })();
  }

  get(tool: ConsumptionTool): ConsumptionSnapshot | null {
    const row = this.db.prepare("SELECT payload FROM consumption_snapshot WHERE dataset=? AND tool=?")
      .get(this.dataset, tool) as { payload: string } | undefined;
    return row ? JSON.parse(row.payload) as ConsumptionSnapshot : null;
  }

  query(tool: ConsumptionTool, range: { from?: string; to?: string; days: number }, now: number, staleMs: number) {
    const snapshot = this.get(tool);
    if (!snapshot) return null;
    const to = range.to ?? addDays(dayInZone(new Date(now).toISOString(), snapshot.time_zone), 1);
    const from = range.from ?? addDays(to, -range.days);
    const days = snapshot.days.filter((day) => day.day >= from && day.day < to);
    return { ...snapshot, from, to, days, summary: summarize(days),
      requested_range_covered: from >= snapshot.from && to <= snapshot.to,
      stale: now - Date.parse(snapshot.observed_at) > staleMs };
  }
}
