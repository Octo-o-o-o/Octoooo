#include "octo_audio.h"

#include <string.h>

#include "bsp/esp-bsp.h"
#include "octo_bgm.h"
#include "esp_check.h"
#include "esp_codec_dev.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#define OCTO_AUDIO_CHUNK 4096
#define OCTO_AUDIO_BYTES_PER_MS 32

static const char *TAG = "octo_audio";

static esp_codec_dev_handle_t s_mic;
static uint8_t *s_buffer;
static volatile bool s_recording;
static volatile bool s_stop_requested;
static size_t s_length;
static char s_activity_id[37];
static octo_audio_done_cb_t s_done_cb;
static void *s_done_ctx;

static void record_task(void *argument)
{
    (void)argument;
    esp_err_t err = ESP_OK;

    esp_codec_dev_set_in_gain(s_mic, 24.0f);
    esp_codec_dev_sample_info_t fs = {
        .bits_per_sample = 16,
        .channel = 1,
        .channel_mask = 0,
        .sample_rate = 16000,
        .mclk_multiple = 0,
    };
    if (esp_codec_dev_open(s_mic, &fs) != ESP_CODEC_DEV_OK) {
        err = ESP_FAIL;
        ESP_LOGE(TAG, "Microphone codec open failed");
    }

    while (err == ESP_OK && !s_stop_requested && s_length < OCTO_AUDIO_CAPACITY) {
        const size_t remaining = OCTO_AUDIO_CAPACITY - s_length;
        const int want = (int)(remaining < OCTO_AUDIO_CHUNK ? remaining : OCTO_AUDIO_CHUNK);
        const int got = esp_codec_dev_read(s_mic, s_buffer + s_length, want);
        if (got > 0) {
            s_length += (size_t)got;
        } else if (got < 0) {
            err = ESP_FAIL;
            ESP_LOGE(TAG, "Microphone read failed (%d)", got);
        }
    }
    esp_codec_dev_close(s_mic);

    s_recording = false;
    octo_bgm_on_recording(false);
    const uint32_t duration_ms = (uint32_t)(s_length / OCTO_AUDIO_BYTES_PER_MS);
    ESP_LOGI(TAG, "Recording finished: %u bytes, %lu ms, err=%s", (unsigned int)s_length,
             (unsigned long)duration_ms, esp_err_to_name(err));
    if (s_done_cb != NULL) {
        s_done_cb(s_buffer, s_length, duration_ms, err, s_done_ctx);
    }
    vTaskDelete(NULL);
}

esp_err_t octo_audio_init(void)
{
    if (s_buffer == NULL) {
        s_buffer = heap_caps_malloc(OCTO_AUDIO_CAPACITY, MALLOC_CAP_SPIRAM);
        if (s_buffer == NULL) {
            ESP_LOGE(TAG, "Could not allocate the PCM buffer in PSRAM");
            return ESP_ERR_NO_MEM;
        }
    }
    if (s_mic == NULL) {
        ESP_RETURN_ON_ERROR(bsp_audio_init(NULL), TAG, "I2S audio init failed");
        s_mic = bsp_audio_codec_microphone_init();
        if (s_mic == NULL) {
            ESP_LOGE(TAG, "Microphone codec init failed");
            return ESP_FAIL;
        }
    }
    return ESP_OK;
}

esp_err_t octo_audio_start(const char *activity_id)
{
    if (s_recording) {
        return ESP_ERR_INVALID_STATE;
    }
    octo_bgm_on_recording(true);
    if (!octo_bgm_wait_idle(400)) {
        octo_bgm_on_recording(false);
        ESP_LOGW(TAG, "Could not pause background music before recording");
        return ESP_ERR_TIMEOUT;
    }
    if (octo_audio_init() != ESP_OK) {
        octo_bgm_on_recording(false);
        return ESP_FAIL;
    }
    s_length = 0;
    s_stop_requested = false;
    strlcpy(s_activity_id, activity_id != NULL ? activity_id : "", sizeof(s_activity_id));
    s_recording = true;
    if (xTaskCreate(record_task, "octo_audio", 8192, NULL, 5, NULL) != pdPASS) {
        s_recording = false;
        octo_bgm_on_recording(false);
        return ESP_ERR_NO_MEM;
    }
    return ESP_OK;
}

void octo_audio_stop(void)
{
    if (s_recording) {
        s_stop_requested = true;
    }
}

bool octo_audio_is_recording(void)
{
    return s_recording;
}

const uint8_t *octo_audio_last_buffer(void)
{
    return s_buffer;
}

size_t octo_audio_last_len(void)
{
    return s_recording ? 0 : s_length;
}

const char *octo_audio_activity_id(void)
{
    return s_activity_id;
}

void octo_audio_set_done_cb(octo_audio_done_cb_t cb, void *ctx)
{
    s_done_cb = cb;
    s_done_ctx = ctx;
}
