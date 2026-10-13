#pragma once

#include <stdbool.h>
#include <stddef.h>

#include "esp_err.h"

/* 锁屏天气：Open-Meteo 当前气温 + 天气码，无 key。
 * 坐标来自 Kconfig，默认上海；失败则隐藏，不影响其它功能。 */

#define OCTO_WEATHER_TEXT_MAX 24

esp_err_t octo_weather_start(void);
bool octo_weather_copy(char *out, size_t out_size);
