import { readFileSync } from "../src/test-support/fs-fixtures.js";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const firmwareMain = join(process.cwd(), "firmware/tab5/main");

describe("Tab5 passport 三套皮肤", () => {
  const themeH = readFileSync(join(firmwareMain, "octo_theme.h"), "utf8");
  const themeC = readFileSync(join(firmwareMain, "octo_theme.c"), "utf8");
  const uiC = readFileSync(join(firmwareMain, "octo_ui.c"), "utf8");
  const appC = readFileSync(join(firmwareMain, "app_main.c"), "utf8");
  const cmake = readFileSync(join(firmwareMain, "CMakeLists.txt"), "utf8");

  it("三套皮肤名称和色板与 passport demo 对齐", () => {
    expect(themeH).toMatch(/OCTO_SKIN_NIGHT/);
    expect(themeH).toMatch(/OCTO_SKIN_MIST/);
    expect(themeH).toMatch(/OCTO_SKIN_MATRIX/);
    expect(themeC).toMatch(/夜海星轨/);
    expect(themeC).toMatch(/晨雾纸感/);
    expect(themeC).toMatch(/点阵独白/);
    expect(themeC).toMatch(/0x070B12/);
    expect(themeC).toMatch(/0x52E5EA/);
    expect(themeC).toMatch(/0xF4F1EA/);
    expect(themeC).toMatch(/0x3AA99F/);
    expect(themeC).toMatch(/0xE0332B/);
    expect(themeC).not.toMatch(/FoloToy|wechat-qr|github-qr/i);
    expect(uiC).not.toMatch(/FoloToy|wechat-qr|github-qr/i);
  });

  it("偏好写入 octoooo NVS，不碰 device_token 和 bgm 键", () => {
    expect(themeH).toMatch(/#define\s+OCTO_THEME_NVS_NAMESPACE\s+"octoooo"/);
    expect(themeH).toMatch(/#define\s+OCTO_THEME_NVS_SKIN\s+"ui_skin"/);
    expect(themeH).toMatch(/#define\s+OCTO_THEME_NVS_IDLE\s+"ui_idle"/);
    expect(themeH).toMatch(/#define\s+OCTO_THEME_NVS_WAKE\s+"ui_wake"/);
    expect(themeH).toMatch(/#define\s+OCTO_THEME_NVS_PHOTOS\s+"ui_photos"/);
    expect(themeC).not.toMatch(/device_token/);
    expect(themeC).not.toMatch(/bgm_folder|bgm_vol/);
    expect(themeC).toMatch(/30,\s*60,\s*90,\s*0/);
    expect(appC).toMatch(/octo_theme_start\s*\(/);
    expect(cmake).toMatch(/octo_theme\.c/);
  });

  it("底栏三页与换肤立即重绘，闲置秒数读 theme", () => {
    expect(uiC).toMatch(/OCTO_VIEW_SETTINGS/);
    expect(uiC).toMatch(/s_nav_settings_button/);
    expect(uiC).toMatch(/s_nav_settings_dot/);
    expect(uiC).toMatch(/s_nav_usage_dot/);
    expect(uiC).toMatch(/s_nav_inbox_dot/);
    expect(uiC).toMatch(/style_nav_shell/);
    expect(uiC).toMatch(/style_nav_hit/);
    expect(uiC).toMatch(/lv_obj_remove_style_all\s*\(\s*s_nav\s*\)/);
    expect(uiC).toMatch(/s_header_time/);
    expect(uiC).toMatch(/LV_ALIGN_RIGHT_MID/);
    expect(uiC).toMatch(/create_settings_page/);
    expect(uiC).toMatch(/OCTO_VIEW_ABOUT/);
    expect(uiC).toMatch(/create_about_page/);
    expect(uiC).toMatch(/1280x720/);
    expect(uiC).not.toMatch(/1280×720|›/);
    expect(uiC).toMatch(/apply_theme\s*\(/);
    expect(uiC).toMatch(/octo_theme_cycle_skin/);
    expect(uiC).toMatch(/octo_theme_cycle_idle/);
    expect(uiC).toMatch(/octo_theme_toggle_wake_chime/);
    expect(uiC).toMatch(/octo_theme_toggle_photos/);
    expect(uiC).toMatch(/闲置照片/);
    expect(uiC).toMatch(/背景音乐/);
    expect(uiC).toMatch(/LV_EVENT_GESTURE/);
    expect(uiC).toMatch(/cycle_root/);
    expect(uiC).toMatch(/octo_theme_idle_sec\s*\(/);
    expect(uiC).toMatch(/OCTO_AMBIENT_IDLE_SEC/);
    expect(uiC).toMatch(/s_wake_chime_pending/);
    expect(uiC).toMatch(/octo_chime_play\s*\(\s*\)/);
    expect(uiC).toMatch(/Anyvia Tab5/);
    expect(uiC).toMatch(/ESP32-P4/);
  });
});
