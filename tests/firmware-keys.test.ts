import { readFileSync } from "../src/test-support/fs-fixtures.js";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const firmwareMain = join(process.cwd(), "firmware/tab5/main");
const read = (name: string) => readFileSync(join(firmwareMain, name), "utf8");

describe("Tab5 官方键盘与 USB-A 键盘", () => {
  const keysC = read("octo_keys.c");
  const keysH = read("octo_keys.h");
  const uiC = read("octo_ui.c");
  const assistantC = read("octo_assistant_ui.c");
  const assistantH = read("octo_assistant_ui.h");
  const appC = read("app_main.c");
  const cmake = read("CMakeLists.txt");
  const manifest = read("idf_component.yml");

  it("full stage 编进官方 I2C 键盘与 USB HID", () => {
    expect(cmake).toMatch(/octo_keys\.c/);
    expect(cmake).toMatch(/usb_host_hid/);
    expect(cmake).toMatch(/esp_driver_i2c/);
    expect(manifest).toMatch(/espressif\/usb_host_hid/);
    expect(keysH).toMatch(/octo_keys_start/);
    expect(keysH).toMatch(/octo_keys_take/);
    expect(keysC).toMatch(/0x6D/);
    expect(keysC).toMatch(/GPIO_NUM_0/);
    expect(keysC).toMatch(/GPIO_NUM_1/);
    expect(keysC).toMatch(/OCTO_KB_MODE_HID/);
    expect(keysC).toMatch(/OCTO_KB_REG_HID/);
    expect(keysC).toMatch(/bsp_usb_host_start/);
    expect(keysC).toMatch(/HID_KEY_UP/);
    expect(keysC).toMatch(/HID_KEY_DOWN/);
    expect(keysC).toMatch(/HID_KEY_LEFT/);
    expect(keysC).toMatch(/HID_KEY_RIGHT/);
    expect(keysC).toMatch(/HID_KEY_ENTER/);
    expect(keysC).toMatch(/HID_KEY_ESC/);
    expect(keysC).toMatch(/HID_PROTOCOL_KEYBOARD/);
    expect(keysC).toMatch(/HID_PROTOCOL_MOUSE/);
    expect(keysC).not.toMatch(/HID_PROTOCOL_MOUSE[\s\S]{0,80}parse_boot_report/);
  });

  it("启动后接键盘，失败不挡住触摸", () => {
    expect(appC).toMatch(/octo_keys_start\s*\(/);
    expect(appC.indexOf("octo_ui_start")).toBeLessThan(appC.indexOf("octo_keys_start"));
    expect(appC.indexOf("octo_keys_start")).toBeLessThan(appC.indexOf("octo_network_start"));
    expect(keysC).toMatch(/ESP_LOGW/);
  });

  it("方向键切换、回车进入、文本输入、待机唤醒", () => {
    expect(uiC).toMatch(/cycle_root/);
    expect(uiC).toMatch(/hide_screensaver/);
    expect(uiC).toMatch(/s_wake_chime_pending\s*=\s*true/);
    expect(uiC).toMatch(/lv_textarea_add_text/);
    expect(uiC).toMatch(/octo_assistant_ui_key/);
    expect(uiC).toMatch(/handle_key/);
    expect(uiC).toMatch(/OCTO_KEY_ENTER/);
    expect(uiC).toMatch(/s_list_focus/);
    expect(assistantH).toMatch(/octo_assistant_ui_key/);
    expect(assistantC).toMatch(/octo_assistant_ui_key/);
    expect(assistantC).toMatch(/A_CONFIRMING/);
  });
});
