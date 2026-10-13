import { readFileSync } from "../src/test-support/fs-fixtures.js";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const firmwareMain = join(process.cwd(), "firmware/tab5/main");

describe("Tab5 锁屏日期时间", () => {
  const uiC = readFileSync(join(firmwareMain, "octo_ui.c"), "utf8");
  const netC = readFileSync(join(firmwareMain, "octo_network.c"), "utf8");
  const appC = readFileSync(join(firmwareMain, "app_main.c"), "utf8");
  const cmake = readFileSync(join(firmwareMain, "CMakeLists.txt"), "utf8");
  const weatherH = readFileSync(join(firmwareMain, "octo_weather.h"), "utf8");
  const weatherC = readFileSync(join(firmwareMain, "octo_weather.c"), "utf8");
  const kconfig = readFileSync(join(firmwareMain, "Kconfig.projbuild"), "utf8");

  it("有用量时锁屏并排日期时间与用量，无用量时放大日期时间", () => {
    expect(uiC).toMatch(/create_timepiece/);
    expect(uiC).toMatch(/layout_timepiece/);
    expect(uiC).toMatch(/lv_font_octo_pair_140/);
    expect(uiC).toMatch(/s_date_row/);
    expect(uiC).toMatch(/s_clock_stack/);
    expect(uiC).toMatch(/s_saver_stage/);
    expect(uiC).toMatch(/s_saver_usage/);
    expect(uiC).toMatch(/style_saver_usage_cards/);
    expect(uiC).toMatch(/saver_has_usage/);
    expect(uiC).toMatch(/OCTO_SAVER_USAGE_ROWS\s+4/);
    expect(uiC).toMatch(/OCTO_SAVER_SEP_W/);
    expect(uiC).toMatch(/make_lock_pair/);
    expect(uiC).toMatch(/LV_FLEX_ALIGN_SPACE_BETWEEN/);
    const clockLayout = uiC.match(/static void layout_timepiece\([^]*?\n}/)?.[0];
    expect(clockLayout).toBeDefined();
    expect(clockLayout).not.toMatch(/LV_ALIGN_BOTTOM_LEFT/);
    expect(uiC).toMatch(/s_ambient_meta/);
    expect(uiC).toMatch(/s_saver_nowplaying/);
    expect(uiC).toMatch(/saver_has_now_playing/);
    expect(uiC).toMatch(/refresh_saver_nowplaying/);
    expect(uiC).toMatch(/正在播放/);
    expect(uiC).toMatch(/lv_obj_align\(s_saver_nowplaying, LV_ALIGN_TOP_LEFT, 40, 28\)/);
    expect(uiC).toMatch(/saver_nowplaying_click/);
    expect(uiC).toMatch(/lv_event_stop_bubbling/);
    expect(uiC).toMatch(/octo_bgm_toggle_play/);
    expect(uiC).not.toMatch(/s_saver_nowplaying_cover/);
  });

  it("天气走 Open-Meteo，失败隐藏，不提交个人坐标", () => {
    expect(weatherH).toMatch(/octo_weather_copy/);
    expect(weatherC).toMatch(/api\.open-meteo\.com/);
    expect(weatherC).toMatch(/temperature_2m/);
    expect(weatherC).toMatch(/weather_code/);
    expect(weatherC).toMatch(/度/);
    expect(kconfig).toMatch(/OCTO_WEATHER_LAT/);
    expect(kconfig).toMatch(/OCTO_WEATHER_LON/);
    expect(kconfig).toMatch(/default "31\.23"/);
    expect(kconfig).toMatch(/default "121\.47"/);
    expect(appC).toMatch(/octo_weather_start\s*\(/);
    expect(cmake).toMatch(/octo_weather\.c/);
    expect(cmake).toMatch(/lv_font_octo_pair_140\.c/);
    expect(weatherC).not.toMatch(/api[_-]?key|secret|token/i);
  });

  it("未校时显示对时中，网关 server_time 可写入系统钟", () => {
    expect(uiC).toMatch(/对时中/);
    expect(uiC).toMatch(/1767225600/);
    expect(netC).toMatch(/apply_server_time/);
    expect(netC).toMatch(/server_time/);
    expect(netC).toMatch(/settimeofday/);
    expect(netC).toMatch(/ntp\.aliyun\.com/);
    expect(netC).toMatch(/CONFIG_LWIP_SNTP_MAX_SERVERS/);
  });
});
