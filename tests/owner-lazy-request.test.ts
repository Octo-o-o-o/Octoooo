import { afterEach, beforeEach, expect, it, vi } from "vitest";
const loader = vi.hoisted(() => vi.fn());
vi.mock("@anyvia/contracts/browser/owner-lazy", () => ({ loadOwnerHttpValidator: loader }));
import { OwnerClient } from "../apps/web/src/owner/client.js";

beforeEach(() => { loader.mockReset(); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const fixture = () => {
  const client = new OwnerClient("http://127.0.0.1:1234"), invalidated = vi.fn(), fetcher = vi.fn<typeof fetch>(async () => Response.json({ context: { context: "dnd" } }));
  client.bind("PUBLIC first synthetic identity"); client.onInvalidated(invalidated); vi.stubGlobal("fetch", fetcher);
  return { client, invalidated, fetcher };
};
const write = { method: "POST", body: JSON.stringify({ context: "dnd" }) };

it("unavailable validator rejects before a write and does not invalidate the identity", async () => {
  const {client, invalidated, fetcher} = fixture(); loader.mockRejectedValue(new Error("Chunk unavailable"));
  await expect(client.request("/v1/context", write)).rejects.toThrow("本次请求尚未发送");
  expect(fetcher).not.toHaveBeenCalled(); expect(invalidated).not.toHaveBeenCalled();
  loader.mockResolvedValue(() => true);
  await expect(client.request("/v1/context", write)).resolves.toEqual({ context: { context: "dnd" } }); expect(fetcher).toHaveBeenCalledOnce();
});

it.each(["abort", "rebind", "timeout"] as const)("%s promptly cancels a hung module wait without sending a stale write", async reason => {
  vi.useFakeTimers(); const {client, invalidated, fetcher} = fixture();
  vi.spyOn(AbortSignal, "timeout").mockImplementation(ms => { const controller = new AbortController(); setTimeout(() => controller.abort(new DOMException("Timed out", "TimeoutError")), ms); return controller.signal; });
  let release!: (validate: (value: unknown) => boolean) => void;
  loader.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const controller = new AbortController();
  const pending = client.request("/v1/context", { ...write, ...(reason === "timeout" ? {} : { signal: controller.signal }) }).then(() => "unexpected-success", () => "cancelled");
  expect(loader).toHaveBeenCalledOnce();
  if (reason === "abort") controller.abort();
  else if (reason === "rebind") client.bind("PUBLIC second synthetic identity");
  else await vi.advanceTimersByTimeAsync(15001);
  expect(await pending).toBe("cancelled"); expect(fetcher).not.toHaveBeenCalled(); expect(invalidated).not.toHaveBeenCalled();
  release(() => true); await Promise.resolve(); expect(fetcher).not.toHaveBeenCalled();
  loader.mockResolvedValue(() => true);
  await expect(client.request("/v1/context", write)).resolves.toEqual({ context: { context: "dnd" } });
  expect(fetcher).toHaveBeenCalledOnce();
});

it("a cancelled waiter does not cancel another request using the shared module promise", async () => {
  const {client, fetcher} = fixture(); let release!: (validate: (value: unknown) => boolean) => void;
  const shared = new Promise<(value: unknown) => boolean>(resolve => { release = resolve; }); loader.mockReturnValue(shared);
  const controller = new AbortController();
  const cancelled = client.request("/v1/context", { ...write, signal: controller.signal }).catch(() => "cancelled");
  const kept = client.request("/v1/context", write); controller.abort();
  expect(await cancelled).toBe("cancelled"); release(() => true);
  await expect(kept).resolves.toEqual({ context: { context: "dnd" } }); expect(fetcher).toHaveBeenCalledOnce();
});

it("request options cannot change the method, body or boundary while a module loads", async () => {
  const {client, fetcher} = fixture(); let release!: (validate: (value: unknown) => boolean) => void;
  loader.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
  const headers = new Headers({ "X-Anyvia-Personal-Boundary": "PUBLIC-original" });
  const options = { ...write, headers }, pending = client.request("/v1/context", options);
  options.method = "DELETE"; options.body = JSON.stringify({ context: "active" }); headers.set("X-Anyvia-Personal-Boundary", "PUBLIC-mutated");
  release(() => true); await pending;
  expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ method: "POST", body: write.body, headers: { "X-Anyvia-Personal-Boundary": "PUBLIC-original" } });
});

it("path/body association checks still reject a schema-valid but mismatched response", async () => {
  const {client, invalidated, fetcher} = fixture(); loader.mockResolvedValue(() => true);
  fetcher.mockResolvedValue(Response.json({ enabled: true, device_id: "other" }));
  await expect(client.request("/v2/owner/presentation/hitl", {method:"POST",body:JSON.stringify({enabled:true,device_id:"selected"})})).rejects.toThrow("不要直接重复提交");
  expect(invalidated).toHaveBeenCalledOnce();
});
