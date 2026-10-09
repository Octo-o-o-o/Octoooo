import { fixtureBoundary } from "./helpers/personal-write-fixture.js";
import { expect, it } from "vitest";
import { OwnerClient } from "../apps/web/src/owner/client.js";
import { r6Gateway, owner, source } from "./helpers/r6-gateway.js";

it.each(["node", "fastify"] as const)("UPGRADE.T02.974 %s Owner readable export uses real binary transport with scope and lock boundaries", async transport => {
  const f = await r6Gateway(undefined, { transport });
  const client = new OwnerClient(f.url); client.bind(owner);
  const api = "/v3/owner/personal/", path = api + "export-content?spaceId=unified&format=json";
  try {
    await client.request(api + "vault", { method: "POST", body: JSON.stringify({ action: "initialize", passphrase: "readable-http-public-fixture-phrase" }) });
    const record = { spaceId: "unified", kind: "fact", semanticKey: "export-http", text: "原文 ``` <sample> 逐字保留", purposes: ["reply"], validUntil: null, caseId: null,
      source: { namespace: "export-http-fixture", eventId: "record", revision: 1, actor: "owner", derivedFrom: [] } };
    expect((await f.request(api + "records", owner, "POST", { expected: fixtureBoundary(f),  record })).status).toBe(201);
    const device = await f.pair("readable-export-boundary");
    for (const token of [source, device.token, "wrong-token"]) expect((await f.request(path, token)).status).toBe(401);
    const response = await client.downloadPersonalExport(path, { signal: new AbortController().signal });
    expect(response.headers.get("content-type")).toBe("application/octet-stream");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-disposition")).toContain("attachment");
    const exported = JSON.parse(await response.text());
    expect(exported).toMatchObject({ recoveryPackage: false, space: { id: "unified" }, records: [{ text: record.text }] });
    expect(exported.records).toHaveLength(1);
    const markdown = await client.downloadPersonalExport(api + "export-content?spaceId=unified&format=markdown", { signal: new AbortController().signal });
    expect(await markdown.text()).toContain(record.text);
    expect((await f.request(api + "export-content?spaceId=unified&format=zip", owner)).status).toBe(400);
    expect((await f.request(api + "export-content?spaceId=absent&format=json", owner)).status).toBe(404);
    await client.request(api + "vault", { method: "POST", body: JSON.stringify({ action: "lock" }) });
    expect((await f.request(path, owner)).status).toBe(423);
    await expect(client.downloadPersonalExport(api + "attachment-content?spaceId=unified", { signal: new AbortController().signal })).rejects.toThrow();
  } finally { client.bind(""); await f.close(); }
});
