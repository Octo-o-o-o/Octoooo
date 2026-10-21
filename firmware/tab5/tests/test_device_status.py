"""Compile the production sampler against deterministic I2C/Wi-Fi/RTOS boundaries."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

MAIN = Path(__file__).resolve().parents[1] / "main"


class DeviceStatusTest(unittest.TestCase):
    def test_sampler(self):
        compiler = shutil.which(os.environ.get("CC", "cc"))
        if not compiler:
            self.skipTest("C compiler required")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            headers = {
                "esp_err.h": """
#pragma once
typedef int esp_err_t;
#define ESP_OK 0
#define ESP_ERR_NO_MEM 1
""",
                "bsp/esp-bsp.h": """
#pragma once
#include "driver/i2c_master.h"
i2c_master_bus_handle_t bsp_i2c_get_handle(void);
""",
                "driver/i2c_master.h": """
#pragma once
#include <stdint.h>
#include <stddef.h>
#include "esp_err.h"
typedef void *i2c_master_bus_handle_t;
typedef void *i2c_master_dev_handle_t;
typedef struct { int dev_addr_length, device_address, scl_speed_hz; } i2c_device_config_t;
#define I2C_ADDR_BIT_LEN_7 0
esp_err_t i2c_master_bus_add_device(i2c_master_bus_handle_t, const i2c_device_config_t *, i2c_master_dev_handle_t *);
esp_err_t i2c_master_transmit_receive(i2c_master_dev_handle_t, const uint8_t *, size_t, uint8_t *, size_t, int);
""",
                "esp_wifi.h": """
#pragma once
#include <stdint.h>
#include "esp_err.h"
typedef struct { int8_t rssi; } wifi_ap_record_t;
#define ESP_ERR_WIFI_NOT_CONNECT 2
#define ESP_ERR_WIFI_NOT_STARTED 3
#define ESP_ERR_WIFI_NOT_INIT 4
esp_err_t esp_wifi_sta_get_ap_info(wifi_ap_record_t *);
""",
                "freertos/FreeRTOS.h": """
#pragma once
#include <stdint.h>
typedef uint32_t TickType_t;
typedef int portMUX_TYPE;
#define portMUX_INITIALIZER_UNLOCKED 0
#define portENTER_CRITICAL(x) ((void)(x))
#define portEXIT_CRITICAL(x) ((void)(x))
#define pdMS_TO_TICKS(x) (x)
#define pdPASS 1
""",
                "freertos/task.h": """
