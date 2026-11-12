import { afterEach, describe, expect, it, vi } from "vitest";
import { DeviceClient, type AgentInputRequest } from "../packages/client/src/client.js";
import { OnDemandClient, type OnDemandJournal, type OnDemandRecord } from "../packages/client/src/on-demand.js";
import type { AgentCatalog, AgentMessageView, AgentQueue } from "@anyvia/contracts/resources";

// Independent review regressions: synthetic transports only, no real account or Agent.
const cleanup: Array<() => void> = [];
afterEach(() => { for (const close of cleanup.splice(0).reverse()) close(); vi.useRealTimers(); });
const session = { id: "session", project_id: "project", native_id: null, source_key: null, title: "Review fixture", paused: 0 };
const catalog: AgentCatalog = {
  protocol: "anyvia-agent-input/1",
  projects: [{ id: "project", name: "Review fixture", provider: "codex", host: "fixture", workspace_revision: "revision-1" }],
  sessions: [{ ...session, steer: false }],
};
class Journal implements OnDemandJournal {
  value: OnDemandRecord | null = null;
  read(): Promise<OnDemandRecord | null> { return Promise.resolve(structuredClone(this.value)); }
  replace(expected: OnDemandRecord | null, next: OnDemandRecord): Promise<void> {
    if (JSON.stringify(expected) !== JSON.stringify(this.value)) return Promise.reject(new Error("journal_conflict"));
    this.value = structuredClone(next); return Promise.resolve();
  }
}
function saved(phase: OnDemandRecord["phase"] = "accepted", revision = 1): OnDemandRecord {
  return { version: 1, binding: "review-binding", requestId: crypto.randomUUID(), target: { session_id: session.id },
    phase, storageVersion: 2, receiptRevision: revision, resolvedSessionId: session.id, createdAt: Date.now() };
}
function message(id: string, revision = 1, state: AgentMessageView["state"] = "queued", text = "original draft"): AgentMessageView {
  return { id, session_id: session.id, text, state, position: 1, revision, native_turn: null, result: "", reason: "", expires_at: Date.now() + 60_000 };
}
function device(fetcher: typeof fetch): DeviceClient {
  const result = new DeviceClient({ baseUrl: "http://127.0.0.1:1111", fetch: fetcher });
  result.bind({ id: "review-device", token: "synthetic-review-token" }); cleanup.push(() => result.invalidate()); return result;
}
function controller(fetcher: typeof fetch, journal: Journal, displayLeaseMs = 60_000): OnDemandClient {
  const result = new OnDemandClient(device(fetcher), { binding: "review-binding", journal,
    profile: { pageSize: 16, summaryCharacters: 160, displayLeaseMs } });
  cleanup.push(() => result.dispose()); return result;
}
function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function queue(messages: AgentMessageView[]): AgentQueue { return { session, messages, steer: false }; }

