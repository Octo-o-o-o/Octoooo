#include "octo_network.h"
#ifdef OCTO_NATIVE_WIFI
#include "octo_wait.h"
#endif

#include <ctype.h>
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
#include "mbedtls/base64.h"
#include "octo_audio.h"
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
/* 语音上传分片：18 KB 原始 PCM → 24 KB base64，整个 JSON 帧稳在 32 KB 上限内。 */
#define OCTO_AUDIO_CHUNK_RAW (18 * 1024)
#define OCTO_AUDIO_BASE64_CAPACITY (24 * 1024 + 8)
#define OCTO_AUDIO_BYTES_PER_MS 32

typedef struct {
    bool used;
    char id[37];
    char created_at[40];
    char *title;
    char *body;
} octo_activity_t;

typedef struct {
    octo_ui_action_t action;
    char activity_id[37];
    char text[OCTO_UI_FREE_REPLY_MAX + 1];
} octo_action_message_t;

static const char *TAG = "octo_network";
static const char *NVS_NAMESPACE = "octoooo";
static const char *NVS_TOKEN_KEY = "device_token";

static EventGroupHandle_t s_wifi_events;
static QueueHandle_t s_action_queue;
static SemaphoreHandle_t s_send_mutex;
static SemaphoreHandle_t s_projection_mutex;
static esp_websocket_client_handle_t s_websocket;
static bool s_authenticated;
static char s_device_token[OCTO_TOKEN_CAPACITY];
static char *s_ws_payload;
static size_t s_ws_payload_length;
static octo_activity_t s_activities[OCTO_ACTIVITY_CAPACITY];

/* 语音上传：audio_id 每次上传重新生成；草稿模式（submit:false）下识别文本只回投
 * 到设备输入框，不直接落 test-inbox。 */
static bool s_audio_pending;
static char s_audio_base64[OCTO_AUDIO_BASE64_CAPACITY];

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

