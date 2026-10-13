import { readFileSync } from "../src/test-support/fs-fixtures.js";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const firmwareMain = join(process.cwd(), "firmware/tab5/main");

describe("Tab5 新事项提示音", () => {
  const chimeH = readFileSync(join(firmwareMain, "octo_chime.h"), "utf8");
  const chimeC = readFileSync(join(firmwareMain, "octo_chime.c"), "utf8");
  const bgmC = readFileSync(join(firmwareMain, "octo_bgm.c"), "utf8");
  const uiC = readFileSync(join(firmwareMain, "octo_ui.c"), "utf8");
  const appC = readFileSync(join(firmwareMain, "app_main.c"), "utf8");
  const cmake = readFileSync(join(firmwareMain, "CMakeLists.txt"), "utf8");

  it("只有 notify.wav 才启动，格式与 BGM 相同", () => {
    expect(chimeH).toMatch(/#define\s+OCTO_CHIME_PATH\s+"\/sdcard\/octoooo\/sounds\/notify\.wav"/);
    expect(chimeH).toMatch(/#define\s+OCTO_CHIME_SAMPLE_RATE\s+48000/);
    expect(chimeC).toMatch(/octo_sd_file_exists\s*\(\s*OCTO_CHIME_PATH\s*\)/);
    expect(chimeC).toMatch(/ESP_ERR_NOT_FOUND/);
    expect(chimeC).not.toMatch(/mp3|aac|flac/i);
    expect(chimeC).not.toMatch(/bsp_sdcard_mount\s*\(/);
  });

  it("新 id 才响，录音跳过，播放时短暂停 BGM", () => {
    expect(uiC).toMatch(/s_inbox_primed/);
    expect(uiC).toMatch(/octo_chime_play\s*\(\s*\)/);
    expect(chimeC).toMatch(/octo_audio_is_recording/);
    expect(chimeC).toMatch(/octo_bgm_on_hold\s*\(\s*true\s*\)/);
    expect(chimeC).toMatch(/octo_bgm_wait_idle/);
    expect(chimeC).toMatch(/octo_bgm_on_hold\s*\(\s*false\s*\)/);
    expect(bgmC).toMatch(/s_hold/);
    expect(appC).toMatch(/octo_chime_start\s*\(/);
    expect(cmake).toMatch(/octo_chime\.c/);
  });
});
