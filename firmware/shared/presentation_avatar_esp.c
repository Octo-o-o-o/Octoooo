#include "presentation_avatar_esp.h"
#include "presentation_http_esp.h"
#include "cJSON.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include <stdatomic.h>
#include <string.h>
#include <stdlib.h>
#include <stdio.h>
#include "esp_timer.h"

static SemaphoreHandle_t lock;
static TaskHandle_t worker;
static char bound_token[257];
static presentation_poster_fn show_poster;
static atomic_uint generation;
static const char *last_state;
static void report_state(const char *state) {
    if (last_state == NULL || strcmp(state, last_state) != 0) {
        ESP_LOGI("presentation_avatar", "state=%s free_heap=%u", state, (unsigned)esp_get_free_heap_size());
        last_state = state;
    }
}
typedef struct { unsigned generation; presentation_http_auth_t auth; } request_t;
static int stopped(void *ctx) { return ((request_t *)ctx)->generation != atomic_load(&generation); }
static int get(request_t *req, const char *path, unsigned char *buffer, size_t cap, size_t *used) {
    req->auth.deadline_ms = esp_timer_get_time() / 1000 + 4000;
    int status = 0;
    return presentation_http_exchange(&req->auth, "GET", path, NULL, buffer, cap, used, &status) == 0 && status == 200 && !stopped(req);
}
static cJSON *json_get(request_t *req, const char *path) {
    unsigned char *text = malloc(8192); size_t used = 0;
    if (text == NULL) return NULL;
    cJSON *result = NULL;
    if (get(req, path, text, 8191, &used) && used < 8192) { text[used] = 0; result = cJSON_Parse((char *)text); }
    free(text); return result;
}
static const char *string(const cJSON *root, const char *key) {
    return cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(root, key));
}
static int safe(const char *s, size_t max) {
    if (s == NULL || *s == 0 || strlen(s) > max) return 0;
    for (; *s; s++) if (!((*s >= 'a' && *s <= 'z') || (*s >= 'A' && *s <= 'Z') || (*s >= '0' && *s <= '9') || *s == '.' || *s == '_' || *s == '-')) return 0;
    return 1;
}
static void commit(request_t *req, presentation_poster_fn show, const uint8_t *data, unsigned w, unsigned h) {
    xSemaphoreTake(lock, portMAX_DELAY);
    if (!stopped(req)) show(data, w, h);
    xSemaphoreGive(lock);
}
static void fetch(request_t *req, presentation_poster_fn show) {
    char id[33], asset[65], path[160];
    cJSON *boot = json_get(req, "/v2/presentation/bootstrap");
    const cJSON *avatar = cJSON_GetObjectItemCaseSensitive(boot, "avatar");
    const char *found = string(avatar, "id");
    const cJSON *version = cJSON_GetObjectItemCaseSensitive(avatar, "version");
    const int wanted = cJSON_IsNumber(version) ? version->valueint : 0;
    const int enabled = cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(avatar, "effective_enabled")) && safe(found, 32) && wanted > 0;
    if (enabled) strlcpy(id, found, sizeof(id));
    cJSON_Delete(boot);
    if (!enabled || stopped(req)) { if (!stopped(req)) { report_state("disabled_or_bootstrap_unavailable"); commit(req, show, NULL, 0, 0); } return; }
    snprintf(path, sizeof(path), "/v2/presentation/avatars/%s/manifest", id);
    cJSON *manifest = json_get(req, path);
    found = string(manifest, "poster_rgb565");
    version = cJSON_GetObjectItemCaseSensitive(manifest, "version");
    const int valid = safe(found, 64) && cJSON_IsNumber(version) && version->valueint == wanted;
    if (valid) strlcpy(asset, found, sizeof(asset));
    cJSON_Delete(manifest);
    if (!valid) { if (!stopped(req)) { report_state("manifest_unavailable"); commit(req, show, NULL, 0, 0); } return; }
    unsigned char *raw = malloc(9 + 96 * 96 * 2); size_t used = 0;
    if (raw == NULL) { if (!stopped(req)) commit(req, show, NULL, 0, 0); return; }
    snprintf(path, sizeof(path), "/v2/presentation/avatars/%s/assets/%s", id, asset);
    int shown = 0;
    if (get(req, path, raw, 9 + 96 * 96 * 2, &used) && used >= 8 && memcmp(raw, "R565", 4) == 0) {
        const unsigned w = raw[4] | ((unsigned)raw[5] << 8), h = raw[6] | ((unsigned)raw[7] << 8);
        if (w > 0 && h > 0 && w <= 96 && h <= 96 && used == 8 + w * h * 2 && !stopped(req)) {
            commit(req, show, raw + 8, w, h); shown = 1; report_state("ready");
        }
    }
    if (!shown && !stopped(req)) { report_state("poster_unavailable"); commit(req, show, NULL, 0, 0); }
    free(raw);
}
static void run(void *arg) {
    (void)arg;
    for (;;) {
        ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(10000));
        request_t req = {0}; presentation_poster_fn show;
        xSemaphoreTake(lock, portMAX_DELAY);
        req.generation = atomic_load(&generation); show = show_poster;
        const int prepared = bound_token[0] != 0 && presentation_http_prepare(&req.auth, bound_token) == 0;
        xSemaphoreGive(lock);
        req.auth.stop = stopped; req.auth.stop_ctx = &req;
        if (show != NULL) {
            if (prepared && esp_get_free_heap_size() >= 72 * 1024) fetch(&req, show);
            else if (!stopped(&req)) { report_state("unbound_or_low_heap"); commit(&req, show, NULL, 0, 0); }
        }
        memset(req.auth.bearer, 0, sizeof(req.auth.bearer));
    }
}
void presentation_avatar_bind(const char *token, presentation_poster_fn show) {
    if (lock == NULL) lock = xSemaphoreCreateMutex();
    if (lock == NULL) return;
    xSemaphoreTake(lock, portMAX_DELAY);
    atomic_fetch_add(&generation, 1);
    strlcpy(bound_token, token == NULL ? "" : token, sizeof(bound_token));
    show_poster = show;
    if (worker == NULL && token != NULL && *token != 0) (void)xTaskCreate(run, "avatar", 6144, NULL, 3, &worker);
    if (show != NULL) show(NULL, 0, 0);
    xSemaphoreGive(lock);
    if (worker != NULL) xTaskNotifyGive(worker);
}
