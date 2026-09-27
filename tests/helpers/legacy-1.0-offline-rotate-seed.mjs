#!/usr/bin/env node
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { WebSocket } from "ws";

const root = process.cwd();
const { Gateway } = await import(pathToFileURL(join(root, "src/gateway.ts")).href);

const sourceToken = process.env.OCTO_SOURCE_TOKEN;
const ownerToken = process.env.OCTO_OWNER_TOKEN;
if (sourceToken === undefined || ownerToken === undefined) {
  throw new Error("缺少 OCTO_SOURCE_TOKEN / OCTO_OWNER_TOKEN");
}

const dataDir = join(root, "legacy-offline-data");
if(process.platform === "win32"){const {ensurePrivateDirectory}=await import(pathToFileURL(join(root,"src/private-fs.ts")).href);ensurePrivateDirectory(dataDir);}else{mkdirSync(dataDir, { recursive: true, mode: 0o700 });chmodSync(dataDir, 0o700);}

const config = {
  host: "127.0.0.1",
  port: 0,
  databasePath: join(dataDir, "state.sqlite"),
  eventLogPath: join(dataDir, "events.jsonl"),
  providerInventoryPath: join(root, "devices.yaml"),
  sourceToken,
  ownerToken,
  pairingTtlMs: 60_000,
  maxBodyBytes: 32 * 1024,
  callback: null,
  ntfy: null,
};

function attachInbox(socket) {
  const queued = [];
  const waiters = new Map();
  socket.on("message", (data) => {
    const message = JSON.parse(data.toString());
    const waiter = waiters.get(message.type)?.shift();
    if (waiter === undefined) queued.push(message);
    else waiter.resolve(message);
  });
  return {
    next(type) {
      const index = queued.findIndex((message) => message.type === type);
      if (index >= 0) return Promise.resolve(queued.splice(index, 1)[0]);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`等待 ${type} 超时`)), 8_000);
        const entry = {
          resolve: (message) => {
            clearTimeout(timer);
            resolve(message);
          },
        };
        const list = waiters.get(type) ?? [];
        list.push(entry);
        waiters.set(type, list);
      });
    },
  };
}

async function approveOffline(baseUrl, deviceId) {
  const socket = new WebSocket(`${baseUrl.replace("http", "ws")}/ws`);
  const inbox = attachInbox(socket);
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  await inbox.next("hello");
  socket.send(JSON.stringify({ type: "pair.request", device_id: deviceId, label: deviceId }));
  const challenge = await inbox.next("pairing.required");
  const approvalResponse = await fetch(`${baseUrl}/v1/pairings/${challenge.code}/approve`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${ownerToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      role: "surface",
      scopes: ["activity:view", "activity:read", "reply:create"],
      target: "web-surface",
    }),
  });
  if (!approvalResponse.ok) {
    throw new Error(`批准失败 HTTP ${String(approvalResponse.status)}`);
  }
  const approval = await approvalResponse.json();
  await inbox.next("pairing.approved");
  socket.close();
  return approval.token;
}

const gateway = new Gateway(config);
const address = await gateway.start();
const originalToken = await approveOffline(address.url, "legacy-offline-web");

const posted = await fetch(`${address.url}/v1/events`, {
  method: "POST",
  headers: {
    Authorization: `Bearer ${sourceToken}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ title: "offline-legacy", body: "无投递旧正文" }),
});
if (posted.status !== 201) {
  throw new Error(`投递失败 HTTP ${String(posted.status)}`);
}
const created = await posted.json();
const activity = created.activity;
const deliveryCount = Array.isArray(activity.deliveries) ? activity.deliveries.length : 0;

const historyHeaders = {
  Authorization: `Bearer ${originalToken}`,
  "x-octo-device-id": "legacy-offline-web",
};
const beforeRotate = await fetch(`${address.url}/v1/activities?scope=history`, {
  headers: historyHeaders,
});
if (beforeRotate.status !== 200) {
  throw new Error(`旧 history 失败 HTTP ${String(beforeRotate.status)}`);
}
const beforeBody = await beforeRotate.json();
const beforeIds = beforeBody.activities.map((item) => item.id);
if (!beforeIds.includes(activity.id)) {
  throw new Error("旧 history 未见离线批准设备的 Activity");
}

const rotateResponse = await fetch(`${address.url}/v1/devices/legacy-offline-web/rotate`, {
  method: "POST",
  headers: { Authorization: `Bearer ${ownerToken}` },
});
if (rotateResponse.status !== 200) {
  throw new Error(`rotate 失败 HTTP ${String(rotateResponse.status)}`);
}
const rotated = await rotateResponse.json();

const routingEvents = gateway.store
  .listEvents()
  .filter((event) => event.type === "routing.decided")
  .map((event) => ({
    event_id: event.event_id,
    activity_id: event.subject.id,
    sha256: createHash("sha256").update(JSON.stringify(event)).digest("hex"),
    targets: event.payload.kind === "inline" ? event.payload.data.targets : [],
  }));

await gateway.stop();

process.stdout.write(
  `${JSON.stringify({
    databasePath: config.databasePath,
    eventLogPath: config.eventLogPath,
    originalToken,
    rotatedToken: rotated.token,
    activityId: activity.id,
    deliveryCount,
    routingEvents,
  })}\n`,
);
