import { Worker } from "node:worker_threads";

export type BackupMaintenance = { kind: "hash"; path: string } | { kind: "verify"; path: string }
  | { kind: "prepare"; path: string; destination: string; restrictionSequence: number };

/** Closed snapshot maintenance only. Never opens a live Gateway database or
 * commits authority in this thread; the caller rechecks its boundary afterward. */
export function backupMaintenance<T>(operation: BackupMaintenance, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  const source = import.meta.url.endsWith(".ts");
  const filename = import.meta.url.endsWith(".mjs") ? "./backup-worker.mjs" : source ? "./maintenance-worker.ts" : "./maintenance-worker.js";
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(filename, import.meta.url), {
      workerData: operation, execArgv: source ? ["--import", "tsx"] : [],
      resourceLimits: { maxOldGenerationSizeMb: 256, stackSizeMb: 4 },
    });
    let settled = false;
    const finish = async (error: Error | null, value?: T) => {
      if (settled) return; settled = true; signal.removeEventListener("abort", abort);
      await worker.terminate();
      if (error) reject(error); else resolve(value!);
    };
    const abort = () => { void finish(new Error("Backup maintenance cancelled; staging preserved")); };
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) { abort(); return; }
    worker.once("message", (message: { ok: boolean; value?: T }) => {
      if (signal.aborted) abort();
      else if (message.ok) void finish(null, message.value);
      else void finish(new Error("Backup maintenance integrity check failed; staging preserved"));
    });
    worker.once("error", () => { void finish(new Error("Backup maintenance worker failed; staging preserved")); });
    worker.once("exit", () => { if (!settled) void finish(new Error("Backup maintenance exited without a verified result")); });
  });
}
