import { expect, it } from "vitest";
import { createServer } from "node:https";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HttpIaasAdapter } from "../apps/gateway/src/adapters/hosted-execution/http.js";
import { loopFixture } from "./multi-device-loop-fixture.js";
import { fixtureTime } from "./multi-device-fixture.js";
import { infrastructurePayload } from "../apps/gateway/src/adapters/hosted-execution/native-expiry.js";
import { hostDigest } from "../protocol/src/host-ticket.js";

it("A06/A26 prepared TLS emits once; expiration between request construction and socket assignment emits no IaaS write", async () => {
  const f = await loopFixture(); let writes = 0, time = fixtureTime;
  const server = createServer({ key: readFileSync(join(f.temporary, "server.key")), cert: readFileSync(join(f.temporary, "server.crt")), ca: readFileSync(join(f.temporary, "ca.crt")), requestCert: true, rejectUnauthorized: true }, (request, response) => { const chunks: Buffer[] = []; request.on("data", chunk => chunks.push(Buffer.from(chunk))); request.once("end", () => { const input = JSON.parse(Buffer.concat(chunks).toString()); writes++; const statement = { format: "anyvia.iaas.native-expiry/1", allocation_id: input.allocation.id, incarnation: input.allocation.incarnation, ...input.payload.native_expiry, non_extendable: true, billing_stop_enforced: true }; response.writeHead(200, { "content-type": "application/json" }); response.end(JSON.stringify({ resource_id: "synthetic-vm", incarnation: input.allocation.incarnation, state: "running", billing_stopped: false, volumes_processed: false, credentials_erased: false, evidence_digest: hostDigest("synthetic-observation"), native_expiry: { ...statement, evidence_digest: hostDigest(statement) } })); }); });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve)); const address = server.address(); if (!address || typeof address === "string") throw new Error("listener unavailable");
  const adapter = new HttpIaasAdapter("cloud-a", `https://127.0.0.1:${address.port}/bridge/`, { key: readFileSync(join(f.temporary, "client.key")), cert: readFileSync(join(f.temporary, "client.crt")), ca: readFileSync(join(f.temporary, "ca.crt")) }, false, () => time, true);
  const allocation = { id: "allocation", revision: "1", incarnation: "incarnation-a", resource_id: null, responsibility_generation: "1", requests: { vm_create: "create-slot", vm_hard_stop: "stop-slot", vm_delete: "delete-slot" }, request: { cloud_account: "cloud-a", region: "region-a", specification_digest: hostDigest("spec"), max_cost_micros: "100", deadline: fixtureTime + 60000, service_principal: "cleanup-a", delete_volumes: false } };
  const input = { requestId: "create-slot", allocation, ticket: `header.${Buffer.from(JSON.stringify({ operation: "vm_create", payload_digest: hostDigest(infrastructurePayload(allocation, "vm_create")), expires_at: fixtureTime + 10000, origin: { id: "create-slot" }, target: { cloud_account: "cloud-a", resource_incarnation: "incarnation-a", allocation_id: allocation.id, region: allocation.request.region, specification_digest: allocation.request.specification_digest, service_principal: allocation.request.service_principal } })).toString("base64url")}.fixture` };
  try {
    const first = await adapter.prepare("vm_create"); try { expect((await first.writeNow(input)).state).toBe("running"); expect(() => first.writeNow(input)).toThrow("NODE_UNAVAILABLE"); } finally { first.discard(); }
    expect(writes).toBe(1);
    const changed = await adapter.prepare("vm_create"); try { expect(() => changed.writeNow({ ...input, allocation: { ...allocation, request: { ...allocation.request, region: "other-region" } } })).toThrow("TARGET_CHANGED"); expect(() => changed.writeNow({ ...input, allocation: { ...allocation, request: { ...allocation.request, max_cost_micros: "100000" } } })).toThrow("TARGET_CHANGED"); } finally { changed.discard(); }
    expect(writes).toBe(1);
    const second = await adapter.prepare("vm_create"); try { process.nextTick(() => { time += 10001; }); await expect(second.writeNow(input)).rejects.toThrow(); } finally { second.discard(); }
    expect(writes).toBe(1);
  } finally { adapter.close(); await new Promise<void>(resolve => server.close(() => resolve())); await f.close(); }
}, 30000);
