import { expect, it } from "vitest";
import { DeviceClient } from "../src/client/client.js";
import { SourceConnectors } from "../src/connectors/registry.js";
import { builtinSources } from "../src/adapters/source-connectors.js";
import { r6Gateway, source } from "./helpers/r6-gateway.js";
import { consumptionGateway } from "./helpers/consumption.js";

it("binds assistant confirmations to the requested turn and executes only one explicit confirmation", async () => {
  const f = await r6Gateway();
  try {
    const device = await f.pair("sdk-assistant");
    const client = new DeviceClient({ baseUrl: f.url }); client.bind(device);
    const created = await f.request("/v1/events", source, "POST", { title: "SDK confirmation target", body: "synthetic", sensitivity: "low" });
    expect(created.status).toBe(201);
    const conversation_id = crypto.randomUUID();
    const listed = await client.assistantTurn({ conversation_id, turn_id: crypto.randomUUID(), text: "查看未读事项" });
    expect(listed.counts?.unread).toBe(1);
    const turn_id = crypto.randomUUID();
    const reply = await client.assistantTurn({ conversation_id, turn_id, text: "把第一条标为已读" });
    expect(reply.status).toBe("needs_confirmation");
    const id = reply.confirmation!.target.id;
    expect(f.gateway.store.getActivity(id)?.status).toBe("unread");
    const input = { conversation_id, turn_id, confirmation_id: reply.confirmation!.id, option: "confirm" as const };
    expect(await client.assistantConfirmation(input)).toMatchObject({ status: "executed" });
    const readAt = f.gateway.store.getActivity(id)?.read_at;
    expect(await client.assistantConfirmation(input)).toMatchObject({ status: "executed", duplicate: true });
    expect(f.gateway.store.getActivity(id)?.read_at).toBe(readAt);
    const corrupt = new DeviceClient({ baseUrl: f.url, fetch: async () => Response.json({ ...reply, turn_id: crypto.randomUUID() }) }); corrupt.bind(device);
    await expect(corrupt.assistantTurn({ conversation_id, turn_id, text: "查看未读事项" })).rejects.toMatchObject({ status: 502 });
    const malformed = new DeviceClient({ baseUrl: f.url, fetch: async () => Response.json({ ...reply, confirmation: undefined }) }); malformed.bind(device);
    await expect(malformed.assistantTurn({ conversation_id, turn_id, text: "查看未读事项" })).rejects.toMatchObject({ status: 502 });
  } finally { await f.close(); }
});

it("device SDK consumes real snapshot/delta and cannot request owner/source APIs", async () => {
  const f = await r6Gateway();
  try {
    const device = await f.pair("sdk"); const client = new DeviceClient({ baseUrl: f.url }); client.bind(device);
    await client.sync(); expect(client.cache.cursor).toBeTruthy(); await client.sync();
    await expect(client.usage()).resolves.toMatchObject({ facts: [] });
    await expect(client.sources()).resolves.toMatchObject({ observations: [] });
    await expect(client.request("/v1/owner/activities")).rejects.toThrow("Not a device API");
    await expect(client.request("/v1/events", { method: "POST" })).rejects.toThrow("Not a device API");
    await expect(client.request("/v2/agent-input/../owner/secret")).rejects.toThrow("Not a device API");
    client.bind(null); expect(client.cache.list()).toEqual([]); expect(client.cache.cursor).toBeNull();
  } finally { await f.close(); }
});

