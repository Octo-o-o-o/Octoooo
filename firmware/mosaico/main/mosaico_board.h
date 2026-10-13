#pragma once

#include <stdbool.h>
#include "esp_err.h"
#include "esp_lcd_panel_ops.h"
#include "esp_lcd_panel_io.h"
#include "esp_lcd_touch.h"
#include "esp_codec_dev.h"
#include "driver/i2c_master.h"

/* ESP-Mosaico 板级抽象：设备发现/初始化走 esp_board_manager（esp_boards 的
 * esp_mosaico 板级包），本文件只做句柄转发和 Anyvia 需要的便捷封装。
 *
 * 需要 `idf.py bmgr -b esp_mosaico` 先生成 gen_bmgr_codes。 */

typedef struct {
    esp_lcd_panel_io_handle_t io;
    esp_lcd_panel_handle_t panel;
} mosaico_lcd_t;

typedef struct {
    esp_lcd_touch_handle_t touch;
    esp_lcd_panel_io_handle_t io;
} mosaico_touch_t;

typedef struct {
    esp_codec_dev_handle_t speaker; /* audio_dac：ES8311 DAC -> NS4150B PA */
    esp_codec_dev_handle_t mic;     /* audio_adc：ES8311 ADC 板载麦克风 */
} mosaico_audio_t;

/* 初始化 board manager 并拉起显示/触摸/音频/LED/马达/按键设备。
 * 传感器（BMI270 / BMM150 / BQ27220）不在 bmgr 设备模型内，走
 * mosaico_sensors.c 里的共享 I2C0 总线句柄。 */
esp_err_t mosaico_board_init(void);

esp_err_t mosaico_board_lcd(mosaico_lcd_t *out);
esp_err_t mosaico_board_touch(mosaico_touch_t *out);
esp_err_t mosaico_board_audio(mosaico_audio_t *out);

/* 共享 I2C0 总线（SDA=GPIO0, SCL=GPIO1），挂触摸/codec/IMU/磁力计/电量计。 */
esp_err_t mosaico_board_i2c_bus(i2c_master_bus_handle_t *out);

/* 状态灯 GPIO3 低电平点亮；马达 GPIO8 高电平驱动。句柄未就绪时静默忽略。 */
void mosaico_board_led(bool on);
void mosaico_board_vibrate_ms(uint32_t ms);

/* AI 键 GPIO7 / BOOT 键 GPIO61 均低电平有效；cb 在按键任务上下文里被调。 */
typedef void (*mosaico_button_cb_t)(void *ctx);
esp_err_t mosaico_board_ai_button(mosaico_button_cb_t pressed, void *ctx);

bool mosaico_board_ready(void);
