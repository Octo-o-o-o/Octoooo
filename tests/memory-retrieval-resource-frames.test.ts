import { expect, it } from "vitest";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { readResourceFrames, writeResourceFrames } from "../scripts/memory-retrieval-resource-frames.js";

it("encrypted transport preserves whole records, whitespace and canonical metadata", () => {
  const root = mkdtempSync(join(tmpdir(), "memory-frames-")), path = join(root, "data.enc"), key = randomBytes(32), binding = "a".repeat(64);
  const records = [{ query: "原查询不改" }, { id: "long", text: "界\r\n  \u0000😀".repeat(2000), revision: 17 }];
  try {
    writeResourceFrames(path, key, binding, records);
    expect([...readResourceFrames(path, key, binding)]).toEqual(records);
    expect(readFileSync(path).includes(Buffer.from("原查询不改"))).toBe(false);
    expect(() => writeResourceFrames(path, key, binding, records)).toThrow();
  } finally { key.fill(0); rmSync(root, { recursive: true, force: true }); }
});
it("failed frame production cannot publish or overwrite a corpus", () => {
  const root = mkdtempSync(join(tmpdir(), "memory-frames-")), path = join(root, "data.enc"), key = randomBytes(32);
  try {
    expect(() => writeResourceFrames(path, key, "d".repeat(64), [{ id: "first" }, { text: "x".repeat(600000) }])).toThrow("resource_frame_too_large");
    expect(existsSync(path)).toBe(false); expect(readdirSync(root)).toEqual([]);
    function* failedSource() { yield { id: "first" }; throw new Error("source_read_failed"); }
    expect(() => writeResourceFrames(path, key, "d".repeat(64), failedSource())).toThrow("source_read_failed");
    expect(existsSync(path)).toBe(false); expect(readdirSync(root)).toEqual([]);
  } finally { key.fill(0); rmSync(root, { recursive: true, force: true }); }
});
it("tampered, reordered, truncated and wrongly bound frames never form a complete corpus", () => {
  const root = mkdtempSync(join(tmpdir(), "memory-frames-")), path = join(root, "data.enc"), key = randomBytes(32), binding = "b".repeat(64);
  try {
    writeResourceFrames(path, key, binding, [{ id: "one", text: "complete source" }, { id: "two" }]);
    const bytes = readFileSync(path), firstEnd = 6 + 32 + bytes.readUInt32BE(6);
    expect(() => [...readResourceFrames(path, randomBytes(32), binding)]).toThrow("resource_frame_authentication_failed");
    expect(() => [...readResourceFrames(path, key, "c".repeat(64))]).toThrow("resource_frame_authentication_failed");
    for (const changed of [bytes.subarray(0, firstEnd), Buffer.concat([bytes, Buffer.from("x")]), Buffer.concat([bytes.subarray(0, 6), bytes.subarray(firstEnd), bytes.subarray(6, firstEnd)])]) {
      const other = join(root, randomBytes(4).toString("hex")); writeFileSync(other, changed);
      expect(() => [...readResourceFrames(other, key, binding)]).toThrow();
    }
  } finally { key.fill(0); rmSync(root, { recursive: true, force: true }); }
});
