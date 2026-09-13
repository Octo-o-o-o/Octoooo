#include "octo_bgm.h"

#include "octo_sd.h"

#include <dirent.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>

#include "bsp/esp-bsp.h"
#include "esp_check.h"
#include "esp_codec_dev.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "nvs.h"
#include "nvs_flash.h"

#define OCTO_BGM_CHUNK 4096
#define OCTO_BGM_IDLE_BIT BIT0
#define OCTO_BGM_NVS_NAMESPACE "octoooo"
#define OCTO_BGM_NVS_FOLDER "bgm_folder"
#define OCTO_BGM_NVS_VOLUME "bgm_vol"

static const char *TAG = "octo_bgm";

static SemaphoreHandle_t s_lock;
static EventGroupHandle_t s_events;
static esp_codec_dev_handle_t s_speaker;
static uint8_t *s_chunk;
static char s_folders[OCTO_BGM_FOLDER_MAX][OCTO_BGM_NAME_MAX];
static char s_tracks[OCTO_BGM_TRACK_MAX][OCTO_BGM_NAME_MAX];
static size_t s_folder_count;
static size_t s_track_count;
static size_t s_folder_index;
static size_t s_track_index;
static int s_volume = OCTO_BGM_VOLUME_DEFAULT;
static bool s_mounted;
static bool s_library_present;
static bool s_want_play = true;
static bool s_foreground = true;
static bool s_recording;
static bool s_hold;
static bool s_output_open;
static bool s_reload_tracks;
static bool s_started;
static char s_status[48] = "正在查找音乐";

static void lock_state(void)
{
    if (s_lock != NULL) {
        xSemaphoreTake(s_lock, portMAX_DELAY);
    }
}

static void unlock_state(void)
{
    if (s_lock != NULL) {
        xSemaphoreGive(s_lock);
    }
}

static void set_status_locked(const char *status)
{
    strlcpy(s_status, status, sizeof(s_status));
}

static bool valid_english_name(const char *name)
{
    return octo_sd_valid_english_name(name);
}

static bool is_wav_name(const char *name)
{
    const size_t length = strlen(name);
    return length > 4 && strcasecmp(name + length - 4, ".wav") == 0;
}

static int name_cmp(const void *left, const void *right)
{
    return strcasecmp((const char *)left, (const char *)right);
}

static bool read_u16(FILE *file, uint16_t *value)
{
    return fread(value, 1, sizeof(*value), file) == sizeof(*value);
}

static bool read_u32(FILE *file, uint32_t *value)
{
    return fread(value, 1, sizeof(*value), file) == sizeof(*value);
}

/* 只接受 PCM 16-bit / 48 kHz；声道 1 或 2。fmt/data 以外的 chunk 一律跳过。 */
static bool parse_wav_header(FILE *file, uint16_t *channels, uint32_t *data_bytes)
{
    char riff[12];
    if (fread(riff, 1, sizeof(riff), file) != sizeof(riff) || memcmp(riff, "RIFF", 4) != 0 ||
        memcmp(riff + 8, "WAVE", 4) != 0) {
        return false;
    }

    bool have_fmt = false;
    uint16_t format = 0;
    uint16_t bits = 0;
    uint32_t rate = 0;
    *channels = 0;
    *data_bytes = 0;

    while (true) {
        char id[4];
        uint32_t size = 0;
        if (fread(id, 1, 4, file) != 4 || !read_u32(file, &size)) {
            return false;
        }
        const long chunk_start = ftell(file);
        if (chunk_start < 0) {
            return false;
        }
        if (memcmp(id, "fmt ", 4) == 0) {
            if (size < 16 || !read_u16(file, &format) || !read_u16(file, channels) ||
                !read_u32(file, &rate)) {
                return false;
            }
            uint16_t block_align = 0;
            if (fseek(file, 4, SEEK_CUR) != 0 || !read_u16(file, &block_align) ||
                !read_u16(file, &bits)) {
                return false;
            }
            have_fmt = format == 1 && bits == OCTO_BGM_BITS && rate == OCTO_BGM_SAMPLE_RATE &&
                       (*channels == 1 || *channels == 2);
        } else if (memcmp(id, "data", 4) == 0) {
            *data_bytes = size;
            return have_fmt && *data_bytes >= 2;
        }
        if (fseek(file, chunk_start + (long)((size + 1u) & ~1u), SEEK_SET) != 0) {
            return false;
        }
    }
}

