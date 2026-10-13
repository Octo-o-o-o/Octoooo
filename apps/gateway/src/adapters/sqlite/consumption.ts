import type { ConsumptionView } from "@anyvia/contracts/resources";
import { createHash, randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { ClientError } from "../../client-error.js";
import { addDays, consumptionKey, dayInZone, summarize, type ConsumptionSnapshot, type ConsumptionTool } from "../../modules/consumption/domain/contract.js";

interface Row {
  tool: ConsumptionTool; revision: number; payload: string | null; content_hash: string | null;
  last_success_at: string | null; last_attempt_at: string | null; failure: string | null;
}
export class ConsumptionStore {
  readonly datasetId: string;
  constructor(private db: Database.Database, identity: string) {
    db.exec(`CREATE TABLE IF NOT EXISTS consumption_datasets (identity TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE);
      CREATE TABLE IF NOT EXISTS consumption_snapshots (
        dataset TEXT NOT NULL, tool TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
        payload TEXT, content_hash TEXT, last_success_at TEXT, last_attempt_at TEXT, failure TEXT,
        PRIMARY KEY(dataset,tool));`);
    db.prepare("INSERT OR IGNORE INTO consumption_datasets VALUES (?,?)").run(identity, randomUUID());
    this.datasetId = (db.prepare("SELECT id FROM consumption_datasets WHERE identity=?").get(identity) as { id: string }).id;
  }
  tools(): ConsumptionTool[] {
    return (this.db.prepare("SELECT tool FROM consumption_snapshots WHERE dataset=? AND payload IS NOT NULL ORDER BY tool").all(this.datasetId) as { tool: string }[])
      .map((row) => row.tool);
  }
  retain(tools: readonly ConsumptionTool[]): void {
    if (!tools.length) { this.db.prepare("DELETE FROM consumption_snapshots WHERE dataset=?").run(this.datasetId); return; }
    this.db.prepare(`DELETE FROM consumption_snapshots WHERE dataset=? AND tool NOT IN (${tools.map(() => "?").join(",")})`)
      .run(this.datasetId, ...tools);
  }
  key(tool: ConsumptionTool) { return consumptionKey(this.datasetId, tool); }
  private row(tool: ConsumptionTool): Row | undefined {
    return this.db.prepare("SELECT * FROM consumption_snapshots WHERE dataset=? AND tool=?").get(this.datasetId, tool) as Row | undefined;
  }
  accept(snapshot: ConsumptionSnapshot, now: number): void {
    const content = { ...snapshot, observed_at: undefined };
    const hash = createHash("sha256").update(JSON.stringify(content)).digest("hex");
    this.db.transaction(() => {
      const old = this.row(snapshot.tool);
      const revision = (old?.revision ?? 0) + (old?.content_hash === hash ? 0 : 1);
      const at = new Date(now).toISOString();
      this.db.prepare(`INSERT INTO consumption_snapshots VALUES (?,?,?,?,?,?,?,NULL)
        ON CONFLICT(dataset,tool) DO UPDATE SET revision=excluded.revision,payload=excluded.payload,
        content_hash=excluded.content_hash,last_success_at=excluded.last_success_at,
        last_attempt_at=excluded.last_attempt_at,failure=NULL`)
        .run(this.datasetId, snapshot.tool, revision, JSON.stringify(snapshot), hash, at, at);
    })();
  }
  fail(tool: ConsumptionTool, failure: string, now: number): void {
    this.db.prepare(`INSERT INTO consumption_snapshots(dataset,tool,last_attempt_at,failure) VALUES (?,?,?,?)
      ON CONFLICT(dataset,tool) DO UPDATE SET last_attempt_at=excluded.last_attempt_at,failure=excluded.failure`)
      .run(this.datasetId, tool, new Date(now).toISOString(), failure);
  }
  query(tool: ConsumptionTool, range: { from?: string; to?: string; days: number }, now: number, staleMs: number): ConsumptionView {
    const row = this.row(tool);
    const snapshot = row?.payload ? JSON.parse(row.payload) as ConsumptionSnapshot : null;
    const end = addDays(dayInZone(new Date(now).toISOString(), snapshot?.time_zone ?? "UTC"), 1);
    const start = addDays(end, -90);
    const to = range.to ?? end, from = range.from ?? addDays(to, -range.days);
    if (from < start || to > end) throw new ClientError("仅可查看最近 90 个来源统计日");
    const days = snapshot?.days.filter((day) => day.day >= from && day.day < to && day.day >= start && day.day < end) ?? [];
    const covered = snapshot !== null && from >= snapshot.from && to <= snapshot.to;
    const allDays = days.length === (Date.parse(to) - Date.parse(from)) / 86_400_000;
    return {
      key: this.key(tool), dataset_id: this.datasetId, tool,
      reader: snapshot?.reader ?? null, reader_version: snapshot?.reader_version ?? null, scope: snapshot?.scope ?? "reader_reported",
      ...(snapshot?.day_boundary ? { day_boundary: snapshot.day_boundary } : {}),
      account_id: null, environment_id: this.datasetId, token_quality: "source_reported",
      cost_basis: snapshot?.cost_basis ?? "unknown", day_basis: "source_calendar", time_zone: snapshot?.time_zone ?? "UTC",
      from, to, days, summary: summarize(days), revision: row?.revision ?? 0,
      observed_at: snapshot?.observed_at ?? null, last_success_at: row?.last_success_at ?? null,
      last_attempt_at: row?.last_attempt_at ?? null, failure: row?.failure ?? null,
      state: snapshot ? "available" : row?.failure ? "error" : "initializing",
      stale: !snapshot || !row?.last_success_at || now - Date.parse(snapshot.observed_at) > staleMs || now - Date.parse(row.last_success_at) > staleMs,
      source_coverage: { history: snapshot?.history_coverage ?? "unknown", cost: snapshot?.cost_coverage ?? "unknown" },
      requested_range_coverage: { history: "unknown", cost: covered && allDays && snapshot?.cost_coverage === "complete" ? "complete" :
        days.some((day) => day.reference_cost_microusd === null) ? "partial" : "unknown" },
    };
  }
}
