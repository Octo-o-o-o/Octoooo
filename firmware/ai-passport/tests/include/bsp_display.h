#pragma once
#include "esp_err.h"
#include "lvgl.h"
esp_err_t bsp_display_init(void);
lv_display_t *bsp_lvgl_init(void);
bool bsp_lvgl_lock(int timeout);
void bsp_lvgl_unlock(void);
void bsp_display_backlight(uint8_t percent);