describe("independent review: queue receipts must preserve original-operation safety", () => {
  it.each(["future_state", "__proto__"])("retains unknown metadata for an unfamiliar receipt state: %s", async state => {
    const journal = new Journal(); journal.value = saved(); const id = journal.value.requestId;
    const client = controller(async () => Response.json(queue([message(id, 2, state)])), journal);
    await client.restore(); await client.queue(session.id); await client.queue(session.id);
    expect(journal.value).toMatchObject({ requestId: id, phase: "uncertain", receiptRevision: 2 });
    expect(client.getSnapshot().phase).toBe("unknown");
  });
  it("persists a newer native unknown observed through queue, not only through reconcile", async () => {
    const journal = new Journal(); journal.value = saved(); const prior = structuredClone(journal.value);
    const client = controller(async () => Response.json(queue([message(prior.requestId, 2, "delivery_unknown")])), journal);
    await client.restore(); await client.queue(session.id);
    expect(journal.value).toMatchObject({ requestId: prior.requestId, phase: "uncertain", receiptRevision: 2 });
    expect(journal.value!.storageVersion).toBeGreaterThan(prior.storageVersion);
    expect(client.getSnapshot()).toMatchObject({ phase: "unknown", record: { requestId: prior.requestId, phase: "uncertain", receiptRevision: 2 } });
  });
  it("cannot replace the original ID after queue revealed native delivery_unknown", async () => {
    const journal = new Journal(); journal.value = saved(); const originalId = journal.value.requestId; let posts = 0;
    const client = controller(async (url, init) => {
      if (String(url).endsWith("catalog")) return Response.json(catalog);
      if (init?.method === "POST") {
        posts++; const input = JSON.parse(String(init.body)) as { request_id: string; text: string };
        return Response.json(message(input.request_id, 1, "queued", input.text));
      }
      return Response.json(queue([message(originalId, 2, "delivery_unknown")]));
    }, journal);
    await client.restore(); await client.queue(session.id); await client.catalog();
    await expect(client.submit({ session_id: session.id }, "replacement draft")).rejects.toThrow();
    expect(posts).toBe(0); expect(journal.value).toMatchObject({ requestId: originalId, phase: "uncertain", receiptRevision: 2 });
  });
  it("absence from the bounded queue does not release an unknown original request", async () => {
    const journal = new Journal(); journal.value = saved("uncertain", 2); const prior = structuredClone(journal.value);
    const client = controller(async () => Response.json(queue([])), journal);
    await client.restore(); await client.queue(session.id);
    expect(journal.value).toEqual(prior); expect(client.getSnapshot()).toMatchObject({ phase: "unknown", record: prior });
  });
  it("an older queued view cannot regress a newer unknown journal revision", async () => {
    const journal = new Journal(); journal.value = saved("uncertain", 2); const prior = structuredClone(journal.value);
    const client = controller(async () => Response.json(queue([message(prior.requestId, 1, "queued")])), journal);
    await client.restore();
    // Either reject or ignore the obsolete queue receipt; neither outcome may downgrade the journal.
    await client.queue(session.id).catch(() => undefined);
    expect(journal.value).toEqual(prior); expect(client.getSnapshot()).toMatchObject({ phase: "unknown", record: prior });
  });
});

describe("independent review: authorization cancellation await boundary", () => {
  it.each([401, 403, 423])("a delayed old %s body cancellation cannot invalidate replacement credentials", async status => {
    const cancelStarted = deferred<void>(), releaseCancel = deferred<void>();
    const body = new ReadableStream<Uint8Array>({
      cancel() { cancelStarted.resolve(); return releaseCancel.promise; },
    });
    const client = device(async () => new Response(body, { status }));
    const authorizationFailure = vi.fn(), invalidations: string[] = [];
    client.onAuthorizationFailure(authorizationFailure);
    client.onInvalidation(reason => invalidations.push(reason));
    const pending = client.catalog(); await cancelStarted.promise;
    client.bind({ id: "replacement-device", token: "synthetic-replacement-token" });
    releaseCancel.resolve();
    await expect(pending).rejects.toMatchObject({ status: 0, message: "Obsolete device response" });
    expect(authorizationFailure).not.toHaveBeenCalled();
    expect(invalidations).toEqual(["identity"]);
    expect(client.headers()["X-Octo-Device-Id"]).toBe("replacement-device");
  });
});

