import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const firmwareMain = join(process.cwd(), "firmware/tab5/main");

describe("Tab5 待机背景音乐", () => {
  const bgmH = readFileSync(join(firmwareMain, "octo_bgm.h"), "utf8");
  const bgmC = readFileSync(join(firmwareMain, "octo_bgm.c"), "utf8");
  const audioC = readFileSync(join(firmwareMain, "octo_audio.c"), "utf8");
  const uiC = readFileSync(join(firmwareMain, "octo_ui.c"), "utf8");
  const appC = readFileSync(join(firmwareMain, "app_main.c"), "utf8");
  const cmake = readFileSync(join(firmwareMain, "CMakeLists.txt"), "utf8");
  const sdC = readFileSync(join(firmwareMain, "octo_sd.c"), "utf8");

  it("曲库路径只扫 /sdcard/octoooo/music 下一层英文文件夹", () => {
    expect(bgmH).toMatch(/#define\s+OCTO_BGM_ROOT\s+"\/sdcard\/octoooo\/music"/);
    expect(bgmH).toMatch(/#define\s+OCTO_BGM_SAMPLE_RATE\s+48000/);
    expect(bgmH).toMatch(/#define\s+OCTO_BGM_BITS\s+16/);
    expect(bgmC).toMatch(/valid_english_name/);
    expect(bgmC).toMatch(/scan_named_dirs\s*\(\s*OCTO_BGM_ROOT/);
    expect(bgmC).toMatch(/scan_wavs/);
    expect(bgmC).not.toMatch(/mp3|aac|flac/i);
  });

  it("录音前暂停 BGM 并等待 I2S 空闲，音量写入独立 NVS 键", () => {
    expect(audioC).toMatch(/octo_bgm_on_recording\s*\(\s*true\s*\)/);
    expect(audioC).toMatch(/octo_bgm_wait_idle/);
    expect(audioC).toMatch(/octo_bgm_on_recording\s*\(\s*false\s*\)/);
    expect(bgmC).toMatch(/"bgm_folder"/);
    expect(bgmC).toMatch(/"bgm_vol"/);
    expect(bgmC).not.toMatch(/device_token/);
    expect(bgmC).toMatch(/octo_bgm_on_hold/);
    expect(bgmC).toMatch(/clamp_volume/);
    expect(bgmC).toMatch(/OCTO_BGM_VOLUME_MAX/);
  });

  it("用量页有选文件夹、播放和音量控件，离开用量页即退到后台", () => {
    expect(uiC).toMatch(/octo_bgm_on_foreground\s*\(\s*view\s*==\s*OCTO_VIEW_USAGE\s*\)/);
    expect(uiC).toMatch(/octo_bgm_next_folder/);
    expect(uiC).toMatch(/octo_bgm_prev_folder/);
    expect(uiC).toMatch(/octo_bgm_toggle_play/);
    expect(uiC).toMatch(/octo_bgm_volume_up/);
    expect(uiC).toMatch(/octo_bgm_volume_down/);
    expect(appC).toMatch(/octo_bgm_start\s*\(/);
    expect(cmake).toMatch(/octo_bgm\.c/);
    expect(cmake).toMatch(/octo_sd\.c/);
    expect(cmake).toMatch(/fatfs/);
  });

  it("没有 music 目录就不启动播放，用量页隐藏音乐条", () => {
    expect(bgmC).toMatch(/octo_sd_dir_exists\s*\(\s*OCTO_BGM_ROOT\s*\)/);
    expect(bgmC).toMatch(/ESP_ERR_NOT_FOUND/);
    expect(bgmH).toMatch(/octo_bgm_available/);
    expect(uiC).toMatch(/s_bgm_card/);
    expect(uiC).toMatch(/octo_bgm_available\s*\(\s*\)/);
    expect(uiC).toMatch(/LV_OBJ_FLAG_HIDDEN/);
    expect(bgmC).not.toMatch(/bsp_sdcard_mount\s*\(/);
    expect(sdC).toMatch(/bsp_sdcard_mount\s*\(/);
  });
});
