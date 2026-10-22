import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Archive = { name: string; url: string; sha256: string };

export async function ensurePinnedNodeArchive(cache: string, archive: Archive, download: typeof fetch = fetch): Promise<string> {
  if (!/^node-v[0-9.]+-darwin-(arm64|x64)\.tar\.gz$/u.test(archive.name) || !/^[a-f0-9]{64}$/u.test(archive.sha256)) throw new Error("Invalid pinned Node archive");
  mkdirSync(cache, { recursive: true });
  const path = join(cache, archive.name);
  if (!existsSync(path)) {
    const response = await download(archive.url, { signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw new Error("Unable to download official Node runtime");
    writeFileSync(path, Buffer.from(await response.arrayBuffer()), { flag: "wx" });
  }
  if (createHash("sha256").update(readFileSync(path)).digest("hex") !== archive.sha256) throw new Error("Node runtime checksum mismatch; cached archive retained for inspection");
  return path;
}

export async function desktopNodeRuntime(cache: string, architecture: string) {
  const pin = JSON.parse(readFileSync(new URL("./runtime/desktop-node22.json", import.meta.url), "utf8")) as { version: string; checksums: string; archives: Record<string, string> };
  if (!["arm64", "x64"].includes(architecture) || pin.version !== "22.23.4") throw new Error("Unsupported pinned desktop runtime");
  const name = `node-v${pin.version}-darwin-${architecture}.tar.gz`, sha256 = pin.archives[name]!;
  const path = await ensurePinnedNodeArchive(cache, { name, sha256, url: `https://nodejs.org/dist/v${pin.version}/${name}` });
  return { version: pin.version, path, sha256, checksums: pin.checksums };
}
