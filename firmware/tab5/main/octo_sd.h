#pragma once

#include <stdbool.h>
#include <stddef.h>

#include "esp_err.h"

/* 音乐与照片共用一次 SD 挂载。C6 Hosted 走 SDIO slot 1，卡槽是 slot 0，不抢总线。 */
#define OCTO_SD_MOUNT_POINT "/sdcard"
#define OCTO_SD_MUSIC_ROOT "/sdcard/octoooo/music"
#define OCTO_SD_PHOTOS_ROOT "/sdcard/octoooo/photos"
#define OCTO_SD_SOUNDS_ROOT "/sdcard/octoooo/sounds"
#define OCTO_SD_NAME_MAX 32

esp_err_t octo_sd_mount(void);
bool octo_sd_mounted(void);
bool octo_sd_dir_exists(const char *path);
bool octo_sd_file_exists(const char *path);
bool octo_sd_valid_english_name(const char *name);
void octo_sd_join2(char *out, size_t out_size, const char *left, const char *right);
void octo_sd_join3(char *out, size_t out_size, const char *a, const char *b, const char *c);
