import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "vitest";

it("shared firmware text bounds hold under address and undefined-behavior sanitizers", () => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-c-text-"));
  try {
    const output = join(directory, process.platform === "win32" ? "bounded-text.exe" : "bounded-text");
    execFileSync(process.env.CC ?? "cc", ["-std=c11", "-Wall", "-Wextra", "-Werror", "-fsanitize=address,undefined", "tests/firmware/bounded-text.c", "-o", output], { stdio: "pipe", timeout: 30_000 });
    execFileSync(output, [], { stdio: "pipe", timeout: 10_000 });
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
