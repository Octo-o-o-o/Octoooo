import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const root = process.cwd();

describe("Tab5 真机抓屏", () => {
  it("RLE565 自检", () => {
    const output = execFileSync(process.platform === "win32" ? "python" : "python3", ["scripts/tab5-screenshot.py", "--self-test"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(output).toContain("self-test ok");
  });
});
