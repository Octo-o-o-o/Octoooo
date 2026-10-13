#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "esp_err.h"

/* 播放前用 bsp_audio_set_format 做 close/open。堆上只保留一块，不复制整段。未上板。 */
#define PASSPORT_PCM_CHUNK 1024
#define PASSPORT_PCM_MAX_BYTES (16000 * 2 * 8)

esp_err_t passport_pcm_begin(uint32_t hz);
esp_err_t passport_pcm_write(const void *pcm, size_t bytes);
void passport_pcm_cancel(void);
