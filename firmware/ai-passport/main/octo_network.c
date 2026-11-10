#include "bounded_text.h"
#include "../../shared/consumption_glance.h"
#include "../../shared/pairing_task.h"
#include "../../shared/personal_summary.h"
#include "presentation_avatar_esp.h"
#include "octo_network.h"
#ifdef OCTO_NATIVE_WIFI
#include "octo_wait.h"
#endif

#include <ctype.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifndef OCTO_NATIVE_WIFI
#include "bsp/esp-bsp.h"
#endif
#include "cJSON.h"
#include "driver/gpio.h"
#include "esp_check.h"
#include "esp_crt_bundle.h"
#include "esp_event.h"
#include "esp_http_client.h"
#ifndef OCTO_NATIVE_WIFI
#include "esp_hosted.h"
#include "esp_io_expander.h"
#endif
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_random.h"
#include "esp_sntp.h"
#include "esp_websocket_client.h"
#include "esp_wifi.h"
#include "esp_heap_caps.h"
#include "octo_assistant_client.h"
#include "octo_sound.h"
#include "passport_speech.h"
#include <limits.h>
#include "octo_voice.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "freertos/queue.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "nvs.h"
#include "nvs_flash.h"
#include "sdkconfig.h"

#define OCTO_WIFI_CONNECTED_BIT BIT0
#define OCTO_MAX_WS_PAYLOAD (32 * 1024)
#define OCTO_TOKEN_CAPACITY 257
#define OCTO_ACTIVITY_CAPACITY 16
#define OCTO_ACTION_QUEUE_LENGTH 8
/* 边录边传：每帧 1600 字节 PCM（50 ms）→ 2136 字符 base64，整帧约 2.2 KB，低于 WS 客户端
 * 4096 字节发送缓冲；小帧降低单次写入占用的 lwIP/Wi-Fi 发送缓冲，不在 C3 堆上分配。 */
#define OCTO_VOICE_CHUNK_BYTES 1600
#define OCTO_VOICE_MAX_DURATION_MS 180000
#define OCTO_VOICE_SEND_TIMEOUT_MS 1000

typedef struct {
    bool used;
    char id[37];
    char created_at[40];
    char *title;
    char *body;
} octo_activity_t;

typedef enum {
    VOICE_COMMAND_NONE,
    VOICE_COMMAND_START_NEW,
    VOICE_COMMAND_START_CONTINUE,
    VOICE_COMMAND_CONFIRM_ACCEPT,
    VOICE_COMMAND_CONFIRM_REJECT,
    VOICE_COMMAND_CANCEL,
    VOICE_COMMAND_STATUS,
    VOICE_COMMAND_AGENT_CATALOG,
    VOICE_COMMAND_AGENT_SUBMIT,
    VOICE_COMMAND_AGENT_RETRY,
    VOICE_COMMAND_AGENT_QUEUE,
} voice_command_t;

typedef struct {
    octo_ui_action_t action;
    char activity_id[37];
    char text[OCTO_UI_FREE_REPLY_MAX + 1];
    uint8_t voice_command;
    uint32_t voice_generation;
    bool voice_project_round;
} octo_action_message_t;

static const char *TAG = "octo_network";
static const char *NVS_NAMESPACE = "octoooo";
static const char *NVS_TOKEN_KEY = "device_token";

static EventGroupHandle_t s_wifi_events;
static QueueHandle_t s_action_queue;
static SemaphoreHandle_t s_send_mutex;
static SemaphoreHandle_t s_projection_mutex;
static esp_websocket_client_handle_t s_websocket;
static octo_pairing_control_t s_pairing = {0};
static atomic_bool s_ws_begun, s_ws_finished;
static bool s_authenticated;
static char s_device_token[OCTO_TOKEN_CAPACITY];
static char *s_ws_payload;
static size_t s_ws_payload_length;
static octo_activity_t s_activities[OCTO_ACTIVITY_CAPACITY];

/* 语音助手：协议状态与事件缓冲为静态有界存储，由 s_voice_mutex 保护；发送帧与 PCM
 * 缓冲只归动作任务使用。锁序：projection → voice → UI。
 * UI 的开始/松开/取消只改代次号或入队，避免快速松开丢失、旧取消误伤新一轮。 */
static SemaphoreHandle_t s_voice_mutex;
static oac_client_t s_voice;
static oac_event_t s_voice_event;
static char s_voice_frame[2400];
static uint8_t s_voice_pcm[OCTO_VOICE_CHUNK_BYTES];
static atomic_uint s_voice_generation, s_voice_release_generation, s_voice_cancel_generation, s_voice_stream_generation;
static uint32_t s_voice_turn_generation;

/* 项目提问（agent-input）：提交参数在入队时拷入本缓存，动作任务据此 marshalling；
 * 重试重发同一 request_id（网关幂等去重），队列状态按 request_id 轮询。 */
static char s_agent_project[40];
static char s_agent_revision[80];
static char s_agent_session[40];
static char s_agent_request_id[40];
static char s_agent_text[OAC_TEXT_MAX];
static bool s_agent_pending_valid;
static bool s_agent_retry_allowed;
static atomic_uint s_agent_epoch;
static int s_agent_result_revision;
static cJSON *agent_http_json(bool post, const char *path, const char *body, int *status_out);

static bool starts_with(const char *value, const char *prefix)
{
    return strncmp(value, prefix, strlen(prefix)) == 0;
}

static bool valid_device_id(const char *value)
{
    const size_t length = strlen(value);
    if (length < 2 || length > 63 ||
        (!islower((unsigned char)value[0]) && !isdigit((unsigned char)value[0]))) {
        return false;
    }
    for (size_t index = 1; index < length; ++index) {
        const unsigned char current = (unsigned char)value[index];
        if (!islower(current) && !isdigit(current) && current != '-') {
            return false;
        }
    }
    return true;
}

static bool valid_uuid(const char *value)
{
    if (value == NULL || strlen(value) != 36) {
        return false;
    }
    for (size_t index = 0; index < 36; ++index) {
        if (index == 8 || index == 13 || index == 18 || index == 23) {
            if (value[index] != '-') {
                return false;
            }
        } else if (!isxdigit((unsigned char)value[index])) {
            return false;
        }
    }
    return value[14] >= '1' && value[14] <= '8' &&
           (value[19] == '8' || value[19] == '9' ||
            value[19] == 'a' || value[19] == 'A' ||
            value[19] == 'b' || value[19] == 'B');
}

static const char *json_string(const cJSON *object, const char *key)
{
    const cJSON *value = cJSON_GetObjectItemCaseSensitive(object, key);
    return cJSON_IsString(value) && value->valuestring != NULL ? value->valuestring : NULL;
}

static void new_uuid_v4(char out[37])
{
    uint8_t bytes[16];
    esp_fill_random(bytes, sizeof(bytes));
    bytes[6] = (uint8_t)((bytes[6] & 0x0f) | 0x40);
    bytes[8] = (uint8_t)((bytes[8] & 0x3f) | 0x80);
    snprintf(out, 37,
             "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
             bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
             bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14],
             bytes[15]);
}

static void copy_json_string(char *dest, size_t dest_size, const cJSON *object, const char *key)
{
    const char *value = json_string(object, key);
    if (value != NULL) {
        strlcpy(dest, value, dest_size);
    }
}

/* quota.sync / quota.updated 的投影体解析进定长快照；used_percent 为 null 时
 * has_value 保持 false（未知不是 0），超出容量的账号/窗口直接截断。 */
static void parse_quota(const cJSON *quota, octo_quota_snapshot_t *snap)
{
    memset(snap, 0, sizeof(*snap));

    copy_json_string(snap->generated_at, sizeof(snap->generated_at), quota, "generated_at");
    const cJSON *sampler = cJSON_GetObjectItemCaseSensitive(quota, "sampler");
    if (cJSON_IsObject(sampler)) {
        snap->sampler_configured =
            cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(sampler, "configured"));
        const cJSON *interval_ms = cJSON_GetObjectItemCaseSensitive(sampler, "interval_ms");
        if (cJSON_IsNumber(interval_ms) && interval_ms->valuedouble > 0) {
            snap->sampler_interval_ms = (uint32_t)interval_ms->valuedouble;
        }
        copy_json_string(snap->sampler_last_success_at, sizeof(snap->sampler_last_success_at),
                         sampler, "last_success_at");
        copy_json_string(snap->sampler_last_error, sizeof(snap->sampler_last_error), sampler,
                         "last_error");
    }

    const cJSON *accounts = cJSON_GetObjectItemCaseSensitive(quota, "accounts");
    const cJSON *account;
    cJSON_ArrayForEach(account, accounts) {
        if (snap->account_count >= OCTO_QUOTA_MAX_ACCOUNTS) {
            break;
        }
        if (!cJSON_IsObject(account)) {
            continue;
        }
        octo_quota_account_t *out = &snap->accounts[snap->account_count];
        copy_json_string(out->provider, sizeof(out->provider), account, "provider");
        copy_json_string(out->account, sizeof(out->account), account, "account");
        copy_json_string(out->label, sizeof(out->label), account, "label");

        const cJSON *windows = cJSON_GetObjectItemCaseSensitive(account, "windows");
        const cJSON *window;
        cJSON_ArrayForEach(window, windows) {
            if (out->window_count >= OCTO_QUOTA_MAX_WINDOWS) {
                break;
            }
            if (!cJSON_IsObject(window)) {
                continue;
            }
            octo_quota_window_t *slot = &out->windows[out->window_count];
            copy_json_string(slot->key, sizeof(slot->key), window, "key");
            copy_json_string(slot->title, sizeof(slot->title), window, "title");
            copy_json_string(slot->resets_at, sizeof(slot->resets_at), window, "resets_at");
            copy_json_string(slot->reset_description, sizeof(slot->reset_description), window,
                             "reset_description");
            copy_json_string(slot->sampled_at, sizeof(slot->sampled_at), window, "sampled_at");
            const cJSON *window_minutes =
                cJSON_GetObjectItemCaseSensitive(window, "window_minutes");
            if (cJSON_IsNumber(window_minutes)) {
                slot->window_minutes = (int)window_minutes->valuedouble;
            }
            const cJSON *used_percent =
                cJSON_GetObjectItemCaseSensitive(window, "used_percent");
            if (cJSON_IsNumber(used_percent)) {
                slot->used_percent = (float)used_percent->valuedouble;
                slot->has_value = true;
            }
            slot->stale = cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(window, "stale"));
            ++out->window_count;
        }
        ++snap->account_count;
    }
}

