#include "octo_power.h"
#include "bsp_i2c.h"
#include "bsp_pins.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

/* Read the existing CW2017 calibration; never replace the factory cell profile. */
static void battery_task(void *ctx)
{
    (void)ctx;
    i2c_master_dev_handle_t device = NULL;
    if (bsp_i2c_init() == ESP_OK) {
        const i2c_device_config_t config = {
            .dev_addr_length = I2C_ADDR_BIT_LEN_7,
            .device_address = BSP_I2C_CW2017_ADDR,
            .scl_speed_hz = 100000,
        };
        if (i2c_master_bus_add_device(bsp_i2c_bus(), &config, &device) != ESP_OK) device = NULL;
    }
    if (!device) {
        ESP_LOGW("passport_power", "battery unavailable");
        vTaskDelete(NULL);
        return;
    }
    for (;;) {
        uint8_t mode = 0xff, soc[2] = {0xff, 0xff};
        uint8_t mode_reg = 0x08, soc_reg = 0x04;
        int percent = -1;
        if (i2c_master_transmit_receive(device, &mode_reg, 1, &mode, 1, 100) == ESP_OK &&
            mode == 0 &&
            i2c_master_transmit_receive(device, &soc_reg, 1, soc, 2, 100) == ESP_OK && soc[0] <= 100)
            percent = soc[0];
        octo_ui_battery_update(percent);
        ESP_LOGI("passport_power", "battery=%d", percent);
        vTaskDelay(pdMS_TO_TICKS(30000));
    }
}

void octo_power_start(void)
{
    if (xTaskCreate(battery_task, "passport_power", 4096, NULL, 2, NULL) != pdPASS)
        ESP_LOGW("passport_power", "battery task unavailable");
}
