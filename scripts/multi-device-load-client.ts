import { readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Agent, request } from "node:https";
import { randomUUID } from "node:crypto";
import { performance, monitorEventLoopDelay } from "node:perf_hooks";
import { submission } from "../tests/multi-device-fixture.js";

// Separate offered traffic from the simulated Hosts' synchronous durable journal.
// It uses only the local synthetic cookie/CA and never retries a side effect.
const path = process.argv[2]!; if (!path || statSync(path).mode & 0o077) throw new Error("Private local load-client configuration required");
const config = JSON.parse(readFileSync(path, "utf8")) as { origins: string[]; tenants: string[]; ca: string; tps: number };
if (config.origins.some(origin => !/^https:\/\/127\.0\.0\.1:[0-9]+$/.test(origin))) throw new Error("Load client requires local endpoints");
const agent = new Agent({ keepAlive: true, maxSockets: 128, ca: Buffer.from(config.ca, "base64") });
const monotonic = () => Number(process.hrtime.bigint()) / 1e6, delay = monitorEventLoopDelay({ resolution: 20 }); delay.enable();
const api = <T>(tenant: string, path: string, method = "GET", value?: unknown): Promise<T> => new Promise((resolve, reject) => {
  const origin = config.origins[config.tenants.indexOf(tenant) % config.origins.length]!, bytes = value === undefined ? null : Buffer.from(JSON.stringify(value));
  const req = request(`${origin}/v1/execution/${path}`, { method, agent, headers: { cookie: "__Host-anyvia-session=load-cookie", "x-anyvia-tenant": tenant, "x-anyvia-csrf": "load-csrf", origin, ...(bytes ? { "content-type": "application/json", "content-length": String(bytes.length) } : {}) } }, response => {
    const chunks: Buffer[] = []; response.on("data", chunk => chunks.push(Buffer.from(chunk))); response.on("end", () => { try { const data = JSON.parse(Buffer.concat(chunks).toString()); if ((response.statusCode ?? 500) >= 400) reject(Object.assign(new Error("load_request_rejected"), { code: data.error })); else resolve(data); } catch (error) { reject(error); } });
  }); req.setTimeout(15000, () => req.destroy(new Error("load_request_timeout"))); req.on("error", reject); req.end(bytes);
});
let busy = false; const runtime: unknown[] = []; let priorCpu = process.cpuUsage(), prior = performance.now();
const sample = setInterval(() => { const at = performance.now(), cpu = process.cpuUsage(); runtime.push({ at: Date.now(), cpu_cores: (cpu.user + cpu.system - priorCpu.user - priorCpu.system) / ((at - prior) * 1000), event_loop_p95_ms: delay.percentile(95) / 1e6, event_loop_max_ms: delay.max / 1e6, rss_bytes: process.memoryUsage().rss }); prior = at; priorCpu = cpu; delay.reset(); }, 2000); sample.unref();
process.on("message", (command: { id: number; kind: "window" | "surface"; repeat?: number; duration?: number; tenant?: string; task?: string; terminal?: number }) => { void (async () => {
  if (command.kind === "surface") {
    const value = await api<{ task: { state: string } }>(command.tenant!, `tasks/${command.task!}`); if (value.task.state !== "completed") throw new Error("Committed terminal receipt missing from live Surface");
    process.send?.({ type: "reply", id: command.id, ok: true, receipt_ms: monotonic() - command.terminal! }); return;
  }
  if (busy || !Number.isSafeInteger(command.duration) || command.duration! < 1) throw new Error("Invalid load window"); busy = true;
  try {
    const started = performance.now(), work = new Set<Promise<void>>(); let scheduled = 0;
    const offer = () => {
      const index = scheduled++, tenant = config.tenants[(command.repeat! * 997 + index) % config.tenants.length]!, submitted = monotonic(), submittedWall = Date.now();
      process.send?.({ type: "offered" });
      const promise = api<{ id: string }>(tenant, "tasks", "POST", { ...submission(randomUUID()), deadline: submittedWall + 1_800_000 }).then(task => { process.send?.({ type: "accepted", task: task.id, tenant, submitted, submittedWall, l1_ms: monotonic() - submitted }); }).catch(error => { process.send?.({ type: "failure", phase: "L1", code: String(error?.code ?? error?.name ?? "unknown") }); }).finally(() => { work.delete(promise); }); work.add(promise);
    };
    // The last clock sample cannot remove the last scheduled requests from a
    // window. All duration*tps offers retain their original deadline and identity.
    const timer = setInterval(() => { const due = Math.min(command.duration! * config.tps, Math.floor((performance.now() - started) / 1000 * config.tps)); while (scheduled < due) offer(); }, 10);
    await new Promise(resolve => setTimeout(resolve, command.duration! * 1000)); clearInterval(timer); while (scheduled < command.duration! * config.tps) offer(); await Promise.all(work);
    process.send?.({ type: "reply", id: command.id, ok: true });
  } finally { busy = false; }
})().catch(error => process.send?.({ type: "reply", id: command.id, ok: false, code: String(error?.code ?? error?.name ?? "unknown") })); });
process.once("disconnect", () => { clearInterval(sample); delay.disable(); agent.destroy(); writeFileSync(join(dirname(path), "load-client-runtime.json"), JSON.stringify(runtime, null, 2)); process.exit(0); });
process.send?.({ type: "ready" });
