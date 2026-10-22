import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { ensurePinnedNodeArchive } from "../scripts/desktop-node-runtime.js";

const bytes = Buffer.from("synthetic pinned archive"), name = "node-v22.23.4-darwin-arm64.tar.gz";
const archive = { name, url: "https://nodejs.org/dist/v22.23.4/" + name, sha256: createHash("sha256").update(bytes).digest("hex") };
test("a pinned cached desktop runtime builds offline without fetching checksums", async () => {
  const cache = mkdtempSync(join(tmpdir(), "desktop-node-offline-"));
  try {
    writeFileSync(join(cache, name), bytes);
    const download = (() => { throw new Error("Offline fixture"); }) as typeof fetch;
    expect(await ensurePinnedNodeArchive(cache, archive, download)).toBe(join(cache, name));
  } finally { rmSync(cache, { recursive: true }); }
});
test("a corrupt cached runtime fails closed and retains the rejected bytes", async () => {
  const cache = mkdtempSync(join(tmpdir(), "desktop-node-corrupt-"));
  try {
    writeFileSync(join(cache, name), "corrupt");
    const download = (() => { throw new Error("Must not replace failed evidence"); }) as typeof fetch;
    await expect(ensurePinnedNodeArchive(cache, archive, download)).rejects.toThrow("checksum mismatch");
    expect(readFileSync(join(cache, name), "utf8")).toBe("corrupt");
  } finally { rmSync(cache, { recursive: true }); }
});
test("a fresh runtime download must match the pin before it can be used", async () => {
  const cache = mkdtempSync(join(tmpdir(), "desktop-node-download-"));
  try {
    const download = (async () => new Response("wrong release")) as typeof fetch;
    await expect(ensurePinnedNodeArchive(cache, archive, download)).rejects.toThrow("checksum mismatch");
    expect(readFileSync(join(cache, name), "utf8")).toBe("wrong release");
  } finally { rmSync(cache, { recursive: true }); }
});
