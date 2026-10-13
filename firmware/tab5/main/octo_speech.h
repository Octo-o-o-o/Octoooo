#pragma once

#include <stddef.h>
#include <stdint.h>
#include <stdbool.h>

#include "esp_err.h"

/* 有界分块播放。不把整段 TTS 放进 RAM。取消后停止继续写 codec。
 * 24 kHz 与板子当前 48 kHz 提示音不同；调用方必须先协商采样率。未上板。 */

#define OCTO_SPEECH_CHUNK 4096
#define OCTO_SPEECH_MAX_BYTES (24000 * 2 * 20)

esp_err_t octo_speech_begin(uint32_t sample_rate, uint8_t channels);
esp_err_t octo_speech_write(const uint8_t *pcm, size_t bytes);
void octo_speech_cancel(void);
void octo_speech_set_ui_muted(bool muted);
void octo_speech_end(void);
void octo_speech_on_reply(void);
void octo_speech_schedule(const char *turn, const char *token, const char *result_kind);

void octo_speech_assigned(const char *job, const char *token, int device_generation);

void octo_speech_result(const char *message, int revision, const char *token);
