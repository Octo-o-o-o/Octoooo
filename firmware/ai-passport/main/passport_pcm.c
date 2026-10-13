#include "passport_pcm.h"
#include "bsp_audio.h"
#include <stdatomic.h>

static atomic_bool cancelled;
static size_t written;
static bool open;

esp_err_t passport_pcm_begin(uint32_t hz) {
    if (hz != 16000 && hz != 24000) return ESP_ERR_NOT_SUPPORTED;
    passport_pcm_cancel();
    atomic_store(&cancelled, false);
    written = 0;
    esp_err_t error = bsp_audio_init();
    if (error != ESP_OK) return error;
    error = bsp_audio_set_format(hz, 16, 1);
    if (error != ESP_OK) {
        bsp_audio_suspend();
        return error;
    }
    open = true;
    return ESP_OK;
}

esp_err_t passport_pcm_write(const void *pcm, size_t bytes) {
    if (!open || atomic_load(&cancelled) || pcm == NULL || bytes == 0 || bytes > PASSPORT_PCM_CHUNK) return ESP_ERR_INVALID_ARG;
    if (written + bytes > PASSPORT_PCM_MAX_BYTES) {
        passport_pcm_cancel();
        return ESP_ERR_NO_MEM;
    }
    esp_err_t error = bsp_audio_write(pcm, bytes);
    if (error == ESP_OK) written += bytes;
    return error;
}

void passport_pcm_cancel(void) {
    atomic_store(&cancelled, true);
    if (open) bsp_audio_suspend();
    open = false;
}