static esp_err_t initialize_nvs(void)
{
    esp_err_t err = nvs_flash_init();
#ifndef OCTO_NATIVE_WIFI
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_LOGW(TAG, "NVS layout changed; reinitializing the local partition");
        ESP_ERROR_CHECK(nvs_flash_erase());
        err = nvs_flash_init();
    }
#endif
    return err;
}

static esp_err_t load_device_token(void)
{
    nvs_handle_t handle;
    esp_err_t err = nvs_open(NVS_NAMESPACE, NVS_READONLY, &handle);
    if (err == ESP_ERR_NVS_NOT_FOUND) {
        s_device_token[0] = '\0';
        return ESP_OK;
    }
    if (err != ESP_OK) {
        return err;
    }

    size_t token_length = sizeof(s_device_token);
    err = nvs_get_str(handle, NVS_TOKEN_KEY, s_device_token, &token_length);
    nvs_close(handle);
    if (err == ESP_ERR_NVS_NOT_FOUND) {
        s_device_token[0] = '\0';
        return ESP_OK;
    }
    if (err != ESP_OK) {
        s_device_token[0] = '\0';
        return err;
    }

    ESP_LOGI(TAG, "Device credential loaded from NVS");
    return ESP_OK;
}

static esp_err_t save_device_token(const char *token)
{
    const size_t token_length = strlen(token);
    if (token_length == 0 || token_length >= sizeof(s_device_token)) {
        return ESP_ERR_INVALID_SIZE;
    }

    nvs_handle_t handle;
    esp_err_t err = nvs_open(NVS_NAMESPACE, NVS_READWRITE, &handle);
    if (err != ESP_OK) {
        return err;
    }
    err = nvs_set_str(handle, NVS_TOKEN_KEY, token);
    if (err == ESP_OK) {
        err = nvs_commit(handle);
    }
    nvs_close(handle);
    if (err == ESP_OK) {
        strlcpy(s_device_token, token, sizeof(s_device_token));
        ESP_LOGI(TAG, "Device credential saved to NVS");
    }
    return err;
}

static void free_activity(octo_activity_t *activity)
{
    free(activity->title);
    free(activity->body);
    memset(activity, 0, sizeof(*activity));
}

static void clear_activities(void)
{
    for (size_t index = 0; index < OCTO_ACTIVITY_CAPACITY; ++index) {
        free_activity(&s_activities[index]);
    }
}

static void voice_publish(void)
{
    octo_ui_assistant_event(&s_voice_event, &s_voice.status);
}

/* 调用方持有 s_voice_mutex。 */
static void voice_fail_locked(const char *code, const char *text)
{
    s_voice.phase = OAC_PHASE_FAILED;
    memset(&s_voice_event, 0, sizeof(s_voice_event));
    s_voice_event.kind = OAC_EVENT_FAILED;
    s_voice_event.phase = OAC_PHASE_FAILED;
    strlcpy(s_voice_event.code, code, sizeof(s_voice_event.code));
    strlcpy(s_voice_event.text, text, sizeof(s_voice_event.text));
    voice_publish();
}

static void voice_cancel_stream(void)
{
    const unsigned stream = atomic_load(&s_voice_stream_generation);
    unsigned cancel = atomic_load(&s_voice_cancel_generation);
    while (cancel < stream && !atomic_compare_exchange_weak(&s_voice_cancel_generation, &cancel, stream)) {
    }
}

static void voice_disconnected(void)
{
    if (s_voice_mutex == NULL) return;
    xSemaphoreTake(s_voice_mutex, portMAX_DELAY);
    voice_cancel_stream();
    if (!oac_handle_disconnect(&s_voice, &s_voice_event)) {
        memset(&s_voice_event, 0, sizeof(s_voice_event));
        s_voice_event.kind = OAC_EVENT_STATUS;
        s_voice_event.phase = s_voice.phase;
    }
    voice_publish();
    xSemaphoreGive(s_voice_mutex);
}

static void invalidate_projection(void)
{
    octo_glance_bind(NULL, NULL, NULL);
    presentation_avatar_bind(NULL, octo_ui_presentation_poster);
    passport_speech_cancel();
    xSemaphoreTakeRecursive(s_projection_mutex, portMAX_DELAY);
    atomic_fetch_add(&s_agent_epoch, 1);
    s_agent_result_revision = 0; passport_speech_cancel();
    s_authenticated = false;
    voice_disconnected();
    clear_activities();
    xQueueReset(s_action_queue);
    octo_ui_invalidate_projection();
    xSemaphoreGiveRecursive(s_projection_mutex);
}

static int find_activity(const char *id)
{
    for (size_t index = 0; index < OCTO_ACTIVITY_CAPACITY; ++index) {
        if (s_activities[index].used && strcmp(s_activities[index].id, id) == 0) {
            return (int)index;
        }
    }
    return -1;
}

static int activity_slot(const char *id)
{
    const int existing = find_activity(id);
    if (existing >= 0) {
        return existing;
    }

    int oldest = 0;
    for (size_t index = 0; index < OCTO_ACTIVITY_CAPACITY; ++index) {
        if (!s_activities[index].used) {
            return (int)index;
        }
        if (strcmp(s_activities[index].created_at, s_activities[oldest].created_at) < 0) {
            oldest = (int)index;
        }
    }
    return oldest;
}

static bool activity_is_visible(const char *status)
{
    return strcmp(status, "read") != 0 && strcmp(status, "dismissed") != 0;
}

static bool valid_activity_status(const char *status)
{
    return strcmp(status, "unread") == 0 || strcmp(status, "read") == 0 ||
           strcmp(status, "dismissed") == 0;
}

static bool valid_activity_text(const char *value, size_t maximum_bytes)
{
    return octo_bounded_text(value, maximum_bytes);
}

static size_t collect_summaries(octo_ui_activity_summary_t *summaries)
{
    const octo_activity_t *sorted[OCTO_ACTIVITY_CAPACITY];
    size_t count = 0;

    for (size_t index = 0; index < OCTO_ACTIVITY_CAPACITY; ++index) {
        if (s_activities[index].used) {
            sorted[count++] = &s_activities[index];
        }
    }
    for (size_t outer = 1; outer < count; ++outer) {
        const octo_activity_t *item = sorted[outer];
        size_t inner = outer;
        while (inner > 0 && strcmp(sorted[inner - 1]->created_at, item->created_at) < 0) {
            sorted[inner] = sorted[inner - 1];
            --inner;
        }
        sorted[inner] = item;
    }
    for (size_t index = 0; index < count; ++index) {
        summaries[index].id = sorted[index]->id;
        summaries[index].title = sorted[index]->title;
        summaries[index].created_at = sorted[index]->created_at;
    }
    return count;
}

static void render_list(void)
{
    static octo_ui_activity_summary_t summaries[OCTO_ACTIVITY_CAPACITY];
    const size_t count = collect_summaries(summaries);
    octo_ui_show_list(summaries, count);
}

static void remove_activity(const char *id)
{
    const int index = find_activity(id);
    if (index >= 0) {
        free_activity(&s_activities[index]);
        render_list();
    }
}

static void upsert_activity(const cJSON *activity)
{
    const char *id = json_string(activity, "id");
    const char *title = json_string(activity, "title");
    const char *body = json_string(activity, "body");
    const char *status = json_string(activity, "status");
    const char *created_at = json_string(activity, "created_at");
    if (!valid_uuid(id) || !valid_activity_text(title, 800) ||
        !valid_activity_text(body, 30000) || !valid_activity_text(status, 16) ||
        !valid_activity_status(status) || !valid_activity_text(created_at, 39)) {
        ESP_LOGW(TAG, "Ignoring malformed Activity payload");
        return;
    }
#ifdef OCTO_NATIVE_WIFI
    if (!strcmp(status, "read")) octo_ui_action_confirmed(OCTO_UI_ACTION_READ, id);
    if (!strcmp(status, "dismissed")) octo_ui_action_confirmed(OCTO_UI_ACTION_DISMISS, id);
#endif
    if (!activity_is_visible(status)) {
        remove_activity(id);
        return;
    }

    char *new_title = strdup(title);
    char *new_body = strdup(body);
    if (new_title == NULL || new_body == NULL) {
        free(new_title);
        free(new_body);
        ESP_LOGE(TAG, "Not enough memory for Activity payload");
        return;
    }

    const int index = activity_slot(id);
    octo_activity_t *slot = &s_activities[index];
    free_activity(slot);
    slot->used = true;
    strlcpy(slot->id, id, sizeof(slot->id));
    strlcpy(slot->created_at, created_at, sizeof(slot->created_at));
    slot->title = new_title;
    slot->body = new_body;
    render_list();
}

static esp_err_t send_text(const char *text, size_t length, TickType_t timeout)
{
    esp_err_t result = ESP_ERR_INVALID_STATE;
    if (s_websocket != NULL && esp_websocket_client_is_connected(s_websocket) &&
        xSemaphoreTake(s_send_mutex, timeout) == pdTRUE) {
        const int sent = esp_websocket_client_send_text(s_websocket, text, (int)length, timeout);
        xSemaphoreGive(s_send_mutex);
        result = sent >= 0 ? ESP_OK : ESP_FAIL;
    }
    return result;
}

