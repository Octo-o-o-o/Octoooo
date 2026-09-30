/*
 * Anyvia on ESP-Mosaico (ESP32-S31NRV16, 480x480 CO5300 AMOLED, ES8311,
 * BMI270 + 2x BMM150 + BQ27220 + 1 Gbit SPI NAND).
 *
 * 拓扑：单芯片原生 Wi-Fi（无 ESP-Hosted）；显示/触摸/codec/LED/马达/按键
 * 由 esp_board_manager 按 esp_mosaico 板级包初始化；传感器与 NAND 走
 * 本固件的共享总线层。协议栈与 Tab5 完全一致（同一份网关契约 1.1.0）。
 */

#include "esp_err.h"
#include "esp_log.h"

#include "mosaico_board.h"
#include "mosaico_nand.h"
#include "mosaico_sensors.h"
#include "octo_network.h"
#include "octo_ui.h"

static const char *TAG = "anyvia_mosaico";

void app_main(void)
{
    /* 1. 板级设备（bmgr）：显示、触摸、codec、LED、马达、按键、共享 I2C0。 */
    esp_err_t err = mosaico_board_init();
    if (err != ESP_OK) {
        /* 显示设备失败就无法呈现状态；停留在日志供串口排障。 */
        ESP_LOGE(TAG, "Board init failed: %s", esp_err_to_name(err));
        return;
    }

    /* 2. UI（esp_lvgl_adapter 注册 CO5300 + CST9220）。 */
    err = octo_ui_start(octo_network_submit_action);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "UI startup failed: %s", esp_err_to_name(err));
        return;
    }

    /* 3. 非阻塞外设：SPI NAND 探测与传感器轮询失败都不挡主流程。 */
    err = mosaico_nand_init();
    if (err != ESP_OK && err != ESP_ERR_NOT_SUPPORTED) {
        ESP_LOGW(TAG, "SPI NAND init failed: %s (diagnostics only)", esp_err_to_name(err));
    }
    err = mosaico_sensors_start();
    if (err != ESP_OK) {
        ESP_LOGW(TAG, "Sensor loop not started: %s", esp_err_to_name(err));
    }

    /* 4. 网络栈：Wi-Fi -> WebSocket 认证 -> 快照分页。凭据在本地 sdkconfig。 */
    err = octo_network_start();
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "Network startup failed: %s", esp_err_to_name(err));
        octo_ui_set_status("网络启动失败，请检查本地配置", false);
    }
}
