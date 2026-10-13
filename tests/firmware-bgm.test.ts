import { readFileSync } from "../src/test-support/fs-fixtures.js";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const firmwareMain = join(process.cwd(), "firmware/tab5/main");

describe("Tab5 待机背景音乐", () => {
  const bgmH = readFileSync(join(firmwareMain, "octo_bgm.h"), "utf8");
  const bgmC = readFileSync(join(firmwareMain, "octo_bgm.c"), "utf8");
  const audioC = readFileSync(join(firmwareMain, "octo_audio.c"), "utf8");
  const uiC = readFileSync(join(firmwareMain, "octo_ui.c"), "utf8");
  const appC = readFileSync(join(firmwareMain, "app_main.c"), "utf8");
  const netC = readFileSync(join(firmwareMain, "octo_network.c"), "utf8");
  const cmake = readFileSync(join(firmwareMain, "CMakeLists.txt"), "utf8");
  const sdC = readFileSync(join(firmwareMain, "octo_sd.c"), "utf8");
  const displayC = readFileSync(
    join(process.cwd(), "firmware/tab5/components/m5stack_tab5/src/bsp_display.c"),
    "utf8",
  );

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
    expect(bgmH).toMatch(/#define\s+OCTO_BGM_FILTER_ALL\s+"\*"/);
    expect(bgmC).toMatch(/s_filter_all/);
    expect(bgmC).toMatch(/cycle_filter_locked/);
    expect(bgmC).toMatch(/"bgm_vol"/);
    expect(bgmH).toMatch(/bool shuffle;/);
    expect(bgmH).toMatch(/octo_bgm_toggle_shuffle/);
    expect(bgmC).toMatch(/"bgm_shuffle"/);
    expect(bgmC).toMatch(/pick_random_locked/);
    expect(bgmC).toMatch(/pcm_span/);
    expect(bgmC).toMatch(/skip_lead_silence/);
    expect(bgmC).toMatch(/OCTO_BGM_LEAD_THRESH/);
    expect(bgmC).toMatch(/OCTO_BGM_LEAD_MAX_MS/);
    expect(bgmC).toMatch(/OCTO_BGM_PLAY_STOP/);
    expect(bgmC).toMatch(/qsort/);
    expect(bgmC).toMatch(/strcasecmp/);
    expect(bgmC).not.toMatch(/device_token/);
    expect(bgmC).toMatch(/octo_bgm_on_hold/);
    expect(bgmC).toMatch(/clamp_volume/);
    expect(bgmC).toMatch(/OCTO_BGM_VOLUME_MAX/);
  });

  it("设置页有选文件夹、播放和音量控件，离开用量/设置页即退到后台", () => {
    expect(uiC).toMatch(
      /octo_bgm_on_foreground\s*\(\s*view\s*==\s*OCTO_VIEW_USAGE\s*\|\|\s*view\s*==\s*OCTO_VIEW_SETTINGS\s*\)/,
    );
    expect(uiC).toMatch(/create_bgm_card\s*\(/);
    expect(uiC).toMatch(/create_settings_page/);
    expect(uiC).toMatch(/octo_bgm_next_folder/);
    expect(uiC).toMatch(/octo_bgm_prev_folder/);
    expect(uiC).toMatch(/全部/);
    expect(uiC).toMatch(/status\.filter_all/);
    expect(uiC).toMatch(/octo_bgm_toggle_play/);
    expect(uiC).toMatch(/octo_bgm_toggle_shuffle/);
    expect(uiC).toMatch(/顺序/);
    expect(uiC).toMatch(/随机/);
    expect(uiC).toMatch(/octo_bgm_volume_up/);
    expect(uiC).toMatch(/octo_bgm_volume_down/);
    expect(appC).toMatch(/octo_bgm_reserve\s*\(/);
    expect(appC).toMatch(/octo_bgm_start\s*\(/);
    expect(appC.indexOf("octo_bgm_reserve")).toBeLessThan(appC.indexOf("octo_network_start"));
    expect(appC.indexOf("octo_network_start")).toBeLessThan(appC.indexOf("octo_bgm_start"));
    expect(bgmH).toMatch(/octo_bgm_reserve/);
    expect(bgmC).toMatch(/octo_bgm_reserve/);
    expect(bgmC).toMatch(/MALLOC_CAP_SPIRAM/);
    expect(displayC).toMatch(/buff_spiram\s*=\s*true/);
    expect(netC).toMatch(/C6 EN GPIO%d parked HIGH before hosted init/);
    expect(netC).toMatch(/esp_hosted_init\(\) != 0 \|\| esp_hosted_connect_to_slave\(\) != 0/);
    expect(netC).not.toMatch(/rail cycle/);
    expect(cmake).toMatch(/octo_bgm\.c/);
    expect(cmake).toMatch(/octo_sd\.c/);
    expect(cmake).toMatch(/fatfs/);
  });

  it("没有 music 目录就不启动播放，设置页隐藏音乐条", () => {
    expect(bgmC).toMatch(/octo_sd_dir_exists\s*\(\s*OCTO_BGM_ROOT\s*\)/);
    expect(bgmC).toMatch(/ESP_ERR_NOT_FOUND/);
    expect(bgmH).toMatch(/octo_bgm_available/);
    expect(uiC).toMatch(/s_bgm_card/);
    expect(uiC).toMatch(/s_saver_nowplaying/);
    expect(uiC).toMatch(/octo_bgm_available\s*\(\s*\)/);
    expect(uiC).toMatch(/LV_OBJ_FLAG_HIDDEN/);
    expect(bgmC).not.toMatch(/bsp_sdcard_mount\s*\(/);
    expect(sdC).toMatch(/bsp_sdcard_mount\s*\(/);
    expect(sdC).toMatch(/dma_aligned_buffer/);
    expect(sdC).toMatch(/attach_sd_dma_buffer/);
  });
});
