import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { storeZip } from "../src/avatars/inspect-pack.js";
import { AVATAR_STORAGE_CAP, assertDecoderSandbox, inspectIsolated, lastDecoderRssBytes } from "../src/avatars/isolate.js";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

it("decodes through the killable sandbox and refuses a third concurrent pack", { timeout: process.platform === "win32" ? 30_000 : 10_000 }, async () => {
  expect(Number(process.versions.node.split(".")[0])).toBeGreaterThanOrEqual(22);
  expect(AVATAR_STORAGE_CAP).toBe(32 * 1024 * 1024);
  await assertDecoderSandbox();
  const pack = storeZip([
    { name: "avatar.json", data: Buffer.from(JSON.stringify({ schema: "sprite-v1", id: "c".repeat(32), version: 1, tier: "phone", poster: "poster.png", states: { idle: "poster.png" }, anchors: { eyes: [0.5, 0.4], mouth: [0.5, 0.7] }, license: "user-owned" })) },
    { name: "poster.png", data: PNG },
  ]);
  const settled = await Promise.allSettled([inspectIsolated(pack), inspectIsolated(pack), inspectIsolated(pack)]);
  const rejected = settled.filter((item) => item.status === "rejected");
  expect(rejected).toHaveLength(1);
  expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ message: "解码繁忙，请稍后重试", status: 429 });
  expect(settled.filter((item) => item.status === "fulfilled").length).toBe(2);
  expect(lastDecoderRssBytes).toBeGreaterThan(0);
  expect(lastDecoderRssBytes).toBeLessThan(512 * 1024 * 1024);
  if (!existsSync("/usr/bin/bwrap")) {
    expect(["darwin", "linux", "win32"]).toContain(process.platform);
  }
});
