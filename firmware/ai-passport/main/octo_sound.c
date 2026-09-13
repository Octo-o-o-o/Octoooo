#include "octo_sound.h"
#include "octo_adpcm.h"
#include "bsp_audio.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <stdatomic.h>
#include <stdint.h>

extern const uint8_t wake_start[] asm("_binary_wake_musicbox_adpcm_start");
extern const uint8_t wake_end[] asm("_binary_wake_musicbox_adpcm_end");
static TaskHandle_t sound_task;
static atomic_bool cancelled, playing;
static atomic_uint completed;

static void sound_worker(void *ctx)
{
    (void)ctx;
    bool initialized = false, failed = false;
    for (;;) {
        ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
        if (failed) { atomic_store(&playing, false); continue; }
        esp_err_t error = ESP_OK;
        if (!initialized) {
            error = bsp_audio_init();
            initialized = error == ESP_OK;
        }
        if (error == ESP_OK) error = bsp_audio_set_format(16000, 16, 1);
        if (error == ESP_OK) bsp_audio_set_volume(55);
        size_t bytes = 0, total = wake_end - wake_start;
        octo_adpcm_state_t decoder = {0};
        int16_t pcm[512];
        int64_t started = esp_timer_get_time();
        ESP_LOGI("passport_sound", "wake start bytes=%u", (unsigned)total);
        while (error == ESP_OK && bytes < total && !atomic_load(&cancelled)) {
            size_t chunk = total - bytes;
            if (chunk > 256) chunk = 256;
            for (size_t i = 0; i < chunk; ++i) {
                uint8_t packed = wake_start[bytes + i];
                pcm[2*i] = octo_adpcm_decode(&decoder, packed & 15);
                pcm[2*i+1] = octo_adpcm_decode(&decoder, packed >> 4);
            }
            error = bsp_audio_write(pcm, chunk * 4);
            if (error == ESP_OK) bytes += chunk;
        }
        if (initialized) {
            bsp_audio_set_volume(0);
            esp_err_t closed = bsp_audio_suspend();
            if (error == ESP_OK) error = closed;
        }
        failed = error != ESP_OK;
        ESP_LOGI("passport_sound", "wake end bytes=%u cancelled=%d result=%s elapsed_ms=%lld",
                 (unsigned)bytes, atomic_load(&cancelled), esp_err_to_name(error),
                 (long long)((esp_timer_get_time()-started)/1000));
        if (error == ESP_OK && bytes == total && !atomic_load(&cancelled)) atomic_fetch_add(&completed, 1);
        atomic_store(&playing, false);
    }
}

void octo_sound_start(void)
{
    if (xTaskCreate(sound_worker, "passport_sound", 6144, NULL, 6, &sound_task) != pdPASS)
        sound_task = NULL;
}
void octo_sound_play(void)
{
    bool expected = false;
    if (!sound_task || !atomic_compare_exchange_strong(&playing, &expected, true)) return;
    atomic_store(&cancelled, false);
    xTaskNotifyGive(sound_task);
}
void octo_sound_stop(void) { atomic_store(&cancelled, true); }

bool octo_sound_is_playing(void) { return atomic_load(&playing); }
uint32_t octo_sound_completed(void) { return atomic_load(&completed); }
