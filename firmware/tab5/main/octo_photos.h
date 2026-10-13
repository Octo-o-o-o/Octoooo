#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "esp_err.h"

/* SD 卡布局（FAT32）：/sdcard/octoooo/photos/ 下一层英文名 .jpg/.jpeg。
 * 只在用量待机页闲置后全屏循环；点一下退出。音乐继续播。 */

#define OCTO_PHOTOS_ROOT "/sdcard/octoooo/photos"
#define OCTO_PHOTOS_NAME_MAX 32
#define OCTO_PHOTOS_MAX 24
#define OCTO_PHOTOS_WIDTH 1280
#define OCTO_PHOTOS_HEIGHT 720
#define OCTO_PHOTOS_IDLE_SEC 60
#define OCTO_PHOTOS_INTERVAL_MS 20000

esp_err_t octo_photos_start(void);
bool octo_photos_available(void);
void octo_photos_set_active(bool active);
bool octo_photos_take_frame(const uint8_t **pixels, uint32_t *generation);
