import { existsSync, lstatSync, mkdtempSync, renameSync, rmSync, symlinkSync, linkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { ensurePrivateDirectory, writePrivateFileExclusive } from "../apps/gateway/src/private-fs.js";
import { removePrivateSync } from "../apps/gateway/src/windows-private-fs.js";
const identity = (path: string, type: "file" | "directory") => ({ ino: lstatSync(path, { bigint: true }).ino, dev: lstatSync(path).dev, type });
it.skipIf(process.platform !== "win32")("UPGRADE.SEC03.942 handle-bound removal deletes only exact private files and empty directories", () => {
  const root = mkdtempSync(join(tmpdir(), "anyvia-delete-handles-"));
  try {
    const dir = join(root, "private"); ensurePrivateDirectory(dir);
    const file = join(dir, "one"); writePrivateFileExclusive(file, "one");
    expect(() => removePrivateSync(file, { ...identity(file, "file"), ino: 0n })).toThrow(); expect(existsSync(file)).toBe(true);
    expect(() => removePrivateSync(file, { ...identity(file, "file"), dev: (identity(file, "file").dev + 1) % 0x100000000 })).toThrow();
    expect(() => removePrivateSync(file, identity(file, "directory"))).toThrow();
    expect(() => removePrivateSync(dir, identity(dir, "directory"))).toThrow();
    removePrivateSync(file, identity(file, "file")); expect(existsSync(file)).toBe(false);
    removePrivateSync(dir, identity(dir, "directory")); expect(existsSync(dir)).toBe(false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
it.skipIf(process.platform !== "win32")("UPGRADE.SEC03.943 replacement, junction ancestors and hardlinks never delete selected or unrelated objects", () => {
  const root = mkdtempSync(join(tmpdir(), "anyvia-delete-race-"));
  try {
    const dir = join(root, "private"), other = join(root, "other"); ensurePrivateDirectory(dir); ensurePrivateDirectory(other);
    const file = join(dir, "one"), victim = join(other, "one"); writePrivateFileExclusive(file, "owned"); writePrivateFileExclusive(victim, "unrelated");
    const selected = identity(file, "file"); renameSync(file, join(dir, "old")); writePrivateFileExclusive(file, "replacement");
    expect(() => removePrivateSync(file, selected)).toThrow(); expect(existsSync(file)).toBe(true);
    const linked = join(dir, "alias"); linkSync(file, linked); expect(() => removePrivateSync(file, identity(file, "file"))).toThrow();
    renameSync(dir, join(root, "moved")); symlinkSync(other, dir, "junction");
    expect(() => removePrivateSync(file, identity(victim, "file"))).toThrow(); expect(existsSync(victim)).toBe(true);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