static esp_err_t send_json(cJSON *message)
{
    if (message == NULL) {
        return ESP_ERR_NO_MEM;
    }
    char *encoded = cJSON_PrintUnformatted(message);
    cJSON_Delete(message);
    if (encoded == NULL) {
        return ESP_ERR_NO_MEM;
    }
    const esp_err_t result = send_text(encoded, strlen(encoded), pdMS_TO_TICKS(2000));
    cJSON_free(encoded);
    return result;
}

static void voice_request_status(void)
{
    const unsigned epoch = atomic_load(&s_agent_epoch);
    char request_id[37];
    char frame[320];
    new_uuid_v4(request_id);
    xSemaphoreTake(s_voice_mutex, portMAX_DELAY);
    const int length = oac_build_status(&s_voice, frame, sizeof(frame), request_id, OCTO_VOICE_MAX_DURATION_MS, true);
    xSemaphoreGive(s_voice_mutex);
    if (length < 0) return;
    /* The device ingress exposes status through read-only HTTP, not the legacy
     * assistant.status WebSocket operation. Run on the action task after auth. */
    int http_status = 0;
    cJSON *message = agent_http_json(false, "/v1/assistant/status", NULL, &http_status);
    xSemaphoreTakeRecursive(s_projection_mutex, portMAX_DELAY);
    if (epoch == atomic_load(&s_agent_epoch) && s_authenticated) {
        xSemaphoreTake(s_voice_mutex, portMAX_DELAY);
        if (http_status == 200 && cJSON_IsObject(message) &&
            cJSON_AddStringToObject(message, "type", "assistant.status") != NULL &&
            cJSON_AddStringToObject(message, "request_id", request_id) != NULL &&
            oac_handle_message(&s_voice, message, &s_voice_event)) {
            ESP_LOGI(TAG, "voice status HTTP=%d stt=%u input=%u", http_status,
                     s_voice.status.stt_configured, s_voice.status.voice_input);
            voice_publish();
        } else {
            if (!strcmp(s_voice.status_request_id, request_id)) s_voice.status_pending = false;
            ESP_LOGW(TAG, "voice status unavailable HTTP=%d", http_status);
        }
        xSemaphoreGive(s_voice_mutex);
    }
    xSemaphoreGiveRecursive(s_projection_mutex);
    cJSON_Delete(message);
}

static cJSON *new_message(const char *type)
{
    cJSON *message = cJSON_CreateObject();
    if (message == NULL || cJSON_AddStringToObject(message, "type", type) == NULL) {
        cJSON_Delete(message);
        return NULL;
    }
    return message;
}

static void send_authentication(void)
{
    ESP_LOGI(TAG, "Authentication heap free=%u largest=%u", (unsigned)esp_get_free_heap_size(),
             (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT));
    cJSON *message;
    if (s_device_token[0] == '\0') {
        message = new_message("pair.request");
        if (message != NULL) {
            cJSON_AddStringToObject(message, "device_id", CONFIG_OCTO_DEVICE_ID);
            cJSON_AddStringToObject(message, "label", CONFIG_OCTO_DEVICE_LABEL);
            cJSON *profile = cJSON_AddObjectToObject(message, "profile");
            if (profile != NULL) cJSON_AddStringToObject(profile, "form_factor", "iot");
        }
    } else {
        message = new_message("auth");
        if (message != NULL) {
            cJSON_AddStringToObject(message, "device_id", CONFIG_OCTO_DEVICE_ID);
            cJSON_AddStringToObject(message, "token", s_device_token);
        }
    }
    if (message != NULL) {
        cJSON_AddStringToObject(message, "protocol_version", "1.1.0");
        cJSON *capabilities = cJSON_AddArrayToObject(message, "capabilities");
        if (capabilities != NULL) cJSON_AddItemToArray(capabilities, cJSON_CreateString("device_profile"));
    }
    if (send_json(message) != ESP_OK) {
        ESP_LOGW(TAG, "Could not send authentication message");
    }
}

static void handle_server_error(const cJSON *message)
{
    const char *code = json_string(message, "code");
    if (code && (!strcmp(code, "authorization_changed") || !strcmp(code, "device_revoked") || !strcmp(code, "auth_failed"))) {
        invalidate_projection();
    }
    const char *error = json_string(message, "error");
    if (error == NULL) {
        error = "网关返回未知错误";
    }
    /* error 帧没有关联标识，只在语音请求等待中时归到当前轮（含旧网关不认识 assistant.*）。 */
    xSemaphoreTake(s_voice_mutex, portMAX_DELAY);
    if (oac_handle_error(&s_voice, error, &s_voice_event)) {
        if (s_voice_event.kind == OAC_EVENT_FAILED) voice_cancel_stream();
        ESP_LOGW(TAG, "voice error event=%d code=%s", s_voice_event.kind, s_voice_event.code);
        voice_publish();
    }
    xSemaphoreGive(s_voice_mutex);
    if (strcmp(error, "设备认证失败") == 0) {
        invalidate_projection();
        octo_ui_set_status("认证失效：清除 NVS 后重新配对", false);
        ESP_LOGE(TAG, "Stored device credential was rejected; explicit NVS reset is required");
        return;
    }
    char display_error[192];
    strlcpy(display_error, error, sizeof(display_error));
    octo_ui_set_status(display_error, s_authenticated);
}

static void handle_message_locked(const char *payload)
{
    cJSON *message = cJSON_Parse(payload);
    if (!cJSON_IsObject(message)) {
        ESP_LOGW(TAG, "Ignoring invalid WebSocket JSON");
        cJSON_Delete(message);
        return;
    }

    const char *type = json_string(message, "type");
    if (type == NULL) {
        cJSON_Delete(message);
        return;
    }
    if (atomic_load(&s_pairing.cancel_requested)) {
        cJSON_Delete(message);
        return;
    }

    if (!s_authenticated && (starts_with(type, "activity.") || starts_with(type, "quota.") ||
        starts_with(type, "audio.") || starts_with(type, "assistant.") || starts_with(type, "presentation.") || !strcmp(type, "sync") ||
        !strcmp(type, "reply.accepted"))) {
        cJSON_Delete(message);
        return;
    }

    if (strcmp(type, "hello") == 0) {
        send_authentication();
    } else if (strcmp(type, "pairing.required") == 0) {
        const char *code = json_string(message, "code");
        const char *expires_at = json_string(message, "expires_at");
        if (valid_activity_text(code, 16) && valid_activity_text(expires_at, 39)) {
            octo_ui_set_status("等待批准", false);
            octo_ui_show_pairing(code, expires_at);
        }
    } else if (strcmp(type, "pairing.approved") == 0) {
        const char *token = json_string(message, "token");
        if (token == NULL || save_device_token(token) != ESP_OK) {
            octo_ui_set_status("配对凭据保存失败", false);
        } else {
            octo_pairing_save_receipt(&s_pairing);
            if (!atomic_load(&s_pairing.cancel_requested)) send_authentication();
        }
    } else if (strcmp(type, "auth.ok") == 0) {
        invalidate_projection();
        s_authenticated = true;
        octo_glance_bind(CONFIG_OCTO_GATEWAY_WS_URL, CONFIG_OCTO_DEVICE_ID, s_device_token);
        presentation_avatar_bind(s_device_token, octo_ui_presentation_poster);
        if (octo_pairing_authenticated(&s_pairing)) octo_ui_pairing_success();
        octo_ui_set_status("已安全连接", true);
        ESP_LOGI(TAG, "Authenticated heap free=%u largest=%u", (unsigned)esp_get_free_heap_size(),
                 (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT));
        octo_voice_request_status();
    } else if (strcmp(type, "sync") == 0) {
        const cJSON *activities = cJSON_GetObjectItemCaseSensitive(message, "activities");
        if (cJSON_IsArray(activities)) {
            clear_activities();
            const cJSON *activity;
            cJSON_ArrayForEach(activity, activities) {
                if (cJSON_IsObject(activity)) {
                    upsert_activity(activity);
                }
            }
            render_list();
        }
    } else if (strcmp(type, "activity.created") == 0 ||
               strcmp(type, "activity.updated") == 0 ||
               strcmp(type, "activity.delivery.updated") == 0) {
        const cJSON *activity = cJSON_GetObjectItemCaseSensitive(message, "activity");
        if (cJSON_IsObject(activity)) {
            upsert_activity(activity);
        }
    } else if (strcmp(type, "reply.accepted") == 0) {
#ifdef OCTO_NATIVE_WIFI
        const cJSON *reply = cJSON_GetObjectItemCaseSensitive(message, "reply");
        if (cJSON_IsObject(reply)) octo_ui_reply_confirmed(json_string(reply, "activity_id"), json_string(message, "request_id"));
#endif
        octo_ui_show_feedback("回发已进入无工具测试端");
    } else if (strcmp(type, "quota.sync") == 0 || strcmp(type, "quota.updated") == 0) {
        const cJSON *quota = cJSON_GetObjectItemCaseSensitive(message, "quota");
        if (cJSON_IsObject(quota)) {
            static octo_quota_snapshot_t snapshot;
            parse_quota(quota, &snapshot);
            octo_ui_quota_update(&snapshot);
        }
    } else if (strcmp(type, "presentation.speech") == 0) {
        const char *intent = json_string(message, "intent");
        const char *job = json_string(message, "job_id");
        const cJSON *generation = cJSON_GetObjectItemCaseSensitive(message, "generation");
        const cJSON *client_generation = cJSON_GetObjectItemCaseSensitive(message, "client_generation");
        if (intent != NULL && strcmp(intent, "hitl") == 0 && cJSON_IsNumber(generation) &&
            generation->valuedouble >= 0 && generation->valuedouble <= INT_MAX && generation->valuedouble == generation->valueint &&
            cJSON_IsNumber(client_generation) && client_generation->valuedouble == 0) {
            passport_speech_assigned(job, s_device_token, 0, generation->valueint);
        }
    } else if (starts_with(type, "audio.") || starts_with(type, "assistant.")) {
        xSemaphoreTake(s_voice_mutex, portMAX_DELAY);
        if (oac_handle_message(&s_voice, message, &s_voice_event)) {
            const oac_event_kind_t kind = s_voice_event.kind;
            if (kind == OAC_EVENT_FAILED || kind == OAC_EVENT_UNCONFIGURED || kind == OAC_EVENT_CANCELLED) {
                voice_cancel_stream();
            }
            ESP_LOGI(TAG, "voice event=%d phase=%s code=%s bytes=%u", kind, oac_phase_name(s_voice.phase),
                     s_voice_event.code, (unsigned)strlen(s_voice_event.text));
#ifdef OCTO_PASSPORT_SELFTEST
            /* 仅显式诊断构建记录文字，正式版日志不含转写与回复内容。 */
            if (kind == OAC_EVENT_RECOGNIZED || kind == OAC_EVENT_REPLY || kind == OAC_EVENT_CONFIRM || kind == OAC_EVENT_FAILED) {
                ESP_LOGI(TAG, "voice text=%s", s_voice_event.text);
            }
#endif
            voice_publish();
            if (kind == OAC_EVENT_REPLY || kind == OAC_EVENT_ACTION_RESULT) {
                passport_speech_schedule(s_voice.turn_id, s_device_token, kind == OAC_EVENT_ACTION_RESULT ? "action_result" : "reply");
            }
        } else if (s_voice.stale_dropped) {
            ESP_LOGD(TAG, "voice stale dropped=%lu", (unsigned long)s_voice.stale_dropped);
        }
        xSemaphoreGive(s_voice_mutex);
    } else if (strcmp(type, "error") == 0) {
        handle_server_error(message);
    }
    cJSON_Delete(message);
}

