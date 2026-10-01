import { execFileSync } from "node:child_process";
import { readFileSync } from "../src/test-support/fs-fixtures.js";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("Tab5 真机抓屏", () => {
  it("固件监听 USB-C JTAG 命令，主机脚本可无 Pillow 解码", () => {
    const shot = read("firmware/tab5/main/octo_shot.c");
    expect(read("firmware/tab5/main/CMakeLists.txt")).toContain("octo_shot.c");
    expect(read("firmware/tab5/main/app_main.c")).toMatch(/octo_shot_start\s*\(/);
    expect(read("firmware/tab5/sdkconfig.defaults")).toContain("CONFIG_LV_USE_SNAPSHOT=y");
    expect(shot).toContain("octo shot assistant");
    expect(shot).toContain("lv_snapshot_take");
    expect(shot).toContain("---OCTO_SHOT_BEGIN");
    expect(shot).toContain("usb_serial_jtag_ll_read_rxfifo");
    const readme = read("firmware/tab5/README.md");
    expect(readme).toContain("scripts/tab5-screenshot.py");
    expect(readme).toContain("/dev/cu.usbmodem1101");
    expect(readme).not.toContain("本机缺 Pillow");
  });

  it("RLE565 自检", () => {
    const output = execFileSync(process.platform === "win32" ? "python" : "python3", ["scripts/tab5-screenshot.py", "--self-test"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(output).toContain("self-test ok");
  });
});
