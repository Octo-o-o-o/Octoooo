import { WebSocket } from "ws";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { gateway: { type: "string" }, identity: { type: "string" }, "device-id": { type: "string" }, ca: { type: "string" } } });
if (!values.gateway || !values.identity || !values["device-id"]) throw new Error("--gateway --identity --device-id are required; identity parent must be private to this user");
const origin = new URL(values.gateway);
if (origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash || (origin.protocol !== "https:" && !(origin.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)))) throw new Error("HTTPS or loopback origin required");
const socket = new WebSocket(origin.origin.replace(/^http/, "ws") + "/ws", { ...(values.ca ? { ca: readFileSync(values.ca) } : {}), handshakeTimeout: 10000, followRedirects: false });
const deadline = setTimeout(() => { socket.terminate(); process.exitCode = 1; }, 120000);
process.exitCode = 1;
let requested = false;
socket.on("message", data => {
  try {
    const message = JSON.parse(String(data));
    if (message.type === "hello" && !requested) {
      requested = true;
      socket.send(JSON.stringify({ type: "pair.request", device_id: values["device-id"], label: "Anyvia 圆形屏 1.75C", protocol_version: "1.1.0", capabilities: ["device_profile", "presentation_tiers"] }));
    } else if (message.type === "pairing.required") {
      console.log(JSON.stringify({ state: "approval_required", code: message.code, expiresAt: message.expires_at }));
    } else if (message.type === "pairing.approved") {
      if (typeof message.token !== "string" || !message.token) throw new Error("Pairing response missing device token");
      writeFileSync(values.identity, JSON.stringify({ gateway: origin.origin, deviceId: values["device-id"], token: message.token }) + "\n", { flag: "wx", mode: 0o600 });
      process.exitCode = 0;
      console.log(JSON.stringify({ state: "paired", deviceId: values["device-id"] }));
      clearTimeout(deadline); socket.close();
    } else if (message.type === "error") throw new Error("Gateway rejected pairing");
  } catch {
    console.error("Pairing failed; no credentials printed. Check the selected identity path and Gateway approval.");
    process.exitCode = 1; clearTimeout(deadline); socket.terminate();
  }
});
socket.on("error", () => { console.error("Pairing transport failed"); process.exitCode = 1; clearTimeout(deadline); });
socket.on("close", () => clearTimeout(deadline));