static void handle_message(const char *payload)
{
    xSemaphoreTakeRecursive(s_projection_mutex, portMAX_DELAY);
    handle_message_locked(payload);
    xSemaphoreGiveRecursive(s_projection_mutex);
}

static void collect_ws_data(const esp_websocket_event_data_t *data)
{
    if (data->op_code != 0x1 && data->op_code != 0x0) {
        return;
    }
    if (data->payload_len <= 0 || data->payload_len > OCTO_MAX_WS_PAYLOAD ||
        data->payload_offset < 0 || data->data_len < 0 ||
        data->payload_offset + data->data_len > data->payload_len) {
        ESP_LOGW(TAG, "Rejecting oversized or malformed WebSocket frame");
        free(s_ws_payload);
        s_ws_payload = NULL;
        s_ws_payload_length = 0;
        return;
    }

    if (data->payload_offset == 0) {
        free(s_ws_payload);
        s_ws_payload = calloc((size_t)data->payload_len + 1, 1);
        s_ws_payload_length = s_ws_payload == NULL ? 0 : (size_t)data->payload_len;
    }
    if (s_ws_payload == NULL || s_ws_payload_length != (size_t)data->payload_len) {
        return;
    }

    memcpy(s_ws_payload + data->payload_offset, data->data_ptr, (size_t)data->data_len);
    if (data->payload_offset + data->data_len == data->payload_len) {
        s_ws_payload[s_ws_payload_length] = '\0';
        handle_message(s_ws_payload);
        free(s_ws_payload);
        s_ws_payload = NULL;
        s_ws_payload_length = 0;
    }
}

static void websocket_event_handler(void *handler_args, esp_event_base_t base, int32_t event_id,
                                    void *event_data)
{
    (void)handler_args;
    (void)base;
    esp_websocket_event_data_t *data = (esp_websocket_event_data_t *)event_data;
    switch (event_id) {
    case WEBSOCKET_EVENT_BEGIN:
        atomic_store(&s_ws_begun, true);
        break;
    case WEBSOCKET_EVENT_FINISH:
        atomic_store(&s_ws_finished, true);
        break;
    case WEBSOCKET_EVENT_CONNECTED:
        invalidate_projection();
        if (!atomic_load(&s_pairing.cancel_requested)) octo_ui_set_status("正在认证", false);
        break;
    case WEBSOCKET_EVENT_DISCONNECTED:
    case WEBSOCKET_EVENT_CLOSED: /* 正常关闭握手只发 CLOSED */
        invalidate_projection();
        if (!atomic_load(&s_pairing.cancel_requested)) octo_ui_set_status("网关断开，正在重连", false);
        break;
    case WEBSOCKET_EVENT_DATA:
        collect_ws_data(data);
        break;
    case WEBSOCKET_EVENT_ERROR:
        invalidate_projection();
        if (!atomic_load(&s_pairing.cancel_requested)) octo_ui_set_status("WebSocket 连接错误", false);
        break;
    default:
        break;
    }
}

static bool s_sntp_started;

/* 待机页时钟的时间来源：拿到 IP 后启动一次 SNTP 轮询（默认每小时校准）。
 * 网络不可达外网时校时失败只影响时钟显示，UI 其余功能不依赖它。 */
static void start_sntp_once(void)
{
    if (s_sntp_started) {
        return;
    }
    s_sntp_started = true;
    esp_sntp_setoperatingmode(SNTP_OPMODE_POLL);
    esp_sntp_setservername(0, CONFIG_OCTO_NTP_SERVER);
    esp_sntp_init();
}

static void wifi_event_handler(void *argument, esp_event_base_t base, int32_t event_id, void *event_data)
{
    (void)argument;
    (void)event_data;
    if (base == WIFI_EVENT && event_id == WIFI_EVENT_STA_START) {
        esp_wifi_connect();
    } else if (base == WIFI_EVENT && event_id == WIFI_EVENT_STA_DISCONNECTED) {
        xEventGroupClearBits(s_wifi_events, OCTO_WIFI_CONNECTED_BIT);
        invalidate_projection();
        octo_ui_set_status("Wi-Fi 断开，正在重连", false);
        esp_wifi_connect();
    } else if (base == IP_EVENT && event_id == IP_EVENT_STA_GOT_IP) {
        xEventGroupSetBits(s_wifi_events, OCTO_WIFI_CONNECTED_BIT);
        start_sntp_once();
        octo_ui_set_status("Wi-Fi 已连接", true);
    }
}

#ifndef OCTO_NATIVE_WIFI
static esp_err_t prepare_c6_coprocessor(void)
{
    ESP_RETURN_ON_ERROR(bsp_feature_enable(BSP_FEATURE_WIFI, true), TAG, "Could not power the C6");

    /* Match M5Unified Tab5 expander1: WLAN_PWR_EN + CHG_EN high, PWROFF low. */
    esp_io_expander_handle_t expander1 = bsp_io_expander1_init();
    ESP_RETURN_ON_FALSE(expander1 != NULL, ESP_FAIL, TAG, "IO expander 0x44 init failed");
    const uint32_t c6_outputs = BSP_WIFI_EN | IO_EXPANDER_PIN_NUM_4 |
                                IO_EXPANDER_PIN_NUM_5 | IO_EXPANDER_PIN_NUM_7;
    ESP_RETURN_ON_ERROR(esp_io_expander_set_dir(expander1, c6_outputs, IO_EXPANDER_OUTPUT),
                        TAG, "C6 expander direction failed");
    ESP_RETURN_ON_ERROR(esp_io_expander_set_level(expander1, BSP_WIFI_EN | IO_EXPANDER_PIN_NUM_7, 1),
                        TAG, "C6 / charge enable failed");
    ESP_RETURN_ON_ERROR(esp_io_expander_set_level(expander1, IO_EXPANDER_PIN_NUM_4 | IO_EXPANDER_PIN_NUM_5, 0),
                        TAG, "C6 expander low outputs failed");
    ESP_RETURN_ON_ERROR(
        esp_io_expander_set_output_mode(expander1, c6_outputs, IO_EXPANDER_OUTPUT_MODE_PUSH_PULL),
        TAG, "C6 expander push-pull failed");

    uint32_t wifi_level = 0;
    ESP_RETURN_ON_ERROR(esp_io_expander_get_level(expander1, BSP_WIFI_EN, &wifi_level),
                        TAG, "C6 power readback failed");
    ESP_LOGI(TAG, "C6 WLAN_PWR_EN readback=0x%lx", (unsigned long)wifi_level);
    (void)esp_io_expander_print_state(expander1);

    /* Internal antenna: expander0 P0 low. Display already owns this expander. */
    esp_io_expander_handle_t expander0 = bsp_io_expander_init();
    if (expander0 != NULL) {
        (void)esp_io_expander_set_dir(expander0, IO_EXPANDER_PIN_NUM_0, IO_EXPANDER_OUTPUT);
        (void)esp_io_expander_set_level(expander0, IO_EXPANDER_PIN_NUM_0, 0);
        (void)esp_io_expander_set_output_mode(expander0, IO_EXPANDER_PIN_NUM_0,
                                              IO_EXPANDER_OUTPUT_MODE_PUSH_PULL);
    }

    /* Release C6 EN before hosted pulses reset (active-low, run = HIGH). */
    const gpio_config_t reset_io = {
        .pin_bit_mask = 1ULL << CONFIG_ESP_HOSTED_HOST_RESET_GPIO,
        .mode = GPIO_MODE_OUTPUT,
        .pull_up_en = GPIO_PULLUP_DISABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type = GPIO_INTR_DISABLE,
    };
    ESP_RETURN_ON_ERROR(gpio_config(&reset_io), TAG, "C6 reset GPIO config failed");
    ESP_RETURN_ON_ERROR(gpio_set_level((gpio_num_t)CONFIG_ESP_HOSTED_HOST_RESET_GPIO, 1),
                        TAG, "C6 reset release failed");
    ESP_LOGI(TAG, "C6 EN GPIO%d parked HIGH before hosted init", CONFIG_ESP_HOSTED_HOST_RESET_GPIO);

    vTaskDelay(pdMS_TO_TICKS(2000));
    return ESP_OK;
}

