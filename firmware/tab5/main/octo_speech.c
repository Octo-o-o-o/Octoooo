#include "octo_speech.h"
#include <string.h>
#include <stdatomic.h>
#include "cJSON.h"

#include "octo_audio.h"
#include "octo_bgm.h"
#include "presentation_http_esp.h"
#include "presentation_pull.h"
#include "presentation_result_esp.h"

#include "bsp/esp-bsp.h"
#include "esp_codec_dev.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

#include <string.h>

static SemaphoreHandle_t s_codec;
static esp_codec_dev_handle_t s_speaker;
static size_t s_written;
static atomic_bool s_cancelled;
static atomic_bool s_ui_muted = true;
static atomic_uint s_epoch;
static unsigned s_pending_epoch;
static int s_assigned, s_device_generation, s_result_revision;
static bool s_open;

static void codec_ensure(void) {
    if (s_codec == NULL) s_codec = xSemaphoreCreateMutex();
}

static void codec_close_locked(void) {
    if (s_speaker != NULL) {
        if (s_open) esp_codec_dev_close(s_speaker);
        (void)bsp_feature_enable(BSP_FEATURE_SPEAKER, false);
        s_speaker = NULL;
    }
    s_open = false;
    octo_bgm_on_hold(false);
}

esp_err_t octo_speech_begin(uint32_t sample_rate, uint8_t channels) {
    if (sample_rate != 24000 && sample_rate != 48000) return ESP_ERR_NOT_SUPPORTED;
    if (channels != 1) return ESP_ERR_NOT_SUPPORTED;
    if (octo_audio_is_recording()) return ESP_ERR_INVALID_STATE;
    codec_ensure();
    if (s_codec == NULL || xSemaphoreTake(s_codec, pdMS_TO_TICKS(200)) != pdTRUE) return ESP_ERR_TIMEOUT;
    codec_close_locked();
    s_cancelled = false;
    s_written = 0;
    octo_bgm_on_hold(true);
    if (!octo_bgm_wait_idle(400)) {
        codec_close_locked();
        xSemaphoreGive(s_codec);
        return ESP_ERR_TIMEOUT;
    }
    if (bsp_audio_init(NULL) != ESP_OK) {
        codec_close_locked();
        xSemaphoreGive(s_codec);
        return ESP_FAIL;
    }
    s_speaker = bsp_audio_codec_speaker_init();
    if (s_speaker == NULL) {
        codec_close_locked();
        xSemaphoreGive(s_codec);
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
        codec_close_locked();
        xSemaphoreGive(s_codec);
        return ESP_FAIL;
    }
    s_open = true;
    xSemaphoreGive(s_codec);
    return ESP_OK;
}

esp_err_t octo_speech_write(const uint8_t *pcm, size_t bytes) {
    codec_ensure();
    if (s_codec == NULL || xSemaphoreTake(s_codec, pdMS_TO_TICKS(200)) != pdTRUE) return ESP_ERR_TIMEOUT;
    if (!s_open || s_cancelled || pcm == NULL || bytes == 0 || bytes > OCTO_SPEECH_CHUNK) {
        xSemaphoreGive(s_codec);
        return ESP_ERR_INVALID_ARG;
    }
    if (s_written + bytes > OCTO_SPEECH_MAX_BYTES) {
        xSemaphoreGive(s_codec);
        octo_speech_cancel();
        return ESP_ERR_NO_MEM;
    }
    const esp_err_t written = esp_codec_dev_write(s_speaker, (void *)pcm, (int)bytes) == ESP_CODEC_DEV_OK ? ESP_OK : ESP_FAIL;
    if (written == ESP_OK) s_written += bytes;
    xSemaphoreGive(s_codec);
    return written;
}

void octo_speech_cancel(void) {
    atomic_fetch_add(&s_epoch, 1);
    s_cancelled = true;
    octo_speech_end();
}