static void invalidate_projection(void)
{
    xSemaphoreTakeRecursive(s_projection_mutex, portMAX_DELAY);
    s_authenticated = false;
    s_audio_pending = false;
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
    if (value == NULL) {
        return false;
    }
    const size_t length = strnlen(value, maximum_bytes + 1);
    return length > 0 && length <= maximum_bytes;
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

    esp_err_t result = ESP_ERR_INVALID_STATE;
    if (s_websocket != NULL && esp_websocket_client_is_connected(s_websocket) &&
        xSemaphoreTake(s_send_mutex, pdMS_TO_TICKS(2000)) == pdTRUE) {
        const int sent = esp_websocket_client_send_text(
            s_websocket, encoded, strlen(encoded), pdMS_TO_TICKS(2000));
        xSemaphoreGive(s_send_mutex);
        result = sent >= 0 ? ESP_OK : ESP_FAIL;
    }
    cJSON_free(encoded);
    return result;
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
    cJSON *message;
    if (s_device_token[0] == '\0') {
        message = new_message("pair.request");
        if (message != NULL) {
            cJSON_AddStringToObject(message, "device_id", CONFIG_OCTO_DEVICE_ID);
            cJSON_AddStringToObject(message, "label", CONFIG_OCTO_DEVICE_LABEL);
        }
    } else {
        message = new_message("auth");
        if (message != NULL) {
            cJSON_AddStringToObject(message, "device_id", CONFIG_OCTO_DEVICE_ID);
            cJSON_AddStringToObject(message, "token", s_device_token);
        }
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
    /* 语音上传等待应答期间的 error（如旧网关的「未知 WS 消息类型」）视为语音通道失败。 */
    if (s_audio_pending) {
        s_audio_pending = false;
        octo_ui_voice_event(OCTO_UI_VOICE_FAILED, error);
    }
    if (strcmp(error, "设备认证失败") == 0) {
        invalidate_projection();
        octo_ui_set_status("认证失效：清除 NVS 后重新配对", false);
        ESP_LOGE(TAG, "Stored device credential was rejected; explicit NVS reset is required");
        return;
    }
    char display_error[192];
    strlcpy(display_error, error, sizeof(display_error));
    octo_ui_set_status(display_error, false);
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

    if (!s_authenticated && (starts_with(type, "activity.") || starts_with(type, "quota.") ||
        starts_with(type, "audio.") || !strcmp(type, "sync") || !strcmp(type, "reply.accepted"))) {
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
            send_authentication();
        }
    } else if (strcmp(type, "auth.ok") == 0) {
        invalidate_projection();
        s_authenticated = true;
        octo_ui_set_status("已安全连接", true);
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
    } else if (strcmp(type, "audio.accepted") == 0) {
        s_audio_pending = false;
        octo_ui_voice_event(OCTO_UI_VOICE_RECOGNIZING, NULL);
    } else if (strcmp(type, "audio.result") == 0) {
        s_audio_pending = false;
        const char *status = json_string(message, "status");
        if (status != NULL && strcmp(status, "recognized") == 0) {
            octo_ui_voice_event(OCTO_UI_VOICE_RECOGNIZED, json_string(message, "text"));
        } else if (status != NULL && strcmp(status, "unconfigured") == 0) {
            octo_ui_voice_event(OCTO_UI_VOICE_UNCONFIGURED, NULL);
        } else {
            octo_ui_voice_event(OCTO_UI_VOICE_FAILED, json_string(message, "error"));
        }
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
    case WEBSOCKET_EVENT_CONNECTED:
        invalidate_projection();
        octo_ui_set_status("正在认证", false);
        break;
    case WEBSOCKET_EVENT_DISCONNECTED:
        invalidate_projection();
        octo_ui_set_status("网关断开，正在重连", false);
        break;
    case WEBSOCKET_EVENT_DATA:
        collect_ws_data(data);
        break;
    case WEBSOCKET_EVENT_ERROR:
        invalidate_projection();
        octo_ui_set_status("WebSocket 连接错误", false);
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
        .buffer_size = 4096,
        .network_timeout_ms = 10000,
        .reconnect_timeout_ms = 2000,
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
    if (action == OCTO_UI_ACTION_AUDIO_UPLOAD) {
        octo_ui_voice_event(OCTO_UI_VOICE_FAILED, status);
        return;
    }
    octo_ui_set_status(status, false);
}

/* 发送 audio.begin → audio.chunk ×N → audio.end；任一帧失败即进入可重试的失败态。
 * 草稿模式（submit:false）：识别文本只回投设备输入框，不直接落 test-inbox。 */
static void upload_audio(const char *activity_id)
{
    if (octo_audio_is_recording()) {
        return;
    }
    const uint8_t *pcm = octo_audio_last_buffer();
    const size_t length = octo_audio_last_len();
    if (pcm == NULL || length == 0) {
        octo_ui_voice_event(OCTO_UI_VOICE_FAILED, "没有可上传的录音");
        return;
    }

    char audio_id[37];
    new_uuid_v4(audio_id);

    bool ok = false;
    cJSON *begin = new_message("audio.begin");
    if (begin != NULL) {
        cJSON_AddStringToObject(begin, "audio_id", audio_id);
        if (activity_id != NULL && activity_id[0] != '\0') {
            cJSON_AddStringToObject(begin, "activity_id", activity_id);
        }
        cJSON_AddStringToObject(begin, "codec", "pcm-s16le");
        cJSON_AddNumberToObject(begin, "sample_rate", 16000);
        cJSON_AddNumberToObject(begin, "channels", 1);
        cJSON_AddNumberToObject(begin, "duration_ms",
                                (double)(length / OCTO_AUDIO_BYTES_PER_MS));
        cJSON_AddFalseToObject(begin, "submit");
        ok = send_json(begin) == ESP_OK;
    }

    size_t offset = 0;
    int seq = 0;
    while (ok && offset < length) {
        const size_t chunk = length - offset < OCTO_AUDIO_CHUNK_RAW ? length - offset
                                                                    : OCTO_AUDIO_CHUNK_RAW;
        size_t encoded_length = 0;
        if (mbedtls_base64_encode((unsigned char *)s_audio_base64, sizeof(s_audio_base64),
                                  &encoded_length, pcm + offset, chunk) != 0) {
            ok = false;
            break;
        }
        s_audio_base64[encoded_length] = '\0';
        cJSON *message = new_message("audio.chunk");
        if (message != NULL) {
            cJSON_AddStringToObject(message, "audio_id", audio_id);
            cJSON_AddNumberToObject(message, "seq", seq);
            cJSON_AddStringToObject(message, "data", s_audio_base64);
            ok = send_json(message) == ESP_OK;
        }
        offset += chunk;
        ++seq;
    }

    if (ok) {
        cJSON *end = new_message("audio.end");
        if (end != NULL) {
            cJSON_AddStringToObject(end, "audio_id", audio_id);
            ok = send_json(end) == ESP_OK;
        }
    }

    if (ok) {
        s_audio_pending = true;
        ESP_LOGI(TAG, "Audio upload sent: %u bytes in %d chunks", (unsigned int)length, seq);
    } else {
        octo_ui_voice_event(OCTO_UI_VOICE_FAILED, "语音上传发送失败，请重试");
    }
}

/* 录音完成（停止键或 15s 封顶）后在录音任务上下文里触发，进动作队列走统一发送路径。 */
static void audio_done_cb(const uint8_t *pcm, size_t len, uint32_t duration_ms, esp_err_t err,
                          void *ctx)
{
    (void)pcm;
    (void)duration_ms;
    (void)ctx;
    if (err != ESP_OK) {
        octo_ui_voice_event(OCTO_UI_VOICE_FAILED, "录音失败，请重试");
        return;
    }
    if (len == 0) {
        octo_ui_voice_event(OCTO_UI_VOICE_FAILED, "录音为空，请重试");
        return;
    }
    const char *activity_id = octo_audio_activity_id();
    if (strnlen(activity_id, 37) != 36) {
        octo_ui_voice_event(OCTO_UI_VOICE_FAILED, "请先选择一条事项");
        return;
    }
    octo_ui_voice_event(OCTO_UI_VOICE_UPLOADING, NULL);
    octo_network_submit_action(OCTO_UI_ACTION_AUDIO_UPLOAD, activity_id, NULL);
}

static void action_task(void *argument)
{
    (void)argument;
    octo_action_message_t action;
    while (true) {
        if (xQueueReceive(s_action_queue, &action, portMAX_DELAY) != pdTRUE) {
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
            if (action.action == OCTO_UI_ACTION_AUDIO_UPLOAD) {
                octo_ui_voice_event(OCTO_UI_VOICE_FAILED, "尚未认证，语音未发送");
            } else {
                fail_action(action.action, "尚未认证，动作未发送");
            }
            continue;
        }
        if (action.action == OCTO_UI_ACTION_AUDIO_UPLOAD) {
            upload_audio(action.activity_id);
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
                octo_ui_set_status("该预置回复未配置", false);
                continue;
            }
            message_type = "reply.submit";
            reply_text = CONFIG_OCTO_REPLY_TEXT_2;
            break;
        case OCTO_UI_ACTION_REPLY_TEXT:
            /* 自由文本与固定回发同权：仍由网关强制写入无工具测试端。 */
            if (!valid_activity_text(action.text, OCTO_UI_FREE_REPLY_MAX)) {
                octo_ui_set_status("回发内容为空或超长，未发送", false);
                continue;
            }
            message_type = "reply.submit";
            reply_text = action.text;
            break;
        default:
            octo_ui_set_status("未知操作，未发送", false);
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
    if (action == OCTO_UI_ACTION_BACK) {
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
        octo_ui_set_status("回发内容为空或超长，未发送", false);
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
    if (s_action_queue == NULL || s_send_mutex == NULL || s_projection_mutex == NULL) {
        return ESP_ERR_NO_MEM;
    }
    octo_audio_set_done_cb(audio_done_cb, NULL);

    ESP_RETURN_ON_ERROR(initialize_nvs(), TAG, "NVS initialization failed");
    ESP_RETURN_ON_ERROR(load_device_token(), TAG, "NVS credential read failed");
    ESP_RETURN_ON_ERROR(start_wifi(), TAG, "Wi-Fi connection failed");
    ESP_RETURN_ON_ERROR(start_websocket(), TAG, "WebSocket startup failed");

    if (xTaskCreate(action_task, "octo_actions", 6144, NULL, 5, NULL) != pdPASS) {
        return ESP_ERR_NO_MEM;
    }
    return ESP_OK;
}
