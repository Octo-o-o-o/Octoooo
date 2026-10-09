import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { ownerHttpContractNames, validOwnerHttpContract } from "../protocol/src/owner-contracts.js";
import { OwnerClient } from "../apps/web/src/owner/client.js";
import { ownerResponseContract, validOwnerResponse } from "../apps/web/src/owner/responses.js";
import { r6Gateway, owner, source } from "./helpers/r6-gateway.js";

afterEach(() => vi.unstubAllGlobals());

it("owner contracts reject missing, non-object and forged success receipts", () => {
  for (const kind of ownerHttpContractNames) for (const value of [null, [], {}, { success: true }]) expect(validOwnerHttpContract(kind, value), kind).toBe(false);
  expect(validOwnerHttpContract("granted", { granted: false })).toBe(false);
  expect(validOwnerHttpContract("preferences", { revision: -1 })).toBe(false);
  expect(validOwnerHttpContract("preferences", { revision: "1" })).toBe(false);
  expect(validOwnerHttpContract("avatar-published", { id: "wrong", version: 1 })).toBe(false);
  expect(validOwnerResponse("hitl", "/v2/owner/presentation/hitl", { enabled: true, device_id: "other" }, JSON.stringify({ enabled: true, device_id: "selected" }))).toBe(false);
  expect(ownerResponseContract("POST", "/v1/devices")).toBeNull();
  expect(ownerResponseContract("DELETE", "/v2/owner/management")).toBeNull();
});

it("OwnerClient validates real gateway reads, writes and exact routing reasons", async () => {
  const gateway = await r6Gateway();
  try {
    const paired = await gateway.pair("owner-contract-device");
    const client = new OwnerClient(gateway.url); client.bind(owner);
    const event = await gateway.request("/v1/events", source, "POST", { title: "Owner routing contract", body: "Local synthetic event", sensitivity: "low" });
    expect(event.status).toBe(201);
    const created = await event.json() as { activity: { id: string } };
    for (const path of ["/v1/devices", "/v1/pairings", "/v1/context", "/v1/test-inbox", "/v1/owner/activities", `/v1/owner/activities/${created.activity.id}`, "/v2/owner/management", "/v2/owner/feishu", "/v2/owner/presentation/profiles", `/v2/owner/presentation/devices/${paired.id}/preferences`, `/v1/owner/devices/${paired.id}/query-grant`]) await client.request(path);
    const why = await client.request<{ activity_id: string; reasons: string[] }>(`/v1/activities/${created.activity.id}/why`);
    expect(why.activity_id).toBe(created.activity.id); expect(why.reasons.length).toBeGreaterThan(0); expect(why.reasons.every(reason => typeof reason === "string")).toBe(true);
    await client.request("/v1/context", { method: "POST", body: JSON.stringify({ context: "dnd" }) });
    const saved = await client.request<{ id: string }>("/v2/owner/presentation/profiles", { method: "POST", body: JSON.stringify({ adapter: "openai-speech-binary-v1", endpoint: "https://speech.invalid/v1/audio/speech", auth_mode: "bearer", voice: "alloy", model: "unused" }) });
    await client.request(`/v2/owner/presentation/profiles/${saved.id}`, { method: "PATCH", body: JSON.stringify({ voice: "echo" }) });
    await client.request(`/v2/owner/presentation/profiles/${saved.id}/secret`, { method: "POST", body: JSON.stringify({ secret: "synthetic-not-a-real-credential" }) });
    await client.request("/v2/owner/presentation/profiles");
    await client.request(`/v2/owner/presentation/profiles/${saved.id}/revoke`, { method: "POST", body: "{}" });
    await client.request("/v2/owner/presentation/hitl", { method: "POST", body: JSON.stringify({ enabled: false }) });
    await client.request(`/v1/devices/${paired.id}/rotate`, { method: "POST", body: "{}" });
    await client.request(`/v1/devices/${paired.id}/revoke`, { method: "POST", body: "{}" });
  } finally { await gateway.close(); }
});

it("invalid owner responses lock the client and cannot be treated as a successful write", async () => {
  const client = new OwnerClient("http://127.0.0.1:1234"), invalidated = vi.fn(); client.bind(owner); client.onInvalidated(invalidated);
  const fetcher = vi.fn(async () => Response.json({ granted: false })); vi.stubGlobal("fetch", fetcher);
  await expect(client.request("/v2/owner/presentation/grants", { method: "POST", body: "{}" })).rejects.toThrow("不要直接重复提交");
  expect(invalidated).toHaveBeenCalledOnce();
  await expect(client.request("/v1/devices")).rejects.toThrow(); expect(fetcher).toHaveBeenCalledOnce();
});

it("rebinding while an owner response body is pending rejects it without clearing the new credential", async () => {
  const client = new OwnerClient("http://127.0.0.1:1234"), invalidated = vi.fn(); client.bind(owner); client.onInvalidated(invalidated);
  let release!: (value: unknown) => void;
  vi.stubGlobal("fetch", vi.fn(async () => ({ status: 200, ok: true, json: () => new Promise(resolve => { release = resolve; }) })));
  const pending = client.request("/v1/devices"); await vi.waitFor(() => expect(release).toBeDefined()); client.bind("new-synthetic-credential");
  release({ devices: [] }); await expect(pending).rejects.toThrow(); expect(invalidated).not.toHaveBeenCalled();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ devices: [] })));
  await expect(client.request("/v1/devices")).resolves.toEqual({ devices: [] });
});

it("Device and Gateway core entrypoints contain no Owner response validators", () => {
  for (const file of ["protocol/generated/browser/index.js", "protocol/generated/browser/r6.js", "protocol/generated/node/schema-validators.cjs"]) {
    const source = readFileSync(file, "utf8");
    expect(source).not.toContain("urn:octoooo:schema:owner-");
    expect(source).not.toContain("validOwnerHttpContract");
  }
});

it("UPGRADE.T01.930 an old binary authorization failure cannot clear a rebound Owner during body cancellation", async () => {
  const client = new OwnerClient("http://127.0.0.1:1234"), invalidated = vi.fn(); client.bind(owner); client.onInvalidated(invalidated);
  let release!: () => void;
  vi.stubGlobal("fetch", vi.fn(async () => ({ status: 401, body: { cancel: () => new Promise<void>(resolve => { release = resolve; }) } })));
  const pending = client.downloadAttachment("/v3/owner/personal/attachment-content?spaceId=unified&id=fixture&revision=1", { signal: new AbortController().signal });
  await vi.waitFor(() => expect(release).toBeDefined());
  client.bind("new-synthetic-credential"); release(); await expect(pending).rejects.toThrow();
  expect(invalidated).toHaveBeenCalledOnce();
  const fetcher = vi.fn(async () => Response.json({ devices: [] })); vi.stubGlobal("fetch", fetcher);
  await expect(client.request("/v1/devices")).resolves.toEqual({ devices: [] });
  expect(fetcher.mock.calls).toHaveLength(1);
});
