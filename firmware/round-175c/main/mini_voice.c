/* Board microphone -> bounded, volatile PCM -> USB companion. No network identity here. */
#include "mini_voice.h"
#include "mini_protocol.h"
#include "mini_voice_codec.h"
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include "bsp/esp-bsp.h"
#include "esp_codec_dev.h"
#include "esp_heap_caps.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "mbedtls/base64.h"

#define CAPACITY 1024u
#define MAX_BYTES (16000u * 2u * 180u)
static atomic_uint flags, epoch, deadline, sequence, capture_id;
static atomic_bool busy, held, cancelled;
static atomic_int meter;
static TaskHandle_t task;
static mini_voice_emit_t output;
static uint8_t *pcm;
static bool visible(uint32_t generation) {
    return generation == atomic_load(&epoch) && !atomic_load(&cancelled) &&
        (int32_t)(atomic_load(&deadline) - (uint32_t)(esp_timer_get_time() / 1000)) > 0;
}
static void event(const char *type, uint32_t id, uint32_t generation) {
    char line[160]; snprintf(line, sizeof(line), "ANYVIA {\"type\":\"%s\",\"id\":%lu,\"epoch\":%lu}\n",
        type, (unsigned long)id, (unsigned long)generation); output(line);
}
static void record_task(void *unused) {
    (void)unused;
    esp_codec_dev_handle_t mic = NULL;
    for (;;) {
        ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
        const uint32_t generation = atomic_load(&epoch), id = atomic_load(&capture_id);
        size_t length = 0;
        uint32_t crc=mini_crc32_init();
        unsigned chunk_sequence=0;
        char line[1664], encoded[1369];
        int peak = 0;
        int64_t last_level = 0;
        if (!mic) mic = bsp_audio_codec_microphone_init();
        esp_codec_dev_sample_info_t fs = {.sample_rate=16000, .channel=1, .bits_per_sample=16};
        bool ok = mic && esp_codec_dev_open(mic, &fs) == ESP_CODEC_DEV_OK;
        if (ok) {
            esp_codec_dev_set_in_gain(mic, 24.0f);
            /* Discard the codec's opening transient, as on the Tab5 microphone path. */
            for (int n=0; ok && n<4; ++n) ok = esp_codec_dev_read(mic, pcm, 1024) == ESP_CODEC_DEV_OK;
            snprintf(line,sizeof(line),"ANYVIA {\"type\":\"voice_pcm_begin\",\"id\":%lu,\"epoch\":%lu,\"streaming\":true,\"max_bytes\":%u,\"sample_rate\":16000,\"channels\":1}\n",
                (unsigned long)id,(unsigned long)generation,MAX_BYTES);
            if(ok) ok=output(line);
            while (ok && atomic_load(&held) && visible(generation) && length < MAX_BYTES) {
                size_t chunk = MAX_BYTES-length < CAPACITY ? MAX_BYTES-length : CAPACITY;
                ok = esp_codec_dev_read(mic, pcm, chunk) == ESP_CODEC_DEV_OK;
                if (ok) {
                    int level=0;
                    unsigned energy=0;
                    for(size_t i=0;i<chunk;i+=2) {
                        const int value=abs((int)(int16_t)((uint16_t)pcm[i]|((uint16_t)pcm[i+1]<<8)));
                        if(value>level)level=value;
                        energy+=(unsigned)value;
                    }
                    if(level>peak)peak=level;
                    int volume=(int)(energy/(chunk/2)*100/350);
                    atomic_store(&meter,volume>100?100:volume);
                    crc=mini_crc32_update(crc,pcm,chunk);
                    size_t encoded_length=0;
                    ok=mini_voice_encode(pcm,chunk,encoded,sizeof(encoded),&encoded_length);
                    if(ok) {
                        encoded[encoded_length]=0;
                        snprintf(line,sizeof(line),"ANYVIA {\"type\":\"voice_pcm_chunk\",\"id\":%lu,\"epoch\":%lu,\"seq\":%u,\"data\":\"%s\"}\n",
                            (unsigned long)id,(unsigned long)generation,chunk_sequence++,encoded);
                        ok=output(line);
                    }
                    length+=chunk;
                    const int64_t now=esp_timer_get_time();
                    if(now-last_level>=500000) {
                        char line[192];snprintf(line,sizeof(line),"ANYVIA {\"type\":\"voice_level\",\"id\":%lu,\"epoch\":%lu,\"bytes\":%u,\"peak\":%d}\n",
                            (unsigned long)id,(unsigned long)generation,(unsigned)length,level);
                        output(line);last_level=now;
                    }
                }
            }
            esp_codec_dev_close(mic);
        }
        atomic_store(&held, false);
        char diagnostic[224];snprintf(diagnostic,sizeof(diagnostic),"ANYVIA {\"type\":\"voice_capture\",\"id\":%lu,\"epoch\":%lu,\"bytes\":%u,\"peak\":%d,\"codec_ok\":%s,\"lease_valid\":%s}\n",
            (unsigned long)id,(unsigned long)generation,(unsigned)length,peak,ok?"true":"false",visible(generation)?"true":"false");output(diagnostic);
        if (!ok || !visible(generation) || length < 8000) {
            event(ok && !visible(generation) ? "voice_cancelled" : "voice_error", id, generation);
        } else {
            if (ok && visible(generation)) {
                snprintf(line, sizeof(line), "ANYVIA {\"type\":\"voice_pcm_end\",\"id\":%lu,\"epoch\":%lu,\"bytes\":%u,\"crc32\":%lu}\n",
                    (unsigned long)id, (unsigned long)generation, (unsigned)length, (unsigned long)mini_crc32_final(crc));
                output(line);
            } else event("voice_cancelled", id, generation);
            memset(encoded, 0, sizeof(encoded));
        }
        memset(pcm, 0, CAPACITY);
        atomic_store(&meter,0);
        atomic_store(&busy, false);
    }
}
bool mini_voice_init(mini_voice_emit_t emit) {
    output=emit; pcm=heap_caps_calloc(1,CAPACITY,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
    return pcm && xTaskCreate(record_task,"round_mic",8192,NULL,4,&task)==pdPASS;
}
void mini_voice_frame(uint16_t f, uint32_t e, uint32_t d, uint32_t seq) {
    atomic_store(&epoch,e); atomic_store(&deadline,d); atomic_store(&sequence,seq); atomic_store(&flags,f);
}
void mini_voice_invalidate(void) {
    atomic_store(&cancelled,true); atomic_store(&held,false); atomic_store(&deadline,0); atomic_store(&flags,0);
}
bool mini_voice_press(void) {
    if (!task || !(atomic_load(&flags)&MINI_VOICE_RECORD_FLAG) ||
        (int32_t)(atomic_load(&deadline)-(uint32_t)(esp_timer_get_time()/1000))<=0) return false;
    bool expected=false; if (!atomic_compare_exchange_strong(&busy,&expected,true)) return false;
    atomic_store(&cancelled,false); atomic_store(&held,true);
    const uint32_t id=atomic_fetch_add(&capture_id,1)+1;
    event("voice_start",id,atomic_load(&epoch)); xTaskNotifyGive(task); return true;
}
void mini_voice_release(void) { atomic_store(&held,false); }
int mini_voice_level(void) {
    int level=(int)(sqrtf((float)atomic_load(&meter)/100.0f)*180.0f);
    return level>100?100:level;
}
bool mini_voice_recording(void) { return atomic_load(&busy)&&atomic_load(&held); }
bool mini_voice_navigate(bool next) {
    if(atomic_load(&busy)||(int32_t)(atomic_load(&deadline)-(uint32_t)(esp_timer_get_time()/1000))<=0)return false;
    char line[144];snprintf(line,sizeof(line),"ANYVIA {\"type\":\"%s\",\"epoch\":%lu,\"seq\":%lu}\n",next?"next":"previous",(unsigned long)atomic_load(&epoch),(unsigned long)atomic_load(&sequence));return output(line);
}
bool mini_voice_send(void) {
    if (!(atomic_load(&flags)&MINI_VOICE_SEND_FLAG) || atomic_load(&busy) ||
        (int32_t)(atomic_load(&deadline)-(uint32_t)(esp_timer_get_time()/1000))<=0) return false;
    char line[160]; snprintf(line,sizeof(line),"ANYVIA {\"type\":\"voice_send\",\"epoch\":%lu,\"seq\":%lu}\n",
        (unsigned long)atomic_load(&epoch),(unsigned long)atomic_load(&sequence)); return output(line);
}