#endif

static esp_err_t start_wifi(void)
{
    const size_t ssid_length = strlen(CONFIG_OCTO_WIFI_SSID);
    const size_t password_length = strlen(CONFIG_OCTO_WIFI_PASSWORD);
    if (ssid_length == 0 || ssid_length > 32 || password_length < 8 || password_length > 63) {
        ESP_LOGE(TAG, "Wi-Fi credentials are missing or outside WPA2 length limits");
        return ESP_ERR_INVALID_STATE;
    }

    esp_err_t err = esp_netif_init();
    if (err != ESP_OK) {
        return err;
    }
    err = esp_event_loop_create_default();
    if (err != ESP_OK && err != ESP_ERR_INVALID_STATE) {
        return err;
    }
    if (esp_netif_create_default_wifi_sta() == NULL) {
        return ESP_FAIL;
    }
    s_wifi_events = xEventGroupCreate();
    if (s_wifi_events == NULL) {
        return ESP_ERR_NO_MEM;
    }

#ifndef OCTO_NATIVE_WIFI
    ESP_RETURN_ON_ERROR(prepare_c6_coprocessor(), TAG, "Could not bring up the factory C6");
    if (esp_hosted_init() != 0 || esp_hosted_connect_to_slave() != 0) {
        ESP_LOGE(TAG, "Could not establish the ESP-Hosted link to the C6");
        return ESP_FAIL;
    }

#endif
    wifi_init_config_t wifi_init = WIFI_INIT_CONFIG_DEFAULT();
    ESP_RETURN_ON_ERROR(esp_wifi_init(&wifi_init), TAG, "Wi-Fi init failed");
    ESP_RETURN_ON_ERROR(esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, wifi_event_handler, NULL),
                        TAG, "Wi-Fi event registration failed");
    ESP_RETURN_ON_ERROR(esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, wifi_event_handler, NULL),
                        TAG, "IP event registration failed");

    wifi_config_t wifi_config = { 0 };
    strlcpy((char *)wifi_config.sta.ssid, CONFIG_OCTO_WIFI_SSID, sizeof(wifi_config.sta.ssid));
    strlcpy((char *)wifi_config.sta.password, CONFIG_OCTO_WIFI_PASSWORD, sizeof(wifi_config.sta.password));
    wifi_config.sta.threshold.authmode = WIFI_AUTH_WPA2_PSK;
    wifi_config.sta.scan_method = WIFI_ALL_CHANNEL_SCAN;
    ESP_RETURN_ON_ERROR(esp_wifi_set_storage(WIFI_STORAGE_RAM), TAG, "Wi-Fi storage setup failed");
    ESP_RETURN_ON_ERROR(esp_wifi_set_mode(WIFI_MODE_STA), TAG, "Wi-Fi mode setup failed");
    ESP_RETURN_ON_ERROR(esp_wifi_set_config(WIFI_IF_STA, &wifi_config), TAG, "Wi-Fi config failed");
    ESP_RETURN_ON_ERROR(esp_wifi_start(), TAG, "Wi-Fi start failed");

    octo_ui_set_status("正在连接 Wi-Fi", false);
    const EventBits_t bits = xEventGroupWaitBits(
        s_wifi_events, OCTO_WIFI_CONNECTED_BIT, pdFALSE, pdTRUE, pdMS_TO_TICKS(30000));
    return (bits & OCTO_WIFI_CONNECTED_BIT) != 0 ? ESP_OK : ESP_ERR_TIMEOUT;
}

static esp_err_t start_websocket(void)
{
    const bool secure = starts_with(CONFIG_OCTO_GATEWAY_WS_URL, "wss://");
    if (!secure && !starts_with(CONFIG_OCTO_GATEWAY_WS_URL, "ws://")) {
        ESP_LOGE(TAG, "Gateway URL must use ws:// or wss://");
        return ESP_ERR_INVALID_ARG;
    }

    esp_websocket_client_config_t config = {
        .uri = CONFIG_OCTO_GATEWAY_WS_URL,
        .buffer_size = 1024,
        .network_timeout_ms = 10000,
        .reconnect_timeout_ms = 2000,
        /* 默认 false：网关正常关闭（如重启）后客户端任务退出，永不重连 */
        .enable_close_reconnect = true,
        .crt_bundle_attach = secure ? esp_crt_bundle_attach : NULL,
    };
    s_websocket = esp_websocket_client_init(&config);
    if (s_websocket == NULL) {
        return ESP_ERR_NO_MEM;
    }
    ESP_RETURN_ON_ERROR(
        esp_websocket_register_events(s_websocket, WEBSOCKET_EVENT_ANY, websocket_event_handler, NULL),
        TAG, "WebSocket event registration failed");
    return esp_websocket_client_start(s_websocket);
}

static void fail_action(octo_ui_action_t action, const char *status)
{
#ifdef OCTO_NATIVE_WIFI
    if (action == OCTO_UI_ACTION_READ || action == OCTO_UI_ACTION_DISMISS || action == OCTO_UI_ACTION_REPLY) {
        octo_ui_action_failed(action, status, false);
        return;
    }
#endif
    if (action == OCTO_UI_ACTION_READ || action == OCTO_UI_ACTION_DISMISS) {
        octo_ui_restore_action(action, status);
        return;
    }
    octo_ui_set_status(status, s_authenticated);
}

static esp_err_t voice_send(int length)
{
    return length < 0 ? ESP_ERR_INVALID_STATE
                      : send_text(s_voice_frame, (size_t)length, pdMS_TO_TICKS(OCTO_VOICE_SEND_TIMEOUT_MS));
}

static void voice_log_heap(const char *stage)
{
    ESP_LOGI(TAG, "voice %s free=%u largest=%u min=%u", stage, (unsigned)heap_caps_get_free_size(MALLOC_CAP_8BIT),
             (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT),
             (unsigned)heap_caps_get_minimum_free_size(MALLOC_CAP_8BIT));
}

/* 采集结束或失败后收尾：确认采集任务已停、丢弃残留 PCM，并通知网关丢弃本段音频。 */
static void voice_stop_capture(bool notify_gateway, const char *code, const char *text)
{
    octo_sound_mic_stop();
    for (int waited = 0; octo_sound_mic_busy() && waited < 50; ++waited) vTaskDelay(pdMS_TO_TICKS(20));
    while (octo_sound_mic_read(s_voice_pcm, sizeof(s_voice_pcm), 0) > 0) {
    }
    xSemaphoreTake(s_voice_mutex, portMAX_DELAY);
    const int length = notify_gateway ? oac_build_audio_cancel(&s_voice, s_voice_frame, sizeof(s_voice_frame)) : -1;
    const bool still_capturing = s_voice.phase == OAC_PHASE_CAPTURING;
    if (code != NULL && still_capturing) voice_fail_locked(code, text);
    xSemaphoreGive(s_voice_mutex);
    if (length > 0) (void)voice_send(length);
}

static void voice_stream(uint32_t generation, bool new_conversation, bool project_round)
{
    if (atomic_load(&s_voice_cancel_generation) >= generation) return;
    char conversation_id[37], turn_id[37], audio_id[37];
    new_uuid_v4(turn_id);
    new_uuid_v4(audio_id);
    xSemaphoreTake(s_voice_mutex, portMAX_DELAY);
    const oac_status_t status = s_voice.status;
    const char *refusal = !s_authenticated ? "网关未连接，暂时不能语音" :
                          status.received && !status.supported ? "当前网关不支持语音助手" :
                          status.received && !status.stt_configured ? "语音识别服务未配置" :
                          status.received && !status.voice_input ? "此设备没有语音输入权限" : NULL;
    if (refusal != NULL) {
        voice_fail_locked(!s_authenticated ? "offline" : "unavailable", refusal);
        xSemaphoreGive(s_voice_mutex);
        return;
    }
    if (new_conversation || s_voice.conversation_id[0] == '\0') {
        new_uuid_v4(conversation_id);
        oac_new_conversation(&s_voice, conversation_id);
    }
    /* 项目/会话目标走 agent-input 转写（不产生助手轮次）；通用助手走原助手音频。 */
    ESP_LOGI(TAG, "voice route=%s", project_round ? "project" : "assistant");
    if (project_round) {
        oac_begin_transcribe_turn(&s_voice, turn_id, audio_id);
    } else {
        oac_begin_voice_turn(&s_voice, turn_id, audio_id);
    }
    s_voice_turn_generation = generation;
    atomic_store(&s_voice_stream_generation, generation);
    int length = oac_build_audio_begin(&s_voice, s_voice_frame, sizeof(s_voice_frame), 16000, 1, OCTO_VOICE_MAX_DURATION_MS);
    xSemaphoreGive(s_voice_mutex);
    if (voice_send(length) != ESP_OK) {
        xSemaphoreTake(s_voice_mutex, portMAX_DELAY);
        voice_fail_locked("send_failed", "语音没有发出，请检查网络后重试");
        xSemaphoreGive(s_voice_mutex);
        return;
    }
    if (!octo_sound_mic_start_stream()) {
        voice_stop_capture(true, "mic_busy", "麦克风暂时不可用，请稍后重试");
        return;
    }
    voice_log_heap("stream start");
    size_t pending = 0;
    uint32_t chunks = 0;
    for (;;) {
        if (atomic_load(&s_voice_cancel_generation) >= generation) {
            voice_stop_capture(true, NULL, NULL);
            ESP_LOGI(TAG, "voice stream cancelled chunks=%lu", (unsigned long)chunks);
            return;
        }
        if (octo_sound_mic_overflowed()) {
            voice_stop_capture(true, "network_slow", "网络太慢，录音已停止，请重试");
            return;
        }
        if (atomic_load(&s_voice_release_generation) >= generation) octo_sound_mic_stop();
        const bool capturing = octo_sound_mic_busy();
        const size_t got = octo_sound_mic_read(s_voice_pcm + pending, sizeof(s_voice_pcm) - pending, capturing ? 40 : 0);
        pending += got;
        if (pending == sizeof(s_voice_pcm) || (!capturing && got == 0 && pending > 0)) {
            xSemaphoreTake(s_voice_mutex, portMAX_DELAY);
            length = oac_build_audio_chunk(&s_voice, s_voice_frame, sizeof(s_voice_frame), s_voice_pcm, pending);
            xSemaphoreGive(s_voice_mutex);
            if (length < 0) {
                /* 网关已判本轮失败（事件已发 UI），停止采集即可。 */
                voice_stop_capture(true, NULL, NULL);
                return;
            }
            if (voice_send(length) != ESP_OK) {
                voice_stop_capture(true, "send_failed", "网络发送失败，请重试");
                return;
            }
            pending = 0;
            ++chunks;
            continue;
        }
        if (!capturing && got == 0 && pending == 0) break;
    }
    xSemaphoreTake(s_voice_mutex, portMAX_DELAY);
    length = oac_build_audio_end(&s_voice, s_voice_frame, sizeof(s_voice_frame));
    const uint32_t sent = s_voice.sent_bytes;
    xSemaphoreGive(s_voice_mutex);
    if (length < 0) return;
    if (voice_send(length) != ESP_OK) {
        xSemaphoreTake(s_voice_mutex, portMAX_DELAY);
        if (s_voice.phase == OAC_PHASE_UPLOADED) voice_fail_locked("send_failed", "录音没有发完，请重试");
        xSemaphoreGive(s_voice_mutex);
        return;
    }
    ESP_LOGI(TAG, "voice upload end chunks=%lu bytes=%lu captured=%lu", (unsigned long)chunks, (unsigned long)sent,
             (unsigned long)octo_sound_mic_captured_bytes());
    voice_log_heap("upload end");
}

