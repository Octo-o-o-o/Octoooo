#include "passport_pcm.h"
#include "bsp_audio.h"
#include "octo_sound.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include <stdatomic.h>

static atomic_bool cancelled;
static size_t written;
static bool open;
static SemaphoreHandle_t codec_lock;
static StaticSemaphore_t codec_storage;
static portMUX_TYPE init_lock = portMUX_INITIALIZER_UNLOCKED;

static void take_codec(void) {
    portENTER_CRITICAL(&init_lock);
    if (codec_lock == NULL) codec_lock = xSemaphoreCreateMutexStatic(&codec_storage);
    portEXIT_CRITICAL(&init_lock);
    xSemaphoreTake(codec_lock, portMAX_DELAY);
}
static void close_codec(void) {
    if (open) bsp_audio_suspend();
    open = false;
}
esp_err_t passport_pcm_begin(uint32_t hz) {
    if (hz != 16000 && hz != 24000) return ESP_ERR_NOT_SUPPORTED;
    take_codec();
    close_codec();
    if (octo_sound_mic_busy() || octo_sound_is_playing()) {
        xSemaphoreGive(codec_lock);
        return ESP_ERR_INVALID_STATE;
    }
    atomic_store(&cancelled, false);
    written = 0;
    esp_err_t error = bsp_audio_init();
    if (error == ESP_OK) error = bsp_audio_set_format(hz, 16, 1);
    if (error == ESP_OK) bsp_audio_set_volume(55);
    if (error == ESP_OK) open = true;
    else bsp_audio_suspend();
    xSemaphoreGive(codec_lock);
    return error;
}
esp_err_t passport_pcm_write(const void *pcm, size_t bytes) {
    take_codec();
    esp_err_t error = ESP_ERR_INVALID_ARG;
    if (open && !atomic_load(&cancelled) && !octo_sound_mic_busy() && !octo_sound_is_playing() && pcm != NULL && bytes > 0 && bytes <= PASSPORT_PCM_CHUNK) {
        if (written + bytes > PASSPORT_PCM_MAX_BYTES) {
            close_codec();
            error = ESP_ERR_NO_MEM;
        } else {
            error = bsp_audio_write(pcm, bytes);
            if (error == ESP_OK) written += bytes;
        }
    }
    xSemaphoreGive(codec_lock);
    return error;
}
void passport_pcm_cancel(void) {
    atomic_store(&cancelled, true);
    take_codec();
    close_codec();
    xSemaphoreGive(codec_lock);
}