describe("independent review: submit await boundaries", () => {
  it("does not POST after durable journal completion crosses the display lease", async () => {
    vi.useFakeTimers();
    const journal = new Journal(), committed = deferred<void>(), release = deferred<void>();
    const replace = journal.replace.bind(journal);
    journal.replace = async (prior, next) => { await replace(prior, next); committed.resolve(); await release.promise; };
    let posts = 0;
    const client = controller(async (url, init) => {
      if (String(url).endsWith("catalog")) return Response.json(catalog);
      posts++; const input = JSON.parse(String(init?.body)) as { request_id: string; text: string };
      return Response.json(message(input.request_id, 1, "queued", input.text));
    }, journal, 1000);
    await client.catalog(); const pending = client.submit({ session_id: session.id }, "original draft");
    await committed.promise; const originalId = journal.value!.requestId;
    await vi.advanceTimersByTimeAsync(1001);
    const rejected = expect(pending).rejects.toThrow(); release.resolve(); await rejected;
    expect(posts).toBe(0); expect(journal.value).toMatchObject({ requestId: originalId, phase: "uncertain", receiptRevision: null });
    expect(client.getSnapshot()).toMatchObject({ phase: "unknown", catalog: null, receipt: null });
  });
  it("DeviceClient compares the receipt with the submitted text snapshot, not a caller's later mutation", async () => {
    const response = deferred<Response>(); const client = device(async () => response.promise);
    const input: AgentInputRequest = { request_id: crypto.randomUUID(), session_id: session.id, text: "original draft" };
    const pending = client.submit(input); input.text = "later draft";
    response.resolve(Response.json(message(input.request_id)));
    await expect(pending).resolves.toMatchObject({ text: "original draft" });
  });
  it("DeviceClient cannot validate an ACK against a caller-mutated project instead of the POST target", async () => {
    const response = deferred<Response>();
    const client = device(async url => String(url).endsWith("catalog")
      ? Response.json({ ...catalog, sessions: [{ ...catalog.sessions[0]!, project_id: "other-project" }] }) : response.promise);
    const input: AgentInputRequest = { request_id: crypto.randomUUID(), project_id: "project", workspace_revision: "revision-1", text: "original draft" };
    const pending = client.submit(input); input.project_id = "other-project";
    response.resolve(Response.json(message(input.request_id)));
    await expect(pending).rejects.toThrow("binding mismatch");
  });
  it("DeviceClient rejects identity replacement at the outer POST await before any project catalog request", async () => {
    const response = deferred<unknown>(), paths: string[] = [];
    const client = device(async () => { throw new Error("No network expected in outer-generation fixture"); });
    // Bypass the inner request guard deliberately: this isolates submit's own await boundary.
    client.request = <T = unknown>(path: string): Promise<T> => { paths.push(path); return response.promise as Promise<T>; };
    const input: AgentInputRequest = { request_id: crypto.randomUUID(), project_id: "project", workspace_revision: "revision-1", text: "original draft" };
    const pending = client.submit(input);
    client.bind({ id: "replacement-device", token: "synthetic-replacement-token" });
    response.resolve(message(input.request_id));
    await expect(pending).rejects.toMatchObject({ status: 0, message: "Obsolete device response" });
    expect(paths).toEqual(["/v2/agent-input/requests"]);
    expect(client.headers()["X-Octo-Device-Id"]).toBe("replacement-device");
  });
  it("DeviceClient rejects identity replacement at the outer catalog await instead of returning the old receipt", async () => {
    const catalogResult = deferred<unknown>(), catalogStarted = deferred<void>(), paths: string[] = [];
    const client = device(async () => { throw new Error("No network expected in outer-generation fixture"); });
    const input: AgentInputRequest = { request_id: crypto.randomUUID(), project_id: "project", workspace_revision: "revision-1", text: "original draft" };
    // A successful old-identity POST followed by a deliberately held project lookup.
    client.request = <T = unknown>(path: string): Promise<T> => {
      paths.push(path);
      if (path.endsWith("catalog")) { catalogStarted.resolve(); return catalogResult.promise as Promise<T>; }
      const result: unknown = message(input.request_id); return Promise.resolve(result as T);
    };
    const pending = client.submit(input); await catalogStarted.promise;
    client.bind({ id: "replacement-device", token: "synthetic-replacement-token" });
    catalogResult.resolve(catalog);
    await expect(pending).rejects.toMatchObject({ status: 0, message: "Obsolete device response" });
    expect(paths).toEqual(["/v2/agent-input/requests", "/v2/agent-input/catalog"]);
    expect(client.headers()["X-Octo-Device-Id"]).toBe("replacement-device");
  });
});