/* 设备入口 agent-input HTTP：GET 无正文，POST 发 JSON。返回解析结果（调用方负责
 * cJSON_Delete），status_out 带回 HTTP 状态码；失败返回 NULL。正文有界读取。 */
static cJSON *agent_http_json(bool post, const char *path, const char *body, int *status_out)
{
    *status_out = 0;
    if (!s_authenticated || s_device_token[0] == '\0') return NULL;
    const char *authority = strstr(CONFIG_OCTO_GATEWAY_WS_URL, "://");
    if (authority == NULL) return NULL;
    authority += 3;
    const size_t length = strcspn(authority, "/");
    if (length == 0 || length > 255) return NULL;
    char url[512];
    snprintf(url, sizeof(url), "%s%.*s%s",
             starts_with(CONFIG_OCTO_GATEWAY_WS_URL, "wss:") ? "https://" : "http://",
             (int)length, authority, path);
    const esp_http_client_config_t config = {
        .url = url,
        .method = post ? HTTP_METHOD_POST : HTTP_METHOD_GET,
        .timeout_ms = 12000,
        .disable_auto_redirect = true,
        .crt_bundle_attach = esp_crt_bundle_attach,
    };
    esp_http_client_handle_t client = esp_http_client_init(&config);
    char bearer[OCTO_TOKEN_CAPACITY + 8];
    snprintf(bearer, sizeof(bearer), "Bearer %s", s_device_token);
    bool ok = client != NULL;
    char *response = NULL;
    size_t used = 0;
    if (ok) {
        esp_http_client_set_header(client, "Authorization", bearer);
        esp_http_client_set_header(client, "x-octo-device-id", CONFIG_OCTO_DEVICE_ID);
        esp_http_client_set_header(client, "Octoooo-Protocol-Version", "1.1.0");
        if (post) esp_http_client_set_header(client, "Content-Type", "application/json");
        ok = esp_http_client_open(client, post && body != NULL ? (int)strlen(body) : 0) == ESP_OK;
    }
    if (ok && post && body != NULL) {
        ok = esp_http_client_write(client, body, (int)strlen(body)) == (int)strlen(body);
    }
    if (ok) {
        const int64_t content_length = esp_http_client_fetch_headers(client);
        *status_out = esp_http_client_get_status_code(client);
        ok = content_length <= 16 * 1024;
    }
    if (ok) {
        char chunk[512];
        for (;;) {
            const int got = esp_http_client_read(client, chunk, sizeof(chunk));
            if (got < 0) { ok = false; break; }
            if (got == 0) { ok = esp_http_client_is_complete_data_received(client); break; }
            if (used + (size_t)got > 16 * 1024) { ok = false; break; }
            char *grown = realloc(response, used + (size_t)got + 1);
            if (grown == NULL) { ok = false; break; }
            response = grown;
            memcpy(response + used, chunk, (size_t)got);
            used += (size_t)got;
            response[used] = '\0';
        }
    }
    if (client != NULL) esp_http_client_cleanup(client);
    memset(bearer, 0, sizeof(bearer));
    cJSON *json = ok && response != NULL ? cJSON_Parse(response) : NULL;
    free(response);
    return json;
}

/* 进入语音页时拉一次目录：项目与会话目标均来自网关授权面。 */
static void agent_fetch_catalog(void)
{
    const unsigned epoch = atomic_load(&s_agent_epoch);
    int status = 0;
    cJSON *json = agent_http_json(false, "/v2/agent-input/catalog", NULL, &status);
    xSemaphoreTakeRecursive(s_projection_mutex, portMAX_DELAY);
    if (epoch != atomic_load(&s_agent_epoch) || !s_authenticated) {
        xSemaphoreGiveRecursive(s_projection_mutex); cJSON_Delete(json); return;
    }
    if (!cJSON_IsObject(json)) {
        octo_ui_agent_catalog(NULL, 0, NULL, 0, "项目目录暂不可用");
        cJSON_Delete(json);
        xSemaphoreGiveRecursive(s_projection_mutex);
        return;
    }
    static octo_agent_project_t projects[OCTO_AGENT_PROJECT_MAX];
    static octo_agent_session_t sessions[OCTO_AGENT_SESSION_MAX];
    unsigned project_count = 0, session_count = 0;
    const cJSON *project;
    cJSON_ArrayForEach(project, cJSON_GetObjectItemCaseSensitive(json, "projects")) {
        if (project_count >= OCTO_AGENT_PROJECT_MAX) break;
        const char *id = json_string(project, "id");
        const char *name = json_string(project, "name");
        if (id == NULL || name == NULL) continue;
        octo_agent_project_t *out = &projects[project_count++];
        copy_json_string(out->id, sizeof(out->id), project, "id");
        copy_json_string(out->name, sizeof(out->name), project, "name");
        copy_json_string(out->revision, sizeof(out->revision), project, "workspace_revision");
    }
    const cJSON *session;
    cJSON_ArrayForEach(session, cJSON_GetObjectItemCaseSensitive(json, "sessions")) {
        if (session_count >= OCTO_AGENT_SESSION_MAX) break;
        const char *id = json_string(session, "id");
        const char *title = json_string(session, "title");
        if (id == NULL || title == NULL) continue;
        octo_agent_session_t *out = &sessions[session_count++];
        copy_json_string(out->id, sizeof(out->id), session, "id");
        copy_json_string(out->title, sizeof(out->title), session, "title");
    }
    octo_ui_agent_catalog(projects, project_count, sessions, session_count, NULL);
    cJSON_Delete(json);
    xSemaphoreGiveRecursive(s_projection_mutex);
}

/* POST /v2/agent-input/requests：网关按 request_id 幂等，重试与首次共用本函数不双发。 */
static bool agent_receipt_matches(const cJSON *json)
{
    const char *id = json_string(json, "id"), *session = json_string(json, "session_id");
    const char *state = json_string(json, "state");
    if (!id || !session || !state || strcmp(id, s_agent_request_id) || !session[0] ||
        (s_agent_session[0] && strcmp(session, s_agent_session))) return false;
    return !strcmp(state, "queued") || !strcmp(state, "dispatching") || !strcmp(state, "delivered") ||
        !strcmp(state, "completed") || !strcmp(state, "delivery_unknown") || !strcmp(state, "cancelled") ||
        !strcmp(state, "expired") || !strcmp(state, "failed");
}

static void agent_submit_post(void)
{
    if (!s_agent_pending_valid) {
        octo_ui_agent_failed("没有可提交的问题");
        return;
    }
    cJSON *body = cJSON_CreateObject();
    if (body != NULL) {
        cJSON_AddStringToObject(body, "request_id", s_agent_request_id);
        if (s_agent_session[0] != '\0') cJSON_AddStringToObject(body, "session_id", s_agent_session);
        else cJSON_AddStringToObject(body, "project_id", s_agent_project);
        /* 项目目标必须带工作区版本；会话目标已绑定，不校验。 */
        if (s_agent_session[0] == '\0' && s_agent_revision[0] != '\0') {
            cJSON_AddStringToObject(body, "workspace_revision", s_agent_revision);
        }
        cJSON_AddStringToObject(body, "text", s_agent_text);
    }
    char *wire = body != NULL ? cJSON_PrintUnformatted(body) : NULL;
    cJSON_Delete(body);
    if (wire == NULL) {
        octo_ui_agent_failed("请求构造失败，请重试");
        return;
    }
    const unsigned epoch = atomic_load(&s_agent_epoch);
    int status = 0;
    cJSON *json = agent_http_json(true, "/v2/agent-input/requests", wire, &status);
    cJSON_free(wire);
    xSemaphoreTakeRecursive(s_projection_mutex, portMAX_DELAY);
    if (epoch != atomic_load(&s_agent_epoch) || !s_authenticated) {
        xSemaphoreGiveRecursive(s_projection_mutex); cJSON_Delete(json); return;
    }
    if (status == 202 && cJSON_IsObject(json) && agent_receipt_matches(json)) {
        s_agent_pending_valid = false;
        octo_ui_agent_done(json_string(json, "session_id"));
    } else {
        const char *detail = cJSON_IsObject(json) ? json_string(json, "error") : NULL;
        if (detail == NULL && cJSON_IsObject(json)) detail = json_string(json, "message");
        octo_ui_agent_failed(detail != NULL ? detail : "回执未知，请先核对原请求。");
    }
    cJSON_Delete(json);
    xSemaphoreGiveRecursive(s_projection_mutex);
}

