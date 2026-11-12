import { afterEach, describe, expect, it, vi } from "vitest";
import { tmpdir } from "node:os";
import { DeviceClient, type AgentInputTarget } from "../packages/client/src/client.js";
import { OnDemandClient, shortResult, type OnDemandJournal, type OnDemandRecord } from "../packages/client/src/on-demand.js";
import type { AgentCatalog, AgentMessageView } from "@anyvia/contracts/resources";
import { r6Gateway, owner, source } from "./helpers/r6-gateway.js";
import { codexRuntime } from "./helpers/codex-runtime.js";
import type { SnapshotPage } from "../packages/client/src/sync-types.js";

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => { vi.useRealTimers(); for (const close of cleanups.splice(0).reverse()) await close(); });
class Journal implements OnDemandJournal {
  value: OnDemandRecord | null = null;
  read(): Promise<OnDemandRecord | null> { return Promise.resolve(structuredClone(this.value)); }
  replace(expected: OnDemandRecord | null, value: OnDemandRecord): Promise<void> {
    if (JSON.stringify(this.value) !== JSON.stringify(expected)) return Promise.reject(new Error("journal_conflict"));
    this.value = structuredClone(value); return Promise.resolve();
  }
}
const catalog: AgentCatalog = { protocol: "anyvia-agent-input/1", projects: [{ id: "project", name: "中文项目", provider: "codex", host: "fixture", workspace_revision: "revision-1" }],
  sessions: [{ id: "session", project_id: "project", native_id: null, source_key: null, title: "继续这个任务", paused: 0, steer: false }] };
const target: AgentInputTarget = { session_id: "session" };
function message(id: string, text = "你好"): AgentMessageView { return { id, session_id: "session", text, state: "queued", position: 1, revision: 1, native_turn: null, result: "", reason: "", expires_at: Date.now() + 60000 }; }
function mock(fetcher: typeof fetch, journal = new Journal(), displayLeaseMs = 60000) {
  const device = new DeviceClient({ baseUrl: "http://127.0.0.1:1111", fetch: fetcher }); device.bind({ id: "fixture", token: "synthetic" });
  const client = new OnDemandClient(device, { binding: "fixture-binding", journal, profile: { pageSize: 16, summaryCharacters: 160, displayLeaseMs } });
  cleanups.push(() => client.dispose()); return { client, device, journal };
}