void octo_speech_on_reply(void) {
    if (octo_audio_is_recording()) {
        octo_speech_cancel();
        return;
    }
    const size_t free_heap = esp_get_free_heap_size();
    if (free_heap < 48 * 1024) {
        ESP_LOGW("octo_speech", "skip speech, free heap %u", (unsigned)free_heap);
        return;
    }
}

static SemaphoreHandle_t s_lock;
static TaskHandle_t s_worker;
static char s_turn[40];
static char s_kind[24];
static char s_token[257];

typedef struct {
    presentation_http_auth_t auth;
    unsigned epoch;
    bool manual;
} speech_job_t;

static int speech_stopped(void *ctx);
static long long speech_now(void *ctx);

static int speech_http(void *ctx, const char *method, const char *path, const char *body,
                       unsigned char *out, size_t cap, size_t *used, int *status) {
    speech_job_t *job = ctx;
    if (pull_terminal_request(method, path, body))
        return presentation_http_terminal(&job->auth, method, path, body, out, cap, used, status);
    job->auth.stop = speech_stopped;
    job->auth.stop_ctx = job;
    if (speech_stopped(job)) return -1;
    job->auth.deadline_ms = speech_now(job) + 8000;
    return presentation_http_exchange(&job->auth, method, path, body, out, cap, used, status);
}

static int speech_audio(void *ctx, const char *path, int (*on_chunk)(void *, const unsigned char *, size_t), void *chunk_ctx) {
    speech_job_t *job = ctx;
    job->auth.stop = speech_stopped;
    job->auth.stop_ctx = job;
    job->auth.deadline_ms = speech_now(job) + 8000;
    return presentation_http_audio(&job->auth, path, on_chunk, chunk_ctx);
}

static int speech_begin(void *ctx, uint32_t sample_rate, unsigned channels) {
    (void)ctx;
    return octo_speech_begin(sample_rate, (uint8_t)channels) == ESP_OK ? 0 : -1;
}

static int speech_write(void *ctx, const unsigned char *pcm, size_t len) {
    (void)ctx;
    return octo_speech_write(pcm, len) == ESP_OK ? 0 : -1;
}

static void speech_cancel_cb(void *ctx) {
    (void)ctx;
    octo_speech_cancel();
}

static int speech_stopped(void *ctx) {
    return (s_ui_muted && !((speech_job_t *)ctx)->manual) || ((speech_job_t *)ctx)->epoch != s_epoch || octo_audio_is_recording();
}

static long long speech_now(void *ctx) {
    (void)ctx;
    return esp_timer_get_time() / 1000;
}

static void speech_sleep(void *ctx, int ms) {
    (void)ctx;
    vTaskDelay(pdMS_TO_TICKS(ms));
}

static void speech_worker(void *arg) {
    (void)arg;
    for (;;) {
        speech_job_t job;
        char turn[40];
        char kind[24];
        pull_ops_t ops = {
            speech_http, speech_audio, speech_begin, speech_write, speech_cancel_cb, speech_stopped, speech_now, speech_sleep,
        };
        ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
        xSemaphoreTake(s_lock, portMAX_DELAY);
        job.epoch = s_pending_epoch;
        const int result_revision = s_result_revision; job.manual = result_revision > 0;
        const int assigned = s_assigned, device_generation = s_device_generation;
        strlcpy(turn, s_turn, sizeof(turn));
        strlcpy(kind, s_kind, sizeof(kind));
        if (turn[0] == '\0' || presentation_http_prepare(&job.auth, s_token) != 0) {
            memset(s_token, 0, sizeof(s_token));
            xSemaphoreGive(s_lock);
            continue;
        }
        memset(s_token, 0, sizeof(s_token));
        s_turn[0] = '\0';
        xSemaphoreGive(s_lock);
        if (job.epoch != s_epoch || octo_audio_is_recording() || esp_get_free_heap_size() < 48 * 1024) {
            memset(job.auth.bearer, 0, sizeof(job.auth.bearer));
            continue;
        }
        int result = 0;
        if (job.manual) result = presentation_speak_result(&ops, &job, turn, result_revision, OCTO_SPEECH_CHUNK);
        else if (assigned) {
            unsigned char boot[4096]; size_t used = 0; int status = 0;
            if (speech_http(&job, "GET", "/v2/presentation/bootstrap", NULL, boot, sizeof(boot)-1, &used, &status) == 0 && status == 200 && used < sizeof(boot)) {
                boot[used] = 0; cJSON *root = cJSON_Parse((char *)boot);
                const cJSON *generation = cJSON_GetObjectItemCaseSensitive(root, "generation");
                const int allowed = cJSON_IsNumber(generation) && generation->valuedouble == device_generation && pull_tts_desired((char *)boot);
                cJSON_Delete(root);
                if (allowed && !speech_stopped(&job)) result = pull_play_job(&ops, &job, turn, 0, OCTO_SPEECH_CHUNK);
            }
        } else result = pull_speak(&ops, &job, turn, kind, OCTO_SPEECH_CHUNK);
        ESP_LOGI("octo_speech", "playback result=%d stack_free=%u", result, (unsigned)uxTaskGetStackHighWaterMark(NULL));
        octo_speech_end();
        memset(job.auth.bearer, 0, sizeof(job.auth.bearer));
    }
}

