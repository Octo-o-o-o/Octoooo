#include "passport_speech.h"
#include "passport_pcm.h"
#include "octo_sound.h"
#include "presentation_http_esp.h"
#include "presentation_pull.h"
#include "presentation_result_esp.h"
#include "esp_heap_caps.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include "cJSON.h"
#include <stdatomic.h>
#include <string.h>
#include "esp_timer.h"

static SemaphoreHandle_t lock;
static TaskHandle_t worker;
static atomic_uint epoch;
static atomic_bool ui_muted = true;
static unsigned queued_epoch;
static unsigned queued_client_generation;
static int queued_device_generation;
static int queued_assigned, queued_result_revision;
static char queued_turn[40], queued_kind[24], queued_token[257];
typedef struct { presentation_http_auth_t auth; unsigned epoch; bool manual; } speech_job_t;

static long long now_ms(void *ctx) {
    (void)ctx;
    return esp_timer_get_time() / 1000;
}
static int stopped(void *ctx) {
    return (ui_muted && !((speech_job_t *)ctx)->manual) || ((speech_job_t *)ctx)->epoch != atomic_load(&epoch) || octo_sound_mic_busy() || octo_sound_is_playing();
}
static int exchange(void *ctx, const char *method, const char *path, const char *body,
                    unsigned char *out, size_t cap, size_t *used, int *status) {
    speech_job_t *job = ctx;
    if (pull_terminal_request(method, path, body))
        return presentation_http_terminal(&job->auth, method, path, body, out, cap, used, status);
    if (stopped(ctx)) return -1;
    job->auth.deadline_ms = now_ms(ctx) + 8000;
    return presentation_http_exchange(&job->auth, method, path, body, out, cap, used, status);
}
static int audio(void *ctx, const char *path, int (*chunk)(void *, const unsigned char *, size_t), void *target) {
    speech_job_t *job = ctx;
    if (stopped(ctx)) return -1;
    job->auth.deadline_ms = now_ms(ctx) + 8000;
    return presentation_http_audio(&job->auth, path, chunk, target);
}
static int begin(void *ctx, uint32_t rate, unsigned channels) {
    if (stopped(ctx) || channels != 1) return -1;
    return passport_pcm_begin(rate) == ESP_OK ? 0 : -1;
}
static int write_pcm(void *ctx, const unsigned char *data, size_t size) {
    if (stopped(ctx)) return -1;
    return passport_pcm_write(data, size) == ESP_OK ? 0 : -1;
}
static void cancel_pcm(void *ctx) { (void)ctx; passport_pcm_cancel(); }
static void sleep_ms(void *ctx, int ms) { (void)ctx; vTaskDelay(pdMS_TO_TICKS(ms)); }
static void run(void *arg) {
    (void)arg;
    const pull_ops_t ops = { exchange, audio, begin, write_pcm, cancel_pcm, stopped, now_ms, sleep_ms };
    for (;;) {
        ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
        speech_job_t job = {0};
        char turn[40], kind[24];
        unsigned client_generation;
        int assigned, device_generation;
        xSemaphoreTake(lock, portMAX_DELAY);
        job.epoch = queued_epoch;
        const int result_revision = queued_result_revision; job.manual = result_revision > 0;
        assigned = queued_assigned;
        client_generation = queued_client_generation;
        device_generation = queued_device_generation;
        strlcpy(turn, queued_turn, sizeof(turn));
        strlcpy(kind, queued_kind, sizeof(kind));
        const int prepared = presentation_http_prepare(&job.auth, queued_token);
        memset(queued_token, 0, sizeof(queued_token));
        queued_turn[0] = '\0';
        xSemaphoreGive(lock);
        job.auth.stop = stopped;
        job.auth.stop_ctx = &job;
        if (prepared == 0 && turn[0] != '\0' && !stopped(&job) && esp_get_free_heap_size() >= 64 * 1024) {
            if (job.manual) (void)presentation_speak_result(&ops, &job, turn, result_revision, PASSPORT_PCM_CHUNK);
            else if (assigned) {
                unsigned char boot[4096]; size_t used = 0; int status = 0;
                if (exchange(&job, "GET", "/v2/presentation/bootstrap", NULL, boot, sizeof(boot) - 1, &used, &status) == 0 && status == 200 && used < sizeof(boot)) {
                    boot[used] = 0;
                    cJSON *root = cJSON_Parse((const char *)boot);
                    const cJSON *generation = cJSON_GetObjectItemCaseSensitive(root, "generation");
                    const int allowed = cJSON_IsNumber(generation) && generation->valuedouble == device_generation && pull_tts_desired((const char *)boot);
                    cJSON_Delete(root);
                    if (allowed && !stopped(&job)) (void)pull_play_job(&ops, &job, turn, client_generation, PASSPORT_PCM_CHUNK);
                }
            } else (void)pull_speak(&ops, &job, turn, kind, PASSPORT_PCM_CHUNK);
        }
        passport_pcm_cancel();
        memset(job.auth.bearer, 0, sizeof(job.auth.bearer));
    }
}
void passport_speech_cancel(void) {
    atomic_fetch_add(&epoch, 1);
    passport_pcm_cancel();
}
static void schedule(const char *turn, const char *token, const char *kind, int assigned, unsigned client_generation, int device_generation, int result_revision) {
    if (ui_muted && result_revision <= 0) return;
    if (turn == NULL || token == NULL || !*turn || !*token || octo_sound_mic_busy()) return;
    // Scheduling is owned by the serialized network message handler.
    if (lock == NULL) lock = xSemaphoreCreateMutex();
    if (lock == NULL) return;
    if (worker == NULL && xTaskCreate(run, "passport_tts", 12288, NULL, 4, &worker) != pdPASS) return;
    const unsigned generation = atomic_fetch_add(&epoch, 1) + 1;
    if (ui_muted && result_revision <= 0) return;
    passport_pcm_cancel();
    xSemaphoreTake(lock, portMAX_DELAY);
    queued_result_revision = result_revision;
    queued_epoch = generation;
    queued_assigned = assigned;
    queued_client_generation = client_generation;
    queued_device_generation = device_generation;
    strlcpy(queued_turn, turn, sizeof(queued_turn));
    strlcpy(queued_token, token, sizeof(queued_token));
    strlcpy(queued_kind, kind != NULL && strcmp(kind, "action_result") == 0 ? "action_result" : "reply", sizeof(queued_kind));
    xSemaphoreGive(lock);
    xTaskNotifyGive(worker);
}

void passport_speech_schedule(const char *turn, const char *token, const char *kind) {
    schedule(turn, token, kind, 0, 1, 0, 0);
}
void passport_speech_set_ui_muted(bool muted) {
    const bool before = atomic_exchange(&ui_muted, muted);
    if (muted != before) passport_speech_cancel();
}
void passport_speech_assigned(const char *job, const char *token, unsigned client_generation, int device_generation) {
    if (job == NULL || strlen(job) != 32 || device_generation < 0) return;
    for (unsigned i = 0; i < 32; i++) if (!((job[i] >= '0' && job[i] <= '9') || (job[i] >= 'a' && job[i] <= 'f'))) return;
    schedule(job, token, NULL, 1, client_generation, device_generation, 0);
}

void passport_speech_result(const char *message, int revision, const char *token) {
    if (message && strlen(message) == 36 && revision > 0) schedule(message, token, NULL, 0, 1, 0, revision);
}