static void persist_prefs(void)
{
    nvs_handle_t handle;
    if (nvs_open(OCTO_BGM_NVS_NAMESPACE, NVS_READWRITE, &handle) != ESP_OK) {
        return;
    }
    if (s_folder_count > 0) {
        (void)nvs_set_str(handle, OCTO_BGM_NVS_FOLDER, s_folders[s_folder_index]);
    }
    (void)nvs_set_u8(handle, OCTO_BGM_NVS_VOLUME, (uint8_t)s_volume);
    (void)nvs_commit(handle);
    nvs_close(handle);
}

static void load_prefs(char *folder_out, size_t folder_size)
{
    folder_out[0] = '\0';
    (void)nvs_flash_init();
    nvs_handle_t handle;
    if (nvs_open(OCTO_BGM_NVS_NAMESPACE, NVS_READONLY, &handle) != ESP_OK) {
        return;
    }
    size_t length = folder_size;
    if (nvs_get_str(handle, OCTO_BGM_NVS_FOLDER, folder_out, &length) != ESP_OK) {
        folder_out[0] = '\0';
    }
    uint8_t volume = OCTO_BGM_VOLUME_DEFAULT;
    if (nvs_get_u8(handle, OCTO_BGM_NVS_VOLUME, &volume) == ESP_OK &&
        volume <= OCTO_BGM_VOLUME_MAX) {
        s_volume = volume;
    }
    nvs_close(handle);
}

static bool path_is_dir(const char *path)
{
    return octo_sd_dir_exists(path);
}

static void join_path2(char *out, size_t out_size, const char *left, const char *right)
{
    octo_sd_join2(out, out_size, left, right);
}

static void join_path3(char *out, size_t out_size, const char *a, const char *b, const char *c)
{
    octo_sd_join3(out, out_size, a, b, c);
}

static size_t scan_named_dirs(const char *root, char names[][OCTO_BGM_NAME_MAX], size_t capacity)
{
    DIR *dir = opendir(root);
    if (dir == NULL) {
        return 0;
    }
    size_t count = 0;
    struct dirent *entry;
    while ((entry = readdir(dir)) != NULL && count < capacity) {
        if (!valid_english_name(entry->d_name)) {
            continue;
        }
        char path[192];
        join_path2(path, sizeof(path), root, entry->d_name);
        if (!path_is_dir(path)) {
            continue;
        }
        strlcpy(names[count], entry->d_name, OCTO_BGM_NAME_MAX);
        count += 1;
    }
    closedir(dir);
    if (count > 1) {
        qsort(names, count, OCTO_BGM_NAME_MAX, name_cmp);
    }
    return count;
}

static size_t scan_wavs(const char *folder, char names[][OCTO_BGM_NAME_MAX], size_t capacity)
{
    char root[192];
    join_path2(root, sizeof(root), OCTO_BGM_ROOT, folder);
    DIR *dir = opendir(root);
    if (dir == NULL) {
        return 0;
    }
    size_t count = 0;
    struct dirent *entry;
    while ((entry = readdir(dir)) != NULL && count < capacity) {
        if (!valid_english_name(entry->d_name) || !is_wav_name(entry->d_name)) {
            continue;
        }
        char path[192];
        join_path2(path, sizeof(path), root, entry->d_name);
        if (path_is_dir(path)) {
            continue;
        }
        strlcpy(names[count], entry->d_name, OCTO_BGM_NAME_MAX);
        count += 1;
    }
    closedir(dir);
    if (count > 1) {
        qsort(names, count, OCTO_BGM_NAME_MAX, name_cmp);
    }
    return count;
}

