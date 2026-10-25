import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const archiveRoot = "protocol/compatibility/integration";
const preservation = "protocol/compatibility/integration/** -text whitespace=cr-at-eol";
const sha = (value: Buffer): string => createHash("sha256").update(value).digest("hex");

function originalManifests(): Map<string, Buffer> {
  const result = new Map<string, Buffer>();
  for (const entry of readdirSync(join(root, archiveRoot), { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^\d+\.\d+\.\d+$/.test(entry.name)) continue;
    const name = `${archiveRoot}/${entry.name}/manifest.json`;
    result.set(name, readFileSync(join(root, name)));
  }
  return result;
}

function originalMigrationFiles(): Map<string, Buffer> {
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))), GIT_OPTIONAL_LOCKS: "0" };
  const names = execFileSync("git", ["--no-optional-locks", "-C", root, "ls-files", "-z", "--", "tests/fixtures/migrations"], { env, encoding: "utf8" }).split("\0").filter(Boolean);
  return new Map(names.map(name => [name, readFileSync(join(root, name))]));
}

function stagedBytes(attributes: string, files: Map<string, Buffer>): { files: Map<string, Buffer>; whitespaceExit: number; whitespaceOutput: string } {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-history-git-bytes-"));
  const absolute = resolve(directory);
  if (!absolute.startsWith(resolve(tmpdir()) + sep) || !basename(absolute).startsWith("anyvia-history-git-bytes-")) throw new Error("Fixture cleanup escaped its owned temporary root");
  try {
    const emptyConfig = join(directory, "empty-global-config");
    writeFileSync(emptyConfig, "");
    const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))),
      GIT_OPTIONAL_LOCKS: "0", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: emptyConfig, LC_ALL: "C", LANG: "C" };
    const git = (args: string[], input?: Buffer): Buffer => execFileSync("git", ["-C", directory, "-c", "core.autocrlf=false", ...args],
      { env, input, maxBuffer: 32 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] });
    git(["init", "--quiet"]);
    writeFileSync(join(directory, ".gitattributes"), attributes);
    for (const [name, bytes] of files) {
      mkdirSync(resolve(directory, name, ".."), { recursive: true });
      writeFileSync(join(directory, name), bytes);
    }
    git(["add", "--", ".gitattributes", ...files.keys()]);
    const packed = git(["cat-file", "--batch"], Buffer.from([...files.keys()].map(name => `:${name}\n`).join("")));
    const result = new Map<string, Buffer>();
    let offset = 0;
    for (const name of files.keys()) {
      const newline = packed.indexOf(10, offset);
      const header = packed.subarray(offset, newline).toString("ascii");
      const match = /^[a-f0-9]+ blob ([0-9]+)$/.exec(header);
      if (!match) throw new Error(`Unexpected staged blob header: ${header}`);
      const size = Number(match[1]);
      result.set(name, packed.subarray(newline + 1, newline + 1 + size));
      offset = newline + 1 + size + 1;
    }
    expect(offset).toBe(packed.length);
    const whitespace = spawnSync("git", ["-C", directory, "-c", "core.autocrlf=false", "diff", "--cached", "--check"],
      { env, encoding: "utf8", maxBuffer: 4 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
    if (whitespace.error || whitespace.status === null) throw whitespace.error ?? new Error("Fixture Git whitespace check did not exit");
    return { files: result, whitespaceExit: whitespace.status, whitespaceOutput: whitespace.stdout };
  } finally {
    rmSync(absolute, { recursive: true, force: true });
  }
}

describe("frozen integration archives survive normal Git staging", () => {
  it("retains every original pinned manifest and captured migration byte under the submitted Git attributes", () => {
    const originals = new Map([...originalManifests(), ...originalMigrationFiles()]);
    const staged = stagedBytes(readFileSync(join(root, ".gitattributes"), "utf8"), originals).files;
    expect(originals.size).toBeGreaterThan(0);
    for (const [name, bytes] of originals) expect(sha(staged.get(name)!), name).toBe(sha(bytes));
    expect(sha(staged.get(`${archiveRoot}/1.11.1/manifest.json`)!)).toBe("e3bc1712a8e20f730c4c18e9f89fd4c8d8e970d815ef4b206aede40a46f62eae");
    expect(sha(staged.get(`${archiveRoot}/1.12.1/manifest.json`)!)).toBe("c3d4bdaf9e3d9e6d83e1f0a314707896b42843c80a053f50f3e210d6541333b1");
    expect(sha(staged.get("tests/fixtures/migrations/original-auth-enrollment-gc-v1/source.txt")!)).toBe("4894a62c31ef6f80696ffa9fa062d962f754a611360d899431359ba3dabf02c3");
  });

  it("detects the original CRLF-to-LF corruption when preservation is removed", () => {
    const name = `${archiveRoot}/1.11.1/manifest.json`;
    const bytes = readFileSync(join(root, name));
    expect(sha(bytes)).toBe("e3bc1712a8e20f730c4c18e9f89fd4c8d8e970d815ef4b206aede40a46f62eae");
    expect(bytes.includes(Buffer.from("\r\n"))).toBe(true);
    const attrs = readFileSync(join(root, ".gitattributes"), "utf8").split(/\r?\n/).filter(line => line.trim() !== preservation).join("\n");
    const actual = stagedBytes(attrs, new Map([[name, bytes]])).files.get(name)!;
    expect(sha(actual)).not.toBe(sha(bytes));
    expect(actual.equals(Buffer.from(bytes.toString("utf8").replaceAll("\r\n", "\n")))).toBe(true);
  });

  it("recognizes frozen CRLF syntax while still rejecting trailing spaces and blank lines at EOF", () => {
    const name = `${archiveRoot}/1.11.1/manifest.json`;
    const raw = readFileSync(join(root, name));
    const attrs = readFileSync(join(root, ".gitattributes"), "utf8");
    expect(stagedBytes(attrs, new Map([[name, raw]])).whitespaceExit).toBe(0);
    const extraSpace = Buffer.from(raw.toString("utf8").replace("\r\n", " \r\n"));
    const space = stagedBytes(attrs, new Map([[name, extraSpace]]));
    expect(space.whitespaceExit).not.toBe(0);
    expect(space.whitespaceOutput).toContain("trailing whitespace");
    const eof = stagedBytes(attrs, new Map([[name, Buffer.concat([raw, Buffer.from("\r\n")])]]));
    expect(eof.whitespaceExit).not.toBe(0);
    expect(eof.whitespaceOutput).toContain("new blank line at EOF");
  });
});
