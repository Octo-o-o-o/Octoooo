import { readFileSync } from "../src/test-support/fs-fixtures.js";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const firmwareMain = join(process.cwd(), "firmware/tab5/main");

describe("Tab5 循环屏保", () => {
  const photosH = readFileSync(join(firmwareMain, "octo_photos.h"), "utf8");
  const photosC = readFileSync(join(firmwareMain, "octo_photos.c"), "utf8");
  const sdC = readFileSync(join(firmwareMain, "octo_sd.c"), "utf8");
  const uiC = readFileSync(join(firmwareMain, "octo_ui.c"), "utf8");
  const appC = readFileSync(join(firmwareMain, "app_main.c"), "utf8");
  const cmake = readFileSync(join(firmwareMain, "CMakeLists.txt"), "utf8");

  it("只扫 /sdcard/octoooo/photos 下一层英文 JPEG，并用硬件解码", () => {
    expect(photosH).toMatch(/#define\s+OCTO_PHOTOS_ROOT\s+"\/sdcard\/octoooo\/photos"/);
    expect(photosH).toMatch(/#define\s+OCTO_PHOTOS_IDLE_SEC\s+60/);
    expect(photosC).toMatch(/octo_sd_valid_english_name/);
    expect(photosC).toMatch(/\.jpg/i);
    expect(photosC).toMatch(/jpeg_new_decoder_engine/);
    expect(photosC).toMatch(/JPEG_DECODE_OUT_FORMAT_RGB565/);
    expect(photosC).not.toMatch(/tjpgd|lv_tjpgd|png|bmp|gif/i);
    expect(photosC).not.toMatch(/bsp_sdcard_mount\s*\(/);
    expect(sdC).toMatch(/bsp_sdcard_mount\s*\(/);
  });

  it("闲置层始终有时钟，照片只作可选背景", () => {
    expect(photosC).toMatch(/octo_sd_dir_exists\s*\(\s*OCTO_PHOTOS_ROOT\s*\)/);
    expect(photosC).toMatch(/ESP_ERR_NOT_FOUND/);
    expect(photosH).toMatch(/octo_photos_available/);
    expect(uiC).toMatch(/octo_photos_available\s*\(\s*\)/);
    expect(uiC).toMatch(/octo_theme_photos\s*\(\s*\)/);
    expect(uiC).toMatch(/OCTO_AMBIENT_IDLE_SEC/);
    expect(uiC).toMatch(/show_screensaver/);
    expect(uiC).toMatch(/hide_screensaver/);
    expect(uiC).toMatch(/create_timepiece/);
    expect(uiC).toMatch(/lv_font_octo_pair_56/);
    expect(uiC).toMatch(/s_timepiece/);
    expect(uiC).toMatch(/layout_timepiece/);
    expect(appC).toMatch(/octo_photos_start\s*\(/);
    expect(cmake).toMatch(/octo_photos\.c/);
    expect(cmake).toMatch(/esp_driver_jpeg/);
  });
});
