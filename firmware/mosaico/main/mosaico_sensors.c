#include "mosaico_sensors.h"

#include <math.h>
#include <string.h>

#include "esp_assert.h" /* bq27220.h 自带 ESP_STATIC_ASSERT 但不 include esp_assert.h */
#include "bmi270.h"
#include "bmm150.h"
#include "bmm150_common.h" /* interface_init/set_i2c_address 在 common 子头里 */
#include "bq27220.h"
#include "driver/gpio.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "i2c_bus.h"
#include "mosaico_board.h"
#include "mosaico_nand.h"
#include "octo_ui.h"
#include "octo_network.h"
#include "esp_netif.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#define SENSOR_PERIOD_MS 1000
/* AI 键长按关机确认时间（毫秒）与防抖。短按 = 刷新首页（进入动作队列）。 */
#define AI_BUTTON_SHORT_MS 80

static const char *TAG = "mosaico_sensors";

static bmi270_handle_t *s_bmi270;
static struct bmm150_dev s_bmm150;
static bool s_bmm150_on;
static uint8_t s_bmm150_addr;
static TickType_t s_bmm150_fail_at[2]; /* 每地址失败冷却，避免对缺席器件每秒复位 */
static bq27220_handle_t s_bq27220;
static i2c_bus_handle_t s_i2c_bus;
static TaskHandle_t s_task;
static int s_batt_pct = -1;
static bool s_batt_charging;
static octo_ui_diag_t s_diag;
static bool s_ai_last;

static void i2c_bus_ensure(void)
{
    if (s_i2c_bus != NULL) {
        return;
    }
    /* i2c_bus v2 会复用 bmgr 已建的 I2C0 总线句柄，参数内容只是占位。 */
    const i2c_config_t conf = {
        .mode = I2C_MODE_MASTER,
        .sda_io_num = 0,
        .scl_io_num = 1,
        .sda_pullup_en = GPIO_PULLUP_ENABLE,
        .scl_pullup_en = GPIO_PULLUP_ENABLE,
        .master.clk_speed = 400000,
    };
    s_i2c_bus = i2c_bus_create(0, &conf);
}

static void imu_init(void)
{
    if (s_bmi270 != NULL) {
        return;
    }
    i2c_master_bus_handle_t bus = NULL;
    if (mosaico_board_i2c_bus(&bus) != ESP_OK && s_i2c_bus != NULL) {
        bus = i2c_bus_get_internal_bus_handle(s_i2c_bus);
    }
    if (bus == NULL) {
        return;
    }
    bmi270_driver_config_t cfg = {
        .addr = BMI270_I2C_ADDRESS_H,
        .interface = BMI270_USE_I2C,
        .i2c_bus = bus,
    };
    if (bmi270_create(&cfg, &s_bmi270) != ESP_OK || s_bmi270 == NULL) {
        ESP_LOGW(TAG, "BMI270 create failed");
        s_bmi270 = NULL;
        return;
    }
    bmi270_config_t data_cfg = {
        .acce_odr = BMI270_ACC_ODR_100_HZ,
        .gyro_odr = BMI270_GYR_ODR_100_HZ,
        .acce_range = BMI270_ACC_RANGE_4_G,
        .gyro_range = BMI270_GYR_RANGE_1000_DPS,
    };
    if (bmi270_start(s_bmi270, &data_cfg) != ESP_OK) {
        ESP_LOGW(TAG, "BMI270 start failed");
        bmi270_delete(s_bmi270);
        s_bmi270 = NULL;
    }
}

/* BMM150 组件单实例（全局 i2c_dev），双磁力计通过切地址 + 重建 interface
 * 复用同一驱动。读数只用于诊断/朝向，不做精确校准。 */
static void bmm150_select(uint8_t addr)
{
    if (s_i2c_bus == NULL) {
        return;
    }
    if (s_bmm150_on && s_bmm150_addr == addr) {
        return;
    }
    const int idx = addr == 0x11 ? 0 : 1;
    const TickType_t now = xTaskGetTickCount();
    if (!s_bmm150_on && s_bmm150_fail_at[idx] != 0 &&
        (now - s_bmm150_fail_at[idx]) < pdMS_TO_TICKS(10000)) {
        return;
    }
    if (s_bmm150_on) {
        bmm150_interface_deinit();
        s_bmm150_on = false;
    }
    bmm150_set_i2c_address(addr);
    bmm150_set_i2c_bus_handle(s_i2c_bus);
    memset(&s_bmm150, 0, sizeof(s_bmm150));
    if (bmm150_interface_init(&s_bmm150) == BMM150_OK && bmm150_init(&s_bmm150) == BMM150_OK) {
        s_bmm150_on = true;
        s_bmm150_addr = addr;
        s_bmm150_fail_at[idx] = 0;
    } else {
        s_bmm150_fail_at[idx] = now != 0 ? now : 1;
    }
}

