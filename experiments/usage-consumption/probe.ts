import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import Database from "better-sqlite3";
import { parseConsumptionConfig } from "./config.js";
import { readCodexBar, verifyReader } from "./codexbar.js";
import { ConsumptionStore } from "./store.js";

// Explicit CLI only: no imports from the gateway, no server, hooks, sync, or resident process.
process.umask(0o077);
const config = parseConsumptionConfig(process.env);
if (!config) throw new Error("Set OCTO_CONSUMPTION_ENABLED=true to run this isolated probe");
await mkdir(resolve("artifacts/usage-integration"), { recursive: true, mode: 0o700 });
const directory = await mkdtemp(resolve("artifacts/usage-integration/p0-"));
const controller = new AbortController();
process.once("SIGTERM", () => controller.abort());
process.once("SIGINT", () => controller.abort());
const db = new Database(join(directory, "snapshots.sqlite"));
const store = new ConsumptionStore(db, "local-probe");
const results: { tool: string; status: string; days?: number }[] = [];
try {
  await verifyReader(config, controller.signal);
  for (const tool of config.providers) {
    if (controller.signal.aborted) break;
    try {
      const snapshot = await readCodexBar(config, tool, controller.signal);
      store.replace(snapshot);
      const projection = store.query(tool, { days: 30 }, Date.now(), config.staleMs);
      await writeFile(join(directory, `${tool}.json`), JSON.stringify(projection, null, 2), { flag: "wx", mode: 0o600 });
      results.push({ tool, status: "ok", days: snapshot.days.length });
    } catch {
      results.push({ tool, status: controller.signal.aborted ? "cancelled" : "read_or_validation_failed" });
    }
  }
} catch {
  results.push({ tool: "reader", status: "verification_failed" });
} finally {
  db.close();
}
await writeFile(join(directory, "result.json"), JSON.stringify(results, null, 2), { flag: "wx", mode: 0o600 });
console.log(JSON.stringify({ directory, results }));
if (controller.signal.aborted || results.some((result) => result.status !== "ok")) process.exitCode = 1;
