import { expect, it } from "vitest";
import { WebSocket } from "ws";
import { once } from "node:events";
import { Inbox, owner, r6Gateway } from "./helpers/r6-gateway.js";

it.each(["1.0.0", "1.1.0"])("pairing %s never shares a challenge or token with a copied public tuple", async protocol => {
  const f = await r6Gateway(), sockets: WebSocket[] = [];
  try {
    const connect = async () => {
      const socket = new WebSocket(f.url.replace("http", "ws") + "/ws"); sockets.push(socket);
      const inbox = new Inbox(socket); await inbox.next("hello"); return { socket, inbox };
    };
    const first = await connect(), other = await connect();
    const request = { type: "pair.request", device_id: "owned-pair", label: "synthetic", ...(protocol === "1.1.0" ? { protocol_version: protocol, capabilities: [] } : {}) };
    first.socket.send(JSON.stringify(request)); const challenge = await first.inbox.next("pairing.required");
    other.socket.send(JSON.stringify(request)); await other.inbox.next("error");
    first.socket.send(JSON.stringify(request)); expect((await first.inbox.next("pairing.required")).code).toBe(challenge.code);
    const response = await f.request(`/v1/pairings/${String(challenge.code)}/approve`, owner, "POST", { role: "surface", target: "web-surface", scopes: ["activity:view"] });
    expect(response.status).toBe(200); const approved = await response.json() as { token: string };
    expect((await first.inbox.next("pairing.approved")).token).toBe(approved.token);
    other.socket.send(JSON.stringify({ type: "ping" })); await other.inbox.next("error");
    expect(other.inbox.messages.some(message => message.type === "pairing.required" || message.type === "pairing.approved")).toBe(false);
    first.socket.send(JSON.stringify({ type: "auth", device_id: "owned-pair", token: approved.token }));
    await first.inbox.next("auth.ok");
  } finally { for (const socket of sockets) socket.terminate(); await f.close(); }
});

it("a disconnected challenge cannot be approved or recovered by a later anonymous socket", async () => {
  const f = await r6Gateway(); let socket: WebSocket | undefined;
  try {
    const open = async () => { socket = new WebSocket(f.url.replace("http", "ws") + "/ws"); const inbox = new Inbox(socket); await inbox.next("hello"); socket.send(JSON.stringify({ type: "pair.request", device_id: "closed-pair", label: "synthetic" })); return inbox.next("pairing.required"); };
    const old = await open(); const closed = once(socket!, "close"); socket!.close(); await closed;
    expect((await f.request(`/v1/pairings/${String(old.code)}/approve`, owner, "POST", { role: "surface", target: "web-surface", scopes: ["activity:view"] })).status).toBe(409);
    const fresh = await open(); expect(fresh.code).not.toBe(old.code);
    expect((await f.request(`/v1/pairings/${String(old.code)}/approve`, owner, "POST", { role: "surface", target: "web-surface", scopes: ["activity:view"] })).status).toBe(400);
  } finally { socket?.terminate(); await f.close(); }
});
