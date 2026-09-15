#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "esp_err.h"

/* SD 卡布局（FAT32）：/sdcard/octoooo/music/<folder>/ 下的 .wav 文件。
 * 只扫一层子文件夹；文件夹名与文件名限英文 [A-Za-z0-9._-]。
 * 只播 PCM 16-bit / 48 kHz，单声道或立体声（立体声下混为单声道）。 */

#define OCTO_BGM_MOUNT_POINT "/sdcard"
#define OCTO_BGM_ROOT "/sdcard/octoooo/music"
/* 仅当 SD 上存在 OCTO_BGM_ROOT 时启动播放与设置页音乐条。 */
#define OCTO_BGM_NAME_MAX 32
#define OCTO_BGM_FOLDER_MAX 12
#define OCTO_BGM_TRACK_MAX 32
#define OCTO_BGM_SAMPLE_RATE 48000
#define OCTO_BGM_BITS 16
#define OCTO_BGM_VOLUME_DEFAULT 36
#define OCTO_BGM_VOLUME_STEP 5
#define OCTO_BGM_VOLUME_MAX 100
#define OCTO_BGM_FILTER_ALL "*"

typedef struct {
    bool mounted;
    bool playing;
    bool paused;
    bool filter_all;
    bool shuffle;
    int volume;
    size_t folder_index;
    size_t folder_count;
    size_t track_index;
    size_t track_count;
    char folder[OCTO_BGM_NAME_MAX];
    char track[OCTO_BGM_NAME_MAX];
    char status[48];
} octo_bgm_status_t;

esp_err_t octo_bgm_reserve(void);
esp_err_t octo_bgm_start(void);
bool octo_bgm_available(void);
void octo_bgm_on_foreground(bool visible);
void octo_bgm_on_recording(bool recording);
void octo_bgm_on_hold(bool hold);
bool octo_bgm_wait_idle(uint32_t timeout_ms);
void octo_bgm_toggle_play(void);
void octo_bgm_next_folder(void);
void octo_bgm_prev_folder(void);
void octo_bgm_volume_up(void);
void octo_bgm_volume_down(void);
void octo_bgm_toggle_shuffle(void);
void octo_bgm_get_status(octo_bgm_status_t *out);
