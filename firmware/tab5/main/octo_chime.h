#pragma once

#include <stdbool.h>
#include <stdint.h>

#include "esp_err.h"

/* 有 /sdcard/octoooo/sounds/notify.wav 才响。PCM 16-bit / 48 kHz，最长约 3 秒。
 * 首次同步不响；之后列表里出现新 id 才响一次。录音中跳过。 */

#define OCTO_CHIME_PATH "/sdcard/octoooo/sounds/notify.wav"
#define OCTO_CHIME_SAMPLE_RATE 48000
#define OCTO_CHIME_BITS 16
#define OCTO_CHIME_VOLUME 48
#define OCTO_CHIME_MAX_MS 3000

esp_err_t octo_chime_start(void);
bool octo_chime_available(void);
void octo_chime_play(void);
