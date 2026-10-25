import { createServer } from "node:http";
import { readFileSync, mkdirSync } from "node:fs";
import { resolve, relative, isAbsolute } from "node:path";
import { chromium, firefox, webkit } from "playwright";
import { WebSocket } from "ws";
import { expect, it } from "vitest";
import { resolveBrowserEngine } from "../src/test-support/browser-diagnostics.js";
import { Inbox, owner, r6Gateway } from "./helpers/r6-gateway.js";

it("device authorization deep link, polling, ignore, advanced clear and manual approval work without a vault", async () => {
  const root = resolve("apps/web/dist/owner");
  const server = createServer((request, response) => {
    const path = new URL(request.url!, "http://localhost").pathname, file = resolve(root, "." + (path === "/" ? "/index.html" : path));
    const child = relative(root, file);
    if (isAbsolute(child) || child.startsWith("..")) { response.writeHead(404).end(); return; }
    try { response.setHeader("Content-Type", file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : file.endsWith(".svg") ? "image/svg+xml" : "text/html"); response.end(readFileSync(file)); }
    catch { response.writeHead(404).end(); }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(server.address() as {port:number}).port}`, f = await r6Gateway(undefined, {allowedOrigins:[url]});
  const engine = resolveBrowserEngine(), browser = await ({chromium, firefox, webkit})[engine].launch({headless:true});
  const page = await browser.newPage({viewport:{width:390,height:844}}), sockets: WebSocket[] = [], errors: string[] = [];
  page.on("pageerror", error => errors.push(String(error))); page.setDefaultTimeout(12000);
  const connect = async (id: string) => {
    const socket = new WebSocket(f.url.replace("http", "ws") + "/ws"); sockets.push(socket); const inbox = new Inbox(socket); await inbox.next("hello");
    socket.send(JSON.stringify({type:"pair.request",device_id:id,label:"验收设备"})); return String((await inbox.next("pairing.required")).code);
  };
  try {
    await page.addInitScript(() => localStorage.setItem("octoooo.pages", JSON.stringify({hidden:["devices"],order:[]})));
    await page.goto(url + "/#o-devices"); await page.getByLabel("Gateway 地址").fill(f.url); await page.getByRole("button", {name:"连接",exact:true}).click(); await page.getByLabel("Owner Token").fill(owner); await page.getByRole("button", {name:"解锁",exact:true}).click();
    // No initialized personal vault: the explicit authorization destination must win over onboarding.
    await page.getByRole("heading", {name:"设备",exact:true}).waitFor();
    expect(await page.getByRole("region", {name:"设备授权",exact:true}).evaluate(element => element === document.activeElement)).toBe(true);
    const code = await connect("ui-reminder-device"); await page.getByText(code, {exact:true}).waitFor();
    await page.getByRole("button", {name:"忽略此设备",exact:true}).click();
    await page.getByText("已忽略此设备的授权提醒，仍可手动授权。", {exact:true}).waitFor();
    expect((await (await f.request("/v1/devices",owner)).json() as {devices:unknown[]}).devices).toHaveLength(0);
    await page.getByText("高级", {exact:true}).click();
    await page.getByRole("button", {name:"清除忽略",exact:true}).click();
    await page.getByRole("button", {name:"忽略此设备",exact:true}).waitFor();
    expect(await page.getByRole("button", {name:"清除忽略",exact:true}).isDisabled()).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const out = resolve("test-results/pairing-attention", engine); mkdirSync(out, {recursive:true}); await page.screenshot({path:resolve(out,"authorization.png"),fullPage:true});
    const card = page.locator("li").filter({has:page.getByText(code,{exact:true})}); await card.locator("button.primary").click();
    await page.getByText(code,{exact:true}).waitFor({state:"detached"});
    expect((await (await f.request("/v1/pairing-attention",owner)).json() as {pendingCount:number}).pendingCount).toBe(0);
    expect(errors).toEqual([]);
  } finally { for (const socket of sockets) socket.terminate(); await browser.close(); await f.close(); server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())); }
}, 60000);
