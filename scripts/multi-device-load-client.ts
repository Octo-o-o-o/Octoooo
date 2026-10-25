import { writeFileSync } from "node:fs";
import { readPrivateFileSync } from "../src/private-fs.js";
import { dirname, join } from "node:path";
import { Agent } from "node:https";
import { randomUUID } from "node:crypto";
import { performance, monitorEventLoopDelay } from "node:perf_hooks";
import { submission } from "../tests/multi-device-fixture.js";
import { loadRequest } from "./multi-device-load-http.js";
import { loadErrorCode, type LoadOffer } from "./multi-device-load-evidence.js";

// Separate offered traffic from the simulated Hosts' synchronous durable journal.
// It uses only the local synthetic cookie/CA and never retries a side effect.
const path = process.argv[2]!; if (!path) throw new Error("Private local load-client configuration required");
// Use the production handle-bound permission check: POSIX mode bits do not
// represent Windows DACLs. This also rejects links and non-private files.
const config = JSON.parse(readPrivateFileSync(path)) as { origins: string[]; tenants: string[]; ca: string; tps: number };
if (config.origins.some(origin => !/^https:\/\/127\.0\.0\.1:[0-9]+$/.test(origin))) throw new Error("Load client requires local endpoints");
const agent = new Agent({ keepAlive: true, maxSockets: 128, ca: Buffer.from(config.ca, "base64") });
const monotonic = () => Number(process.hrtime.bigint()) / 1e6, delay = monitorEventLoopDelay({ resolution: 20 }); delay.enable();
const api = <T>(tenant: string, path: string, method = "GET", value?: unknown): Promise<T> => loadRequest(config.origins[config.tenants.indexOf(tenant) % config.origins.length]!, tenant, path, agent, method, value);
const send = (value: unknown): Promise<void> => new Promise((resolve, reject) => {
  if (!process.connected || !process.send) { reject(Object.assign(new Error("ipc_disconnected"), { code: "LOAD_IPC_LOST" })); return; }
  process.send(value, error => error ? reject(error) : resolve());
});
let busy = false; const runtime: unknown[] = []; let priorCpu = process.cpuUsage(), prior = performance.now();
const sample = setInterval(() => { const at = performance.now(), cpu = process.cpuUsage(); runtime.push({ at: Date.now(), cpu_cores: (cpu.user + cpu.system - priorCpu.user - priorCpu.system) / ((at - prior) * 1000), event_loop_p95_ms: delay.percentile(95) / 1e6, event_loop_max_ms: delay.max / 1e6, rss_bytes: process.memoryUsage().rss }); prior = at; priorCpu = cpu; delay.reset(); }, 2000); sample.unref();
process.on("message", (command: { id: number; kind: "window" | "surface"; repeat?: number; duration?: number; tenant?: string; task?: string; terminal?: number }) => { void (async () => {
  if (command.kind === "surface") {
    const value = await api<{ task: { state: string } }>(command.tenant!, `tasks/${command.task!}`); if (value.task.state !== "completed") throw new Error("Committed terminal receipt missing from live Surface");
    await send({ type: "reply", id: command.id, ok: true, receipt_ms: monotonic() - command.terminal! }); return;
  }
  if (busy || !Number.isSafeInteger(command.duration) || command.duration! < 1) throw new Error("Invalid load window"); busy = true;
  try {
    const started = performance.now(), startMono = monotonic(), startWall = Date.now(), work = new Set<Promise<void>>(); let scheduled = 0, ipcFailed = false;
    const offer = () => {
      const index = scheduled++, tenant = config.tenants[(command.repeat! * 997 + index) % config.tenants.length]!;
      const offer: LoadOffer = { client_request_id: randomUUID(), tenant, window: command.repeat!, seq: index, planned: startMono + (index + 1) * 1000 / config.tps, plannedWall: startWall + (index + 1) * 1000 / config.tps, submitted: monotonic(), submittedWall: Date.now() };
      const promise = (async () => {
        // IPC preserves FIFO: record this original ID before starting HTTP.
        await send({ type: "offered", ...offer });
        const complete = () => ({ completed: monotonic(), completedWall: Date.now(), elapsed_ms: monotonic() - offer.submitted });
        try {
          const task = await api<{ id: string }>(tenant, "tasks", "POST", { ...submission(offer.client_request_id), deadline: offer.submittedWall + 1_800_000 });
          await send({ type: "accepted", task: task.id, ...offer, ...complete() });
        } catch (error) { await send({ type: "failure", phase: "L1", code: loadErrorCode(error), rejected: (error as { rejected?: boolean })?.rejected === true, ...offer, ...complete() }); }
      })().catch(() => { ipcFailed = true; }).finally(() => { work.delete(promise); }); work.add(promise);
    };
    // The last clock sample cannot remove the last scheduled requests from a
    // window. All duration*tps offers retain their original deadline and identity.
    const timer = setInterval(() => { const due = Math.min(command.duration! * config.tps, Math.floor((performance.now() - started) / 1000 * config.tps)); while (scheduled < due) offer(); }, 10);
    await new Promise(resolve => setTimeout(resolve, command.duration! * 1000)); clearInterval(timer); while (scheduled < command.duration! * config.tps) offer(); await Promise.all(work);
    await send({ type: "reply", id: command.id, ok: !ipcFailed, ...(ipcFailed ? { code: "LOAD_IPC_LOST" } : {}), window: command.repeat, offered: scheduled });
  } finally { busy = false; }
})().catch(error => { void send({ type: "reply", id: command.id, ok: false, code: loadErrorCode(error) }).catch(() => { process.exitCode = 1; }); }); });
process.once("disconnect", () => { clearInterval(sample); delay.disable(); agent.destroy(); writeFileSync(join(dirname(path), "load-client-runtime.json"), JSON.stringify(runtime, null, 2)); process.exit(0); });
process.send?.({ type: "ready" });