static void gauge_init(void)
{
    if (s_bq27220 != NULL || s_i2c_bus == NULL) {
        return;
    }
    const bq27220_config_t cfg = {
        .i2c_bus = s_i2c_bus,
        .cfg = NULL,
    };
    s_bq27220 = bq27220_create(&cfg);
    if (s_bq27220 == NULL) {
        ESP_LOGW(TAG, "BQ27220 create failed");
    }
}

static void poll_once(void)
{
    memset(&s_diag, 0, sizeof(s_diag));
    s_diag.battery_percent = -1;
    s_diag.nand_mounted = mosaico_nand_mounted();
    s_diag.heap_free = heap_caps_get_free_size(MALLOC_CAP_8BIT);
    s_diag.heap_min_free = heap_caps_get_minimum_free_size(MALLOC_CAP_8BIT);
    s_diag.uptime_s = (unsigned)(esp_timer_get_time() / 1000000);

    if (s_bmi270 != NULL) {
        s_diag.imu_ok = bmi270_get_acce_data(s_bmi270, &s_diag.ax, &s_diag.ay, &s_diag.az) == ESP_OK &&
                        bmi270_get_gyro_data(s_bmi270, &s_diag.gx, &s_diag.gy, &s_diag.gz) == ESP_OK;
    }

    const uint8_t mag_addr[2] = { 0x11, 0x12 };
    for (int i = 0; i < 2; ++i) {
        bmm150_select(mag_addr[i]);
        struct bmm150_mag_data data;
        /* select 冷却早退时驱动仍停在另一颗的地址，必须核对当前选中地址再读。 */
        s_diag.mag_ok[i] = s_bmm150_on && s_bmm150_addr == mag_addr[i] &&
            bmm150_read_mag_data(&data, &s_bmm150) == BMM150_OK;
        if (s_diag.mag_ok[i]) {
            s_diag.mag_x[i] = (float)data.x;
            s_diag.mag_y[i] = (float)data.y;
            s_diag.mag_z[i] = (float)data.z;
        }
    }

    if (s_bq27220 != NULL) {
        operation_status_t operation;
        if (bq27220_get_operation_status(s_bq27220, &operation) == ESP_OK) {
            s_diag.gauge_ok = true;
            s_diag.battery_percent = (int)bq27220_get_state_of_charge(s_bq27220);
            s_diag.battery_mv = (int)bq27220_get_voltage(s_bq27220);
            const int16_t current = bq27220_get_current(s_bq27220);
            s_diag.battery_ma = (int)current;
            s_diag.battery_charging = current > 0;
        }
    }

    esp_netif_t *netif = esp_netif_get_handle_from_ifkey("WIFI_STA_DEF");
    if (netif != NULL) {
        esp_netif_ip_info_t ip;
        if (esp_netif_get_ip_info(netif, &ip) == ESP_OK) {
            snprintf(s_diag.ip, sizeof(s_diag.ip), IPSTR, IP2STR(&ip.ip));
        }
    }

    octo_ui_diag_update(&s_diag);
    if (s_diag.gauge_ok &&
        (s_diag.battery_percent != s_batt_pct || s_diag.battery_charging != s_batt_charging)) {
        s_batt_pct = s_diag.battery_percent;
        s_batt_charging = s_diag.battery_charging;
        octo_ui_battery_update(s_batt_pct, s_batt_charging);
    }
}

/* AI 键（GPIO7 低有效）：短按触发首页刷新（等价 UI 的“首页”按钮）。 */
static void poll_ai_button(void)
{
    const bool pressed = gpio_get_level(GPIO_NUM_7) == 0;
    if (pressed != s_ai_last) {
        vTaskDelay(pdMS_TO_TICKS(AI_BUTTON_SHORT_MS));
        const bool still = gpio_get_level(GPIO_NUM_7) == 0;
        if (still == pressed) {
            s_ai_last = pressed;
            if (pressed) {
                octo_network_submit_action(OCTO_UI_ACTION_PAGE_FIRST, NULL, NULL);
            }
        }
    }
}

static void sensor_task(void *arg)
{
    (void)arg;
    i2c_bus_ensure();
    if (s_i2c_bus == NULL) {
        ESP_LOGW(TAG, "shared I2C bus unavailable; sensor loop idle");
    }
    imu_init();
    gauge_init();
    for (;;) {
        poll_once();
        poll_ai_button();
        vTaskDelay(pdMS_TO_TICKS(SENSOR_PERIOD_MS));
    }
}

esp_err_t mosaico_sensors_start(void)
{
    if (s_task != NULL) {
        return ESP_OK;
    }
    if (xTaskCreate(sensor_task, "mosaico_sensors", 6144, NULL, 3, &s_task) != pdPASS) {
        return ESP_ERR_NO_MEM;
    }
    return ESP_OK;
}
