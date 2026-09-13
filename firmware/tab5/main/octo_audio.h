#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "esp_err.h"

/* 录音上限 15s：16 kHz × 16 bit × 单声道 = 32 KB/s，共 480 KB，存 PSRAM。 */
#define OCTO_AUDIO_MAX_DURATION_MS 15000
#define OCTO_AUDIO_CAPACITY (480 * 1024)

typedef void (*octo_audio_done_cb_t)(const uint8_t *pcm, size_t len, uint32_t duration_ms,
                                     esp_err_t err, void *ctx);

esp_err_t octo_audio_init(void);
esp_err_t octo_audio_start(const char *activity_id);
void octo_audio_stop(void);
bool octo_audio_is_recording(void);

/* 缓冲区在下一次 octo_audio_start 之前保持有效，上传路径直接读取。 */
const uint8_t *octo_audio_last_buffer(void);
size_t octo_audio_last_len(void);
const char *octo_audio_activity_id(void);

void octo_audio_set_done_cb(octo_audio_done_cb_t cb, void *ctx);
