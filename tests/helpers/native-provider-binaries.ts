import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { realpathSync } from "node:fs";

/** Official test installations only. Missing prerequisites must fail, not skip
 * native conformance or silently substitute the software protocol peer. */
export function claudeTestBinary(): string {
  const sdkRequire = createRequire(import.meta.resolve("@anthropic-ai/claude-agent-sdk"));
  const pkg = sdkRequire.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/package.json`);
  return realpathSync(join(dirname(pkg), process.platform === "win32" ? "claude.exe" : "claude"));
}

export function openCodeTestBinary(): string {
  const path = process.platform === "win32" && process.arch === "x64"
    ? "artifacts/w09-server-connectors-development/official/opencode-windows-x64/package/bin/opencode.exe"
    : process.platform === "darwin" && process.arch === "arm64"
      ? "artifacts/native-test-runtimes/opencode-darwin-arm64-1.18.35/package/bin/opencode"
      : null;
  if (!path) throw new Error("OpenCode native test platform has no verified installation");
  return realpathSync(resolve(path));
}