it("decodes negotiated consumption from the real authorized projection and rejects corrupted money", async () => {
  const f = await consumptionGateway();
  try {
    const device = await f.pair("sdk-consumption");
    const catalog = await (await f.request("/v2/owner/management")).json() as { consumption_keys: Array<{ key: string }> };
    f.gateway.authorization.replace(device.id, { source_ids: [], activity_ids: [], source_keys: catalog.consumption_keys.map(item => item.key), include_history: false });
    const client = new DeviceClient({ baseUrl: f.url }); client.bind(device);
    const response = await client.consumption();
    expect(response).toMatchObject({ schema_version: "consumption/1", configured: true });
    expect(response.facts).toHaveLength(2);
    expect(response.facts[0]!.days[0]!.reference_cost_microusd).toBe("120000");
    expect(response.facts[0]!.source_coverage.cost).toBe("partial");
    response.facts[0]!.days[0]!.reference_cost_microusd = "0.12";
    const corrupt = new DeviceClient({ baseUrl: f.url, fetch: async () => Response.json(response) }); corrupt.bind(device);
    await expect(corrupt.consumption()).rejects.toMatchObject({ status: 502 });
  } finally { await f.close(); }
});
it.each([true, false])("ignores a late response across replacement identity (%s)", async (ok) => {
  let finish: (r: Response) => void = () => {};
  const client = new DeviceClient({ baseUrl: "http://127.0.0.1:1111", fetch: () => new Promise((resolve) => { finish = resolve; }) });
  client.bind({ id: "one", token: "first" }); const request = client.catalog();
  client.bind({ id: "two", token: "second" }); finish(new Response(JSON.stringify({ sessions: [] }), { status: ok ? 200 : 403 }));
  await expect(request).rejects.toThrow("Obsolete"); expect(client.headers().Authorization).toBe("Bearer second");
});
it("rejects off-origin paths and insecure non-loopback gateways", () => {
  expect(() => new DeviceClient({ baseUrl: "http://example.com" })).toThrow("HTTPS");
  const client = new DeviceClient({ baseUrl: "https://example.com" });
  expect(() => client.url("//other.example/path")).toThrow();
  expect(() => client.url("/\\other.example/path")).toThrow();
});
it("registers only real read-only capabilities with an isolated Claude fixture", () => {
  expect(() => builtinSources.handler("claude-hooks", "control")).toThrow();
  const value = builtinSources.handler("claude-hooks", "observe")({ session_id: "test", hook_event_name: "Stop", transcript_path: "/must-not-open" },
    { identity: { source_id: "claude-code", instance_id: "synthetic", host_id: "synthetic" }, observedAt: new Date().toISOString(), eventId: "capture" });
  expect(value.status).toBe("idle"); expect(JSON.stringify(value)).not.toContain("must-not-open");
  expect(() => new SourceConnectors().register({ id: "bad", version: "1", nativeCompatibility: "test", capabilities: ["control"], handlers: {} })).toThrow();
});

it.each([401, 403, 423])("invalidates cached authorization before parsing a non-JSON %s", async (status) => {
  const f = await r6Gateway();
  try {
    const device = await f.pair("non-json"); let denied = false;
    const client = new DeviceClient({ baseUrl: f.url, fetch: (url, init) => denied
      ? Promise.resolve(new Response("Access denied", { status })) : fetch(url, init) });
    client.bind(device); await client.sync(); expect(client.cache.cursor).toBeTruthy(); denied = true;
    await expect(client.catalog()).rejects.toMatchObject({ status });
    expect(client.cache.cursor).toBeNull(); expect(client.cache.list()).toEqual([]);
  } finally { await f.close(); }
});

it.each(["snapshot", "delta"])("rejects malformed %s payload before accepting it as typed data", async kind => {
  const client = new DeviceClient({ baseUrl: "http://127.0.0.1:1111", fetch: async () => new Response(JSON.stringify({ schema_version: "1.2.0", items: [], complete: true, cursor: "malformed" })) });
  client.bind({ id: "one", token: "first" });
  await expect(client.request(`/v2/sync/${kind}`)).rejects.toMatchObject({ status: 502 });
  expect(client.cache.cursor).toBeNull();
});
it.each([
  ["/v2/source-observations", { observations: [{ source_id: "fake", status: "completed" }] }],
  ["/v2/source-observations", { observations: null }],
  ["/v2/usage", { facts: [{ provider: "fake", value: -1 }] }],
  ["/v2/usage", { facts: {} }],
] as const)("validates resource rows from %s using canonical schemas", async (path, body) => {
  const client = new DeviceClient({ baseUrl: "http://127.0.0.1:1111", fetch: async () => Response.json(body) });
  client.bind({ id: "one", token: "first" });
  await expect(client.request(path)).rejects.toMatchObject({ status: 502 });
});

it("decodes activity history and a single idempotent reply receipt against a real Gateway", async () => {
  const f = await r6Gateway();
  try {
    const identity = await f.pair("sdk-reply"); const client = new DeviceClient({ baseUrl: f.url }); client.bind(identity);
    expect(await client.activities(true)).toEqual({ activities: [] });
    const input = { request_id: crypto.randomUUID(), text: "synthetic SDK reply" };
    const first = await client.reply(input), duplicate = await client.reply(input);
    expect(first.reply.id).toBe(duplicate.reply.id);
    expect(first.event?.subject.id).toBe(first.reply.id);
    expect(f.gateway.activities.listReplies().filter(row => row.request_id === input.request_id)).toHaveLength(1);
  } finally { await f.close(); }
});
it("rejects malformed history and mismatched reply receipts without inventing acceptance", async () => {
  const client = new DeviceClient({ baseUrl: "http://127.0.0.1:12345", fetch: async () => new Response(JSON.stringify({ activities: [{ id: "unsafe" }], reply: { id: "unbound" } }), { status: 200 }) });
  client.bind({ id: "test", token: "synthetic" });
  await expect(client.activities(true)).rejects.toThrow("Invalid Gateway response contract");
  await expect(client.reply({ text: "text", request_id: crypto.randomUUID() })).rejects.toThrow("delivery remains unknown");
});