static void load_tracks_locked(void)
{
    s_track_count = 0;
    s_track_index = 0;
    if (s_folder_count == 0) {
        return;
    }
    s_track_count = scan_wavs(s_folders[s_folder_index], s_tracks, OCTO_BGM_TRACK_MAX);
}

static bool ensure_mounted(void)
{
    if (s_mounted) {
        return true;
    }
    const esp_err_t err = octo_sd_mount();
    if (err != ESP_OK) {
        ESP_LOGW(TAG, "SD mount failed: %s", esp_err_to_name(err));
        set_status_locked("没有存储卡");
        return false;
    }
    s_mounted = true;
    return true;
}

static bool scan_library_locked(void)
{
    char preferred[OCTO_BGM_NAME_MAX];
    load_prefs(preferred, sizeof(preferred));
    s_library_present = octo_sd_dir_exists(OCTO_BGM_ROOT);
    if (!s_library_present) {
        set_status_locked("没有音乐文件夹");
        s_folder_count = 0;
        s_track_count = 0;
        return false;
    }
    s_folder_count = scan_named_dirs(OCTO_BGM_ROOT, s_folders, OCTO_BGM_FOLDER_MAX);
    s_folder_index = 0;
    if (s_folder_count == 0) {
        set_status_locked("没有音乐文件夹");
        return false;
    }
    for (size_t index = 0; index < s_folder_count; ++index) {
        if (preferred[0] != '\0' && strcmp(s_folders[index], preferred) == 0) {
            s_folder_index = index;
            break;
        }
    }
    load_tracks_locked();
    if (s_track_count == 0) {
        set_status_locked("文件夹为空");
    } else {
        set_status_locked("循环播放");
    }
    return s_track_count > 0;
}

static void close_output(void)
{
    if (s_output_open && s_speaker != NULL) {
        (void)esp_codec_dev_close(s_speaker);
        s_output_open = false;
    }
    (void)bsp_feature_enable(BSP_FEATURE_SPEAKER, false);
}

static bool open_output(uint16_t channels)
{
    (void)channels;
    if (s_speaker == NULL) {
        if (bsp_audio_init(NULL) != ESP_OK) {
            set_status_locked("扬声器不可用");
            return false;
        }
        s_speaker = bsp_audio_codec_speaker_init();
        if (s_speaker == NULL) {
            set_status_locked("扬声器不可用");
            return false;
        }
    }
    if (s_output_open) {
        (void)esp_codec_dev_set_out_vol(s_speaker, s_volume);
        return true;
    }
    (void)bsp_feature_enable(BSP_FEATURE_SPEAKER, true);
    esp_codec_dev_sample_info_t fs = {
        .bits_per_sample = OCTO_BGM_BITS,
        .channel = 1,
        .channel_mask = 0,
        .sample_rate = OCTO_BGM_SAMPLE_RATE,
        .mclk_multiple = 0,
    };
    if (esp_codec_dev_open(s_speaker, &fs) != ESP_CODEC_DEV_OK) {
        set_status_locked("扬声器打开失败");
        return false;
    }
    (void)esp_codec_dev_set_out_vol(s_speaker, s_volume);
    s_output_open = true;
    return true;
}

static bool should_run_locked(void)
{
    return s_want_play && s_foreground && !s_recording && !s_hold && s_track_count > 0;
}

static void mark_idle(bool idle)
{
    if (s_events == NULL) {
        return;
    }
    if (idle) {
        xEventGroupSetBits(s_events, OCTO_BGM_IDLE_BIT);
    } else {
        xEventGroupClearBits(s_events, OCTO_BGM_IDLE_BIT);
    }
}

