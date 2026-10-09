import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Build-only addition to the frozen helper packaging path. Not executed here.
 * gatewayDirectory is the existing app Resources/gateway directory, never user input.
 * Invoke before the outer app signature seals bootstrap + module + addon bytes. */
export function packagePrivateDescriptors(input: {
  gatewayDirectory: string; nativeDirectory: string; nodeIncludeDirectory: string;
  arch: "arm64" | "x86_64"; identity: string;
}): { addonSHA256: string } {
  if (process.platform !== "darwin" || !input.identity || input.identity === "-") throw new Error("Product signing required");
  const addon = join(input.gatewayDirectory, "desktop-private-fds.node");
  execFileSync("/usr/bin/xcrun", ["clang", "-target", `${input.arch}-apple-macosx13.0`, "-O2", "-Wall", "-Wextra", "-Werror",
    "-bundle", "-undefined", "dynamic_lookup", "-I", input.nodeIncludeDirectory, join(input.nativeDirectory, "desktop-private-fds.c"), "-o", addon], { stdio: "pipe" });
  execFileSync("/usr/bin/codesign", ["--force", "--sign", input.identity, "--timestamp", "--options", "runtime", addon], { stdio: "pipe" });
  execFileSync("/usr/bin/codesign", ["--verify", "--strict", addon], { stdio: "pipe" });
  return { addonSHA256: createHash("sha256").update(readFileSync(addon)).digest("hex") };
}
