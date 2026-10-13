import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { owner, r6Gateway, source } from "./helpers/r6-gateway.js";

type Fixture = Awaited<ReturnType<typeof r6Gateway>>;
const fixtures: Fixture[] = [];
const servers: Server[] = [];

afterEach(async () => {
  for (const fixture of fixtures.splice(0)) await fixture.close();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

async function listen(): Promise<{ url: string; calls: () => number }> {
  let calls = 0;
  const server = createServer((_request, response) => {
    calls += 1;
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end('data: {"code":0,"data":"AAE="}\n\ndata: {"code":20000000,"message":"ok"}\n\n');
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const port = (server.address() as AddressInfo).port;
  return { url: `http://127.0.0.1:${port}/api/v3/tts/unidirectional/sse`, calls: () => calls };
}

async function readySpeech(fixture: Fixture, deviceId: string) {
  const endpoint = await listen();
  const saved = await fixture.request("/v2/owner/presentation/profiles", owner, "POST", {
    adapter: "doubao-v3-sse",
    endpoint: endpoint.url,
    auth_mode: "api-key",
    voice: "zh_female_vv_uranus_bigtts",
    model: "seed-tts-2.0",
    allow_loopback: true,
  });
  expect(saved.status).toBe(200);
  const profile = await saved.json() as { id: string };
  expect((await fixture.request(`/v2/owner/presentation/profiles/${profile.id}/secret`, owner, "POST", { secret: "gateway-test-key" })).status).toBe(200);
  const described = await fixture.request(`/v1/owner/devices/${deviceId}/query-grant`, owner);
  const authorization = await described.json() as { authorization: { generation: number; binding_id: string } };
  expect((await fixture.request("/v2/owner/presentation/grants", owner, "POST", {
    profile_id: profile.id,
    device_id: deviceId,
    generation: authorization.authorization.generation,
    classes: ["assistant_reply", "action_result"],
    max_calls: 4,
    max_bytes: 100000,
  })).status).toBe(200);
  const prefs = await fixture.request(`/v2/owner/presentation/devices/${deviceId}/preferences`, owner);
  const revision = (await prefs.json() as { revision: number }).revision;
  expect((await fixture.request("/v2/owner/presentation/preferences", owner, "POST", {
    device_id: deviceId,
    expected_revision: revision,
    desired_tts: true,
    profile_id: profile.id,
  })).status).toBe(200);
  return { endpoint, bindingId: authorization.authorization.binding_id, generation: authorization.authorization.generation };
}

async function waitReady(fixture: Fixture, deviceId: string, token: string, id: string) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const response = await fixture.request(`/v2/presentation/speech-jobs/${id}`, token, "GET", undefined, deviceId);
    const body = await response.json() as { state: string };
    if (body.state === "ready") return body;
    if (body.state === "failed" || body.state === "cancelled" || body.state === "upstream_unknown") return body;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  return { state: "timeout" };
}

describe("assistant speech authority through the gateway", () => {
  it("records activity dependencies and blocks playback after the same binding loses the object", async () => {
    const fixture = await r6Gateway();
    fixtures.push(fixture);
    const phone = await fixture.pair("speech-revoke");
    const created = await fixture.request("/v1/events", source, "POST", { title: "要撤回的事项", body: "只有授权时能外发" });
    expect(created.status).toBe(201);
    const activity = (await created.json() as { activity: { id: string } }).activity;
    const speech = await readySpeech(fixture, phone.id);
    const conversation = randomUUID();
    const listed = await fixture.request("/v1/assistant/turns", phone.token, "POST", {
      conversation_id: conversation, turn_id: randomUUID(), text: "查看未读事项",
    }, phone.id);
    expect(listed.status).toBe(200);
    const refs = await fixture.request("/v2/presentation/references", phone.token, "GET", undefined, phone.id);
    const body = await refs.json() as { references: Array<{ opaque_ref: string; origin: { bound?: boolean; activities?: Array<{ id: string }> } }> };
    const match = body.references.find((item) => item.origin.activities?.some((entry) => entry.id === activity.id));
    expect(match?.origin.bound).toBe(true);
    const job = await fixture.request("/v2/presentation/speech-jobs", phone.token, "POST", {
      opaque_ref: match?.opaque_ref, nonce: "gateway-nonce-1", client_generation: 1, intent: "manual",
    }, phone.id);
    expect(job.status).toBe(202);
    const jobId = (await job.json() as { id: string }).id;
    expect((await waitReady(fixture, phone.id, phone.token, jobId)).state).toBe("ready");
    expect(speech.endpoint.calls()).toBe(1);
    expect((await fixture.request(`/v2/presentation/audio/${jobId}`, phone.token, "GET", undefined, phone.id)).status).toBe(200);
    const started = await fixture.request(`/v2/presentation/speech-jobs/${jobId}/start`, phone.token, "POST", { client_generation: 1 }, phone.id);
    expect(started.status).toBe(200);
    const permit = await started.json() as { fence_id: string; may_play: boolean };
    expect(permit.may_play).toBe(true);
    expect((await fixture.request(`/v1/activities/${activity.id}/read`, phone.token, "POST", {}, phone.id)).status).toBe(200);
    const generation = await fixture.request(`/v1/owner/devices/${phone.id}/query-grant`, owner);
    const afterRead = await generation.json() as { authorization: { binding_id: string; generation: number } };
    expect(afterRead.authorization.binding_id).toBe(speech.bindingId);
    expect(afterRead.authorization.generation).toBe(speech.generation);
    expect((await fixture.request(`/v2/presentation/audio/${jobId}`, phone.token, "GET", undefined, phone.id)).status).toBe(409);
    expect((await fixture.request(`/v2/presentation/speech-jobs/${jobId}/start`, phone.token, "POST", { client_generation: 1 }, phone.id)).status).toBe(409);
    expect((await fixture.request(`/v2/presentation/speech-jobs/${jobId}/renew`, phone.token, "POST", { fence_id: permit.fence_id }, phone.id)).status).toBe(409);
    expect(speech.endpoint.calls()).toBe(1);
    const replaced = await fixture.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", {
      source_ids: [], activity_ids: [], source_keys: [], include_history: false,
    });
    expect(replaced.status).toBe(200);
    const revoked = await replaced.json() as { authorization: { binding_id: string } };
    expect(revoked.authorization.binding_id).toBe(speech.bindingId);
    expect((await fixture.request("/v2/presentation/speech-jobs", phone.token, "POST", {
      opaque_ref: match?.opaque_ref, nonce: "gateway-nonce-2", client_generation: 1, intent: "manual",
    }, phone.id)).status).toBeGreaterThanOrEqual(400);
    expect(speech.endpoint.calls()).toBe(1);
  });

  it("rejects a confirmation prompt after a newer turn supersedes it", async () => {
    const fixture = await r6Gateway();
    fixtures.push(fixture);
    const phone = await fixture.pair("speech-confirm");
    expect((await fixture.request("/v1/events", source, "POST", { title: "待确认事项", body: "正文" })).status).toBe(201);
    await readySpeech(fixture, phone.id);
    const conversation = randomUUID();
    const listed = await fixture.request("/v1/assistant/turns", phone.token, "POST", {
      conversation_id: conversation, turn_id: randomUUID(), text: "查看未读事项",
    }, phone.id);
    expect(listed.status).toBe(200);
    const ask = await fixture.request("/v1/assistant/turns", phone.token, "POST", {
      conversation_id: conversation, turn_id: randomUUID(), text: "把第一条标为已读",
    }, phone.id);
    expect(ask.status).toBe(200);
    const pending = await ask.json() as { turn_id: string; status: string };
    expect(pending.status).toBe("needs_confirmation");
    const before = await fixture.request("/v2/presentation/references", phone.token, "GET", undefined, phone.id);
    const prompt = ((await before.json()) as { references: Array<{ opaque_ref: string; origin: { turn: string; confirmation_phase?: string } }> }).references
      .find((item) => item.origin.turn === pending.turn_id && item.origin.confirmation_phase === "pending");
    expect(prompt).toBeTruthy();
    expect((await fixture.request("/v1/assistant/turns", phone.token, "POST", {
      conversation_id: conversation, turn_id: randomUUID(), text: "查看未读事项",
    }, phone.id)).status).toBe(200);
    const blocked = await fixture.request("/v2/presentation/speech-jobs", phone.token, "POST", {
      opaque_ref: prompt?.opaque_ref, nonce: "confirm-nonce-1", client_generation: 1, intent: "manual",
    }, phone.id);
    expect(blocked.status).toBe(409);
  });
});
