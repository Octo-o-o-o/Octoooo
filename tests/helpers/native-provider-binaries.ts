import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { realpathSync, readFileSync } from "node:fs";
import { ensurePrivateDirectory, writePrivateFileExclusive } from "../../apps/gateway/src/private-fs.js";
import { randomUUID } from "node:crypto";

export const nativeOpenCodeSupported = (process.platform === "win32" && process.arch === "x64") || (process.platform === "darwin" && process.arch === "arm64");
let ownedClaudeBinary: string | undefined;
let ownedOpenCodeBinary: string | undefined;

/** Official test installations only. Missing prerequisites must fail, not skip
 * native conformance or silently substitute the software protocol peer. */
export function claudeTestBinary(): string {
  const sdkRequire = createRequire(import.meta.resolve("@anthropic-ai/claude-agent-sdk"));
  const pkg = sdkRequire.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/package.json`);
  const source = realpathSync(join(dirname(pkg), process.platform === "win32" ? "claude.exe" : "claude"));
  if (process.platform !== "win32") return source;
  // A package-manager file has inherited ACLs. Test the same private installation
  // required by production without changing the shared dependency cache.
  if (!ownedClaudeBinary) {
    const root = resolve("artifacts/native-test-runtimes/claude-private", randomUUID());
    ensurePrivateDirectory(root);
    ownedClaudeBinary = join(root, "claude.exe");
    writePrivateFileExclusive(ownedClaudeBinary, readFileSync(source));
  }
  return ownedClaudeBinary;
}

export function openCodeTestBinary(): string {
  const path = process.platform === "win32" && process.arch === "x64"
    ? "artifacts/w09-server-connectors-development/official/opencode-windows-x64/package/bin/opencode.exe"
    : process.platform === "darwin" && process.arch === "arm64"
      ? "artifacts/native-test-runtimes/opencode-darwin-arm64-1.18.35/package/bin/opencode"
      : null;
  if (!path) throw new Error("OpenCode native test platform has no verified installation");
  const source = realpathSync(resolve(path));
  if (process.platform !== "win32") return source;
  // The production runtime requires a private executable installation. Preserve
  // the official pinned bytes without modifying the shared unpacked package.
  if (!ownedOpenCodeBinary) {
    const root = resolve("artifacts/native-test-runtimes/opencode-private", randomUUID());
    ensurePrivateDirectory(root);
    ownedOpenCodeBinary = join(root, "opencode.exe");
    writePrivateFileExclusive(ownedOpenCodeBinary, readFileSync(source));
  }
  return ownedOpenCodeBinary;
}
