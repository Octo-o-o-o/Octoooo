import { join } from "node:path";
import { tmpdir } from "node:os";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { repairPrivateJsonlTail, writePrivateFileExclusive } from "../src/private-fs.js";

it.each(["", "complete\n", "complete\r\n", "unterminated", "kept\n" + "x".repeat(131073)])("repairs only the incomplete tail with bounded reverse blocks (%#)", text => {
  const root = mkdtempSync(join(tmpdir(), "jsonl-tail-")), path = join(root, "events");
  try {
    writePrivateFileExclusive(path, text);
    const expected = text.endsWith("\n") || !text ? text : text.slice(0, text.lastIndexOf("\n") + 1);
    const first = repairPrivateJsonlTail(path);
    expect(first.truncated).toBe(expected !== text); expect(readFileSync(path, "utf8")).toBe(expected);
    const second = repairPrivateJsonlTail(path); expect(second.truncated).toBe(false);
    expect(readFileSync(path, "utf8")).toBe(expected);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
