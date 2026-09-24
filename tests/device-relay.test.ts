import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { startDeviceRelay } from "../src/device-relay.js";
import { Inbox, owner, r6Gateway, source } from "./helpers/r6-gateway.js";

const fixtures: Array<{ close(): Promise<void> }> = [];
afterEach(async () => { for (const fixture of fixtures.splice(0)) await fixture.close(); });

async function setup() {
  const gateway = await r6Gateway();
  const relay: Server = await startDeviceRelay({ port: 0, upstream: gateway.url });
  const address = relay.address() as AddressInfo;
  expect(address.address).toBe("127.0.0.1");
  const base = `http://127.0.0.1:${address.port}`;
  const sockets: WebSocket[] = [];
  fixtures.push({ close: async () => { for (const socket of sockets) socket.terminate(); await new Promise((done) => relay.close(done)); await gateway.close(); } });
  const via = (path: string, token: string | null, method = "GET", deviceId?: string, body?: unknown) => fetch(`${base}${path}`, {
    method,
    headers: { ...(token === null ? {} : { Authorization: `Bearer ${token}` }), "Content-Type": "application/json", "Octoooo-Protocol-Version": "1.1.0", ...(deviceId === undefined ? {} : { "x-octo-device-id": deviceId }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const socket = async () => {
    const ws = new WebSocket(`${base.replace("http", "ws")}/ws`); sockets.push(ws);
    const inbox = new Inbox(ws); await inbox.next("hello");
    return { ws, inbox };
  };
  return { gateway, via, socket };
}

describe("device relay", () => {
  it("does not expose owner, source, test-inbox, event, assistant or static routes", async () => {
    const { via } = await setup();
    for (const [method, path, token] of [
      ["GET", "/v2/owner/management", owner], ["PUT", "/v2/owner/management/device/test-device", owner],
      ["GET", "/v1/devices", owner], ["GET", "/v1/owner/activities", owner], ["GET", "/v2/owner/usage", owner], ["GET", "/v1/test-inbox", owner],
      ["POST", "/v1/events", source], ["POST", "/v2/source-observations", source], ["GET", "/v1/context", owner],
      ["POST", "/v1/pairings/123456/approve", owner], ["GET", "/health", null], ["GET", "/", null], ["GET", "/v2/usage/../owner/usage", owner],
    ] as const) {
      const response = await via(path, token, method);
      expect(response.status, `${method} ${path}`).toBe(404);
      expect(await response.json()).toEqual({ error: "设备入口不支持此请求" });
    }
  });

  it("forwards device queries with device credentials and still rejects owner tokens on device routes", async () => {
    const { gateway, via } = await setup();
    const phone = await gateway.pair("relay-phone");
    expect((await via("/v1/assistant/status", owner)).status).toBe(401);
    expect((await via("/v1/assistant/status", phone.token, "GET", phone.id)).status).toBe(200);
    const snapshot = await via("/v2/sync/snapshot?limit=10", phone.token, "GET", phone.id);
    expect(snapshot.status).toBe(200);
    expect((await via("/v2/usage", phone.token, "GET", phone.id)).status).toBe(200);
    expect((await via("/v2/presentation/bootstrap", phone.token, "GET", phone.id)).status).toBe(200);
    expect((await via("/v2/presentation/bootstrap", null)).status).toBe(401);
    expect((await via("/v2/owner/presentation/profiles", owner)).status).toBe(404);
    expect((await via("/v2/agent-input/catalog", phone.token, "GET", phone.id)).status).toBe(200);
    expect((await via("/v2/agent-control/unknown", owner, "GET")).status).toBe(404);
    expect((await via("/v2/sync/snapshot?limit=10", null)).status).toBe(401);
    expect([401, 403]).toContain((await via("/v2/sync/snapshot?limit=10", owner, "GET", phone.id)).status);
    const created = await gateway.request("/v1/events", source, "POST", { title: "relay", body: "relay" });
    const activityId = ((await created.json()) as { activity: { id: string } }).activity.id;
    expect((await via(`/v1/activities/${activityId}/read`, phone.token, "POST", phone.id, {})).status).toBe(200);
  });

  it("relays device socket authentication and read but rejects assistant and audio messages", async () => {
    const { gateway, socket } = await setup();
    const phone = await gateway.pair("relay-socket");
    const { ws, inbox } = await socket();
    ws.send(JSON.stringify({ type: "assistant.turn", conversation_id: "c", turn_id: "t", text: "hi" }));
    expect((await inbox.next("error")).error).toBe("设备入口仅支持查询与读态");
    ws.send(JSON.stringify({ type: "audio.begin", audio_id: "a" }));
    expect((await inbox.next("error")).error).toBe("设备入口仅支持查询与读态");
    ws.send(JSON.stringify({ type: "auth", device_id: phone.id, token: phone.token, protocol_version: "1.1.0", capabilities: ["device_profile", "presentation_tiers"] }));
    await inbox.next("auth.ok");
    await inbox.next("sync");
    ws.send(JSON.stringify({ type: "ping" }));
    await inbox.next("pong");
  });

  it("parses binary JSON frames like the gateway does (iOS sends .data frames)", async () => {
    const { socket } = await setup();
    const { ws, inbox } = await socket();
    ws.send(Buffer.from(JSON.stringify({ type: "assistant.turn", conversation_id: "c", turn_id: "t", text: "hi" })), { binary: true });
    expect((await inbox.next("error")).error).toBe("设备入口仅支持查询与读态");
    ws.send(Buffer.from("not json"), { binary: true });
    expect((await inbox.next("error")).error).toBe("设备入口仅支持查询与读态");
    ws.send(Buffer.from(JSON.stringify({ type: "pair.request", device_id: "relay-binary-phone", label: "relay-binary-phone", protocol_version: "1.1.0", capabilities: [] })), { binary: true });
    expect(String((await inbox.next("pairing.required")).code)).toMatch(/^[0-9]{6}$/u);
  });

  it("forwards text assistant HTTP but still rejects WS assistant and audio", async () => {
    const { gateway, via, socket } = await setup();
    const phone = await gateway.pair("relay-assistant");
    const body = { conversation_id: "00000000-0000-4000-8000-000000000001", turn_id: "00000000-0000-4000-8000-000000000002", text: "查看未读事项", channel: "siri" };
    const turns = await via("/v1/assistant/turns", phone.token, "POST", phone.id, body);
    expect(turns.status).toBe(200);
    expect(await turns.json()).toMatchObject({ type: "assistant.reply", speech: expect.any(String) });
    expect((await via("/v1/assistant/turns", null, "POST", undefined, body)).status).toBe(401);
    expect((await via("/v1/events", source, "POST", undefined, { title: "nope", body: "nope" })).status).toBe(404);
    const { ws, inbox } = await socket();
    ws.send(JSON.stringify({ type: "assistant.turn", conversation_id: "c", turn_id: "t", text: "hi" }));
    expect((await inbox.next("error")).error).toBe("设备入口仅支持查询与读态");
    ws.send(JSON.stringify({ type: "audio.begin", audio_id: "a" }));
    expect((await inbox.next("error")).error).toBe("设备入口仅支持查询与读态");
  });

  it("allows pairing requests through the socket without granting approval", async () => {
    const { socket, via } = await setup();
    const { ws, inbox } = await socket();
    ws.send(JSON.stringify({ type: "pair.request", device_id: "relay-new-phone", label: "relay-new-phone", protocol_version: "1.1.0", capabilities: [] }));
    const challenge = await inbox.next("pairing.required");
    expect(String(challenge.code)).toMatch(/^[0-9]{6}$/u);
    expect((await via(`/v1/pairings/${String(challenge.code)}/approve`, owner, "POST", undefined, { role: "surface", target: "web-surface", scopes: ["activity:view"] })).status).toBe(404);
  });
});
