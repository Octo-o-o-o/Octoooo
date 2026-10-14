import { chromium, type Browser } from "playwright";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const path = process.argv[2]!;
if (!path || statSync(path).mode & 0o077) throw new Error("Private browser load configuration required");
const config = JSON.parse(readFileSync(path, "utf8")) as { origins: string[]; tenants: string[]; spki: string };
if (!config.origins.length || config.origins.some(origin => !/^https:\/\/127\.0\.0\.1:[0-9]+$/.test(origin)) || !/^[A-Za-z0-9+/]{43}=$/.test(config.spki)) throw new Error("Browser load requires pinned local endpoints");
const monotonic = () => Number(process.hrtime.bigint()) / 1e6;
const samples: Array<{ task: string; frame: string; at: number; queue_ms: number; frames_ms: number }> = [];
const marks = new Map<string, { start?: number; end?: number; pid?: number }>();
const paints: Array<{ frame: string; at: number; pid: number }> = [];
let browser: Browser | undefined, stopping = false, traceOverflow = false;
async function main() {
  browser = await chromium.launch({ headless: true, handleSIGTERM: false, handleSIGINT: false, handleSIGHUP: false, args: [`--ignore-certificate-errors-spki-list=${config.spki}`, "--js-flags=--max-old-space-size=64", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"] });
  const tracing = await browser.newBrowserCDPSession();
  const pages: Array<Awaited<ReturnType<Browser["newBrowserCDPSession"]>>> = [];
  const runtime: unknown[] = []; let sampling = false;
  const timer = setInterval(() => { if (sampling || stopping) return; sampling = true; void tracing.send("SystemInfo.getProcessInfo").then(result => { runtime.push({ at: Date.now(), processes: result.processInfo.map(value => ({ id: value.id, type: value.type, cpu_seconds: value.cpuTime })) }); }).catch(() => {}).finally(() => { sampling = false; }); }, 2000); timer.unref();
  tracing.on("Tracing.dataCollected", ({ value }) => {
    for (const event of value as unknown as Array<{ name: string; ts: number; pid: number; args?: { data?: { frame?: string } } }>) {
      const mark = /^anyvia\.slo\.(start|end)\.([a-f0-9-]{36})$/.exec(event.name);
      if (mark) { const row = marks.get(mark[2]!) ?? {}; row[mark[1] as "start" | "end"] = event.ts; row.pid = event.pid; marks.set(mark[2]!, row); }
      else if (event.name === "Paint" && event.args?.data?.frame) { if (paints.length >= 500000) traceOverflow = true; else paints.push({ frame: event.args.data.frame, at: event.ts, pid: event.pid }); }
    }
  });
  const open = async (tenant: string, index: number) => {
    const origin = config.origins[index % config.origins.length]!;
    const context = await browser!.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addCookies([{ name: "__Host-anyvia-session", value: "load-cookie", url: origin, secure: true, sameSite: "Strict" }]);
    const page = await context.newPage(); const client = await context.newCDPSession(page);
    pages.push(client);
    await client.send("Emulation.setFocusEmulationEnabled", { enabled: true });
    const frame = (await client.send("Page.getFrameTree")).frameTree.frame.id;
    page.on("pageerror", error => { if (!stopping) process.send?.({ type: "failure", code: error.name + ":" + error.message.replace(/[A-Za-z0-9+/_=-]{32,}/g, "[redacted]").slice(0, 160) }); });
    page.on("response", response => { if (!stopping && response.status() >= 400) process.send?.({ type: "failure", code: `HTTP_${response.status()}:${new URL(response.url()).pathname}` }); });
    await page.exposeFunction("anyviaObservedPaint", (task: string, queue_ms: number, frames_ms: number) => {
      if (!/^[a-f0-9-]{36}$/.test(task) || samples.length >= 200000) throw new Error("Browser sample bound exceeded");
      const sample = { task, frame, at: monotonic(), queue_ms, frames_ms }; samples.push(sample); process.send?.({ type: "painted", ...sample });
    });
    await page.addInitScript({ content: `(() => {
      const seen = new Set(), queue = [];
      let painting = false;
      const draw = async () => {
        if (painting) return; painting = true;
        try {
          while (queue.length) {
            const { task, row, observed } = queue.shift(), drawing = performance.now();
            if (!row.isConnected || !row.querySelector(".status-completed")) throw new Error("Completed product row disappeared before paint");
            row.scrollIntoView({ block: "center", behavior: "instant" });
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
            const bounds = row.getBoundingClientRect(), style = getComputedStyle(row);
            if (bounds.width <= 0 || bounds.height <= 0 || bounds.top < 0 || bounds.bottom > innerHeight || style.visibility !== "visible" || style.display === "none") throw new Error("Product completion is not visible");
            performance.mark("anyvia.slo.end."+task);
            await globalThis.anyviaObservedPaint(task, drawing - observed, performance.now() - drawing);
          }
        } finally { painting = false; }
      };
      const scan = () => {
        for (const status of document.querySelectorAll(".task-row .status-completed")) {
          const row = status.closest(".task-row"), task = row.querySelector(".task-id")?.textContent ?? "";
          if (/^[a-f0-9-]{36}$/.test(task) && !seen.has(task)) { performance.mark("anyvia.slo.start."+task); seen.add(task); queue.push({ task, row, observed: performance.now() }); }
        }
        void draw();
      };
      new MutationObserver(scan).observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class"] });
    })();` });
    await page.goto(`${origin}/execution/?tenant=${encodeURIComponent(tenant)}`);
    await page.getByRole("heading", { name: "我的任务", exact: true }).waitFor({ timeout: 30000 });
    await page.getByRole("button", { name: "发送任务", exact: true }).waitFor({ timeout: 30000 });
  };
  for (let index = 0; index < config.tenants.length; index += 4) await Promise.all(config.tenants.slice(index, index + 4).map((tenant, offset) => open(tenant, index + offset)));
  // No offered task exists until ready. Start native tracing after loading the
  // complete historical views so evidence contains every traffic sample while
  // excluding unrelated startup trace volume.
  await tracing.send("Tracing.start", { categories: "devtools.timeline,blink.user_timing", transferMode: "ReportEvents" });
  const stop = async () => {
    if (stopping) return; stopping = true;
    clearInterval(timer); writeFileSync(join(dirname(path), "browser-runtime.json"), JSON.stringify({ runtime, samples }, null, 2), { mode: 0o600 });
    // All traffic and paint observations have ended. Quiesce page polling before
    // extracting evidence; every tenant still has its own real product tab.
    await Promise.all(pages.map(page => page.send("Page.setWebLifecycleState", { state: "frozen" })));
    const ended = new Promise<void>(resolve => tracing.once("Tracing.tracingComplete", () => resolve()));
    await tracing.send("Tracing.end"); await ended;
    const byFrame = new Map<string, number[]>();
    for (const paint of paints) { const key = `${paint.frame}:${paint.pid}`, times = byFrame.get(key) ?? []; times.push(paint.at); byFrame.set(key, times); }
    for (const times of byFrame.values()) times.sort((a, b) => a - b);
    const missing = samples.filter(sample => { const mark = marks.get(sample.task); if (!mark?.start || !mark.end) return true; const times = byFrame.get(`${sample.frame}:${mark.pid}`) ?? []; let low = 0, high = times.length; while (low < high) { const mid = (low + high) >>> 1; if (times[mid]! < mark.start) low = mid + 1; else high = mid; } return times[low] === undefined || times[low]! > mark.end; }).map(sample => sample.task);
    writeFileSync(join(dirname(path), "browser-paint-proof.json"), JSON.stringify({ status: missing.length || traceOverflow ? "FAIL" : "PASS", samples: samples.length, missing_native_paint: missing, trace_overflow: traceOverflow, browser: browser!.version(), viewport: { width: 1280, height: 900 }, tenants: config.tenants.length, active_product_tabs: pages.length, profiles: pages.length, session: "independent synthetic owner context per tenant; independently authorized real product requests", foreground: "headless Chrome focus emulation; actual Paint still required for every sample", tls: "exact local server SPKI pin; no general certificate-error bypass", endpoint: "actual compiled product completed row scrolled into viewport; native Chrome Paint between DOM observation and second animation frame; callback IPC upper bound", marks: Object.fromEntries(marks), paints }, null, 2), { mode: 0o600 });
    await browser!.close(); process.send?.({ type: "stopped", ok: missing.length === 0 && !traceOverflow, samples: samples.length }); process.disconnect?.();
  };
  const failedStop = (error: unknown) => { const value = error as Error; writeFileSync(join(dirname(path), "browser-stop-failure.json"), JSON.stringify({ status: "FAIL", name: value.name, diagnostic: value.message.replace(/[A-Za-z0-9+/_=-]{32,}/g, "[redacted]").slice(0, 240) }), { mode: 0o600 }); };
  process.on("message", value => { if ((value as { kind: string }).kind === "stop") void stop().catch(error => { failedStop(error); process.send?.({ type: "stopped", ok: false }); process.exit(1); }); });
  process.once("SIGTERM", () => { void stop().catch(failedStop).finally(() => process.exit(0)); });
  process.once("disconnect", () => { if (!stopping) void browser?.close().finally(() => process.exit(0)); });
  process.send?.({ type: "ready", browser: browser.version() });
}
void main().catch(() => { process.send?.({ type: "failed" }); void browser?.close().finally(() => process.exit(1)); });
