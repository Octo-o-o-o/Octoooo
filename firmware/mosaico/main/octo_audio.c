#include "octo_audio.h"

#include <string.h>

#include "mosaico_board.h"
#include "esp_check.h"
#include "esp_codec_dev.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

/* 目标格式固定 16 kHz / mono / s16le：与网关 audio.begin 声明一致。
 * OCTO_MIC_STEREO_SLOTS 打开时按 TDM 双槽读 32 kHz 立体声再抽 slot0，
 * 用于板子把麦克风挂在非 SLOT0 或者 codec 无法切单槽的兜底路径。 */
#define OCTO_AUDIO_CHUNK 4096
#if CONFIG_OCTO_MIC_STEREO_SLOTS
#define OCTO_AUDIO_MIC_CHANNELS 2
#else
#define OCTO_AUDIO_MIC_CHANNELS 1
#endif
#define OCTO_AUDIO_WIRE_BYTES_PER_MS (OCTO_AUDIO_BYTES_PER_MS * OCTO_AUDIO_MIC_CHANNELS)
#define OCTO_AUDIO_SETTLE_BYTES (OCTO_AUDIO_WIRE_BYTES_PER_MS * 128)

static const char *TAG = "octo_audio";

static esp_codec_dev_handle_t s_mic;
static uint8_t *s_buffer;
static uint8_t *s_wire;
static volatile bool s_recording;
static volatile bool s_stop_requested;
static volatile bool s_cancel_requested;
static bool s_assistant;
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
        .channel = OCTO_AUDIO_MIC_CHANNELS,
        .channel_mask = 0,
        .sample_rate = 16000,
        .mclk_multiple = 0,
    };
    if (esp_codec_dev_open(s_mic, &fs) != ESP_CODEC_DEV_OK) {
        err = ESP_FAIL;
        ESP_LOGE(TAG, "Microphone codec open failed");
    }
    /* 丢弃 codec 打开后的建立瞬态再计入录音：开头近满幅爆音会让网关静音判定失效。
     * Mosaico ES8311 走同一 I2S0 全双工口，沿用 Passport/Tab5 的 128ms 经验值。 */
    for (size_t settle = OCTO_AUDIO_SETTLE_BYTES; err == ESP_OK && settle > 0 && !s_stop_requested;) {
        const int want = (int)(settle < OCTO_AUDIO_CHUNK ? settle : OCTO_AUDIO_CHUNK);
        const int ret = esp_codec_dev_read(s_mic, s_wire, want);
        if (ret != ESP_CODEC_DEV_OK) {
            err = ESP_FAIL;
            ESP_LOGE(TAG, "Microphone settle read failed (%d)", ret);
        }
        settle -= (size_t)want;
    }

    while (err == ESP_OK && !s_stop_requested && s_length < OCTO_AUDIO_CAPACITY) {
        const size_t remaining = OCTO_AUDIO_CAPACITY - s_length;
#if OCTO_AUDIO_MIC_CHANNELS == 2
        const size_t wire_want = (remaining < OCTO_AUDIO_CHUNK ? remaining : OCTO_AUDIO_CHUNK) * 2;
        const int ret = esp_codec_dev_read(s_mic, s_wire, (int)wire_want);
        if (ret == ESP_CODEC_DEV_OK) {
            const int16_t *frames = (const int16_t *)s_wire;
            const size_t samples = wire_want / sizeof(int16_t);
            int16_t *mono = (int16_t *)(s_buffer + s_length);
            for (size_t i = 0; i + 1 < samples; i += 2) {
                *mono++ = frames[i];
            }
            s_length += samples / 2 * sizeof(int16_t);
        } else {
            err = ESP_FAIL;
            ESP_LOGE(TAG, "Microphone read failed (%d)", ret);
        }
#else
        const int want = (int)(remaining < OCTO_AUDIO_CHUNK ? remaining : OCTO_AUDIO_CHUNK);
        const int ret = esp_codec_dev_read(s_mic, s_buffer + s_length, want);
        if (ret == ESP_CODEC_DEV_OK) {
            s_length += (size_t)want;
        } else {
            err = ESP_FAIL;
            ESP_LOGE(TAG, "Microphone read failed (%d)", ret);
        }
#endif
    }
    esp_codec_dev_close(s_mic);

    const bool cancelled = s_cancel_requested;
    s_recording = false;
    const uint32_t duration_ms = (uint32_t)(s_length / OCTO_AUDIO_BYTES_PER_MS);
    ESP_LOGI(TAG, "Recording finished: %u bytes, %lu ms, full=%d, cancelled=%d, err=%s", (unsigned int)s_length,
             (unsigned long)duration_ms, s_length >= OCTO_AUDIO_CAPACITY, cancelled, esp_err_to_name(err));
    if (s_done_cb != NULL && !cancelled) {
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
    if (s_wire == NULL) {
        s_wire = heap_caps_malloc(OCTO_AUDIO_CHUNK * OCTO_AUDIO_MIC_CHANNELS, MALLOC_CAP_INTERNAL);
        if (s_wire == NULL) {
            ESP_LOGE(TAG, "Could not allocate the wire buffer");
            return ESP_ERR_NO_MEM;
        }
    }
    if (s_mic == NULL) {
        mosaico_audio_t audio;
        if (mosaico_board_audio(&audio) != ESP_OK || audio.mic == NULL) {
            ESP_LOGE(TAG, "Microphone codec handle unavailable");
            return ESP_FAIL;
        }
        s_mic = audio.mic;
    }
    return ESP_OK;
}

static esp_err_t start_recording(const char *activity_id, bool assistant, bool discard)
{
    if (s_recording) {
        return ESP_ERR_INVALID_STATE;
    }
    if (octo_audio_init() != ESP_OK) {
        return ESP_FAIL;
    }
    s_length = 0;
    s_stop_requested = false;
    s_cancel_requested = discard;
    s_assistant = assistant;
    strlcpy(s_activity_id, activity_id != NULL ? activity_id : "", sizeof(s_activity_id));
    s_recording = true;
    if (xTaskCreate(record_task, "octo_audio", 8192, NULL, 5, NULL) != pdPASS) {
        s_recording = false;
        return ESP_ERR_NO_MEM;
    }
    return ESP_OK;
}

esp_err_t octo_audio_start(const char *activity_id)
{
    return start_recording(activity_id, false, false);
}

esp_err_t octo_audio_start_assistant(void)
{
    return start_recording(NULL, true, false);
}

esp_err_t octo_audio_probe(void)
{
    /* Discard even on timeout or codec failure: diagnostics never upload. */
    return start_recording(NULL, false, true);
}

void octo_audio_stop(void)
{
    if (s_recording) {
        s_stop_requested = true;
    }
}

void octo_audio_cancel(void)
{
    if (s_recording) {
        s_cancel_requested = true;
        s_stop_requested = true;
    }
}

bool octo_audio_is_recording(void)
{
    return s_recording;
}

bool octo_audio_is_assistant(void)
{
    return s_assistant;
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
