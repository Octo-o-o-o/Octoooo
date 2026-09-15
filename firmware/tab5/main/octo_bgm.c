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
#include "esp_random.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "nvs.h"
#include "nvs_flash.h"

#define OCTO_BGM_CHUNK 4096
#define OCTO_BGM_IDLE_BIT BIT0
#define OCTO_BGM_LEAD_THRESH 2000
#define OCTO_BGM_LEAD_KEEP_MS 250
#define OCTO_BGM_LEAD_MAX_MS 20000
#define OCTO_BGM_NVS_NAMESPACE "octoooo"
#define OCTO_BGM_NVS_FOLDER "bgm_folder"
#define OCTO_BGM_NVS_VOLUME "bgm_vol"
#define OCTO_BGM_NVS_SHUFFLE "bgm_shuffle"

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
static bool s_filter_all = true;
static bool s_shuffle;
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
    if (s_filter_all || s_folder_count == 0) {
        (void)nvs_set_str(handle, OCTO_BGM_NVS_FOLDER, OCTO_BGM_FILTER_ALL);
    } else {
        (void)nvs_set_str(handle, OCTO_BGM_NVS_FOLDER, s_folders[s_folder_index]);
    }
    (void)nvs_set_u8(handle, OCTO_BGM_NVS_VOLUME, (uint8_t)s_volume);
    (void)nvs_set_u8(handle, OCTO_BGM_NVS_SHUFFLE, s_shuffle ? 1 : 0);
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
    uint8_t shuffle = 0;
    if (nvs_get_u8(handle, OCTO_BGM_NVS_SHUFFLE, &shuffle) == ESP_OK) {
        s_shuffle = shuffle != 0;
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

static size_t random_below(size_t count)
{
    if (count <= 1) {
        return 0;
    }
    return (size_t)(esp_random() % (uint32_t)count);
}

static size_t random_other(size_t count, size_t avoid)
{
    if (count <= 1) {
        return 0;
    }
    size_t next = random_below(count);
    if (next == avoid) {
        next = (next + 1) % count;
    }
    return next;
}

static void pick_random_locked(size_t avoid_folder, size_t avoid_track)
{
    if (s_filter_all && s_folder_count > 1) {
        const size_t start = s_folder_index;
        size_t tries = s_folder_count;
        do {
            s_folder_index = random_below(s_folder_count);
            load_tracks_locked();
            tries -= 1;
        } while (s_track_count == 0 && tries > 0);
        if (s_track_count == 0) {
            s_folder_index = start;
            load_tracks_locked();
        }
        if (s_track_count == 0) {
            return;
        }
        if (s_folder_index == avoid_folder && s_track_count > 1) {
            s_track_index = random_other(s_track_count, avoid_track);
        } else {
            s_track_index = random_below(s_track_count);
        }
        return;
    }
    s_track_index = random_other(s_track_count, s_track_index);
}

static void skip_empty_folders_locked(void)
{
    if (!s_filter_all || s_folder_count == 0) {
        return;
    }
    const size_t start = s_folder_index;
    while (s_track_count == 0) {
        s_folder_index = (s_folder_index + 1) % s_folder_count;
        s_track_count = scan_wavs(s_folders[s_folder_index], s_tracks, OCTO_BGM_TRACK_MAX);
        s_track_index = 0;
        if (s_folder_index == start) {
            break;
        }
    }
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
    s_filter_all = preferred[0] == '\0' || strcmp(preferred, OCTO_BGM_FILTER_ALL) == 0;
    if (s_folder_count == 0) {
        set_status_locked("没有音乐文件夹");
        return false;
    }
    if (!s_filter_all) {
        bool found = false;
        for (size_t index = 0; index < s_folder_count; ++index) {
            if (strcmp(s_folders[index], preferred) == 0) {
                s_folder_index = index;
                found = true;
                break;
            }
        }
        if (!found) {
            s_filter_all = true;
        }
    }
    load_tracks_locked();
    skip_empty_folders_locked();
    if (s_track_count == 0) {
        set_status_locked("文件夹为空");
    } else {
        set_status_locked(s_filter_all ? "全部循环" : "循环播放");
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

typedef enum {
    OCTO_BGM_PLAY_DONE = 0,
    OCTO_BGM_PLAY_FAIL,
    OCTO_BGM_PLAY_STOP,
} octo_bgm_play_result_t;

/* 只读 SD 扫片头，跳过外放听不到的过场空白；不写 I2S。最多 20 秒。 */
static uint32_t skip_lead_silence(FILE *file, uint16_t channels, uint32_t data_bytes)
{
    const long start = ftell(file);
    if (start < 0 || channels == 0 || data_bytes < 2) {
        return 0;
    }
    const uint32_t frame_bytes = (uint32_t)channels * 2u;
    const uint32_t max_scan = (uint32_t)OCTO_BGM_SAMPLE_RATE * frame_bytes *
                              (OCTO_BGM_LEAD_MAX_MS / 1000u);
    const uint32_t keep = ((uint32_t)OCTO_BGM_SAMPLE_RATE * frame_bytes *
                           OCTO_BGM_LEAD_KEEP_MS) /
                          1000u;
    uint32_t scanned = 0;
    uint32_t found_at = 0;
    bool found = false;

    while (scanned < data_bytes && scanned < max_scan) {
        uint32_t remain = data_bytes - scanned;
        if (remain > max_scan - scanned) {
            remain = max_scan - scanned;
        }
        size_t want = remain < OCTO_BGM_CHUNK ? remain : OCTO_BGM_CHUNK;
        want -= want % frame_bytes;
        if (want < frame_bytes) {
            break;
        }
        const size_t got = fread(s_chunk, 1, want, file);
        if (got < frame_bytes) {
            break;
        }
        const size_t frames = got / frame_bytes;
        const int16_t *pcm = (const int16_t *)s_chunk;
        for (size_t index = 0; index < frames; ++index) {
            int peak = pcm[index * channels];
            if (peak < 0) {
                peak = -peak;
            }
            if (channels == 2) {
                int right = pcm[index * channels + 1];
                if (right < 0) {
                    right = -right;
                }
                if (right > peak) {
                    peak = right;
                }
            }
            if (peak >= OCTO_BGM_LEAD_THRESH) {
                found = true;
                found_at = scanned + (uint32_t)(index * frame_bytes);
                break;
            }
        }
        scanned += (uint32_t)(frames * frame_bytes);
        if (found) {
            break;
        }
    }

    uint32_t skip = 0;
    if (found && found_at > keep) {
        skip = found_at - keep;
        skip -= skip % frame_bytes;
    }
    if (fseek(file, start + (long)skip, SEEK_SET) != 0) {
        (void)fseek(file, start, SEEK_SET);
        return 0;
    }
    return skip;
}

/* data chunk 声明长度经常小于文件里实际 PCM；按声明播会在几秒后被当成播完。 */
static uint32_t pcm_span(FILE *file, uint32_t declared)
{
    const long start = ftell(file);
    if (start < 0 || fseek(file, 0, SEEK_END) != 0) {
        return declared;
    }
    const long end = ftell(file);
    if (fseek(file, start, SEEK_SET) != 0 || end < start) {
        return declared;
    }
    const uint32_t available = (uint32_t)(end - start);
    if (declared == 0 || declared > available) {
        return available;
    }
    if (available > declared + 256) {
        return available;
    }
    return declared;
}

static octo_bgm_play_result_t play_track(const char *folder, const char *track)
{
    char path[192];
    join_path3(path, sizeof(path), OCTO_BGM_ROOT, folder, track);
    FILE *file = fopen(path, "rb");
    if (file == NULL) {
        ESP_LOGW(TAG, "Skip missing %s", path);
        return OCTO_BGM_PLAY_FAIL;
    }

    uint16_t channels = 0;
    uint32_t declared = 0;
    if (!parse_wav_header(file, &channels, &declared)) {
        ESP_LOGW(TAG, "Skip unsupported WAV %s", path);
        fclose(file);
        return OCTO_BGM_PLAY_FAIL;
    }
    const uint32_t data_bytes = pcm_span(file, declared);
    if (data_bytes < 2) {
        ESP_LOGW(TAG, "Skip empty PCM %s", path);
        fclose(file);
        return OCTO_BGM_PLAY_FAIL;
    }
    if (declared != data_bytes) {
        ESP_LOGW(TAG, "WAV size %s declared=%u use=%u", path, (unsigned)declared,
                 (unsigned)data_bytes);
    }
    const uint32_t skipped = skip_lead_silence(file, channels, data_bytes);
    if (skipped > 0) {
        const uint32_t frame_bytes = (uint32_t)channels * 2u;
        ESP_LOGI(TAG, "skip lead %u ms %s",
                 (unsigned)((skipped / frame_bytes) * 1000u / OCTO_BGM_SAMPLE_RATE), path);
    }
    if (!open_output(channels)) {
        fclose(file);
        return OCTO_BGM_PLAY_FAIL;
    }

    ESP_LOGI(TAG, "play %s/%s ch=%u bytes=%u skip=%u", folder, track, (unsigned)channels,
             (unsigned)data_bytes, (unsigned)skipped);
    mark_idle(false);
    uint32_t remain = data_bytes - skipped;
    int volume = -1;
    int io_retries = 0;
    octo_bgm_play_result_t result = OCTO_BGM_PLAY_DONE;
    while (remain > 0) {
        lock_state();
        const bool stop = !should_run_locked() || s_reload_tracks;
        const int next_volume = s_volume;
        unlock_state();
        if (stop) {
            result = OCTO_BGM_PLAY_STOP;
            break;
        }
        if (volume != next_volume) {
            volume = next_volume;
            (void)esp_codec_dev_set_out_vol(s_speaker, volume);
        }

        const size_t want = remain < OCTO_BGM_CHUNK ? remain : OCTO_BGM_CHUNK;
        const size_t got = fread(s_chunk, 1, want, file);
        if (got == 0) {
            if (remain > 256 && io_retries < 5) {
                ESP_LOGW(TAG, "short read %s remain=%u retry=%d", path, (unsigned)remain,
                         io_retries);
                io_retries += 1;
                clearerr(file);
                vTaskDelay(pdMS_TO_TICKS(20));
                continue;
            }
            if (remain > 256) {
                ESP_LOGW(TAG, "short read %s remain=%u, keep track", path, (unsigned)remain);
                result = OCTO_BGM_PLAY_STOP;
            }
            break;
        }
        io_retries = 0;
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
        if (out_len < 2) {
            continue;
        }
        if (esp_codec_dev_write(s_speaker, (void *)out, (int)out_len) != ESP_CODEC_DEV_OK) {
            ESP_LOGW(TAG, "write fail %s remain=%u", path, (unsigned)remain);
            result = OCTO_BGM_PLAY_FAIL;
            break;
        }
    }
    fclose(file);
    return result;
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
            skip_empty_folders_locked();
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
            set_status_locked(s_filter_all ? "全部循环" : "循环播放");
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

        const octo_bgm_play_result_t played = play_track(folder, track);
        if (played == OCTO_BGM_PLAY_FAIL) {
            vTaskDelay(pdMS_TO_TICKS(400));
        }
        lock_state();
        const bool still = should_run_locked() && !s_reload_tracks;
        const bool advance = still && s_track_count > 0 && played != OCTO_BGM_PLAY_STOP &&
                             (played == OCTO_BGM_PLAY_DONE || s_track_count > 1 || s_shuffle ||
                              s_filter_all);
        if (advance) {
            ESP_LOGI(TAG, "next after %s/%s result=%d", folder, track, (int)played);
            if (s_shuffle) {
                pick_random_locked(s_folder_index, s_track_index);
            } else {
                s_track_index += 1;
                if (s_track_index >= s_track_count) {
                    s_track_index = 0;
                    if (s_filter_all && s_folder_count > 1) {
                        s_folder_index = (s_folder_index + 1) % s_folder_count;
                        load_tracks_locked();
                        skip_empty_folders_locked();
                    }
                }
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

esp_err_t octo_bgm_reserve(void)
{
    if (s_lock == NULL) {
        s_lock = xSemaphoreCreateMutex();
    }
    if (s_events == NULL) {
        s_events = xEventGroupCreate();
        mark_idle(true);
    }
    if (s_chunk == NULL) {
        s_chunk = heap_caps_malloc(OCTO_BGM_CHUNK, MALLOC_CAP_SPIRAM);
    }
    if (s_chunk == NULL) {
        s_chunk = heap_caps_malloc(OCTO_BGM_CHUNK, MALLOC_CAP_DMA);
    }
    if (s_lock == NULL || s_events == NULL || s_chunk == NULL) {
        ESP_LOGE(TAG, "BGM resources unavailable");
        return ESP_ERR_NO_MEM;
    }
    return ESP_OK;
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
    ESP_RETURN_ON_ERROR(octo_bgm_reserve(), TAG, "BGM resources unavailable");
    s_library_present = true;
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

static void cycle_filter_locked(int delta)
{
    if (s_folder_count == 0) {
        return;
    }
    const int options = (int)s_folder_count + 1;
    int current = s_filter_all ? 0 : (int)s_folder_index + 1;
    current = (current + delta) % options;
    if (current < 0) {
        current += options;
    }
    s_filter_all = current == 0;
    if (!s_filter_all) {
        s_folder_index = (size_t)current - 1;
    }
    s_reload_tracks = true;
    s_track_index = 0;
}

void octo_bgm_next_folder(void)
{
    lock_state();
    cycle_filter_locked(1);
    unlock_state();
}

void octo_bgm_prev_folder(void)
{
    lock_state();
    cycle_filter_locked(-1);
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

void octo_bgm_toggle_shuffle(void)
{
    lock_state();
    s_shuffle = !s_shuffle;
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
    out->filter_all = s_filter_all;
    out->shuffle = s_shuffle;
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
