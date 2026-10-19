#include "octo_sound.h"
#include "octo_adpcm.h"
#include "passport_pcm.h"
#include "passport_speech.h"
#include "bsp_audio.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/stream_buffer.h"
#include "freertos/task.h"
#include <stdatomic.h>
#include <stdint.h>

extern const uint8_t wake_start[] asm("_binary_wake_musicbox_adpcm_start");
extern const uint8_t wake_end[] asm("_binary_wake_musicbox_adpcm_end");
static TaskHandle_t sound_task;
static atomic_bool cancelled, playing;
static atomic_uint completed;
static atomic_bool mic_requested, mic_pending, mic_active, mic_streaming, mic_overflow;
static atomic_int mic_level = -1;
static atomic_uint mic_captured;
/* 静态存储：不在 C3 小堆上分配，也不随每轮录音产生碎片。 */
static StaticStreamBuffer_t mic_stream_struct;
static uint8_t mic_stream_storage[OCTO_SOUND_STREAM_BYTES + 1];
static StreamBufferHandle_t mic_stream;

static void sound_worker(void *ctx)
{
    (void)ctx;
    bool initialized = false, failed = false;
    for (;;) {
        ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
        if (atomic_exchange(&mic_pending,false)) {
            passport_pcm_cancel();
            atomic_store(&mic_active,true);
            esp_err_t mic_error = bsp_audio_init();
            if (mic_error == ESP_OK) { initialized = true; mic_error = bsp_audio_set_format(16000,16,1); }
            bsp_audio_set_volume(0);
            int16_t input[512]; unsigned samples=0, max_level=0, min_level=100, settle=OCTO_SOUND_MIC_SETTLE_BLOCKS;
            int64_t mic_started=esp_timer_get_time();
            const bool streaming = atomic_load(&mic_streaming);
            while (mic_error == ESP_OK && atomic_load(&mic_requested) && esp_timer_get_time()-mic_started<181000000LL) {
                mic_error=bsp_audio_read(input,sizeof(input));
                if(mic_error!=ESP_OK) break;
                /* ES8311 打开后前约 80ms 有接近满幅的建立瞬态：不上传、不计入音量，避免静音判定和识别被它污染。 */
                if(settle>0){--settle;continue;}
                if (streaming && mic_stream != NULL) {
                    size_t written = xStreamBufferSend(mic_stream, input, sizeof(input), 0);
                    atomic_fetch_add(&mic_captured, (unsigned)sizeof(input));
                    if (written < sizeof(input)) atomic_store(&mic_overflow, true);
                }
                int sum=0;for(unsigned i=0;i<512;++i) sum+=input[i];
                int mean=sum/512;unsigned energy=0;
                for(unsigned i=0;i<512;++i){int v=input[i]-mean;energy+=v<0?-v:v;}
                unsigned level=energy/512*100/1800;if(level>100)level=100;
                atomic_store(&mic_level,(int)level);if(level>max_level)max_level=level;if(level<min_level)min_level=level;samples+=512;
            }
            if(initialized) bsp_audio_suspend();
            atomic_store(&mic_requested,false);atomic_store(&mic_level,mic_error==ESP_OK?0:-2);
            atomic_store(&mic_active,false);
            ESP_LOGI("passport_sound","mic meter end samples=%u max=%u result=%s",samples,max_level,esp_err_to_name(mic_error));
            ESP_LOGI("passport_sound","mic meter range min=%u max=%u stream=%d overflow=%d",min_level,max_level,
                     streaming,atomic_load(&mic_overflow));
            continue;
        }
        if (failed) { atomic_store(&playing, false); continue; }
        passport_speech_cancel();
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
    mic_stream = xStreamBufferCreateStatic(OCTO_SOUND_STREAM_BYTES, 1, mic_stream_storage, &mic_stream_struct);
    if (xTaskCreate(sound_worker, "passport_sound", 6144, NULL, 6, &sound_task) != pdPASS)
        sound_task = NULL;
}
void octo_sound_play(void)
{
    bool expected = false;
    if (!sound_task || atomic_load(&mic_requested) || !atomic_compare_exchange_strong(&playing, &expected, true)) return;
    atomic_store(&cancelled, false);
    xTaskNotifyGive(sound_task);
}
void octo_sound_stop(void) { atomic_store(&cancelled, true); }

bool octo_sound_is_playing(void) { return atomic_load(&playing); }
uint32_t octo_sound_completed(void) { return atomic_load(&completed); }

static void mic_request(bool streaming)
{
    atomic_store(&cancelled,true);atomic_store(&mic_level,-1);
    if(!sound_task){atomic_store(&mic_level,-2);return;}
    atomic_store(&mic_streaming,streaming);
    atomic_store(&mic_requested,true);passport_speech_cancel();atomic_store(&mic_pending,true);xTaskNotifyGive(sound_task);
}
void octo_sound_mic_start(void) { mic_request(false); }
bool octo_sound_mic_start_stream(void)
{
    /* 仍在收尾上一轮时不重置缓冲，避免与写端竞争。 */
    if (mic_stream == NULL || octo_sound_mic_busy()) return false;
    xStreamBufferReset(mic_stream);
    atomic_store(&mic_overflow,false);atomic_store(&mic_captured,0);
    mic_request(true);
    return true;
}
void octo_sound_mic_stop(void) { atomic_store(&mic_requested,false); }
int octo_sound_mic_level(void) { return atomic_load(&mic_level); }
size_t octo_sound_mic_read(uint8_t *out, size_t capacity, uint32_t timeout_ms)
{
    if (mic_stream == NULL) return 0;
    return xStreamBufferReceive(mic_stream, out, capacity, pdMS_TO_TICKS(timeout_ms));
}
bool octo_sound_mic_busy(void)
{
    return atomic_load(&mic_requested) || atomic_load(&mic_pending) || atomic_load(&mic_active);
}
bool octo_sound_mic_overflowed(void) { return atomic_load(&mic_overflow); }
uint32_t octo_sound_mic_captured_bytes(void) { return atomic_load(&mic_captured); }
