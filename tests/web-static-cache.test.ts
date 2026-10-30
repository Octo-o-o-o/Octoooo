import { expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";

it.each(["node", "fastify"] as const)("%s caches only built hashed public assets, never HTML or owner data", async transport => {
  const gateway = await r6Gateway(undefined, { transport });
  try {
    const html = await fetch(gateway.url + "/owner");
    expect(html.headers.get("cache-control")).toBe("no-store");
    const paths = [...(await html.text()).matchAll(/(?:src|href)="(\/owner-assets\/assets\/[^"]+)"/g)].map(match => match[1]!);
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      const asset = await fetch(gateway.url + path);
      expect(asset.status).toBe(200);
      expect(asset.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      await asset.arrayBuffer();
    }
    for (const path of ["/owner-assets/assets/missing-12345678.js", "/pcm-capture.js", "/anyvia-device-sw.js"]) {
      const response = await fetch(gateway.url + path);
      expect(response.headers.get("cache-control")).toBe("no-store");
      await response.arrayBuffer();
    }
    const privateResponse = await gateway.request("/v3/owner/personal/vault", owner);
    expect(privateResponse.status).toBe(200);
    expect(privateResponse.headers.get("cache-control")).toBe("no-store");
    await privateResponse.arrayBuffer();
  } finally { await gateway.close(); }
});

it.each(["node", "fastify"] as const)("%s serves built document workers with compression, but rejects maps and private paths", async transport => {
  const gateway = await r6Gateway(undefined, { transport });
  try {
    const files = readdirSync("apps/web/dist/owner/assets").filter(name => /^(?:pdf\.worker\.min-.+\.mjs|personal-artifacts-document\.worker-.+\.js)$/.test(name));
    expect(files).toHaveLength(2);
    for (const name of files) {
      const response = await fetch(gateway.url + "/owner-assets/assets/" + name, { headers: { "Accept-Encoding": "gzip" } });
      expect(response.status, name).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/javascript");
      expect(response.headers.get("content-encoding")).toBe("gzip");
      expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect(Buffer.from(await response.arrayBuffer())).toEqual(readFileSync("apps/web/dist/owner/assets/" + name));
      for (const suffix of [".map", ".gz", ".br"]) {
        const denied = await fetch(gateway.url + "/owner-assets/assets/" + name + suffix);
        expect(denied.status).not.toBe(200); await denied.arrayBuffer();
      }
    }
    for (const path of ["/owner-assets/public-assets.json", "/owner-assets/assets/../index.html", "/owner-assets/assets/%2e%2e%2findex.html", "/owner-assets/assets/.env", "/owner-assets/assets/a..js"]) {
      const denied = await fetch(gateway.url + path);
      expect(denied.status).not.toBe(200); await denied.arrayBuffer();
    }
  } finally { await gateway.close(); }
});
