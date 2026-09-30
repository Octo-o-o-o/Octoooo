#include "mosaico_board.h"

#include <string.h>

#include "esp_board_manager.h"
#include "esp_board_manager_defs.h"
#include "esp_board_device.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/gpio.h"

#include "dev_audio_codec.h"
#include "dev_display_lcd.h"
#include "dev_lcd_touch.h"
#include "periph_gpio.h"

static const char *TAG = "mosaico_board";

static bool s_ready;
static mosaico_lcd_t s_lcd;
static mosaico_touch_t s_touch;
static mosaico_audio_t s_audio;
static i2c_master_bus_handle_t s_i2c_bus;
static periph_gpio_handle_t *s_led;
static periph_gpio_handle_t *s_motor;
static TaskHandle_t s_vibrate_task;

/* bmgr 里 gpio_ctrl 设备只持有 periph_gpio_handle_t(gpio_num)，
 * active_level 已在 board_devices.yaml 里声明，这里直接换算电平。 */
static void gpio_ctrl_set(periph_gpio_handle_t *handle, int active_level, bool on)
{
    if (handle == NULL) {
        return;
    }
    gpio_set_level(handle->gpio_num, on ? active_level : !active_level);
}

static void vibrate_task(void *arg)
{
    const uint32_t ms = (uint32_t)(uintptr_t)arg;
    gpio_ctrl_set(s_motor, 1, true);
    vTaskDelay(pdMS_TO_TICKS(ms));
    gpio_ctrl_set(s_motor, 1, false);
    s_vibrate_task = NULL;
    vTaskDelete(NULL);
}

void mosaico_board_vibrate_ms(uint32_t ms)
{
    if (s_motor == NULL || ms == 0 || ms > 2000) {
        return;
    }
    gpio_ctrl_set(s_motor, 1, false);
    if (s_vibrate_task != NULL) {
        vTaskDelete(s_vibrate_task);
        s_vibrate_task = NULL;
    }
    if (xTaskCreate(vibrate_task, "octo_vibrate", 2048, (void *)(uintptr_t)ms, 4, &s_vibrate_task) != pdPASS) {
        ESP_LOGW(TAG, "Vibration task not started");
    }
}

void mosaico_board_led(bool on)
{
    gpio_ctrl_set(s_led, 0, on);
}

static esp_err_t init_named_device(const char *name, void **handle_out, bool required)
{
    esp_err_t err = esp_board_manager_init_device_by_name(name);
    if (err != ESP_OK) {
        ESP_LOGW(TAG, "init %s failed: %s", name, esp_err_to_name(err));
        return required ? err : ESP_OK;
    }
    err = esp_board_manager_get_device_handle(name, handle_out);
    if (err != ESP_OK || handle_out == NULL || *handle_out == NULL) {
        ESP_LOGW(TAG, "get %s handle failed: %s", name, esp_err_to_name(err));
        return required ? ESP_FAIL : ESP_OK;
    }
    return ESP_OK;
}

esp_err_t mosaico_board_init(void)
{
    esp_err_t err = esp_board_manager_init();
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "esp_board_manager_init failed: %s", esp_err_to_name(err));
        return err;
    }

    void *handle = NULL;
    if (init_named_device(ESP_BOARD_DEVICE_NAME_DISPLAY_LCD, &handle, true) != ESP_OK) {
        return ESP_FAIL;
    }
    const dev_display_lcd_handles_t *lcd = (const dev_display_lcd_handles_t *)handle;
    s_lcd.io = lcd->io_handle;
    s_lcd.panel = lcd->panel_handle;

    handle = NULL;
    if (init_named_device(ESP_BOARD_DEVICE_NAME_LCD_TOUCH, &handle, true) == ESP_OK) {
        const dev_lcd_touch_handles_t *touch = (const dev_lcd_touch_handles_t *)handle;
        s_touch.touch = touch->touch_handle;
        s_touch.io = touch->io_handle;
    }

    handle = NULL;
    if (init_named_device(ESP_BOARD_DEVICE_NAME_AUDIO_DAC, &handle, true) == ESP_OK) {
        s_audio.speaker = ((dev_audio_codec_handles_t *)handle)->codec_dev;
    } else {
        ESP_LOGW(TAG, "audio_dac unavailable, playback disabled");
    }
    handle = NULL;
    if (init_named_device(ESP_BOARD_DEVICE_NAME_AUDIO_ADC, &handle, true) == ESP_OK) {
        s_audio.mic = ((dev_audio_codec_handles_t *)handle)->codec_dev;
    } else {
        ESP_LOGW(TAG, "audio_adc unavailable, recording disabled");
    }

    /* 非致命外设：状态灯 / 马达 / 按键 / 共享 I2C 总线句柄。 */
    handle = NULL;
    if (init_named_device("status_led", &handle, false) == ESP_OK) {
        s_led = (periph_gpio_handle_t *)handle;
    }
    handle = NULL;
    if (init_named_device("vibration_motor", &handle, false) == ESP_OK) {
        s_motor = (periph_gpio_handle_t *)handle;
    }
    handle = NULL;
    (void)init_named_device("ai_button", &handle, false);
    (void)init_named_device("boot_button", &handle, false);

    void *bus = NULL;
    if (esp_board_manager_get_periph_handle("i2c_master", &bus) == ESP_OK && bus != NULL) {
        s_i2c_bus = (i2c_master_bus_handle_t)bus;
    } else if (i2c_master_get_bus_handle(0, &s_i2c_bus) != ESP_OK) {
        ESP_LOGW(TAG, "shared I2C0 bus handle not found; sensors disabled");
        s_i2c_bus = NULL;
    }

    mosaico_board_led(true);
    s_ready = true;
    ESP_LOGI(TAG, "ESP-Mosaico board init done (lcd=%p touch=%p spk=%p mic=%p i2c=%p)",
             (void *)s_lcd.panel, (void *)s_touch.touch, (void *)s_audio.speaker,
             (void *)s_audio.mic, (void *)s_i2c_bus);
    return ESP_OK;
}

esp_err_t mosaico_board_lcd(mosaico_lcd_t *out)
{
    if (!s_ready || out == NULL || s_lcd.panel == NULL) {
        return ESP_ERR_INVALID_STATE;
    }
    *out = s_lcd;
    return ESP_OK;
}

esp_err_t mosaico_board_touch(mosaico_touch_t *out)
{
    if (!s_ready || out == NULL || s_touch.touch == NULL) {
        return ESP_ERR_INVALID_STATE;
    }
    *out = s_touch;
    return ESP_OK;
}

esp_err_t mosaico_board_audio(mosaico_audio_t *out)
{
    if (!s_ready || out == NULL) {
        return ESP_ERR_INVALID_STATE;
    }
    *out = s_audio;
    return s_audio.speaker != NULL || s_audio.mic != NULL ? ESP_OK : ESP_ERR_INVALID_STATE;
}

esp_err_t mosaico_board_i2c_bus(i2c_master_bus_handle_t *out)
{
    if (!s_ready || out == NULL || s_i2c_bus == NULL) {
        return ESP_ERR_INVALID_STATE;
    }
    *out = s_i2c_bus;
    return ESP_OK;
}

esp_err_t mosaico_board_ai_button(mosaico_button_cb_t pressed, void *ctx)
{
    (void)pressed;
    (void)ctx;
    /* AI 键 GPIO7 电平轮询放在 mosaico_sensors 任务里（与 IMU 采样同节拍），
     * 避免 iot_button 回调线程在 LVGL 锁外直接改控件。 */
    return ESP_OK;
}

bool mosaico_board_ready(void)
{
    return s_ready;
}