static bool play_track(const char *folder, const char *track)
{
    char path[192];
    join_path3(path, sizeof(path), OCTO_BGM_ROOT, folder, track);
    FILE *file = fopen(path, "rb");
    if (file == NULL) {
        ESP_LOGW(TAG, "Skip missing %s", path);
        return false;
    }

    uint16_t channels = 0;
    uint32_t data_bytes = 0;
    if (!parse_wav_header(file, &channels, &data_bytes)) {
        ESP_LOGW(TAG, "Skip unsupported WAV %s", path);
        fclose(file);
        return false;
    }
    if (!open_output(channels)) {
        fclose(file);
        return false;
    }

    mark_idle(false);
    uint32_t remain = data_bytes;
    bool ok = true;
    while (remain > 0) {
        lock_state();
        const bool stop = !should_run_locked() || s_reload_tracks;
        const int volume = s_volume;
        unlock_state();
        if (stop) {
            break;
        }
        (void)esp_codec_dev_set_out_vol(s_speaker, volume);

        const size_t want = remain < OCTO_BGM_CHUNK ? remain : OCTO_BGM_CHUNK;
        const size_t got = fread(s_chunk, 1, want, file);
        if (got == 0) {
            break;
        }
        remain -= (uint32_t)got;

        const uint8_t *out = s_chunk;
        size_t out_len = got;
        if (channels == 2) {
            const size_t frames = got / 4;
            int16_t *pcm = (int16_t *)s_chunk;
            for (size_t index = 0; index < frames; ++index) {
                const int left = pcm[index * 2];
                const int right = pcm[index * 2 + 1];
                pcm[index] = (int16_t)((left + right) / 2);
            }
            out_len = frames * 2;
        }
        if (esp_codec_dev_write(s_speaker, (void *)out, (int)out_len) != ESP_CODEC_DEV_OK) {
            ok = false;
            break;
        }
    }
    fclose(file);
    return ok;
}

static void player_task(void *argument)
{
    (void)argument;
    lock_state();
    if (!ensure_mounted()) {
        unlock_state();
    } else if (!scan_library_locked()) {
        unlock_state();
    } else {
        unlock_state();
    }

    while (true) {
        lock_state();
        if (s_reload_tracks) {
            load_tracks_locked();
            s_reload_tracks = false;
            persist_prefs();
        }
        const bool run = should_run_locked();
        char folder[OCTO_BGM_NAME_MAX];
        char track[OCTO_BGM_NAME_MAX];
        folder[0] = '\0';
        track[0] = '\0';
        if (run) {
            strlcpy(folder, s_folders[s_folder_index], sizeof(folder));
            strlcpy(track, s_tracks[s_track_index], sizeof(track));
            set_status_locked("循环播放");
        } else if (s_recording) {
            set_status_locked("录音时暂停");
        } else if (s_hold) {
            set_status_locked("提示音");
        } else if (!s_want_play && s_track_count > 0) {
            set_status_locked("已暂停");
        } else if (s_mounted && s_folder_count == 0) {
            set_status_locked("没有音乐文件夹");
        } else if (s_mounted && s_track_count == 0 && s_folder_count > 0) {
            set_status_locked("文件夹为空");
        }
        unlock_state();

        if (!run) {
            close_output();
            mark_idle(true);
            vTaskDelay(pdMS_TO_TICKS(120));
            continue;
        }

        const bool played = play_track(folder, track);
        lock_state();
        const bool still = should_run_locked() && !s_reload_tracks;
        if (still && s_track_count > 0) {
            if (played) {
                s_track_index = (s_track_index + 1) % s_track_count;
            } else if (s_track_count > 1) {
                s_track_index = (s_track_index + 1) % s_track_count;
            }
        }
        unlock_state();
        if (!still) {
            close_output();
            mark_idle(true);
        }
    }
}

static int clamp_volume(int volume)
{
    if (volume < 0) {
        return 0;
    }
    if (volume > OCTO_BGM_VOLUME_MAX) {
        return OCTO_BGM_VOLUME_MAX;
    }
    return volume;
}