static void agent_queue_poll(void)
{
    if (s_agent_request_id[0] == '\0') return;
    char path[128];
    snprintf(path, sizeof(path), "/v2/agent-input/request?request_id=%s", s_agent_request_id);
    const unsigned epoch = atomic_load(&s_agent_epoch);
    int status = 0;
    cJSON *json = agent_http_json(false, path, NULL, &status);
    xSemaphoreTakeRecursive(s_projection_mutex, portMAX_DELAY);
    if (epoch != atomic_load(&s_agent_epoch) || !s_authenticated) {
        xSemaphoreGiveRecursive(s_projection_mutex); cJSON_Delete(json); return;
    }
    if (status == 200 && cJSON_IsObject(json) && agent_receipt_matches(json)) {
        if (s_agent_pending_valid) {
            s_agent_pending_valid = false; s_agent_retry_allowed = false;
            octo_ui_agent_done(json_string(json, "session_id"));
        }
        const char *state = json_string(json, "state"), *result = json_string(json, "result");
        const cJSON *rev = cJSON_GetObjectItemCaseSensitive(json, "revision");
        const int revision = state && !strcmp(state, "completed") && result && result[0] && cJSON_IsNumber(rev) ? (int)rev->valuedouble : 0;
        if (revision != s_agent_result_revision || revision <= 0) passport_speech_cancel();
        s_agent_result_revision = revision;
        octo_ui_agent_state(state, json_string(json, "reason"), result);
    } else if (s_agent_pending_valid) {
        s_agent_retry_allowed = status == 404;
        octo_ui_agent_failed(s_agent_retry_allowed ? "原请求不存在。再次确认可重试同一请求。" : "回执仍未知。保留原请求，不会自动重发。");
    } else if (status == 403 || status == 404) {
        s_agent_result_revision = 0; passport_speech_cancel();
        octo_ui_agent_state("failed", "请求不可见或授权已失效", NULL);
    }
    /* 其余失败保持上次状态，下一轮轮询再试。 */
    cJSON_Delete(json);
    xSemaphoreGiveRecursive(s_projection_mutex);
}

static void voice_command(const octo_action_message_t *action)
{
    if (action->voice_command == VOICE_COMMAND_AGENT_CATALOG) {
        agent_fetch_catalog();
        return;
    }
    if (action->voice_command == VOICE_COMMAND_AGENT_RETRY) {
        if (s_agent_retry_allowed) { s_agent_retry_allowed = false; agent_submit_post(); }
        else agent_queue_poll();
        return;
    }
    if (action->voice_command == VOICE_COMMAND_AGENT_SUBMIT) {
        agent_submit_post();
        return;
    }
    if (action->voice_command == VOICE_COMMAND_AGENT_QUEUE) {
        agent_queue_poll();
        return;
    }
    if (action->voice_command == VOICE_COMMAND_START_NEW || action->voice_command == VOICE_COMMAND_START_CONTINUE) {
        /* 边录边传期间关闭 Wi-Fi 省电：modem sleep 让路由器把 TCP ACK 攒到下个信标（实测最长约 450ms），
         * 发送阻塞超过 8KB 采集缓冲（约 250ms）就溢出成“网络太慢”。传完立即恢复，照顾电池。 */
        (void)esp_wifi_set_ps(WIFI_PS_NONE);
        voice_stream(action->voice_generation, action->voice_command == VOICE_COMMAND_START_NEW, action->voice_project_round);
        (void)esp_wifi_set_ps(WIFI_PS_MIN_MODEM);
        return;
    }
    if (action->voice_command == VOICE_COMMAND_STATUS) {
        if (s_authenticated) voice_request_status();
        return;
    }
    xSemaphoreTake(s_voice_mutex, portMAX_DELAY);
    int length = -1, second = -1;
    static char cancel_audio[160];
    if (action->voice_command == VOICE_COMMAND_CANCEL) {
        if (s_voice_turn_generation <= action->voice_generation && s_voice.phase != OAC_PHASE_IDLE) {
            if (oac_phase_waiting(s_voice.phase) && s_voice.audio_id[0]) {
                second = oac_build_audio_cancel(&s_voice, cancel_audio, sizeof(cancel_audio));
            }
            if (s_voice.phase != OAC_PHASE_DONE && s_voice.phase != OAC_PHASE_FAILED && s_voice.phase != OAC_PHASE_CANCELLED) {
                length = oac_build_cancel(&s_voice, s_voice_frame, sizeof(s_voice_frame));
            }
            oac_abandon_turn(&s_voice);
        }
    } else {
        length = oac_build_confirm(&s_voice, s_voice_frame, sizeof(s_voice_frame),
                                   action->voice_command == VOICE_COMMAND_CONFIRM_ACCEPT);
    }
    xSemaphoreGive(s_voice_mutex);
    if (second > 0) (void)send_text(cancel_audio, (size_t)second, pdMS_TO_TICKS(OCTO_VOICE_SEND_TIMEOUT_MS));
    if (length < 0) return;
    if (voice_send(length) != ESP_OK && action->voice_command != VOICE_COMMAND_CANCEL) {
        xSemaphoreTake(s_voice_mutex, portMAX_DELAY);
        if (s_voice.phase == OAC_PHASE_EXECUTING) voice_fail_locked("send_failed", "选择没有发出，未执行任何操作");
        xSemaphoreGive(s_voice_mutex);
    }
}

static bool voice_enqueue(voice_command_t command, uint32_t generation)
{
    if (s_action_queue == NULL) return false;
    octo_action_message_t message = { .action = OCTO_UI_ACTION_BACK, .voice_command = (uint8_t)command,
                                      .voice_generation = generation };
    if (command == VOICE_COMMAND_START_NEW || command == VOICE_COMMAND_START_CONTINUE) {
        message.voice_project_round = octo_voice_project_round();
    }
    return xQueueSend(s_action_queue, &message, 0) == pdTRUE;
}

void octo_voice_request_status(void)
{
    (void)voice_enqueue(VOICE_COMMAND_STATUS, 0);
}

bool octo_voice_start(bool new_conversation)
{
    const uint32_t generation = atomic_fetch_add(&s_voice_generation, 1) + 1;
    return voice_enqueue(new_conversation ? VOICE_COMMAND_START_NEW : VOICE_COMMAND_START_CONTINUE, generation);
}

void octo_voice_release(void)
{
    atomic_store(&s_voice_release_generation, atomic_load(&s_voice_generation));
}

void octo_voice_cancel(void)
{
    passport_speech_cancel();
    const uint32_t generation = atomic_load(&s_voice_generation);
    atomic_store(&s_voice_cancel_generation, generation);
    (void)voice_enqueue(VOICE_COMMAND_CANCEL, generation);
}

void octo_voice_confirm(bool accept)
{
    (void)voice_enqueue(accept ? VOICE_COMMAND_CONFIRM_ACCEPT : VOICE_COMMAND_CONFIRM_REJECT, 0);
}

void octo_voice_agent_catalog(void)
{
    (void)voice_enqueue(VOICE_COMMAND_AGENT_CATALOG, 0);
}

/* 参数在入队时拷入本模块缓存：提交严格串行（每轮识别完成才触发一次）。 */
void octo_voice_agent_submit(const char *project_id, const char *revision, const char *session_id,
                             const char *text)
{
    if (s_agent_pending_valid) { octo_ui_agent_failed("先核对上一次请求，未创建新请求。"); return; }
    const bool has_project = project_id != NULL && project_id[0] != '\0';
    const bool has_session = session_id != NULL && session_id[0] != '\0';
    if (text == NULL || text[0] == '\0' || has_project == has_session) {
        octo_ui_agent_failed("提问目标无效");
        return;
    }
    s_agent_result_revision = 0; passport_speech_cancel();
    strlcpy(s_agent_project, has_project ? project_id : "", sizeof(s_agent_project));
    strlcpy(s_agent_revision, revision != NULL ? revision : "", sizeof(s_agent_revision));
    strlcpy(s_agent_session, has_session ? session_id : "", sizeof(s_agent_session));
    strlcpy(s_agent_text, text, sizeof(s_agent_text));
    new_uuid_v4(s_agent_request_id);
    s_agent_pending_valid = true;
    s_agent_retry_allowed = false;
    (void)voice_enqueue(VOICE_COMMAND_AGENT_SUBMIT, 0);
}

void octo_voice_agent_retry(void)
{
    if (s_agent_pending_valid) (void)voice_enqueue(VOICE_COMMAND_AGENT_RETRY, 0);
}

bool octo_voice_agent_pending(void) { return s_agent_pending_valid; }

void octo_voice_agent_queue(void)
{
    if (s_agent_request_id[0] != '\0') (void)voice_enqueue(VOICE_COMMAND_AGENT_QUEUE, 0);
}

static void personal_fetch(void)
{
    const unsigned epoch=atomic_load(&s_agent_epoch);
    octo_summary_t *snapshot=calloc(1,sizeof(*snapshot));
    if(!snapshot)return;
    const unsigned offset=octo_ui_personal_offset();
    octo_summary_fetch_page(agent_http_json,snapshot,offset);
    if(epoch==atomic_load(&s_agent_epoch)&&s_authenticated)octo_ui_personal_update(snapshot);
    free(snapshot);
}