describe("on-demand lifecycle and original-operation journal", () => {
  it("does nothing on construction/restore; no network timer, and expires display locally", async () => {
    vi.useFakeTimers(); const fetcher = vi.fn<typeof fetch>(async () => Response.json(catalog));
    const { client } = mock(fetcher, new Journal(), 1000);
    await client.restore(); expect(fetcher).not.toHaveBeenCalled();
    await client.catalog(); expect(client.getSnapshot().catalog).toEqual(catalog);
    await vi.advanceTimersByTimeAsync(1001); expect(client.getSnapshot().catalog).toBeNull(); expect(client.getSnapshot().stale).toBe(true);
    await vi.advanceTimersByTimeAsync(600000); expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("persists metadata before sending and only accepts a matched server receipt", async () => {
    const journal = new Journal(); let posts = 0;
    const { client } = mock(async (url, init) => {
      if (String(url).endsWith("catalog")) return Response.json(catalog);
      posts++; const body = JSON.parse(String(init?.body)) as { request_id: string; text: string };
      expect(journal.value).toMatchObject({ requestId: body.request_id, phase: "uncertain" });
      expect(JSON.stringify(journal.value)).not.toContain(body.text);
      expect(client.getSnapshot().phase).toBe("sending");
      return Response.json(message(body.request_id, body.text), { status: 202 });
    }, journal);
    await client.catalog(); await client.submit(target, "你好");
    expect(posts).toBe(1); expect(client.getSnapshot().phase).toBe("accepted"); expect(journal.value?.phase).toBe("accepted");
  });
  it("does not send if durable storage fails", async () => {
    const journal = new Journal(); journal.replace = () => Promise.reject(new Error("storage unavailable"));
    const fetcher = vi.fn<typeof fetch>(async () => Response.json(catalog)); const { client } = mock(fetcher, journal);
    await client.catalog(); await expect(client.submit(target, "你好")).rejects.toThrow("storage"); expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("lost ACK, process recreation, and 404 all retain original uncertainty without POST replay", async () => {
    const journal = new Journal(); let posts = 0;
    const fetcher: typeof fetch = async (url, init) => {
      if (String(url).endsWith("catalog")) return Response.json(catalog);
      if (init?.method === "POST") { posts++; throw new TypeError("connection lost after send"); }
      return Response.json({ error: "not found" }, { status: 404 });
    };
    const first = mock(fetcher, journal).client; await first.catalog(); await expect(first.submit(target, "你好")).rejects.toThrow();
    expect(first.getSnapshot().phase).toBe("unknown"); const id = journal.value!.requestId; first.dispose();
    const recovered = mock(fetcher, journal).client; await recovered.restore(); expect(recovered.getSnapshot().record?.requestId).toBe(id);
    await expect(recovered.reconcile()).rejects.toMatchObject({ status: 404 }); expect(recovered.getSnapshot().phase).toBe("unknown");
    await recovered.catalog(); await expect(recovered.submit(target, "不要重发")).rejects.toThrow("reconciliation");
    expect(posts).toBe(1); expect(journal.value!.requestId).toBe(id);
  });
  it("rejects corrupt ACK, then reads only the original request ID", async () => {
    const journal = new Journal(); let posts = 0;
    const { client } = mock(async (url, init) => {
      if (String(url).endsWith("catalog")) return Response.json(catalog);
      if (init?.method === "POST") { posts++; return Response.json(message(crypto.randomUUID())); }
      expect(String(url)).toContain(journal.value!.requestId); return Response.json(message(journal.value!.requestId));
    }, journal);
    await client.catalog(); await expect(client.submit(target, "你好")).rejects.toThrow("unknown");
    await client.reconcile(); expect(client.getSnapshot().phase).toBe("accepted"); expect(posts).toBe(1);
  });
  it("blocks second concurrent intent across controllers sharing an atomic journal", async () => {
    const journal = new Journal(); let finish!: (value: Response) => void, posts = 0;
    const fetcher: typeof fetch = async (url) => String(url).endsWith("catalog") ? Response.json(catalog) : (posts++, new Promise(resolve => { finish = resolve; }));
    const a = mock(fetcher, journal).client, b = mock(fetcher, journal).client; await a.catalog(); await b.catalog();
    const sending = a.submit(target, "你好"); await vi.waitFor(() => expect(posts).toBe(1));
    await expect(b.submit(target, "第二个意图")).rejects.toThrow("reconciliation");
    finish(Response.json(message(journal.value!.requestId))); await sending; expect(posts).toBe(1);
  });
  it.each([401, 403, 423])("clears visible content on %s but retains uncertain metadata", async status => {
    const journal = new Journal(); const { client } = mock(async (url) => String(url).endsWith("catalog") ? Response.json(catalog) : new Response("denied", { status }), journal);
    await client.catalog(); await expect(client.submit(target, "你好")).rejects.toMatchObject({ status });
    expect(client.getSnapshot()).toMatchObject({ phase: "unauthorized", catalog: null, receipt: null }); expect(journal.value?.phase).toBe("uncertain");
  });
  it("sleep ignores late reads and late writes while retaining the original request", async () => {
    let finish!: (value: Response) => void; const journal = new Journal();
    const { client } = mock(async url => String(url).endsWith("catalog") ? Response.json(catalog) : new Promise(resolve => { finish = resolve; }), journal);
    await client.catalog(); const sending = client.submit(target, "你好"); await vi.waitFor(() => expect(journal.value).not.toBeNull());
    client.sleep(); finish(Response.json(message(journal.value!.requestId))); await expect(sending).rejects.toThrow("Obsolete");
    expect(client.getSnapshot().receipt).toBeNull(); expect(journal.value?.phase).toBe("uncertain");
  });
  it("retains a journal belonging to another binding and rejects its recovery", async () => {
    const journal = new Journal(); journal.value = { version: 1, binding: "old", requestId: crypto.randomUUID(), target, phase: "uncertain", storageVersion: 1, receiptRevision: null, resolvedSessionId: null, createdAt: Date.now() };
    const { client } = mock(vi.fn(), journal); await expect(client.restore()).rejects.toThrow("binding"); expect(journal.value.binding).toBe("old");
  });
  it("identity changes during journal await cannot send old intent under new credentials", async () => {
    const journal = new Journal(), fetcher = vi.fn<typeof fetch>(async () => Response.json(catalog));
    const { client, device } = mock(fetcher, journal); await client.catalog();
    let release!: (value: OnDemandRecord | null) => void; journal.read = () => new Promise(resolve => { release = resolve; });
    const pending = client.submit(target, "旧身份草稿"); device.bind({ id: "new-device", token: "new-synthetic-token" }); release(null); await pending;
    expect(fetcher).toHaveBeenCalledTimes(1); expect(journal.value).toBeNull();
    expect(client.getSnapshot()).toMatchObject({ catalog: null, phase: "unauthorized" }); await expect(client.catalog()).rejects.toThrow("closed");
  });
  it("a delayed queued receipt cannot overwrite a newer native unknown journal revision", async () => {
    const journal = new Journal(); const id = crypto.randomUUID();
    journal.value = { version: 1, binding: "fixture-binding", requestId: id, target, phase: "accepted", storageVersion: 2, receiptRevision: 1, resolvedSessionId: "session", createdAt: Date.now() };
    const releases: Array<(value: Response) => void> = [];
    const fetcher: typeof fetch = async url => String(url).endsWith("catalog") ? Response.json(catalog) : new Promise(resolve => releases.push(resolve));
    const a = mock(fetcher, journal).client, b = mock(fetcher, journal).client;
    await a.restore(); await b.restore(); const older = a.reconcile(), newer = b.reconcile();
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    releases[1]!(Response.json({ ...message(id), state: "delivery_unknown", revision: 2 })); await newer;
    releases[0]!(Response.json(message(id))); await expect(older).rejects.toThrow("journal_conflict");
    expect(journal.value).toMatchObject({ phase: "uncertain", receiptRevision: 2, storageVersion: 3 });
    expect(a.getSnapshot().phase).toBe("unknown"); await a.catalog(); expect(a.getSnapshot().phase).toBe("unknown");
    a.sleep(); expect(a.getSnapshot().phase).toBe("unknown");
  });
  it("synchronously rejects expired projection writes even before the cleanup timer runs", async () => {
    vi.useFakeTimers(); const fetcher = vi.fn<typeof fetch>(async () => Response.json(catalog)); const { client } = mock(fetcher);
    await client.catalog(); vi.setSystemTime(Date.now() + 61000);
    await expect(client.submit(target, "过期目标")).rejects.toThrow("expired"); expect(fetcher).toHaveBeenCalledTimes(1); expect(client.getSnapshot().catalog).toBeNull();
  });
  it("captures an immutable target before awaiting storage", async () => {
    const journal = new Journal(); let release!: (value: OnDemandRecord | null) => void;
    const { client } = mock(async (url, init) => {
      if (String(url).endsWith("catalog")) return Response.json(catalog);
      const body = JSON.parse(String(init?.body)) as { session_id: string; request_id: string }; expect(body.session_id).toBe("session");
      return Response.json(message(body.request_id));
    }, journal);
    await client.catalog(); const read = journal.read.bind(journal); journal.read = () => new Promise(resolve => { release = resolve; });
    const mutable = { session_id: "session" }, pending = client.submit(mutable, "你好"); mutable.session_id = "other"; journal.read = read; release(null); await pending;
    expect(journal.value?.target).toEqual({ session_id: "session" });
  });
  it("short Chinese/emoji excerpts do not split surrogate pairs or pretend to summarize", () => {
    expect(shortResult("中文🙂长回复", 3)).toEqual({ text: "中文🙂…", truncated: true });
    expect(shortResult("短回复")).toEqual({ text: "短回复", truncated: false });
  });
});

describe("on-demand HTTP contracts against isolated real Gateway (synthetic Agent only)", () => {
  async function setup() {
    const f = await r6Gateway(); cleanups.push(f.close);
    const identity = await f.pair("demand"); identity.socket.close();
    const calls: string[] = [];
    const device = new DeviceClient({ baseUrl: f.url, fetch: (url, init) => { calls.push(`${init?.method ?? "GET"} ${new URL(String(url)).pathname}`); return fetch(url, init); } }); device.bind(identity);
    const journal = new Journal(), client = new OnDemandClient(device, { binding: "demand-fixture", journal }); cleanups.push(() => client.dispose());
    return { f, identity, calls, device, journal, client };
  }
  it("fetches at most one bounded page, ignores terminal cursor, and does not mark read on pull", async () => {
    const { f, client, calls, device, identity } = await setup();
    for (let i = 0; i < 18; i++) expect((await f.request("/v1/events", source, "POST", { title: `中文事项 ${i}`, body: "synthetic", sensitivity: "low" })).status).toBe(201);
    await client.refreshPage(); expect(client.getSnapshot().items).toHaveLength(16); expect(client.getSnapshot().page?.hasMore).toBe(true);
    expect(calls).toEqual(["GET /v2/sync/snapshot"]); expect(device.cache.cursor).toBeNull();
    await client.nextPage(); expect(client.getSnapshot().items).toHaveLength(2); expect(client.getSnapshot().page?.hasMore).toBe(false);
    expect(client.getSnapshot().items.every(item => (item.value as { status: string }).status === "unread")).toBe(true);
    expect(calls.some(call => /delta|received|read$/.test(call))).toBe(false);
    const other = await f.pair("other-demand"), otherClient = new DeviceClient({ baseUrl: f.url }); otherClient.bind(other); other.socket.close();
    const id = client.getSnapshot().items[0]!.id;
    expect((await f.request(`/v1/owner/devices/${other.id}/query-grant`, owner, "PUT", { source_ids: [], activity_ids: [id], source_keys: [], include_history: true })).status).toBe(200);
    await client.markRead(id);
    expect(client.getSnapshot().items).toEqual([]); await expect(client.nextPage()).rejects.toMatchObject({ status: 409 });
    expect((await otherClient.activities(true)).activities.find(item => item.id === id)?.status).toBe("read");
    await client.refreshPage(); await client.refreshPage(); expect(client.getSnapshot().unchanged).toBe(true);
    expect((await f.request(`/v1/devices/${identity.id}/revoke`, owner, "POST")).status).toBe(200);
    await expect(client.refreshPage()).rejects.toMatchObject({ status: 401 });
    expect(client.getSnapshot()).toMatchObject({ phase: "unauthorized", items: [], page: null });
  });
  it("rejects changed snapshot identity, authorization, offset, adjacent duplicates and fake terminal pages", async () => {
    const { f, identity } = await setup();
    for (let i = 0; i < 18; i++) expect((await f.request("/v1/events", source, "POST", { title: `snapshot integrity ${i}`, body: "synthetic", sensitivity: "low" })).status).toBe(201);
    let first: SnapshotPage | null = null, mutate = (page: SnapshotPage): SnapshotPage => page;
    const device = new DeviceClient({ baseUrl: f.url, fetch: async (url, init) => {
      const response = await fetch(url, init), body = await response.json() as SnapshotPage;
      if (!new URL(String(url)).searchParams.has("page")) { first = structuredClone(body); return Response.json(body); }
      return Response.json(mutate(body));
    } }); device.bind(identity);
    const client = new OnDemandClient(device, { binding: "snapshot-integrity", journal: new Journal() }); cleanups.push(() => client.dispose());
    const corruptions: Array<(page: SnapshotPage) => SnapshotPage> = [
      page => ({ ...page, snapshot_id: crypto.randomUUID() }),
      page => ({ ...page, authorization: "f".repeat(64) }),
      page => ({ ...page, offset: page.offset + 1 }),
      page => ({ ...page, items: structuredClone(first!.items.slice(0, page.items.length)) }),
      page => ({ ...page, complete: false, next_page: first!.next_page, cursor: null }),
    ];
    for (const corrupt of corruptions) {
      await client.refreshPage(); expect(client.getSnapshot().items).toHaveLength(16); mutate = corrupt;
      await expect(client.nextPage()).rejects.toMatchObject({ status: 502 });
      expect(client.getSnapshot()).toMatchObject({ items: [], page: null, stale: true });
      expect(device.cache.cursor).toBeNull();
    }
  });
  it("creates in a granted project, continues offline, queries, follows up and preserves cross-device isolation", async () => {
    const { f, client, identity, device, journal } = await setup(); const native = await codexRuntime(); cleanups.push(native.close);
    const registered = await f.request("/v2/agent-control/projects", owner, "POST", { name: "按需合成测试", cwd: tmpdir(), endpoint: native.endpoint, exclusive_runtime: true }); expect(registered.status).toBe(201);
    const project = await registered.json() as { id: string; workspace: string };
    expect((await f.request("/v2/agent-control/grants", owner, "POST", { device_id: identity.id, project_id: project.id, steer: false, expires_at: Date.now() + 60000 })).status).toBe(200);
    await client.catalog(); await client.submit({ project_id: project.id, workspace_revision: project.workspace }, "请检查中文问题");
    const firstId = journal.value!.requestId, session = client.getSnapshot().receipt!.session_id;
    client.sleep(); await vi.waitFor(() => expect(native.calls.filter(call => call.method === "turn/start")).toHaveLength(1)); native.complete();
    await vi.waitFor(() => expect((f.gateway.store.database.prepare("SELECT state FROM agent_messages WHERE id=?").get(firstId) as { state: string }).state).toBe("completed"), { timeout: 5000 });
    await client.reconcile(); expect(client.getSnapshot().receipt).toMatchObject({ id: firstId, state: "completed", result: "fixture completed" });
    await client.catalog(); await client.submit({ session_id: session }, "继续追问"); expect(client.getSnapshot().receipt!.session_id).toBe(session);
    const secondId = journal.value!.requestId;
    const same = await device.submit({ request_id: secondId, session_id: session, text: "继续追问" }); expect(same.id).toBe(secondId);
    await expect(device.submit({ request_id: secondId, session_id: session, text: "改变原话" })).rejects.toMatchObject({ status: 409 });
    const other = await f.pair("second-screen"); other.socket.close();
    expect((await f.request("/v2/agent-control/grants", owner, "POST", { device_id: other.id, project_id: project.id, steer: false, expires_at: Date.now() + 60000 })).status).toBe(200);
    const screen = new DeviceClient({ baseUrl: f.url }); screen.bind(other);
    expect((await screen.catalog()).sessions.some(row => row.id === session)).toBe(true);
    await expect(screen.receipt(firstId)).rejects.toMatchObject({ status: 404 }); expect((await screen.queue(session)).messages).toEqual([]);
    expect(native.violations).toEqual([]);
    expect((await f.request("/v1/test-inbox", owner).then(response => response.json()) as { replies: unknown[] }).replies).toEqual([]);
  });
  it("fails closed with no project grant and leaves normal weak replies in test-inbox", async () => {
    const { client, device } = await setup(); await client.catalog(); expect(client.getSnapshot().catalog?.projects).toEqual([]);
    await expect(client.submit({ project_id: "missing", workspace_revision: "none" }, "不该执行")).rejects.toMatchObject({ status: 409 });
    const reply = await device.reply({ request_id: crypto.randomUUID(), text: "仅收件箱" }); expect(reply.destination).toBe("test-inbox"); expect(reply.event!.security.side_effect_allowed).toBe(false);
  });
});