static void schedule(const char *turn, const char *token, const char *result_kind, int assigned, int device_generation, int result_revision) {
    if (s_ui_muted && result_revision <= 0) return;
    if (turn == NULL || token == NULL || turn[0] == '\0' || token[0] == '\0') return;
    if (s_lock == NULL) s_lock = xSemaphoreCreateMutex();
    if (s_lock == NULL) return;
    if (s_worker == NULL && xTaskCreate(speech_worker, "octo_speech_http", 12288, NULL, 4, &s_worker) != pdPASS) {
        ESP_LOGW("octo_speech", "speech task not started");
        return;
    }
    const unsigned generation = atomic_fetch_add(&s_epoch, 1) + 1;
    if (s_ui_muted && result_revision <= 0) return;
    s_cancelled = true;
    octo_speech_end();
    xSemaphoreTake(s_lock, portMAX_DELAY);
    s_result_revision = result_revision;
    s_pending_epoch = generation; s_assigned = assigned; s_device_generation = device_generation;
    if (octo_audio_is_recording() || esp_get_free_heap_size() < 48 * 1024) s_turn[0] = '\0';
    else {
        strlcpy(s_turn, turn, sizeof(s_turn));
        strlcpy(s_kind, result_kind != NULL && strcmp(result_kind, "action_result") == 0 ? "action_result" : "reply", sizeof(s_kind));
    }
    strlcpy(s_token, token, sizeof(s_token));
    xSemaphoreGive(s_lock);
    xTaskNotifyGive(s_worker);
}

void octo_speech_end(void) {
    codec_ensure();
    if (s_codec != NULL && xSemaphoreTake(s_codec, portMAX_DELAY) == pdTRUE) {
        codec_close_locked();
        xSemaphoreGive(s_codec);
    }
}

void octo_speech_schedule(const char *turn, const char *token, const char *result_kind) {
    schedule(turn, token, result_kind, 0, 0, 0);
}
void octo_speech_set_ui_muted(bool muted) {
    atomic_store(&s_ui_muted, muted);
    if (muted) octo_speech_cancel();
}
void octo_speech_assigned(const char *job, const char *token, int device_generation) {
    if (job == NULL || strlen(job) != 32 || device_generation < 0) return;
    for (unsigned i = 0; i < 32; i++) if (!((job[i] >= '0' && job[i] <= '9') || (job[i] >= 'a' && job[i] <= 'f'))) return;
    schedule(job, token, NULL, 1, device_generation, 0);
}

void octo_speech_result(const char *message, int revision, const char *token) {
    if (message && strlen(message) == 36 && revision > 0) schedule(message, token, NULL, 0, 0, revision);
}
