#include "octo_speech.h"

#include "octo_audio.h"
#include "octo_bgm.h"

#include "bsp/esp-bsp.h"
#include "esp_codec_dev.h"

static esp_codec_dev_handle_t s_speaker;
static size_t s_written;
static bool s_cancelled;
static bool s_open;

esp_err_t octo_speech_begin(uint32_t sample_rate, uint8_t channels) {
    if (sample_rate != 24000 && sample_rate != 48000) return ESP_ERR_NOT_SUPPORTED;
    if (channels != 1) return ESP_ERR_NOT_SUPPORTED;
    if (octo_audio_is_recording()) return ESP_ERR_INVALID_STATE;
    octo_speech_end();
    s_cancelled = false;
    s_written = 0;
    octo_bgm_on_hold(true);
    if (!octo_bgm_wait_idle(400)) {
        octo_bgm_on_hold(false);
        return ESP_ERR_TIMEOUT;
    }
    if (bsp_audio_init(NULL) != ESP_OK) {
        octo_bgm_on_hold(false);
        return ESP_FAIL;
    }
    s_speaker = bsp_audio_codec_speaker_init();
    if (s_speaker == NULL) {
        octo_bgm_on_hold(false);
        return ESP_FAIL;
    }
    (void)bsp_feature_enable(BSP_FEATURE_SPEAKER, true);
    esp_codec_dev_sample_info_t format = {
        .bits_per_sample = 16,
        .channel = 1,
        .channel_mask = 0,
        .sample_rate = sample_rate,
        .mclk_multiple = 0,
    };
    if (esp_codec_dev_open(s_speaker, &format) != ESP_CODEC_DEV_OK) {
        octo_speech_end();
        return ESP_FAIL;
    }
    s_open = true;
    return ESP_OK;
}

esp_err_t octo_speech_write(const uint8_t *pcm, size_t bytes) {
    if (!s_open || s_cancelled || pcm == NULL || bytes == 0 || bytes > OCTO_SPEECH_CHUNK) return ESP_ERR_INVALID_ARG;
    if (s_written + bytes > OCTO_SPEECH_MAX_BYTES) {
        octo_speech_cancel();
        return ESP_ERR_NO_MEM;
    }
    if (esp_codec_dev_write(s_speaker, (void *)pcm, (int)bytes) != ESP_CODEC_DEV_OK) return ESP_FAIL;
    s_written += bytes;
    return ESP_OK;
}

void octo_speech_cancel(void) {
    s_cancelled = true;
    octo_speech_end();
}

void octo_speech_end(void) {
    if (s_speaker != NULL) {
        if (s_open) esp_codec_dev_close(s_speaker);
        (void)bsp_feature_enable(BSP_FEATURE_SPEAKER, false);
        s_speaker = NULL;
    }
    s_open = false;
    octo_bgm_on_hold(false);
}