esp_err_t octo_bgm_start(void)
{
    if (s_started) {
        return ESP_OK;
    }
    if (octo_sd_mount() != ESP_OK || !octo_sd_dir_exists(OCTO_BGM_ROOT)) {
        ESP_LOGI(TAG, "No music folder, BGM disabled");
        return ESP_ERR_NOT_FOUND;
    }
    s_library_present = true;
    s_lock = xSemaphoreCreateMutex();
    s_events = xEventGroupCreate();
    s_chunk = heap_caps_malloc(OCTO_BGM_CHUNK, MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL);
    if (s_lock == NULL || s_events == NULL || s_chunk == NULL) {
        ESP_LOGE(TAG, "BGM resources unavailable");
        return ESP_ERR_NO_MEM;
    }
    mark_idle(true);
    s_started = true;
    if (xTaskCreate(player_task, "octo_bgm", 8192, NULL, 6, NULL) != pdPASS) {
        s_started = false;
        return ESP_ERR_NO_MEM;
    }
    ESP_LOGI(TAG, "BGM task started, root=%s", OCTO_BGM_ROOT);
    return ESP_OK;
}

bool octo_bgm_available(void)
{
    return s_started && s_library_present;
}

void octo_bgm_on_foreground(bool visible)
{
    lock_state();
    s_foreground = visible;
    unlock_state();
}

void octo_bgm_on_recording(bool recording)
{
    lock_state();
    s_recording = recording;
    unlock_state();
}

void octo_bgm_on_hold(bool hold)
{
    lock_state();
    s_hold = hold;
    unlock_state();
}

bool octo_bgm_wait_idle(uint32_t timeout_ms)
{
    if (s_events == NULL) {
        return true;
    }
    return xEventGroupWaitBits(s_events, OCTO_BGM_IDLE_BIT, pdFALSE, pdTRUE,
                               pdMS_TO_TICKS(timeout_ms)) &
           OCTO_BGM_IDLE_BIT;
}

void octo_bgm_toggle_play(void)
{
    lock_state();
    s_want_play = !s_want_play;
    if (!s_want_play) {
        set_status_locked("已暂停");
    }
    unlock_state();
}

void octo_bgm_next_folder(void)
{
    lock_state();
    if (s_folder_count > 0) {
        s_folder_index = (s_folder_index + 1) % s_folder_count;
        s_reload_tracks = true;
        s_track_index = 0;
    }
    unlock_state();
}

void octo_bgm_prev_folder(void)
{
    lock_state();
    if (s_folder_count > 0) {
        s_folder_index = s_folder_index == 0 ? s_folder_count - 1 : s_folder_index - 1;
        s_reload_tracks = true;
        s_track_index = 0;
    }
    unlock_state();
}

void octo_bgm_volume_up(void)
{
    lock_state();
    s_volume = clamp_volume(s_volume + OCTO_BGM_VOLUME_STEP);
    persist_prefs();
    unlock_state();
}

void octo_bgm_volume_down(void)
{
    lock_state();
    s_volume = clamp_volume(s_volume - OCTO_BGM_VOLUME_STEP);
    persist_prefs();
    unlock_state();
}

void octo_bgm_get_status(octo_bgm_status_t *out)
{
    if (out == NULL) {
        return;
    }
    memset(out, 0, sizeof(*out));
    lock_state();
    out->mounted = s_mounted;
    out->playing = should_run_locked() && s_output_open;
    out->paused = !s_want_play;
    out->volume = s_volume;
    out->folder_index = s_folder_index;
    out->folder_count = s_folder_count;
    out->track_index = s_track_index;
    out->track_count = s_track_count;
    if (s_folder_count > 0) {
        strlcpy(out->folder, s_folders[s_folder_index], sizeof(out->folder));
    }
    if (s_track_count > 0) {
        strlcpy(out->track, s_tracks[s_track_index], sizeof(out->track));
    }
    strlcpy(out->status, s_status, sizeof(out->status));
    unlock_state();
}
