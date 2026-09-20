import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { r6Gateway, owner, source } from "../tests/helpers/r6-gateway.js";
import { sourceIdentityKey } from "../src/source-observations.js";
import { usageKey } from "../src/usage-facts.js";
const aindle = process.env.OCTOOOO_AINDLE_CANDIDATE ?? "../Aindle-r6-20260912-01a095b3";
const { createOctooooOutputServer } = await import(pathToFileURL(resolve(aindle, "packages/hub/src/octoooo-server.ts")).href);
const output = resolve("artifacts/r6/weak-surfaces"); mkdirSync(output, { recursive: true });
const env = await r6Gateway();
const server = createOctooooOutputServer({ core: env.url, allowLoopback: true, secureCookies: false });
try {
  const now = new Date().toISOString();
  const ids: string[] = [];
  for (let i = 0; i < 51; i++) {
    const id = randomUUID(); ids.push(id);
    env.gateway.store.createActivity({ schema_version: "1.1.0", id, owner: "owner", correlation_id: randomUUID(), title: "合成私有标题 " + i, body: "合成私有正文", source: { id: "weak-fixture", kind: "source" }, urgency: "normal", sensitivity: "low", presentation_request: "full", actions: [], status: "unread", created_at: now, updated_at: now, read_at: null, dismissed_at: null, deliveries: [] });
  }
  const observation = { schema_version: "1.2.0" as const, source_id: "codex", instance_id: "fixture", host_id: "fixture-host", native_id: "fixture-thread", source_observed_at: now, observation_id: "fixture-observation", status: "idle" as const, capability: "observe" as const, availability: "healthy" as const, reason: null, title: "合成来源标题" };
  env.gateway.observations.ingest(observation);
  const usage = { provider: "Codex", account: "fixture-private-account", window: "5h", metric: "used_percent" as const, observed_at: now, value: 132, resets_at: null, window_minutes: 300, currency: null };
  assert.equal((await env.request("/v2/aindle/usage", source, "POST", usage)).status, 200);
  const device = await env.pair("eink-fixture", ["activity:view", "quota:view"], { occasion: "life", auth_class: "weak", form_factor: "ambient", presentation_cap: "summary" });
  const grant = { source_ids: [], activity_ids: ids, source_keys: [sourceIdentityKey(observation, observation.native_id), usageKey(usage)], include_history: true };
  assert.equal((await env.request(`/v1/owner/devices/${device.id}/query-grant`, owner, "PUT", grant)).status, 200);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const headers = { Authorization: `Bearer ${device.token}`, "x-octo-device-id": device.id };
  assert.equal((await fetch(base + "/projection.json")).status, 401);
  const weak = await fetch(base + "/projection.json", { headers }); assert.equal(weak.status, 200);
  const projection = await weak.json(); assert.equal(projection.total, 53); assert.equal(projection.complete, true);
  assert.equal(projection.rows.filter((row: { kind: string }) => row.kind === "activity").length, 51);
  assert.equal(projection.rows.find((row: { kind: string }) => row.kind === "usage").value, 132);
  assert.equal(projection.rows.find((row: { kind: string }) => row.kind === "source").status, "idle");
  assert.doesNotMatch(JSON.stringify(projection), /合成私有|合成来源标题|fixture-private-account/);
  writeFileSync(resolve(output, "projection.json"), JSON.stringify(projection, null, 2));
  for (const page of [0, 8]) {
    const html = await fetch(base + `/eink.html?page=${page}`, { headers }); assert.equal(html.status, 200);
    writeFileSync(resolve(output, `eink-${page}.html`), await html.text());
    const png = await fetch(base + `/dash.png?page=${page}`, { headers }); assert.equal(png.status, 200);
    const bytes = Buffer.from(await png.arrayBuffer()); assert.equal(bytes.toString("ascii", 1, 4), "PNG");
    assert.equal(bytes.readUInt32BE(16), 1072); assert.equal(bytes.readUInt32BE(20), 1448);
    writeFileSync(resolve(output, `eink-${page}.png`), bytes);
  }
  assert.equal(ids.filter(id => env.gateway.store.getActivity(id)?.read_at !== null).length, 0);
  assert.equal(env.gateway.observations.list()[0]?.status, "idle");
  assert.equal((await env.request(`/v1/owner/devices/${device.id}/query-grant`, owner, "PUT", { source_ids: [], activity_ids: [], source_keys: [], include_history: false })).status, 200);
  assert.equal((await fetch(base + "/eink.html?page=8", { headers })).status, 409);
  const cleared = await (await fetch(base + "/projection.json", { headers })).json(); assert.equal(cleared.total, 0);
  writeFileSync(resolve(output, "evidence.json"), JSON.stringify({ synthetic: true, input: "Aindle source-auth HTTP", total: 53, activities: 51, usage: 132, source: "idle", automatic_read: 0, old_page_after_revoke: 409, fresh_total_after_revoke: 0, rendered: ["eink-0.png", "eink-8.png"] }, null, 2));
} finally {
  if (server.listening) await new Promise<void>((resolve, reject) => server.close((error: Error | undefined) => error ? reject(error) : resolve()));
  await env.close();
}