/* Stop from the action task, never from the WebSocket callback itself. */
static bool pairing_stop(void *unused)
{
    (void)unused;
    const esp_err_t result = esp_websocket_client_stop(s_websocket);
    return result == ESP_OK || atomic_load(&s_ws_finished);
}
static void pairing_clear(void *unused)
{
    (void)unused;
    free(s_ws_payload); s_ws_payload = NULL; s_ws_payload_length = 0;
    invalidate_projection();
}
static bool pairing_start(void *unused) { (void)unused; return esp_websocket_client_start(s_websocket) == ESP_OK; }
static bool pairing_has_token(void *unused) { (void)unused; return s_device_token[0] != '\0'; }
static void pairing_cancelled(void *unused, bool saved) { (void)unused; octo_ui_pairing_cancelled(saved); }
static void pairing_cancel_failed(void *unused) { (void)unused; octo_ui_pairing_cancel_failed(); }
static void pairing_retry_failed(void *unused) { (void)unused; octo_ui_pairing_retry_failed(); }
static const octo_pairing_task_ops_t PAIRING_OPS = {
    pairing_stop, pairing_clear, pairing_start, pairing_has_token,
    pairing_cancelled, pairing_cancel_failed, pairing_retry_failed,
};

static void action_task(void *argument)
{
    (void)argument;
    octo_action_message_t action;
    octo_pairing_task_t pairing_task = { &s_pairing, &s_ws_begun, &s_ws_finished, false };
    while (true) {
        octo_pairing_task_step(&pairing_task, &PAIRING_OPS, NULL);
        if (xQueueReceive(s_action_queue, &action, pdMS_TO_TICKS(1000)) != pdTRUE) {
            continue;
        }
        if (action.action == OCTO_UI_ACTION_PAIR_CANCEL || action.action == OCTO_UI_ACTION_PAIR_RETRY) continue;
        if(action.action==OCTO_UI_ACTION_PERSONAL_REFRESH){personal_fetch();continue;}
        if (action.voice_command != VOICE_COMMAND_NONE) {
            voice_command(&action);
            continue;
        }

        if (action.action == OCTO_UI_ACTION_BACK || action.action == OCTO_UI_ACTION_OPEN) {
            xSemaphoreTakeRecursive(s_projection_mutex, portMAX_DELAY);
            if (!s_authenticated) {
                xSemaphoreGiveRecursive(s_projection_mutex);
                continue;
            }
        }
        if (action.action == OCTO_UI_ACTION_BACK) {
            static octo_ui_activity_summary_t summaries[OCTO_ACTIVITY_CAPACITY];
            const size_t count = collect_summaries(summaries);
            octo_ui_return_to_list(summaries, count);
            xSemaphoreGiveRecursive(s_projection_mutex);
            continue;
        }
        if (action.action == OCTO_UI_ACTION_OPEN) {
            const int index = find_activity(action.activity_id);
            if (index >= 0) {
                const octo_activity_t *activity = &s_activities[index];
                octo_ui_show_detail(activity->id, activity->title, activity->body,
                                    activity->created_at);
            } else {
                /* 目标事项可能刚被其他端已读/关闭，退回列表而不是卡在输入页。 */
                static octo_ui_activity_summary_t summaries[OCTO_ACTIVITY_CAPACITY];
                const size_t count = collect_summaries(summaries);
                octo_ui_return_to_list(summaries, count);
            }
            xSemaphoreGiveRecursive(s_projection_mutex);
            continue;
        }
        if (!s_authenticated) {
            fail_action(action.action, "尚未认证，动作未发送");
            continue;
        }

        const char *message_type = NULL;
        const char *reply_text = NULL;
        switch (action.action) {
        case OCTO_UI_ACTION_READ:
            message_type = "activity.read";
            break;
        case OCTO_UI_ACTION_DISMISS:
            message_type = "activity.dismiss";
            break;
        case OCTO_UI_ACTION_REPLY:
            message_type = "reply.submit";
            reply_text = CONFIG_OCTO_REPLY_TEXT;
            break;
        case OCTO_UI_ACTION_REPLY_2:
            if (!valid_activity_text(CONFIG_OCTO_REPLY_TEXT_2, 4000)) {
                octo_ui_set_status("该预置回复未配置", s_authenticated);
                continue;
            }
            message_type = "reply.submit";
            reply_text = CONFIG_OCTO_REPLY_TEXT_2;
            break;
        case OCTO_UI_ACTION_REPLY_TEXT:
            /* 自由文本与固定回发同权：仍由网关强制写入无工具测试端。 */
            if (!valid_activity_text(action.text, OCTO_UI_FREE_REPLY_MAX)) {
                octo_ui_set_status("回发内容为空或超长，未发送", s_authenticated);
                continue;
            }
            message_type = "reply.submit";
            reply_text = action.text;
            break;
        default:
            octo_ui_set_status("未知操作，未发送", s_authenticated);
            continue;
        }

        cJSON *message = new_message(message_type);
        if (message != NULL) {
            cJSON_AddStringToObject(message, "activity_id", action.activity_id);
            if (reply_text != NULL) {
                cJSON_AddStringToObject(message, "text", reply_text);
#ifdef OCTO_NATIVE_WIFI
                char request_id[37]; new_uuid_v4(request_id);
                if (cJSON_AddStringToObject(message, "request_id", request_id) == NULL) {
                    cJSON_Delete(message); message = NULL;
                } else octo_ui_track_reply(action.activity_id, request_id);
#endif
            }
        }
        const esp_err_t send_result = send_json(message);
        if (send_result != ESP_OK) {
#ifdef OCTO_NATIVE_WIFI
            const bool uncertain = send_result != ESP_ERR_NO_MEM && send_result != ESP_ERR_INVALID_STATE;
            octo_ui_action_failed(action.action, uncertain ? "发送结果未确认，请在电脑核对" : "动作未发送，请稍后重试", uncertain);
#else
            fail_action(action.action, "动作发送失败，请重试");
#endif
        }
    }
}

void octo_network_submit_action(octo_ui_action_t action, const char *activity_id,
                                const char *text)
{
    if (s_action_queue == NULL) {
        return;
    }
    if (action == OCTO_UI_ACTION_PAIR_ACK) { octo_pairing_acknowledge(&s_pairing); return; }
    if (action == OCTO_UI_ACTION_PAIR_CANCEL || action == OCTO_UI_ACTION_PAIR_RETRY) {
        if (action == OCTO_UI_ACTION_PAIR_CANCEL) octo_pairing_request_cancel(&s_pairing);
        else octo_pairing_request_retry(&s_pairing);
        const octo_action_message_t wake = { .action = action };
        (void)xQueueSend(s_action_queue, &wake, 0); /* invalidation may reset the queue */
        return;
    }
    if (action == OCTO_UI_ACTION_BACK || action == OCTO_UI_ACTION_PERSONAL_REFRESH) {
        octo_action_message_t message = { .action = action };
        message.activity_id[0] = '\0';
        message.text[0] = '\0';
        if (xQueueSend(s_action_queue, &message, 0) != pdTRUE) {
            fail_action(action, "动作队列已满，请稍后重试");
        }
        return;
    }
    if (activity_id == NULL || strnlen(activity_id, 37) != 36) {
        return;
    }
    if (action == OCTO_UI_ACTION_REPLY_TEXT &&
        (text == NULL || !valid_activity_text(text, OCTO_UI_FREE_REPLY_MAX))) {
        octo_ui_set_status("回发内容为空或超长，未发送", s_authenticated);
        return;
    }
    octo_action_message_t message = { .action = action };
    strlcpy(message.activity_id, activity_id, sizeof(message.activity_id));
    if (text != NULL) {
        strlcpy(message.text, text, sizeof(message.text));
    } else {
        message.text[0] = '\0';
    }
    if (xQueueSend(s_action_queue, &message, 0) != pdTRUE) {
        fail_action(action, "动作队列已满，请稍后重试");
    }
}

esp_err_t octo_network_start(void)
{
    if (!valid_device_id(CONFIG_OCTO_DEVICE_ID) ||
        !valid_activity_text(CONFIG_OCTO_DEVICE_LABEL, 80) ||
        !valid_activity_text(CONFIG_OCTO_REPLY_TEXT, 4000) ||
        (strlen(CONFIG_OCTO_REPLY_TEXT_2) > 0 &&
         !valid_activity_text(CONFIG_OCTO_REPLY_TEXT_2, 4000))) {
        ESP_LOGE(TAG, "Device id, label or fixed reply violates the gateway contract");
        return ESP_ERR_INVALID_ARG;
    }
    s_action_queue = xQueueCreate(OCTO_ACTION_QUEUE_LENGTH, sizeof(octo_action_message_t));
    s_send_mutex = xSemaphoreCreateMutex();
    s_projection_mutex = xSemaphoreCreateRecursiveMutex();
    s_voice_mutex = xSemaphoreCreateMutex();
    if (s_action_queue == NULL || s_send_mutex == NULL || s_projection_mutex == NULL || s_voice_mutex == NULL) {
        return ESP_ERR_NO_MEM;
    }
    oac_init(&s_voice);

    ESP_RETURN_ON_ERROR(initialize_nvs(), TAG, "NVS initialization failed");
    ESP_RETURN_ON_ERROR(load_device_token(), TAG, "NVS credential read failed");
    ESP_RETURN_ON_ERROR(start_wifi(), TAG, "Wi-Fi connection failed");
    ESP_RETURN_ON_ERROR(start_websocket(), TAG, "WebSocket startup failed");

    if (xTaskCreate(action_task, "octo_actions", 6144, NULL, 5, NULL) != pdPASS) {
        return ESP_ERR_NO_MEM;
    }
    return ESP_OK;
}

bool octo_voice_agent_listen(void) {
    if (!s_projection_mutex || xSemaphoreTakeRecursive(s_projection_mutex, 0) != pdTRUE) return false;
    const bool ready = s_authenticated && s_agent_result_revision > 0 && !s_agent_pending_valid;
    if (ready) passport_speech_result(s_agent_request_id, s_agent_result_revision, s_device_token);
    xSemaphoreGiveRecursive(s_projection_mutex); return ready;
}
