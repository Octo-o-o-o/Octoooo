import { afterEach, describe, expect, it } from "vitest";
import { codexThreadObservation } from "../src/adapters/codex-observer.js";
import { QueryAuthorization } from "../src/authorization.js";
import { owner, r6Gateway, source, Inbox } from "./helpers/r6-gateway.js";
import { WebSocket } from "ws";
import { Store } from "../src/store.js";

const fixtures: Array<Awaited<ReturnType<typeof r6Gateway>>> = [];
afterEach(async () => { for (const f of fixtures.splice(0)) await f.close(); });
async function setup() { const f = await r6Gateway(); fixtures.push(f); return f; }
const root = "/v2/owner/management";
function version(f: Awaited<ReturnType<typeof setup>>, id: string) {
  const { binding_id, generation } = f.gateway.authorization.description(id);
  return { binding_id, generation };
}

describe("可选 OWNER 管理面", () => {
  it("仅 owner 可查看无凭据清单；无需管理页，设备默认可接收和读取", async () => {
    const f = await setup(); const device = await f.pair("console-device");
    expect((await f.request(root, source)).status).toBe(401);
    expect((await f.request(root, device.token, "GET", undefined, device.id)).status).toBe(401);
    const response = await f.request(root, owner); expect(response.status).toBe(200);
    const catalog = await response.json();
    expect(catalog.devices[0]).toMatchObject({ id: device.id, enabled: true, active: true, connected: true });
    expect(catalog.devices[0].scopes).toContain("quota:view");
    expect(JSON.stringify(catalog)).not.toContain("token_hash");
    expect(JSON.stringify(catalog)).not.toContain(device.token);
    expect((await f.request("/v1/events", source, "POST", { title: "默认投递", body: "测试" })).status).toBe(201);
    expect((await device.inbox.next("activity.created")).type).toBe("activity.created");
  });

  it("暂停立即阻断 HTTP/WS 和子设备，恢复保留 token；撤销不能通过启用绕过", async () => {
    const f = await setup(); const parent = await f.pair("parent-device");
    const child = await f.pair("child-device", ["activity:view"]);
    f.gateway.authorization.bindChild(child.id, parent.id);
    const put = (enabled: boolean) => f.request(`${root}/device/${parent.id}`, owner, "PUT", { enabled, ...version(f, parent.id) });
    expect((await put(false)).status).toBe(200);
    expect((await parent.inbox.next("error")).code).toBe("authorization_changed");
    expect(f.gateway.authorization.active(child.id)).toBe(false);
    expect((await f.request("/v2/sync/snapshot", parent.token, "GET", undefined, parent.id)).status).toBe(423);
    expect((await f.request("/v2/sync/snapshot", child.token, "GET", undefined, child.id)).status).toBe(423);
    const ws = new WebSocket(f.url.replace("http", "ws") + "/ws"); const inbox = new Inbox(ws);
    try {
      await inbox.next("hello"); ws.send(JSON.stringify({ type: "auth", device_id: parent.id, token: parent.token }));
      expect((await inbox.next("error")).code).toBe("authorization_changed");
    } finally { ws.terminate(); }
    const reopenedStore = new Store(f.gateway.store.database.name);
    try {
      const reopened = new QueryAuthorization(reopenedStore, f.gateway.routing);
      expect(reopened.enabled("device", parent.id)).toBe(false);
    } finally { reopenedStore.close(); }
    expect((await put(true)).status).toBe(200);
    expect(f.gateway.authorization.active(child.id)).toBe(true);
    await f.reconnect(parent.id, parent.token);
    expect((await f.request("/v2/sync/snapshot", parent.token, "GET", undefined, parent.id)).status).toBe(200);
    expect((await f.request(`/v1/devices/${parent.id}/revoke`, owner, "POST")).status).toBe(200);
    expect((await put(true)).status).toBe(409);
    await f.pair(parent.id);
    expect(f.gateway.authorization.enabled("device", parent.id)).toBe(true);
  });

  it("权限保存验证版本、角色与父端，旧会话与游标失效，scope 真实收缩", async () => {
    const f = await setup(); const device = await f.pair("permission-device");
    const snapshot = await (await f.request("/v2/sync/snapshot", device.token, "GET", undefined, device.id)).json();
    const initial = version(f, device.id);
    const put = (change: object) => f.request(`${root}/device/${device.id}`, owner, "PUT", { ...initial, ...change });
    expect((await put({ scopes: ["event:create"] })).status).toBe(400);
    expect((await put({ enabled: "false" })).status).toBe(400);
    expect((await put({ scopes: ["activity:view"], grant: { source_ids: ["webhook"], source_keys: [], activity_ids: [], include_history: false } })).status).toBe(200);
    expect((await put({ enabled: false })).status).toBe(409);
    expect((await f.request("/v2/usage", device.token, "GET", undefined, device.id)).status).toBe(403);
    expect(f.gateway.authorization.description(device.id).mode).toBe("explicit");
    expect((await f.request(`/v2/sync/delta?cursor=${encodeURIComponent(snapshot.cursor)}`, device.token, "GET", undefined, device.id)).status).toBe(409);
    const child = await f.pair("readonly-child", ["activity:view"]);
    f.gateway.authorization.bindChild(child.id, device.id);
    expect((await f.request(`${root}/device/${child.id}`, owner, "PUT", { ...version(f, child.id), scopes: ["activity:view", "reply:create"] })).status).toBe(400);
  });

  it("暂停来源覆盖 REST 与进程内 adapter，保留历史且不影响其他来源", async () => {
    const f = await setup();
    const observation = (source_id: string, id: string) => codexThreadObservation({ source_id, host_id: "test-host", instance_id: "test-install" },
      { thread: { id, name: "test", status: { type: "idle" } } }, new Date().toISOString());
    const value = observation("codex", "first");
    expect((await f.request("/v2/source-observations", source, "POST", value)).status).toBe(201);
    expect((await f.request(`${root}/source/codex`, source, "PUT", { enabled: false })).status).toBe(401);
    expect((await f.request(`${root}/source/unknown`, owner, "PUT", { enabled: false })).status).toBe(404);
    expect((await f.request(`${root}/source/codex`, owner, "PUT", { enabled: false })).status).toBe(200);
    expect((await f.request("/v2/source-observations", source, "POST", observation("codex", "second"))).status).toBe(403);
    expect(() => f.gateway.observations.ingest(observation("codex", "direct"))).toThrow("来源接入已暂停");
    expect(f.gateway.observations.list()).toHaveLength(1);
    expect((await f.request("/v2/source-observations", source, "POST", observation("cursor", "other"))).status).toBe(201);
    expect((await f.request(`${root}/source/codex`, owner, "PUT", { enabled: true })).status).toBe(200);
    expect((await f.request("/v2/source-observations", source, "POST", observation("codex", "third"))).status).toBe(201);
  });
});
