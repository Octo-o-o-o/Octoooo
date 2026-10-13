#pragma once
#include "lvgl.h"
#include "esp_err.h"
lv_display_t *bsp_display_start(void);
void bsp_display_rotate(lv_display_t *, lv_display_rotation_t);
bool bsp_display_lock(uint32_t);
void bsp_display_unlock(void);
esp_err_t bsp_display_backlight_on(void);