#pragma once
#include "FreeRTOS.h"
TickType_t xTaskGetTickCount(void);
void vTaskDelay(TickType_t);
int xTaskCreate(void (*)(void *), const char *, unsigned, void *, unsigned, void *);
""",
            }
            for name, contents in headers.items():
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(contents)
            source = root / "test.c"
            source.write_text(r'''
#include <assert.h>
#include <stdio.h>
#include "octo_device_status.c"
static uint16_t registers[256];
static int fail_reg = -1, wifi_result, task_ok = pdPASS, bus_ok = 1;
static int ap_rssi = -54;
static TickType_t now;
i2c_master_bus_handle_t bsp_i2c_get_handle(void) { return bus_ok ? (void *)1 : NULL; }
esp_err_t i2c_master_bus_add_device(i2c_master_bus_handle_t b, const i2c_device_config_t *c, i2c_master_dev_handle_t *h) {
    assert(b && c->device_address == 0x41 && c->scl_speed_hz == 100000); *h = (void *)2; return ESP_OK;
}
esp_err_t i2c_master_transmit_receive(i2c_master_dev_handle_t h, const uint8_t *r, size_t n, uint8_t *out, size_t m, int timeout) {
    assert(h && n == 1 && m == 2 && timeout == 50);
    if (*r == fail_reg) return 99;
    out[0] = registers[*r] >> 8; out[1] = registers[*r]; return ESP_OK;
}
esp_err_t esp_wifi_sta_get_ap_info(wifi_ap_record_t *ap) { ap->rssi = ap_rssi; return wifi_result; }
TickType_t xTaskGetTickCount(void) { return now; }
void vTaskDelay(TickType_t ticks) { (void)ticks; }
int xTaskCreate(void (*f)(void *), const char *n, unsigned s, void *p, unsigned priority, void *handle) {
    (void)f; (void)n; (void)s; (void)p; (void)priority; (void)handle; return task_ok;
}
static octo_device_status_t read_sample(void) { octo_device_status_t s; sample_status(); octo_device_status_copy(&s); return s; }
int main(void) {
    octo_device_status_t s;
    octo_device_status_copy(&s); assert(!s.battery_known && !s.wifi_known);
    task_ok = 0; assert(octo_device_status_start() == ESP_ERR_NO_MEM);
    task_ok = pdPASS; assert(octo_device_status_start() == ESP_OK); assert(octo_device_status_start() == ESP_OK);
    registers[0xfe] = 0x5449; registers[0xff] = 0x2260; registers[0] = 0x4127;
    registers[2] = 6400; /* 8V -> 87% estimate */
    s = read_sample(); assert(s.battery_known && s.battery_percent == 87 && !s.charging);
    assert(s.battery_mv == 8000 && s.battery_current_ma == 0);
    assert(s.wifi_known && s.wifi_connected && octo_device_status_wifi_bars(&s) == 3);
    s.wifi_rssi = -55; assert(octo_device_status_wifi_bars(&s) == 3);
    s.wifi_rssi = -56; assert(octo_device_status_wifi_bars(&s) == 2);
    s.wifi_rssi = -67; assert(octo_device_status_wifi_bars(&s) == 2);
    s.wifi_rssi = -68; assert(octo_device_status_wifi_bars(&s) == 1);
    s.wifi_rssi = 0; assert(octo_device_status_wifi_bars(&s) == 0);
    s.wifi_rssi = -128; assert(octo_device_status_wifi_bars(&s) == 0);
    ap_rssi = 0;
    s = read_sample(); assert(s.wifi_connected && s.wifi_rssi == 0 && !octo_device_status_wifi_bars(&s));
    ap_rssi = 1;
    s = read_sample(); assert(s.wifi_connected && !octo_device_status_wifi_bars(&s));
    ap_rssi = -128; s = read_sample(); assert(s.wifi_connected && !octo_device_status_wifi_bars(&s));
    ap_rssi = -54;
    registers[1] = (uint16_t)-101; s = read_sample(); assert(s.charging && s.battery_current_ma == 50);
    registers[1] = (uint16_t)-100; s = read_sample(); assert(!s.charging);
    registers[1] = 300; s = read_sample(); assert(!s.charging && s.battery_current_ma == -150);
    registers[2] = 4800; s = read_sample(); assert(s.battery_known && s.battery_percent == 0);
    registers[2] = 6800; s = read_sample(); assert(s.battery_known && s.battery_percent == 100);
    registers[2] = 0; s = read_sample(); assert(!s.battery_known && !s.charging);
    registers[2] = 8000; s = read_sample(); assert(!s.battery_known);
    registers[2] = 6400;
    for (int i = 0; i < 5; ++i) {
        const int reg[] = {0xfe, 0xff, 0, 1, 2}; fail_reg = reg[i];
        s = read_sample(); assert(!s.battery_known && !s.charging && s.wifi_connected);
    }
    fail_reg = -1; registers[0xfe] = 0xffff; s = read_sample(); assert(!s.battery_known);
    registers[0xfe] = 0x5449; registers[0xff] = 0x1234; s = read_sample(); assert(!s.battery_known);
    registers[0xff] = 0x2260; registers[0] = 0; s = read_sample(); assert(!s.battery_known);
    registers[0] = 0x4127;
    wifi_result = ESP_ERR_WIFI_NOT_CONNECT; s = read_sample();
    assert(s.battery_known && s.wifi_known && !s.wifi_connected && !octo_device_status_wifi_bars(&s));
    wifi_result = 99; s = read_sample(); assert(s.battery_known && !s.wifi_known);
    now += 14999; octo_device_status_copy(&s); assert(s.battery_known);
    ++now; octo_device_status_copy(&s); assert(!s.battery_known && !s.wifi_known);
    wifi_result = ESP_OK; s = read_sample(); assert(s.battery_known && s.wifi_connected);
    now = UINT32_MAX - 100; s = read_sample(); now = 100;
    octo_device_status_copy(&s); assert(s.battery_known); /* tick wrap */
    s_monitor = NULL; bus_ok = 0; s = read_sample(); assert(!s.battery_known && s.wifi_connected);
    bus_ok = 1; s = read_sample(); assert(s.battery_known);
    octo_device_status_wifi_link(false);
    octo_device_status_copy(&s); assert(s.wifi_known && !s.wifi_connected && !s.wifi_rssi);
    wifi_result = 99; s = read_sample(); assert(s.wifi_known && !s.wifi_connected);
    octo_device_status_wifi_link(true);
    octo_device_status_copy(&s); assert(s.wifi_known && s.wifi_connected && !s.wifi_rssi);
    wifi_result = ESP_OK; s = read_sample(); assert(s.wifi_connected && s.wifi_rssi == -54);
    now += 15000; octo_device_status_copy(&s);
    assert(!s.battery_known && s.wifi_known && s.wifi_connected && !s.wifi_rssi);
    puts("PASS: production sampler, I2C failures/recovery, signed charge current, RSSI, stale data, tick wrap");
}
''')
            executable = root / "status-test"
            subprocess.run([compiler, "-std=c11", "-Wall", "-Wextra", "-Werror",
                            "-fsanitize=address,undefined", "-I", str(root), "-I", str(MAIN),
                            str(source), "-o", str(executable)], check=True)
            subprocess.run([str(executable)], check=True)


if __name__ == "__main__":
    unittest.main()
