import { expect, it } from "vitest";
import { DeviceClient } from "../packages/client/src/client.js";
import { PersonalArtifactClient, type DeviceArtifactReference } from "../packages/client/src/personal-artifacts.js";
import { r6Gateway } from "./helpers/r6-gateway.js";
import type { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import type { PersonalAttachments } from "../apps/gateway/src/adapters/sqlite/personal-attachments.js";
import type { PersonalArtifacts } from "../apps/gateway/src/adapters/sqlite/personal-artifacts.js";
import type { PersonalDeviceArtifacts } from "../apps/gateway/src/adapters/sqlite/personal-device-artifacts.js";

it("binds device artifact bytes to exact grant/version/digest and rechecks permission after reading", async () => {
  const bytes = new TextEncoder().encode("synthetic fixed artifact"), hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(b => b.toString(16).padStart(2, "0")).join("");
  const ref: DeviceArtifactReference = { grantId: crypto.randomUUID(), grantRevision: 1, artifactId: crypto.randomUUID(), versionId: crypto.randomUUID(), spaceId: "unified", caseId: crypto.randomUUID(),
    sha256: hash, title: "Synthetic artifact", fileName: "note.txt", mimeType: "text/plain", byteLength: bytes.length, expiresAt: Date.now() + 60000, sourceKind: "owner_import", sourceControl: "unverified" };
  let corrupt = false, revoke = false, downloaded = false; const calls: string[] = [];
  const device = new DeviceClient({ baseUrl: "https://example.test", fetch: async (url, init) => {
    expect(init?.redirect).toBe("error"); expect(init?.credentials).toBe("omit"); calls.push(String(url));
    if (String(url).endsWith("content=1")) { downloaded = true; return new Response(corrupt ? "wrong" : bytes, { headers: { "Content-Type": "application/octet-stream" } }); }
    return Response.json(revoke && downloaded ? { ...ref, grantRevision: 2 } : ref);
  } });
  device.bind({ id: "test", token: "synthetic" }); const client = new PersonalArtifactClient(device);
  expect(await (await client.content(ref, new AbortController().signal)).text()).toBe("synthetic fixed artifact");
  expect(calls).toHaveLength(3);
  corrupt = true; await expect(client.content(ref, new AbortController().signal)).rejects.toThrow("不匹配");
  corrupt = false; revoke = true; downloaded = false;
  await expect(client.content(ref, new AbortController().signal)).rejects.toThrow("许可已变化");
  for (const path of ["/v3/owner/personal/artifacts", "/v3/device/personal/artifacts?content=1", "/v3/device/personal/artifacts?grantId=x", "/v3/device/personal/artifacts/"])
    await expect(device.request(path)).rejects.toThrow("Not a device API");
  await expect(device.request("/v3/device/personal/artifacts", { method: "POST" })).rejects.toThrow("Not a device API");
});

it("reads an explicitly shared immutable artifact through real Gateway pairing and HTTP, rejects revoked grant", async () => {
  const f = await r6Gateway();
  try {
    const paired = await f.pair("personal-canvas-browser", ["activity:view"]);
    const services = f.gateway as unknown as { personal: PersonalVault; personalAttachments: PersonalAttachments; personalArtifacts: PersonalArtifacts; personalDeviceArtifacts: PersonalDeviceArtifacts };
    await services.personal.initialize("synthetic-independent-canvas-recovery");
    const status = services.personal.status(), expected = { nodeId: status.nodeId!, authorityEpoch: status.authorityEpoch, vaultGeneration: status.vaultGeneration, restrictionSequence: status.restrictionSequence };
    const bytes = new TextEncoder().encode("actual isolated Gateway artifact bytes"), files = services.personalAttachments;
    const pending = files.prepareOwnerUpload({ spaceId: "unified", fileName: "plan.txt", mimeType: "text/plain", byteLength: bytes.length, uploadId: crypto.randomUUID() }, expected);
    const ready = await files.uploadOwner("unified", pending.id, pending.revision, (async function* () { yield bytes; })(), expected);
    const artifactId = crypto.randomUUID(), versionId = crypto.randomUUID();
    services.personalArtifacts.importOwner({ artifactId, versionId, spaceId: "unified", title: "Isolated real artifact", expectedRevision: 0, parentVersionId: null,
      attachmentId: ready.id, attachmentRevision: ready.revision, sha256: ready.sha256!, source: { kind: "owner_import", control: "unverified", caseId: null, threadId: null, turnId: null, producer: "fixture", sourceId: "fixture" } }, expected);
    const device = new DeviceClient({ baseUrl: f.url }); device.bind({ id: paired.id, token: paired.token }); const client = new PersonalArtifactClient(device);
    expect(await client.catalog()).toEqual([]);
    const grant = services.personalDeviceArtifacts.grant({ clientId: crypto.randomUUID(), spaceId: "unified", deviceId: paired.id, artifactId, versionId, sha256: ready.sha256!, expiresAt: Date.now() + 60000 }, expected);
    const catalog = await client.catalog(); expect(catalog).toHaveLength(1);
    expect(await (await client.content(catalog[0]!, new AbortController().signal)).text()).toBe("actual isolated Gateway artifact bytes");
    services.personalDeviceArtifacts.revoke(grant.id, grant.revision, expected);
    await expect(client.content(catalog[0]!, new AbortController().signal)).rejects.toThrow();
  } finally { await f.close(); }
});
