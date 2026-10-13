#include "octo_chime.h"

#include "octo_audio.h"
#include "octo_bgm.h"
#include "octo_sd.h"

#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "bsp/esp-bsp.h"
#include "esp_codec_dev.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "freertos/task.h"

#define OCTO_CHIME_CHUNK 4096
#define OCTO_CHIME_PLAY_BIT BIT0
#define OCTO_CHIME_MAX_BYTES (OCTO_CHIME_SAMPLE_RATE * 2 * OCTO_CHIME_MAX_MS / 1000)

static const char *TAG = "octo_chime";

static EventGroupHandle_t s_events;
static uint8_t *s_chunk;
static bool s_started;
static bool s_playing;

static bool read_u16(FILE *file, uint16_t *value)
{
    return fread(value, 1, sizeof(*value), file) == sizeof(*value);
}

static bool read_u32(FILE *file, uint32_t *value)
{
    return fread(value, 1, sizeof(*value), file) == sizeof(*value);
}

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
            uint16_t block_align = 0;
            if (size < 16 || !read_u16(file, &format) || !read_u16(file, channels) ||
                !read_u32(file, &rate) || fseek(file, 4, SEEK_CUR) != 0 ||
                !read_u16(file, &block_align) || !read_u16(file, &bits)) {
                return false;
            }
            have_fmt = format == 1 && bits == OCTO_CHIME_BITS && rate == OCTO_CHIME_SAMPLE_RATE &&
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

static void play_notify(void)
{
    if (octo_audio_is_recording()) {
        return;
    }

    FILE *file = fopen(OCTO_CHIME_PATH, "rb");
    if (file == NULL) {
        ESP_LOGW(TAG, "Notify WAV missing");
        return;
    }

    uint16_t channels = 0;
    uint32_t data_bytes = 0;
    if (!parse_wav_header(file, &channels, &data_bytes)) {
        ESP_LOGW(TAG, "Unsupported notify WAV");
        fclose(file);
        return;
    }
    if (data_bytes > OCTO_CHIME_MAX_BYTES) {
        data_bytes = OCTO_CHIME_MAX_BYTES;
    }

    octo_bgm_on_hold(true);
    if (!octo_bgm_wait_idle(400)) {
        octo_bgm_on_hold(false);
        fclose(file);
        ESP_LOGW(TAG, "Could not pause background music for chime");
        return;
    }

    if (bsp_audio_init(NULL) != ESP_OK) {
        octo_bgm_on_hold(false);
        fclose(file);
        return;
    }
    esp_codec_dev_handle_t speaker = bsp_audio_codec_speaker_init();
    if (speaker == NULL) {
        octo_bgm_on_hold(false);
        fclose(file);
        return;
    }

    (void)bsp_feature_enable(BSP_FEATURE_SPEAKER, true);
    esp_codec_dev_sample_info_t fs = {
        .bits_per_sample = OCTO_CHIME_BITS,
        .channel = 1,
        .channel_mask = 0,
        .sample_rate = OCTO_CHIME_SAMPLE_RATE,
        .mclk_multiple = 0,
    };
    if (esp_codec_dev_open(speaker, &fs) != ESP_CODEC_DEV_OK) {
        (void)bsp_feature_enable(BSP_FEATURE_SPEAKER, false);
        octo_bgm_on_hold(false);
        fclose(file);
        return;
    }
    (void)esp_codec_dev_set_out_vol(speaker, OCTO_CHIME_VOLUME);

    uint32_t remain = data_bytes;
    while (remain > 0 && !octo_audio_is_recording()) {
        const size_t want = remain < OCTO_CHIME_CHUNK ? remain : OCTO_CHIME_CHUNK;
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
        if (esp_codec_dev_write(speaker, (void *)out, (int)out_len) != ESP_CODEC_DEV_OK) {
            break;
        }
    }

    (void)esp_codec_dev_close(speaker);
    (void)bsp_feature_enable(BSP_FEATURE_SPEAKER, false);
    fclose(file);
    octo_bgm_on_hold(false);
}

static void chime_task(void *argument)
{
    (void)argument;
    while (true) {
        xEventGroupWaitBits(s_events, OCTO_CHIME_PLAY_BIT, pdTRUE, pdTRUE, portMAX_DELAY);
        s_playing = true;
        play_notify();
        s_playing = false;
    }
}

esp_err_t octo_chime_start(void)
{
    if (s_started) {
        return ESP_OK;
    }
    if (octo_sd_mount() != ESP_OK || !octo_sd_file_exists(OCTO_CHIME_PATH)) {
        ESP_LOGI(TAG, "No notify.wav, chime disabled");
        return ESP_ERR_NOT_FOUND;
    }

    s_events = xEventGroupCreate();
    s_chunk = heap_caps_malloc(OCTO_CHIME_CHUNK, MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL);
    if (s_events == NULL || s_chunk == NULL) {
        return ESP_ERR_NO_MEM;
    }
    if (xTaskCreate(chime_task, "octo_chime", 6144, NULL, 5, NULL) != pdPASS) {
        return ESP_ERR_NO_MEM;
    }
    s_started = true;
    ESP_LOGI(TAG, "Chime ready %s", OCTO_CHIME_PATH);
    return ESP_OK;
}

bool octo_chime_available(void)
{
    return s_started;
}

void octo_chime_play(void)
{
    if (!s_started || s_events == NULL || s_playing || octo_audio_is_recording()) {
        return;
    }
    xEventGroupSetBits(s_events, OCTO_CHIME_PLAY_BIT);
}