it("decodes Agent receipts and rejects private fields, malformed queues and wrong bindings without replay", async () => {
  const message = { id: crypto.randomUUID(), session_id: "session-a", text: "synthetic", state: "delivery_unknown", position: 1, revision: 2, native_turn: null, result: "", reason: "ack lost", expires_at: Date.now() + 60000 };
  let response: unknown = message, calls = 0;
  const client = new DeviceClient({ baseUrl: "http://127.0.0.1:1111", fetch: async () => { calls++; return Response.json(response); } });
  client.bind({ id: "device", token: "token" });
  expect((await client.receipt(message.id)).state).toBe("delivery_unknown");
  response = { ...message, device_id: "private" };
  await expect(client.receipt(message.id)).rejects.toMatchObject({ status: 502 });
  response = { ...message, id: "different" };
  await expect(client.receipt(message.id)).rejects.toThrow("binding mismatch");
  response = { session: { id: "session-a", project_id: "project", native_id: null, source_key: null, title: "Synthetic", paused: 0 }, messages: [{ ...message, session_id: "other" }], steer: false };
  await expect(client.queue("session-a")).rejects.toThrow("binding mismatch");
  response = { protocol: "anyvia-agent-input/1", projects: [], sessions: [] };
  expect(await client.catalog()).toEqual(response);
  expect(calls).toBe(5);
});


it("rejects a valid but differently bound submit ACK without retrying or clearing the pending operation", async () => {
  const input = { request_id: crypto.randomUUID(), session_id: "session-a", text: "synthetic" };
  const message = { id: input.request_id, session_id: input.session_id, text: input.text, state: "queued", position: 1, revision: 1, native_turn: null, result: "", reason: "", expires_at: Date.now() + 60000 };
  let response = { ...message }, calls = 0;
  const client = new DeviceClient({ baseUrl: "http://127.0.0.1:1111", fetch: async (_url, init) => {
    calls++; expect(init?.method).toBe("POST"); expect(JSON.parse(String(init?.body))).toEqual(input); return Response.json(response);
  } });
  client.bind({ id: "device", token: "token" });
  response = { ...message, id: crypto.randomUUID() };
  await expect(client.submit(input)).rejects.toThrow("outcome unknown");
  response = { ...message, session_id: "another-session" };
  await expect(client.submit(input)).rejects.toThrow("outcome unknown");
  response = { ...message };
  expect((await client.submit(input)).id).toBe(input.request_id);
  expect(calls).toBe(3);
});

it("validates action and wrapper receipts and never retries corrupt successful writes", async () => {
  const f = await r6Gateway();
  try {
    const device = await f.pair("sdk-action-contract"), client = new DeviceClient({ baseUrl: f.url }); client.bind(device);
    expect((await f.request("/v1/events", source, "POST", { title: "action contract", body: "synthetic", sensitivity: "low" })).status).toBe(201);
    const activity = (await client.activities()).activities[0]!;
    const path = `/v1/activities/${activity.id}/read`;
    const valid = await client.request(path, { method: "POST" }) as { activity: typeof activity; event: unknown };
    expect(valid.activity.status).toBe("read");
    let calls = 0, payload: unknown = { ...valid, activity: { ...valid.activity, id: crypto.randomUUID() } };
    const corrupt = new DeviceClient({ baseUrl: f.url, fetch: async () => { calls++; return Response.json(payload); } }); corrupt.bind(device);
    await expect(corrupt.request(path, { method: "POST" })).rejects.toThrow("binding mismatch");
    expect(calls).toBe(1);
    payload = { activities: [activity], private_owner_data: "must-not-cross" };
    await expect(corrupt.activities()).rejects.toMatchObject({ status: 502 });
    payload = { observations: [], granted: "true" };
    await expect(corrupt.sources()).rejects.toMatchObject({ status: 502 });
    payload = { facts: [], health: [{ secret: "owner-only" }] };
    await expect(corrupt.usage()).rejects.toMatchObject({ status: 502 });
    payload = { activities: [{ ...activity, actions: [{ id: "duplicate", kind: "choice", label: "one" }, { id: "duplicate", kind: "choice", label: "two" }] }] };
    await expect(corrupt.activities()).rejects.toMatchObject({ status: 502 });
    expect(calls).toBe(5);
  } finally { await f.close(); }
});
