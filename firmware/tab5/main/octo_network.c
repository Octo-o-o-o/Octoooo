#include <stdatomic.h>
#include "bounded_text.h"
#include "../../shared/consumption_glance.h"
#include "../../shared/pairing_task.h"
#include "../../shared/personal_summary.h"
#include "presentation_avatar_esp.h"
#include "octo_network.h"
#include "octo_device_status.h"
#include "octo_page.h"

#include <ctype.h>
#include <math.h>
#include <limits.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/time.h>
#include <time.h>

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
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_random.h"
#include "esp_sntp.h"
#include "esp_websocket_client.h"
#include "esp_wifi.h"
#include "mbedtls/base64.h"
#include "octo_assistant_client.h"
#include "octo_assistant_ui.h"
#include "octo_audio.h"
#include "octo_speech.h"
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
/* 助手上传分块：2880 字节 PCM → 3840 字符 base64，整帧低于 WS 客户端 4096 字节缓冲。 */
#define OCTO_ASSISTANT_CHUNK_BYTES 2880

typedef struct {
    bool used;
    char id[37];
    char created_at[40];
    char *title;
    char *body;
} octo_activity_t;

typedef enum {
    ASSISTANT_COMMAND_NONE,
    ASSISTANT_COMMAND_UPLOAD,
    ASSISTANT_COMMAND_CONFIRM_ACCEPT,
    ASSISTANT_COMMAND_CONFIRM_REJECT,
    ASSISTANT_COMMAND_CANCEL,
    ASSISTANT_COMMAND_STATUS,
    ASSISTANT_COMMAND_NEW_CONVERSATION,
    ASSISTANT_COMMAND_AGENT_CATALOG,
    ASSISTANT_COMMAND_AGENT_SUBMIT,
    ASSISTANT_COMMAND_AGENT_RETRY,
    ASSISTANT_COMMAND_AGENT_QUEUE,
    ASSISTANT_COMMAND_AGENT_WITHDRAW,
} assistant_command_t;

typedef struct {
    octo_ui_action_t action;
    char activity_id[37];
    char text[OCTO_UI_FREE_REPLY_MAX + 1];
    uint8_t assistant_command;
} octo_action_message_t;

static const char *TAG = "octo_network";
static const char *NVS_NAMESPACE = "octoooo";
static const char *NVS_TOKEN_KEY = "device_token";

static EventGroupHandle_t s_wifi_events;
static QueueHandle_t s_action_queue;
static SemaphoreHandle_t s_send_mutex;
static esp_websocket_client_handle_t s_websocket;
static octo_pairing_control_t s_pairing = {0};
static atomic_bool s_ws_begun, s_ws_finished;
static bool s_authenticated;
static unsigned s_projection_epoch;
static SemaphoreHandle_t s_projection_mutex;
static octo_page_t s_page;
static bool s_history_mode;
static bool s_loading_page;
static bool s_projection_has_lease;
static TickType_t s_projection_fetched;
static char s_device_token[OCTO_TOKEN_CAPACITY];
static char *s_ws_payload;
static size_t s_ws_payload_length;
static octo_activity_t s_activities[OCTO_ACTIVITY_CAPACITY];

/* 语音上传：audio_id 每次上传重新生成；草稿模式（submit:false）下识别文本只回投
 * 到设备输入框，不直接落 test-inbox。 */
static bool s_audio_pending;
static char s_audio_base64[OCTO_AUDIO_BASE64_CAPACITY];
/* 当前草稿上传的 audio_id：旧请求迟到的 accepted/result 不得覆盖新录音或输入框。 */
static char s_audio_id[37];

/* 语音助手（不依赖选中事项）：协议状态由 s_assistant_mutex 保护，发送帧只归动作任务使用。
 * 锁序：projection → assistant → 显示锁。录完整段后分块上传。 */
static SemaphoreHandle_t s_assistant_mutex;
static oac_client_t s_assistant;
static oac_event_t s_assistant_event;
static char s_assistant_frame[4096];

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
static atomic_bool s_status_enqueued, s_catalog_enqueued;
static int s_agent_msg_revision;
static bool s_agent_result_ready;

static void assistant_disconnected(void);
static void assistant_request_status(void);
static void assistant_handle_message(const cJSON *message);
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

typedef struct {
    int rank;
    char observed[40];
    octo_ui_observation_t row;
} octo_observation_entry_t;

static int octo_observation_entry_cmp(const void *left, const void *right)
{
    const octo_observation_entry_t *a = (const octo_observation_entry_t *)left;
    const octo_observation_entry_t *b = (const octo_observation_entry_t *)right;
    if (a->rank != b->rank) return a->rank - b->rank;
    return strcmp(b->observed, a->observed);
}

/* 与各端统一：待处理 > 进行中 > 已完成 > 其他；用量与未知沉底。 */
static int octo_source_rank(const cJSON *value)
{
    const char *status = json_string(value, "status");
    const char *availability = json_string(value, "availability");
    if (availability != NULL && strcmp(availability, "healthy") != 0) return 3;
    if (status == NULL) return 3;
    if (strcmp(status, "needs_attention") == 0) return 0;
    if (strcmp(status, "running") == 0) return 1;
    if (strcmp(status, "completed") == 0) return 2;
    return 3;
}

/* 与 octo_ui.c 相同的网关 UTC ISO8601：YYYY-MM-DDTHH:MM:SS[.sss]Z。 */
static bool parse_iso8601_utc(const char *text, time_t *out)
{
    if (text == NULL || strlen(text) < 19 || text[4] != '-' || text[7] != '-' ||
        text[10] != 'T' || text[13] != ':' || text[16] != ':') {
        return false;
    }
    int digits[14];
    const int positions[14] = { 0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15, 17, 18 };
    for (size_t index = 0; index < 14; ++index) {
        const unsigned char current = (unsigned char)text[positions[index]];
        if (!isdigit(current)) {
            return false;
        }
        digits[index] = current - '0';
    }
    const int year = digits[0] * 1000 + digits[1] * 100 + digits[2] * 10 + digits[3];
    const int month = digits[4] * 10 + digits[5];
    const int day = digits[6] * 10 + digits[7];
    const int hour = digits[8] * 10 + digits[9];
    const int minute = digits[10] * 10 + digits[11];
    const int second = digits[12] * 10 + digits[13];
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 ||
        second > 60) {
        return false;
    }
    const int adjusted_year = month <= 2 ? year - 1 : year;
    const int era = (adjusted_year >= 0 ? adjusted_year : adjusted_year - 399) / 400;
    const unsigned yoe = (unsigned)(adjusted_year - era * 400);
    const unsigned doy =
        (153 * (unsigned)(month + (month > 2 ? -3 : 9)) + 2) / 5 + (unsigned)day - 1;
    const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    const long days = (long)era * 146097 + (long)doe - 719468;
    *out = (time_t)(days * 86400 + hour * 3600 + minute * 60 + second);
    return true;
}

/* 待机钟只认 2026-01-01 之后的时间；网关 server_time 可在 SNTP 不可达时校时。 */
static void apply_server_time(const char *iso)
{
    time_t parsed = 0;
    if (!parse_iso8601_utc(iso, &parsed) || parsed < 1767225600) {
        return;
    }
    const struct timeval tv = { .tv_sec = parsed, .tv_usec = 0 };
    if (settimeofday(&tv, NULL) != 0) {
        ESP_LOGW(TAG, "settimeofday failed");
        return;
    }
    ESP_LOGI(TAG, "clock from gateway %s", iso);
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

/* quota.sync / quota.updated 的投影体解析进定长快照。 */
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
        if (snap->account_count >= OCTO_QUOTA_MAX_ACCOUNTS || !cJSON_IsObject(account)) {
            continue;
        }
        octo_quota_account_t *out = &snap->accounts[snap->account_count];
        copy_json_string(out->provider, sizeof(out->provider), account, "provider");
        copy_json_string(out->account, sizeof(out->account), account, "account");
        copy_json_string(out->label, sizeof(out->label), account, "label");
        const cJSON *windows = cJSON_GetObjectItemCaseSensitive(account, "windows");
        const cJSON *window;
        cJSON_ArrayForEach(window, windows) {
            if (out->window_count >= OCTO_QUOTA_MAX_WINDOWS || !cJSON_IsObject(window)) {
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

/* 分页里的 usage 事实只作补充；首页 16 条通常全是事项，不能覆盖 quota.sync。 */
static bool parse_page_quota(const cJSON *items, octo_quota_snapshot_t *snap)
{
    memset(snap, 0, sizeof(*snap));
    const cJSON *item;
    cJSON_ArrayForEach(item, items) {
        const char *kind = json_string(item, "kind");
        if (!kind || strcmp(kind, "usage") != 0) {
            continue;
        }
        const cJSON *fact = cJSON_GetObjectItemCaseSensitive(item, "value");
        if (!cJSON_IsObject(fact)) {
            continue;
        }
        /* The legacy quota widget has percent-only storage and progress bars. */
        const char *metric = json_string(fact, "metric");
        if (metric != NULL && strcmp(metric, "used_percent") != 0) {
            continue;
        }
        const char *provider = json_string(fact, "provider");
        const char *account = json_string(fact, "account");
        if (provider == NULL || account == NULL) {
            continue;
        }
        octo_quota_account_t *out = NULL;
        for (size_t index = 0; index < snap->account_count; ++index) {
            if (strcmp(snap->accounts[index].provider, provider) == 0 &&
                strcmp(snap->accounts[index].account, account) == 0) {
                out = &snap->accounts[index];
                break;
            }
        }
        if (out == NULL) {
            if (snap->account_count >= OCTO_QUOTA_MAX_ACCOUNTS) {
                continue;
            }
            out = &snap->accounts[snap->account_count++];
            strlcpy(out->provider, provider, sizeof(out->provider));
            strlcpy(out->account, account, sizeof(out->account));
            copy_json_string(out->label, sizeof(out->label), fact, "provider");
        }
        if (out->window_count >= OCTO_QUOTA_MAX_WINDOWS) {
            continue;
        }
        octo_quota_window_t *slot = &out->windows[out->window_count++];
        copy_json_string(slot->key, sizeof(slot->key), fact, "window");
        copy_json_string(slot->title, sizeof(slot->title), fact, "window");
        copy_json_string(slot->sampled_at, sizeof(slot->sampled_at), fact, "observed_at");
        copy_json_string(slot->resets_at, sizeof(slot->resets_at), fact, "resets_at");
        const cJSON *value = cJSON_GetObjectItemCaseSensitive(fact, "value");
        if (cJSON_IsNumber(value) && isfinite(value->valuedouble) && value->valuedouble >= 0) {
            slot->used_percent = (float)value->valuedouble;
            slot->has_value = true;
        }
        slot->stale = cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(fact, "stale")) ||
                      slot->sampled_at[0] == '\0';
        const cJSON *minutes = cJSON_GetObjectItemCaseSensitive(fact, "window_minutes");
        if (cJSON_IsNumber(minutes) && minutes->valuedouble > 0 &&
            minutes->valuedouble <= INT32_MAX) {
            slot->window_minutes = (int)minutes->valuedouble;
        }
    }
    if (snap->account_count > 0) {
        snap->sampler_configured = true;
    }
    return snap->account_count > 0;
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

/* 项目/会话 pending 落 NVS：POST 发出前断电不丢 request_id，重启后可按原 ID 重试；
 * 网关 202 接收后立即清除（服务端已持有，重试无意义）。 */
static void agent_pending_save(void)
{
    nvs_handle_t handle;
    if (nvs_open(NVS_NAMESPACE, NVS_READWRITE, &handle) != ESP_OK) return;
    nvs_set_str(handle, "agent_proj", s_agent_project);
    nvs_set_str(handle, "agent_rev", s_agent_revision);
    nvs_set_str(handle, "agent_sess", s_agent_session);
    nvs_set_str(handle, "agent_rid", s_agent_request_id);
    nvs_set_str(handle, "agent_txt", s_agent_text);
    nvs_commit(handle);
    nvs_close(handle);
}

static void agent_pending_clear(void)
{
    nvs_handle_t handle;
    if (nvs_open(NVS_NAMESPACE, NVS_READWRITE, &handle) != ESP_OK) return;
    nvs_erase_key(handle, "agent_proj");
    nvs_erase_key(handle, "agent_rev");
    nvs_erase_key(handle, "agent_sess");
    nvs_erase_key(handle, "agent_rid");
    nvs_erase_key(handle, "agent_txt");
    nvs_commit(handle);
    nvs_close(handle);
}

static void agent_pending_load(void)
{
    nvs_handle_t handle;
    if (nvs_open(NVS_NAMESPACE, NVS_READONLY, &handle) != ESP_OK) return;
    size_t rid = sizeof(s_agent_request_id);
    size_t txt = sizeof(s_agent_text);
    const bool present = nvs_get_str(handle, "agent_rid", s_agent_request_id, &rid) == ESP_OK &&
                         nvs_get_str(handle, "agent_txt", s_agent_text, &txt) == ESP_OK &&
                         s_agent_request_id[0] != '\0' && s_agent_text[0] != '\0';
    if (present) {
        size_t size = sizeof(s_agent_project);
        nvs_get_str(handle, "agent_proj", s_agent_project, &size);
        size = sizeof(s_agent_revision);
        nvs_get_str(handle, "agent_rev", s_agent_revision, &size);
        size = sizeof(s_agent_session);
        nvs_get_str(handle, "agent_sess", s_agent_session, &size);
        /* 项目与会话互斥才视为有效 pending，否则按损坏丢弃。 */
        s_agent_pending_valid = (s_agent_project[0] != '\0') != (s_agent_session[0] != '\0');
    }
    nvs_close(handle);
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
        if (!s_loading_page) render_list();
    }
}

static bool upsert_activity(const cJSON *activity)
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
        return false;
    }
    if (!s_history_mode && !activity_is_visible(status)) {
        remove_activity(id);
        return true;
    }

    char *new_title = strdup(title);
    char *new_body = strdup(body);
    if (new_title == NULL || new_body == NULL) {
        free(new_title);
        free(new_body);
        ESP_LOGE(TAG, "Not enough memory for Activity payload");
        return false;
    }

    const int index = activity_slot(id);
    octo_activity_t *slot = &s_activities[index];
    free_activity(slot);
    slot->used = true;
    strlcpy(slot->id, id, sizeof(slot->id));
    strlcpy(slot->created_at, created_at, sizeof(slot->created_at));
    slot->title = new_title;
    slot->body = new_body;
    if (!s_loading_page) render_list();
    return true;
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

static void clear_projection_locked(bool disconnected)
{
    if (disconnected) octo_glance_bind(NULL, NULL, NULL);
    atomic_fetch_add(&s_agent_epoch, 1);
    s_agent_result_ready = false; octo_speech_cancel();
    ++s_projection_epoch;
    s_projection_has_lease = false;
    if (disconnected) s_authenticated = false;
    clear_activities();
    memset(&s_page, 0, sizeof(s_page));
    octo_ui_observations_update(NULL, 0);
    octo_ui_show_list(NULL, 0);
    /* 快照过期/重认证只清事项页，不把已到的用量投影打成空卡。 */
    if (disconnected) {
        octo_ui_set_authenticated(false, s_device_token[0] != '\0');
        octo_audio_cancel();
        static const octo_quota_snapshot_t empty_quota;
        octo_ui_quota_update(&empty_quota);
        s_audio_id[0] = '\0';
        if (s_audio_pending) {
            s_audio_pending = false;
            octo_ui_voice_event(OCTO_UI_VOICE_FAILED, "连接已中断，请重试");
        }
        assistant_disconnected();
        octo_assistant_ui_invalidate();
    }
}

static void invalidate_projection(bool disconnected)
{
    presentation_avatar_bind(NULL, octo_ui_presentation_poster);
    octo_speech_cancel();
    xSemaphoreTake(s_projection_mutex, portMAX_DELAY);
    clear_projection_locked(disconnected);
    xSemaphoreGive(s_projection_mutex);
}

static void fetch_quota(void)
{
    xSemaphoreTake(s_projection_mutex, portMAX_DELAY);
    const unsigned epoch = s_projection_epoch;
    const bool authenticated = s_authenticated;
    xSemaphoreGive(s_projection_mutex);
    if (!authenticated || s_device_token[0] == '\0') {
        return;
    }
    const char *authority = strstr(CONFIG_OCTO_GATEWAY_WS_URL, "://");
    if (authority == NULL) {
        return;
    }
    authority += 3;
    const size_t length = strcspn(authority, "/");
    if (length == 0 || length > 255) {
        return;
    }
    char url[512];
    snprintf(url, sizeof(url), "%s%.*s/v1/quota",
             starts_with(CONFIG_OCTO_GATEWAY_WS_URL, "wss:") ? "https://" : "http://",
             (int)length, authority);
    const esp_http_client_config_t config = {
        .url = url,
        .method = HTTP_METHOD_GET,
        .timeout_ms = 15000,
        .disable_auto_redirect = true,
        .crt_bundle_attach = esp_crt_bundle_attach,
    };
    esp_http_client_handle_t client = esp_http_client_init(&config);
    char bearer[OCTO_TOKEN_CAPACITY + 8];
    snprintf(bearer, sizeof(bearer), "Bearer %s", s_device_token);
    bool ok = client != NULL;
    int status = 0;
    char *body = NULL;
    size_t used = 0;
    if (ok) {
        esp_http_client_set_header(client, "Authorization", bearer);
        esp_http_client_set_header(client, "x-octo-device-id", CONFIG_OCTO_DEVICE_ID);
        esp_http_client_set_header(client, "Octoooo-Protocol-Version", "1.1.0");
        ok = esp_http_client_open(client, 0) == ESP_OK;
    }
    if (ok) {
        const int64_t content_length = esp_http_client_fetch_headers(client);
        status = esp_http_client_get_status_code(client);
        ok = status == 200 && content_length <= 64 * 1024;
    }
    if (ok) {
        char chunk[1024];
        for (;;) {
            const int got = esp_http_client_read(client, chunk, sizeof(chunk));
            if (got < 0) {
                ok = false;
                break;
            }
            if (got == 0) {
                ok = esp_http_client_is_complete_data_received(client);
                break;
            }
            if (used + (size_t)got > 64 * 1024) {
                ok = false;
                break;
            }
            char *grown = realloc(body, used + (size_t)got + 1);
            if (grown == NULL) {
                ok = false;
                break;
            }
            body = grown;
            memcpy(body + used, chunk, (size_t)got);
            used += (size_t)got;
            body[used] = '\0';
        }
    }
    if (client != NULL) {
        esp_http_client_cleanup(client);
    }
    memset(bearer, 0, sizeof(bearer));
    if (status == 403) {
        octo_ui_quota_forbidden();
        free(body);
        return;
    }
    cJSON *json = ok && body != NULL ? cJSON_Parse(body) : NULL;
    free(body);
    const cJSON *quota = cJSON_IsObject(json) ? cJSON_GetObjectItemCaseSensitive(json, "quota") : NULL;
    xSemaphoreTake(s_projection_mutex, portMAX_DELAY);
    if (epoch == s_projection_epoch && s_authenticated && cJSON_IsObject(quota)) {
        static octo_quota_snapshot_t snapshot;
        parse_quota(quota, &snapshot);
        octo_ui_quota_update(&snapshot);
    }
    xSemaphoreGive(s_projection_mutex);
    cJSON_Delete(json);
}

static void fetch_snapshot_page(bool next)
{
    xSemaphoreTake(s_projection_mutex, portMAX_DELAY);
    const unsigned epoch = s_projection_epoch;
    const bool authenticated = s_authenticated;
    const octo_page_t previous = s_page;
    xSemaphoreGive(s_projection_mutex);
    if (!authenticated) { octo_ui_set_status("尚未认证，请等待重连", false); return; }
    if (next && (previous.complete || previous.next[0] == '\0')) {
        octo_ui_set_status("已到最后一页，可刷新第一页", true); return;
    }
    const char *authority = strstr(CONFIG_OCTO_GATEWAY_WS_URL, "://");
    if (!authority) return;
    authority += 3;
    const size_t length = strcspn(authority, "/");
    if (length > 255) return;
    char url[512];
    snprintf(url, sizeof(url), "%s%.*s/v2/sync/snapshot?limit=%d%s%s",
             starts_with(CONFIG_OCTO_GATEWAY_WS_URL, "wss:") ? "https://" : "http://",
             (int)length, authority, OCTO_PAGE_LIMIT, next ? "&page=" : "", next ? previous.next : "");
    const esp_http_client_config_t config = {
        .url = url, .method = HTTP_METHOD_GET, .timeout_ms = 15000,
        .disable_auto_redirect = true, .crt_bundle_attach = esp_crt_bundle_attach,
    };
    esp_http_client_handle_t client = esp_http_client_init(&config);
    char bearer[OCTO_TOKEN_CAPACITY + 8];
    snprintf(bearer, sizeof(bearer), "Bearer %s", s_device_token);
    bool ok = client != NULL;
    int status = 0;
    char *body = NULL;
    size_t used = 0;
    if (ok) {
        esp_http_client_set_header(client, "Authorization", bearer);
        esp_http_client_set_header(client, "x-octo-device-id", CONFIG_OCTO_DEVICE_ID);
        esp_http_client_set_header(client, "Octoooo-Protocol-Version", "1.1.0");
        ok = esp_http_client_open(client, 0) == ESP_OK;
    }
    if (ok) {
        const int64_t content_length = esp_http_client_fetch_headers(client);
        status = esp_http_client_get_status_code(client);
        ok = status == 200 && content_length <= 512 * 1024;
    }
    if (ok) {
        char chunk[1024];
        for (;;) {
            const int got = esp_http_client_read(client, chunk, sizeof(chunk));
            if (got < 0) { ok = false; break; }
            if (got == 0) { ok = esp_http_client_is_complete_data_received(client); break; }
            if (used + (size_t)got > 512 * 1024) { ok = false; break; }
            char *grown = realloc(body, used + (size_t)got + 1);
            if (!grown) { ok = false; break; }
            body = grown; memcpy(body + used, chunk, (size_t)got); used += (size_t)got; body[used] = '\0';
        }
    }
    if (client) esp_http_client_cleanup(client);
    memset(bearer, 0, sizeof(bearer));
    cJSON *json = ok && body ? cJSON_Parse(body) : NULL;
    free(body);
    octo_page_t parsed;
    ok = json && octo_page_parse(json, next ? &previous : NULL, &parsed);
    xSemaphoreTake(s_projection_mutex, portMAX_DELAY);
    if (epoch != s_projection_epoch || !s_authenticated) {
        xSemaphoreGive(s_projection_mutex); cJSON_Delete(json); return;
    }
    if (ok) {
        clear_activities(); s_loading_page = true;
        const cJSON *item;
        cJSON_ArrayForEach(item, cJSON_GetObjectItemCaseSensitive(json, "items")) {
            const char *kind = json_string(item, "kind");
            if (kind && strcmp(kind, "activity") == 0 && !upsert_activity(cJSON_GetObjectItemCaseSensitive(item, "value"))) { ok = false; break; }
        }
        s_loading_page = false;
    }
    if (ok) {
        s_page = parsed;
        s_projection_has_lease = true;
        s_projection_fetched = xTaskGetTickCount();
        static octo_quota_snapshot_t quota_page;
        if (parse_page_quota(cJSON_GetObjectItemCaseSensitive(json, "items"), &quota_page)) {
            octo_ui_quota_update(&quota_page);
        }
        static octo_ui_activity_summary_t summaries[OCTO_ACTIVITY_CAPACITY];
        const size_t count = collect_summaries(summaries);
        octo_ui_show_history_page(summaries, count);
        static octo_ui_observation_t observations[OCTO_PAGE_LIMIT];
        static octo_observation_entry_t entries[OCTO_PAGE_LIMIT];
        size_t observation_count = 0;
        const cJSON *item;
        cJSON_ArrayForEach(item, cJSON_GetObjectItemCaseSensitive(json, "items")) {
            if (observation_count >= OCTO_PAGE_LIMIT) break;
            const char *kind = json_string(item, "kind");
            const cJSON *value = cJSON_GetObjectItemCaseSensitive(item, "value");
            if (!kind || strcmp(kind, "activity") == 0) continue;
            const char *status = json_string(value, "status");
            const char *label = "状态未知";
            if (status && strcmp(status, "running") == 0) label = "运行中";
            else if (status && strcmp(status, "idle") == 0) label = "空闲";
            else if (status && strcmp(status, "needs_attention") == 0) label = "需要关注";
            else if (status && strcmp(status, "completed") == 0) label = "已完成";
            else if (status && strcmp(status, "failed") == 0) label = "失败";
            const char *observed = json_string(value, "source_observed_at");
            if (!observed) label = "状态未知";
            octo_observation_entry_t *entry = &entries[observation_count];
            entry->rank = strcmp(kind, "source") == 0 ? octo_source_rank(value) : 4;
            strlcpy(entry->observed, observed ? observed : "", sizeof(entry->observed));
            snprintf(entry->row.text, sizeof(entry->row.text),
                     strcmp(kind, "usage") == 0 ? "订阅用量 · 只读 · 本页详情见用量页" : "来源观察 · %s · 只读\n观测 %s",
                     label, observed ? observed : "时间未知");
            ++observation_count;
        }
        qsort(entries, observation_count, sizeof(entries[0]), octo_observation_entry_cmp);
        for (size_t index = 0; index < observation_count; ++index) observations[index] = entries[index].row;
        octo_ui_observations_update(observations, observation_count);
        char label[160];
        snprintf(label, sizeof(label), "%s · 授权记录 %d–%d / %d%s", s_history_mode ? "含历史" : "未读筛选",
                 parsed.total ? parsed.offset + 1 : 0, parsed.offset + parsed.count, parsed.total,
                 parsed.complete ? " · 已到末页" : " · 可继续下一页");
        octo_ui_set_status(label, true);
    } else {
        const bool revoked = (status == 401 || status == 403);
        clear_projection_locked(revoked);
        if (revoked) octo_ui_set_authenticated(false, false);
        octo_ui_set_status("快照失效或读取失败，内容已清除；请刷新第一页", false);
    }
    xSemaphoreGive(s_projection_mutex);
    cJSON_Delete(json);
    fetch_quota();
}

static void handle_server_error(const cJSON *message)
{
    const char *code = json_string(message, "code");
    if (code && (strcmp(code, "authorization_changed") == 0 || strcmp(code, "auth_failed") == 0 || strcmp(code, "device_revoked") == 0)) {
        invalidate_projection(true);
        if (strcmp(code, "authorization_changed") == 0) send_authentication();
        else octo_ui_set_authenticated(false, false);
    }
    const char *error = json_string(message, "error");
    if (error == NULL) {
        error = "网关返回未知错误";
    }
    /* 语音上传等待应答期间的 error（如旧网关的「未知 WS 消息类型」）视为语音通道失败。 */
    if (s_audio_pending) {
        s_audio_pending = false;
        s_audio_id[0] = '\0';
        octo_ui_voice_event(OCTO_UI_VOICE_FAILED, error);
    }
    /* error 帧没有关联标识，只在助手请求等待中时归到当前轮（含旧网关不认识 assistant.*）。 */
    xSemaphoreTake(s_assistant_mutex, portMAX_DELAY);
    if (oac_handle_error(&s_assistant, error, &s_assistant_event)) {
        octo_assistant_ui_event(&s_assistant_event, &s_assistant.status);
    }
    xSemaphoreGive(s_assistant_mutex);
    if (strcmp(error, "设备已配对，请使用已有 token 认证") == 0 && s_device_token[0] != '\0') {
        octo_ui_set_status("正在认证", false);
        send_authentication();
        return;
    }
    if (strcmp(error, "设备认证失败") == 0) {
        invalidate_projection(true);
        octo_ui_set_authenticated(false, false);
        octo_ui_set_status("设备认证未通过，请在电脑端检查授权", false);
        ESP_LOGE(TAG, "Stored device credential was rejected; review device authorization");
        return;
    }
    char display_error[192];
    strlcpy(display_error, error, sizeof(display_error));
    octo_ui_set_status(display_error, s_authenticated);
}

static void handle_message(const char *payload)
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
    const char *server_time = json_string(message, "server_time");
    if (server_time != NULL) {
        apply_server_time(server_time);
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
        xSemaphoreTake(s_projection_mutex, portMAX_DELAY);
        clear_projection_locked(false);
        s_authenticated = true;
        octo_glance_bind(CONFIG_OCTO_GATEWAY_WS_URL, CONFIG_OCTO_DEVICE_ID, s_device_token);
        presentation_avatar_bind(s_device_token, octo_ui_presentation_poster);
        xSemaphoreGive(s_projection_mutex);
        octo_ui_set_authenticated(true, true);
        octo_ui_set_status("已安全连接 · 正在读取分页快照", true);
        if (octo_pairing_authenticated(&s_pairing)) octo_ui_pairing_success();
        octo_network_submit_action(OCTO_UI_ACTION_PAGE_FIRST, NULL, NULL);
        octo_network_assistant_request_status();
        octo_network_agent_catalog();
    } else if (strcmp(type, "presentation.speech") == 0 && s_authenticated) {
        const char *intent = json_string(message, "intent");
        const cJSON *generation = cJSON_GetObjectItemCaseSensitive(message, "generation");
        const cJSON *client_generation = cJSON_GetObjectItemCaseSensitive(message, "client_generation");
        if (intent != NULL && strcmp(intent, "hitl") == 0 && cJSON_IsNumber(generation) && generation->valuedouble >= 0 &&
            generation->valuedouble <= INT_MAX && generation->valuedouble == generation->valueint &&
            cJSON_IsNumber(client_generation) && client_generation->valuedouble == 0) {
            octo_speech_assigned(json_string(message, "job_id"), s_device_token, generation->valueint);
        }
    } else if (strcmp(type, "sync") == 0) {
        /* Full legacy sync may exceed 16 entries; the authenticated HTTP page is authoritative. */
    } else if (strcmp(type, "activity.created") == 0 ||
               strcmp(type, "activity.updated") == 0 ||
               strcmp(type, "activity.delivery.updated") == 0) {
        octo_network_submit_action(OCTO_UI_ACTION_PAGE_FIRST, NULL, NULL);
    } else if (strcmp(type, "reply.accepted") == 0) {
        octo_ui_show_feedback("回发已进入无工具测试端");
    } else if (strcmp(type, "quota.sync") == 0 || strcmp(type, "quota.updated") == 0) {
        const cJSON *quota = cJSON_GetObjectItemCaseSensitive(message, "quota");
        if (cJSON_IsObject(quota)) {
            static octo_quota_snapshot_t snapshot;
            parse_quota(quota, &snapshot);
            octo_ui_quota_update(&snapshot);
        }
    } else if (starts_with(type, "audio.") || starts_with(type, "assistant.")) {
        const char *audio_id = json_string(message, "audio_id");
        const bool draft = starts_with(type, "audio.") && s_audio_id[0] != '\0' && audio_id != NULL &&
                           strcmp(audio_id, s_audio_id) == 0;
        if (draft && strcmp(type, "audio.accepted") == 0) {
            s_audio_pending = false;
            octo_ui_voice_event(OCTO_UI_VOICE_RECOGNIZING, NULL);
        } else if (draft && strcmp(type, "audio.result") == 0) {
            s_audio_pending = false;
            s_audio_id[0] = '\0';
            const char *status = json_string(message, "status");
            if (status != NULL && strcmp(status, "recognized") == 0) {
                octo_ui_voice_event(OCTO_UI_VOICE_RECOGNIZED, json_string(message, "text"));
            } else if (status != NULL && strcmp(status, "unconfigured") == 0) {
                octo_ui_voice_event(OCTO_UI_VOICE_UNCONFIGURED, NULL);
            } else {
                octo_ui_voice_event(OCTO_UI_VOICE_FAILED, json_string(message, "error"));
            }
        } else if (!draft) {
            /* 非当前草稿的音频消息交给助手适配器：属于当前助手轮次才生效，否则按迟到丢弃。 */
            assistant_handle_message(message);
        }
    } else if (strcmp(type, "error") == 0) {
        handle_server_error(message);
    }
    cJSON_Delete(message);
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
        if (!atomic_load(&s_pairing.cancel_requested)) octo_ui_set_status("正在认证", false);
        break;
    case WEBSOCKET_EVENT_DISCONNECTED:
    case WEBSOCKET_EVENT_CLOSED: /* 正常关闭握手只发 CLOSED */
        invalidate_projection(true);
        if (!atomic_load(&s_pairing.cancel_requested)) octo_ui_set_status("网关断开，正在重连", false);
        break;
    case WEBSOCKET_EVENT_DATA:
        collect_ws_data(data);
        break;
    case WEBSOCKET_EVENT_ERROR:
        invalidate_projection(true);
        if (!atomic_load(&s_pairing.cancel_requested)) octo_ui_set_status("WebSocket 连接错误", false);
        break;
    default:
        break;
    }
}

static bool s_sntp_started;

static void sntp_synced(struct timeval *tv)
{
    if (tv != NULL) {
        ESP_LOGI(TAG, "SNTP synced %lld", (long long)tv->tv_sec);
    }
}

/* 待机钟优先用网关 server_time；SNTP 作补充。pool.ntp.org 在国内常失败，
 * 且 lwIP 默认一小时才重试，所以额外挂国内 NTP。 */
static void start_sntp_once(void)
{
    if (s_sntp_started) {
        return;
    }
    s_sntp_started = true;
    esp_sntp_setoperatingmode(SNTP_OPMODE_POLL);
    esp_sntp_setservername(0, CONFIG_OCTO_NTP_SERVER);
#if CONFIG_LWIP_SNTP_MAX_SERVERS >= 2
    esp_sntp_setservername(1, "ntp.aliyun.com");
#endif
#if CONFIG_LWIP_SNTP_MAX_SERVERS >= 3
    esp_sntp_setservername(2, "ntp.tencent.com");
#endif
    esp_sntp_set_time_sync_notification_cb(sntp_synced);
    esp_sntp_init();
}

static void wifi_event_handler(void *argument, esp_event_base_t base, int32_t event_id, void *event_data)
{
    (void)argument;
    (void)event_data;
    if (base == WIFI_EVENT && event_id == WIFI_EVENT_STA_START) {
        octo_device_status_wifi_link(false);
        esp_wifi_connect();
    } else if (base == WIFI_EVENT && event_id == WIFI_EVENT_STA_CONNECTED) {
        octo_device_status_wifi_link(true);
    } else if (base == WIFI_EVENT && event_id == WIFI_EVENT_STA_STOP) {
        octo_device_status_wifi_link(false);
    } else if (base == WIFI_EVENT && event_id == WIFI_EVENT_STA_DISCONNECTED) {
        octo_device_status_wifi_link(false);
        xEventGroupClearBits(s_wifi_events, OCTO_WIFI_CONNECTED_BIT);
        octo_ui_set_status("Wi-Fi 断开，正在重连", false);
        esp_wifi_connect();
    } else if (base == IP_EVENT && event_id == IP_EVENT_STA_GOT_IP) {
        octo_device_status_wifi_link(true);
        xEventGroupSetBits(s_wifi_events, OCTO_WIFI_CONNECTED_BIT);
        start_sntp_once();
        octo_ui_set_status("Wi-Fi 已连接，正在连接网关", false);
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
    ESP_LOGI(TAG, "DMA free=%u largest=%u internal_dma=%u/%u before hosted",
             (unsigned)heap_caps_get_free_size(MALLOC_CAP_DMA),
             (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_DMA),
             (unsigned)heap_caps_get_free_size(MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL),
             (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL));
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

    /* Prefer interactive latency over modem-sleep power savings. A/B/A testing
     * confirmed lower LAN RTT; missing-ACK disconnects remain a separate issue. */
    const esp_err_t ps_err = esp_wifi_set_ps(WIFI_PS_NONE);
    if (ps_err != ESP_OK) {
        ESP_LOGW(TAG, "esp_wifi_set_ps(WIFI_PS_NONE) failed: %d", ps_err);
    }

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
        /* Reconnect/callback measurements left only 256 bytes in the default stack. */
        .task_stack = 6144,
        .buffer_size = 4096,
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

/* 调用方持有 s_assistant_mutex。 */
static void assistant_fail_locked(const char *code, const char *text)
{
    s_assistant.phase = OAC_PHASE_FAILED;
    memset(&s_assistant_event, 0, sizeof(s_assistant_event));
    s_assistant_event.kind = OAC_EVENT_FAILED;
    s_assistant_event.phase = OAC_PHASE_FAILED;
    strlcpy(s_assistant_event.code, code, sizeof(s_assistant_event.code));
    strlcpy(s_assistant_event.text, text, sizeof(s_assistant_event.text));
    octo_assistant_ui_event(&s_assistant_event, &s_assistant.status);
}

static void assistant_local_failure(const char *text)
{
    xSemaphoreTake(s_assistant_mutex, portMAX_DELAY);
    assistant_fail_locked("local", text);
    xSemaphoreGive(s_assistant_mutex);
}

static void assistant_disconnected(void)
{
    if (s_assistant_mutex == NULL) return;
    xSemaphoreTake(s_assistant_mutex, portMAX_DELAY);
    if (oac_handle_disconnect(&s_assistant, &s_assistant_event)) {
        octo_assistant_ui_event(&s_assistant_event, &s_assistant.status);
    }
    xSemaphoreGive(s_assistant_mutex);
}

static void assistant_request_status(void)
{
    const unsigned epoch = atomic_load(&s_agent_epoch);
    char request_id[37];
    char frame[320];
    new_uuid_v4(request_id);
    xSemaphoreTake(s_assistant_mutex, portMAX_DELAY);
    const int length = oac_build_status(&s_assistant, frame, sizeof(frame), request_id, OCTO_AUDIO_MAX_DURATION_MS, false);
    xSemaphoreGive(s_assistant_mutex);
    if (length < 0) return;
    /* The TLS device listener exposes status through HTTP. Never block its WS callback. */
    int status = 0;
    cJSON *message = agent_http_json(false, "/v1/assistant/status", NULL, &status);
    xSemaphoreTake(s_projection_mutex, portMAX_DELAY);
    if (epoch == atomic_load(&s_agent_epoch) && s_authenticated) {
        if(status==401||status==403){
            clear_projection_locked(true);
            octo_assistant_ui_status_unavailable("设备授权未通过，请在电脑端检查授权。");
            octo_ui_set_status("设备授权未通过",false);
            xSemaphoreGive(s_projection_mutex);cJSON_Delete(message);return;
        }
        xSemaphoreTake(s_assistant_mutex, portMAX_DELAY);
        if (status == 200 && cJSON_IsObject(message) &&
            cJSON_AddStringToObject(message, "type", "assistant.status") != NULL &&
            cJSON_AddStringToObject(message, "request_id", request_id) != NULL &&
            oac_handle_message(&s_assistant, message, &s_assistant_event)) {
            ESP_LOGI(TAG, "Assistant status HTTP=%d stt=%u input=%u", status,
                     s_assistant.status.stt_configured, s_assistant.status.voice_input);
            octo_assistant_ui_event(&s_assistant_event, &s_assistant.status);
        } else {
            if (!strcmp(s_assistant.status_request_id, request_id)) s_assistant.status_pending = false;
            memset(&s_assistant.status,0,sizeof(s_assistant.status));
            octo_assistant_ui_status_unavailable(status==0?"网关暂不可达，正在重新检查。":"语音服务状态获取失败，正在重试。");
            ESP_LOGW(TAG, "Assistant status unavailable HTTP=%d", status);
        }
        xSemaphoreGive(s_assistant_mutex);
    }
    xSemaphoreGive(s_projection_mutex);
    cJSON_Delete(message);
}

static void assistant_handle_message(const cJSON *message)
{
    char turn[37];
    int speak = 0;
    turn[0] = '\0';
    xSemaphoreTake(s_assistant_mutex, portMAX_DELAY);
    if (oac_handle_message(&s_assistant, message, &s_assistant_event)) {
        ESP_LOGI(TAG, "Assistant event=%d phase=%s code=%s", s_assistant_event.kind,
                 oac_phase_name(s_assistant.phase), s_assistant_event.code);
        octo_assistant_ui_event(&s_assistant_event, &s_assistant.status);
        if ((s_assistant_event.kind == OAC_EVENT_REPLY || s_assistant_event.kind == OAC_EVENT_ACTION_RESULT) && s_assistant.turn_id[0] != '\0') {
            strlcpy(turn, s_assistant.turn_id, sizeof(turn));
            speak = s_assistant_event.kind == OAC_EVENT_ACTION_RESULT ? 2 : 1;
        }
    }
    xSemaphoreGive(s_assistant_mutex);
    if (speak && s_authenticated && s_device_token[0] != '\0') {
        char token[OCTO_TOKEN_CAPACITY];
        xSemaphoreTake(s_projection_mutex, portMAX_DELAY);
        strlcpy(token, s_device_token, sizeof(token));
        xSemaphoreGive(s_projection_mutex);
        octo_speech_schedule(turn, token, speak == 2 ? "action_result" : "reply");
        memset(token, 0, sizeof(token));
    }
}

static esp_err_t assistant_send(int length)
{
    return length < 0 ? ESP_ERR_INVALID_STATE
                      : send_text(s_assistant_frame, (size_t)length, pdMS_TO_TICKS(2000));
}

/* 录完分块上传：begin 声明实际时长；任一帧发送失败即通知网关丢弃本段并提示重试。 */
static void assistant_upload(void)
{
    const uint8_t *pcm = octo_audio_last_buffer();
    const size_t length = octo_audio_last_len();
    if (!s_authenticated) {
        assistant_local_failure("网关未连接，语音未发送");
        return;
    }
    if (pcm == NULL || length == 0) {
        assistant_local_failure("录音为空，请重试");
        return;
    }
    char conversation_id[37], turn_id[37], audio_id[37];
    new_uuid_v4(turn_id);
    new_uuid_v4(audio_id);
    xSemaphoreTake(s_assistant_mutex, portMAX_DELAY);
    if (s_assistant.conversation_id[0] == '\0') {
        new_uuid_v4(conversation_id);
        oac_new_conversation(&s_assistant, conversation_id);
    }
    /* 项目/会话目标走 agent-input 转写（不产生助手轮次）；通用助手走原助手音频。 */
    if (octo_assistant_ui_project_round()) {
        oac_begin_transcribe_turn(&s_assistant, turn_id, audio_id);
    } else {
        oac_begin_voice_turn(&s_assistant, turn_id, audio_id);
    }
    int frame = oac_build_audio_begin(&s_assistant, s_assistant_frame, sizeof(s_assistant_frame), 16000, 1,
                                      (uint32_t)(length / OCTO_AUDIO_BYTES_PER_MS) + 1);
    xSemaphoreGive(s_assistant_mutex);
    bool ok = assistant_send(frame) == ESP_OK;
    size_t offset = 0;
    unsigned chunks = 0;
    while (ok && offset < length) {
        const size_t chunk = length - offset < OCTO_ASSISTANT_CHUNK_BYTES ? length - offset : OCTO_ASSISTANT_CHUNK_BYTES;
        xSemaphoreTake(s_assistant_mutex, portMAX_DELAY);
        frame = oac_build_audio_chunk(&s_assistant, s_assistant_frame, sizeof(s_assistant_frame), pcm + offset, chunk);
        xSemaphoreGive(s_assistant_mutex);
        if (frame < 0) {
            /* 网关已判本轮失败或用户已取消，对应事件已送达界面。 */
            return;
        }
        ok = assistant_send(frame) == ESP_OK;
        offset += chunk;
        ++chunks;
    }
    if (ok) {
        xSemaphoreTake(s_assistant_mutex, portMAX_DELAY);
        frame = oac_build_audio_end(&s_assistant, s_assistant_frame, sizeof(s_assistant_frame));
        xSemaphoreGive(s_assistant_mutex);
        if (frame < 0) return;
        ok = assistant_send(frame) == ESP_OK;
    }
    if (!ok) {
        xSemaphoreTake(s_assistant_mutex, portMAX_DELAY);
        const int cancel = oac_build_audio_cancel(&s_assistant, s_assistant_frame, sizeof(s_assistant_frame));
        if (s_assistant.phase == OAC_PHASE_CAPTURING || s_assistant.phase == OAC_PHASE_UPLOADED) {
            assistant_fail_locked("send_failed", "语音上传发送失败，请重试");
        }
        xSemaphoreGive(s_assistant_mutex);
        if (cancel > 0) (void)assistant_send(cancel);
        return;
    }
    ESP_LOGI(TAG, "Assistant audio sent: %u bytes in %u chunks", (unsigned)length, chunks);
}

/* 设备入口 agent-input HTTP：GET 无正文，POST 发 JSON。返回解析结果（调用方负责
 * cJSON_Delete），status_out 带回 HTTP 状态码；失败返回 NULL。 */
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
        .timeout_ms = 15000,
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
        ok = content_length <= 64 * 1024;
    }
    if (ok) {
        char chunk[1024];
        for (;;) {
            const int got = esp_http_client_read(client, chunk, sizeof(chunk));
            if (got < 0) { ok = false; break; }
            if (got == 0) { ok = esp_http_client_is_complete_data_received(client); break; }
            if (used + (size_t)got > 64 * 1024) { ok = false; break; }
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

/* 打开助手页时拉一次目录：项目与会话目标均来自网关授权面，设备不缓存业务语义。 */
static void agent_fetch_catalog(void)
{
    const unsigned epoch = atomic_load(&s_agent_epoch);
    int status = 0;
    cJSON *json = agent_http_json(false, "/v2/agent-input/catalog", NULL, &status);
    xSemaphoreTake(s_projection_mutex, portMAX_DELAY);
    if (epoch != atomic_load(&s_agent_epoch) || !s_authenticated) {
        xSemaphoreGive(s_projection_mutex); cJSON_Delete(json); return;
    }
    if(status==401||status==403){
        clear_projection_locked(true);
        octo_assistant_ui_status_unavailable("设备授权未通过，请在电脑端检查授权。");
        octo_ui_set_status("设备授权未通过",false);
        cJSON_Delete(json);xSemaphoreGive(s_projection_mutex);return;
    }
    if (status!=200 || !cJSON_IsObject(json) ||
        !cJSON_IsArray(cJSON_GetObjectItemCaseSensitive(json,"projects")) ||
        !cJSON_IsArray(cJSON_GetObjectItemCaseSensitive(json,"sessions"))) {
        octo_assistant_ui_catalog(NULL, 0, NULL, 0, "授权目录获取失败，正在重试；尚不能判断是否有项目。");
        cJSON_Delete(json);
        xSemaphoreGive(s_projection_mutex);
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
        copy_json_string(out->provider, sizeof(out->provider), project, "provider");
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
    octo_assistant_ui_catalog(projects, project_count, sessions, session_count, NULL);
    cJSON_Delete(json);
    xSemaphoreGive(s_projection_mutex);
}

/* POST /v2/agent-input/requests：正文由缓存参数 marshalling；网关按 request_id 幂等，
 * 重试与首次提交共用本函数不会双发。 */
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
        octo_assistant_ui_project_failed("没有可提交的问题");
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
        octo_assistant_ui_project_failed("请求构造失败，请重试");
        return;
    }
    const unsigned epoch = atomic_load(&s_agent_epoch);
    int status = 0;
    cJSON *json = agent_http_json(true, "/v2/agent-input/requests", wire, &status);
    cJSON_free(wire);
    xSemaphoreTake(s_projection_mutex, portMAX_DELAY);
    if (epoch != atomic_load(&s_agent_epoch) || !s_authenticated) {
        xSemaphoreGive(s_projection_mutex); cJSON_Delete(json); return;
    }
    if (status == 202 && cJSON_IsObject(json) && agent_receipt_matches(json)) {
        s_agent_pending_valid = false;
        agent_pending_clear();
        octo_assistant_ui_project_done(json_string(json, "session_id"));
    } else {
        const char *detail = cJSON_IsObject(json) ? json_string(json, "error") : NULL;
        if (detail == NULL && cJSON_IsObject(json)) detail = json_string(json, "message");
        octo_assistant_ui_project_failed(detail != NULL ? detail : "回执未知，请先核对原请求。");
    }
    cJSON_Delete(json);
    xSemaphoreGive(s_projection_mutex);
}

static void agent_queue_poll(void)
{
    if (s_agent_request_id[0] == '\0') return;
    char path[128];
    snprintf(path, sizeof(path), "/v2/agent-input/request?request_id=%s", s_agent_request_id);
    const unsigned epoch = atomic_load(&s_agent_epoch);
    int status = 0;
    cJSON *json = agent_http_json(false, path, NULL, &status);
    xSemaphoreTake(s_projection_mutex, portMAX_DELAY);
    if (epoch != atomic_load(&s_agent_epoch) || !s_authenticated) {
        xSemaphoreGive(s_projection_mutex); cJSON_Delete(json); return;
    }
    if (status == 200 && cJSON_IsObject(json) && agent_receipt_matches(json)) {
        if (s_agent_pending_valid) {
            s_agent_pending_valid = false; s_agent_retry_allowed = false; agent_pending_clear();
            octo_assistant_ui_project_done(json_string(json, "session_id"));
        }
        const cJSON *revision = cJSON_GetObjectItemCaseSensitive(json, "revision");
        const int next_revision = cJSON_IsNumber(revision) ? (int)revision->valuedouble : 0;
        const char *state = json_string(json, "state"), *result = json_string(json, "result");
        const bool ready = state && !strcmp(state, "completed") && result && result[0] && next_revision > 0;
        if (!ready || next_revision != s_agent_msg_revision) octo_speech_cancel();
        s_agent_msg_revision = next_revision; s_agent_result_ready = ready;
        octo_assistant_ui_queue_state(json_string(json, "state"), json_string(json, "reason"),
                                      json_string(json, "result"));
    } else if (s_agent_pending_valid && status == 404 && s_agent_project[0] && !s_agent_session[0] && strlen(s_agent_revision) == 39) {
        /* Old firmware persisted a truncated SHA-256. A confirmed missing original
         * request can be discarded; never resend that invalid target fingerprint. */
        s_agent_pending_valid = false; s_agent_retry_allowed = false; agent_pending_clear();
        octo_assistant_ui_project_failed("原请求未创建。请重新选择接收方后录音。");
        octo_network_agent_catalog();
    } else if (s_agent_pending_valid) {
        s_agent_retry_allowed = status == 404;
        octo_assistant_ui_project_failed(s_agent_retry_allowed ? "原请求不存在。再次确认可重试同一请求。" : "回执仍未知。保留原请求，不会自动重发。");
    } else if (status == 403 || status == 404) {
        s_agent_result_ready = false; octo_speech_cancel();
        octo_assistant_ui_queue_state("failed", "请求不可见或授权已失效", NULL);
    }
    /* 其余失败保持上次状态，下一轮轮询再试。 */
    cJSON_Delete(json);
    xSemaphoreGive(s_projection_mutex);
}

/* POST /v2/agent-input/actions 撤回排队中的提问：body 需要消息当前 revision（轮询时缓存），
 * action_id 独立生成避免与 request_id 复用混淆；撤回只影响排队态，已派发按网关拒绝处理。 */
static void agent_withdraw_post(void)
{
    if (s_agent_request_id[0] == '\0' || s_agent_msg_revision <= 0) return;
    char action_id[OAC_ID_LEN];
    uint8_t random16[16];
    for (unsigned i = 0; i < sizeof(random16); ++i) random16[i] = (uint8_t)esp_random();
    oac_uuid4(action_id, random16);
    cJSON *body = cJSON_CreateObject();
    if (body != NULL) {
        cJSON_AddStringToObject(body, "action_id", action_id);
        cJSON_AddStringToObject(body, "request_id", s_agent_request_id);
        cJSON_AddNumberToObject(body, "revision", s_agent_msg_revision);
        cJSON_AddStringToObject(body, "action", "cancel");
    }
    char *wire = body != NULL ? cJSON_PrintUnformatted(body) : NULL;
    cJSON_Delete(body);
    if (wire == NULL) return;
    const unsigned epoch = atomic_load(&s_agent_epoch);
    int status = 0;
    cJSON *json = agent_http_json(true, "/v2/agent-input/actions", wire, &status);
    cJSON_free(wire);
    xSemaphoreTake(s_projection_mutex, portMAX_DELAY);
    if (epoch != atomic_load(&s_agent_epoch) || !s_authenticated) {
        xSemaphoreGive(s_projection_mutex); cJSON_Delete(json); return;
    }
    if (status == 200 && cJSON_IsObject(json)) {
        octo_assistant_ui_queue_state(json_string(json, "state"), json_string(json, "reason"),
                                      json_string(json, "result"));
    } else {
        /* 撤回失败不伪造状态：保持 queued 让轮询继续如实反映，用户可再按撤回。 */
        octo_assistant_ui_queue_state("queued", "撤回没有成功，可以重试或稍后核对", NULL);
    }
    cJSON_Delete(json);
    xSemaphoreGive(s_projection_mutex);
}

static void assistant_command(uint8_t command)
{
    if (command == ASSISTANT_COMMAND_UPLOAD) {
        assistant_upload();
        return;
    }
    if (command == ASSISTANT_COMMAND_AGENT_CATALOG) {
        agent_fetch_catalog();
        atomic_store(&s_catalog_enqueued,false);
        return;
    }
    if (command == ASSISTANT_COMMAND_AGENT_RETRY) {
        if (s_agent_retry_allowed) { s_agent_retry_allowed = false; agent_submit_post(); }
        else agent_queue_poll();
        return;
    }
    if (command == ASSISTANT_COMMAND_AGENT_SUBMIT) {
        agent_submit_post();
        return;
    }
    if (command == ASSISTANT_COMMAND_AGENT_QUEUE) {
        agent_queue_poll();
        return;
    }
    if (command == ASSISTANT_COMMAND_AGENT_WITHDRAW) {
        agent_withdraw_post();
        return;
    }
    if (command == ASSISTANT_COMMAND_STATUS) {
        if (s_authenticated) assistant_request_status();
        else octo_assistant_ui_status_unavailable("网关尚未连接，正在重连。");
        atomic_store(&s_status_enqueued,false);
        return;
    }
    static char cancel_audio[160];
    int length = -1;
    int audio_cancel = -1;
    xSemaphoreTake(s_assistant_mutex, portMAX_DELAY);
    if (command == ASSISTANT_COMMAND_CANCEL || command == ASSISTANT_COMMAND_NEW_CONVERSATION) {
        if (oac_phase_waiting(s_assistant.phase) && s_assistant.audio_id[0] != '\0') {
            audio_cancel = oac_build_audio_cancel(&s_assistant, cancel_audio, sizeof(cancel_audio));
        }
        if (s_assistant.phase != OAC_PHASE_IDLE && s_assistant.phase != OAC_PHASE_DONE &&
            s_assistant.phase != OAC_PHASE_FAILED && s_assistant.phase != OAC_PHASE_CANCELLED) {
            length = oac_build_cancel(&s_assistant, s_assistant_frame, sizeof(s_assistant_frame));
        }
        if (command == ASSISTANT_COMMAND_NEW_CONVERSATION) oac_end_conversation(&s_assistant);
        else oac_abandon_turn(&s_assistant);
    } else {
        length = oac_build_confirm(&s_assistant, s_assistant_frame, sizeof(s_assistant_frame),
                                   command == ASSISTANT_COMMAND_CONFIRM_ACCEPT);
    }
    xSemaphoreGive(s_assistant_mutex);
    if (audio_cancel > 0) (void)send_text(cancel_audio, (size_t)audio_cancel, pdMS_TO_TICKS(2000));
    if (length < 0) return;
    const bool confirming = command == ASSISTANT_COMMAND_CONFIRM_ACCEPT || command == ASSISTANT_COMMAND_CONFIRM_REJECT;
    if (assistant_send(length) != ESP_OK && confirming) {
        xSemaphoreTake(s_assistant_mutex, portMAX_DELAY);
        if (s_assistant.phase == OAC_PHASE_EXECUTING) assistant_fail_locked("send_failed", "选择没有发出，未执行任何操作");
        xSemaphoreGive(s_assistant_mutex);
    }
}

static bool assistant_enqueue(assistant_command_t command)
{
    octo_action_message_t message = { .action = OCTO_UI_ACTION_BACK, .assistant_command = (uint8_t)command };
    if (s_action_queue == NULL || xQueueSend(s_action_queue, &message, 0) != pdTRUE) {
        ESP_LOGW(TAG, "Assistant command %d not queued", command);
        return false;
    }
    return true;
}

void octo_network_assistant_request_status(void)
{
    if(atomic_exchange(&s_status_enqueued,true))return;
    if(!assistant_enqueue(ASSISTANT_COMMAND_STATUS))atomic_store(&s_status_enqueued,false);
}

void octo_network_assistant_new_conversation(void)
{
    assistant_enqueue(ASSISTANT_COMMAND_NEW_CONVERSATION);
}

void octo_network_assistant_cancel(void)
{
    assistant_enqueue(ASSISTANT_COMMAND_CANCEL);
}

void octo_network_assistant_confirm(bool accept)
{
    assistant_enqueue(accept ? ASSISTANT_COMMAND_CONFIRM_ACCEPT : ASSISTANT_COMMAND_CONFIRM_REJECT);
}

void octo_network_agent_catalog(void)
{
    if(atomic_exchange(&s_catalog_enqueued,true))return;
    if(!assistant_enqueue(ASSISTANT_COMMAND_AGENT_CATALOG))atomic_store(&s_catalog_enqueued,false);
}

/* 参数在入队时拷入本模块缓存：提交严格串行（每轮识别完成才触发一次），
 * 失败的「重试提交」复用同一 request_id，网关幂等去重。 */
void octo_network_agent_submit(const char *project_id, const char *revision, const char *session_id,
                               const char *request_id, const char *text)
{
    if (s_agent_pending_valid) { octo_assistant_ui_project_failed("先核对上一次请求，未创建新请求。"); return; }
    const bool has_project = project_id != NULL && project_id[0] != '\0';
    const bool has_session = session_id != NULL && session_id[0] != '\0';
    if (request_id == NULL || strlen(request_id) != 36 || text == NULL || text[0] == '\0' ||
        has_project == has_session) {
        octo_assistant_ui_project_failed("提问目标无效");
        return;
    }
    s_agent_result_ready = false; octo_speech_cancel();
    strlcpy(s_agent_project, has_project ? project_id : "", sizeof(s_agent_project));
    strlcpy(s_agent_revision, revision != NULL ? revision : "", sizeof(s_agent_revision));
    strlcpy(s_agent_session, has_session ? session_id : "", sizeof(s_agent_session));
    strlcpy(s_agent_request_id, request_id, sizeof(s_agent_request_id));
    strlcpy(s_agent_text, text, sizeof(s_agent_text));
    s_agent_pending_valid = true;
    s_agent_retry_allowed = false;
    agent_pending_save();
    assistant_enqueue(ASSISTANT_COMMAND_AGENT_SUBMIT);
}

void octo_network_agent_retry(void)
{
    if (s_agent_pending_valid) assistant_enqueue(ASSISTANT_COMMAND_AGENT_RETRY);
}

/* 重启后恢复的未完成提交：UI 打开时如实提示，可原 request_id 重试。 */
bool octo_network_agent_pending(void)
{
    return s_agent_pending_valid;
}

void octo_network_agent_queue(void)
{
    if (s_agent_request_id[0] != '\0') assistant_enqueue(ASSISTANT_COMMAND_AGENT_QUEUE);
}

void octo_network_agent_withdraw(void)
{
    if (s_agent_request_id[0] != '\0') assistant_enqueue(ASSISTANT_COMMAND_AGENT_WITHDRAW);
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
    strlcpy(s_audio_id, audio_id, sizeof(s_audio_id));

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
    (void)ctx;
    if (octo_audio_is_assistant()) {
        if (err != ESP_OK || len == 0) {
            assistant_local_failure(err != ESP_OK ? "录音失败，请重试" : "录音为空，请重试");
            return;
        }
        ESP_LOGI(TAG, "Assistant recording ready: %u bytes, %lu ms", (unsigned)len, (unsigned long)duration_ms);
        assistant_enqueue(ASSISTANT_COMMAND_UPLOAD);
        return;
    }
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

static void personal_fetch(void)
{
    const unsigned epoch=atomic_load(&s_agent_epoch);
    octo_summary_t *snapshot=calloc(1,sizeof(*snapshot));
    if(!snapshot)return;
    octo_summary_fetch(agent_http_json,snapshot);
    if(epoch==atomic_load(&s_agent_epoch)&&s_authenticated)octo_ui_personal_update(snapshot);
    free(snapshot);
}

/* Stop from the action task, never from the WebSocket callback itself. */
static bool pairing_stop(void *unused)
{
    (void)unused;
    const esp_err_t result = esp_websocket_client_stop(s_websocket);
    /* In the pinned client, an already finished worker returns ESP_FAIL. */
    return result == ESP_OK || atomic_load(&s_ws_finished);
}
static void pairing_clear(void *unused)
{
    (void)unused;
    free(s_ws_payload); s_ws_payload = NULL; s_ws_payload_length = 0;
    invalidate_projection(true);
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
        xSemaphoreTake(s_projection_mutex, portMAX_DELAY);
        const bool expired = s_projection_has_lease &&
            (TickType_t)(xTaskGetTickCount() - s_projection_fetched) >= pdMS_TO_TICKS(60000);
        if (expired) clear_projection_locked(false);
        xSemaphoreGive(s_projection_mutex);
        if (expired) {
            octo_ui_set_status("快照已到期，正在重新同步", false);
            fetch_snapshot_page(false);
        }
        if (xQueueReceive(s_action_queue, &action, pdMS_TO_TICKS(1000)) != pdTRUE) continue;
        if (action.action == OCTO_UI_ACTION_PAIR_CANCEL || action.action == OCTO_UI_ACTION_PAIR_RETRY) continue;
        if(action.action==OCTO_UI_ACTION_PERSONAL_REFRESH){personal_fetch();continue;}
        if (action.assistant_command != ASSISTANT_COMMAND_NONE) {
            assistant_command(action.assistant_command);
            continue;
        }

        if (action.action == OCTO_UI_ACTION_PAGE_FIRST || action.action == OCTO_UI_ACTION_PAGE_NEXT || action.action == OCTO_UI_ACTION_HISTORY) {
            if (action.action == OCTO_UI_ACTION_HISTORY) s_history_mode = !s_history_mode;
            fetch_snapshot_page(action.action == OCTO_UI_ACTION_PAGE_NEXT);
            continue;
        }
        if (action.action == OCTO_UI_ACTION_BACK) {
            xSemaphoreTake(s_projection_mutex, portMAX_DELAY);
            static octo_ui_activity_summary_t summaries[OCTO_ACTIVITY_CAPACITY];
            const size_t count = collect_summaries(summaries);
            octo_ui_return_to_list(summaries, count);
            xSemaphoreGive(s_projection_mutex);
            continue;
        }
        if (action.action == OCTO_UI_ACTION_OPEN) {
            xSemaphoreTake(s_projection_mutex, portMAX_DELAY);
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
            xSemaphoreGive(s_projection_mutex);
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
            }
        }
        if (send_json(message) != ESP_OK) {
            fail_action(action.action, "动作发送失败，请重试");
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
        (void)xQueueSend(s_action_queue, &wake, 0); /* periodic wake handles a full queue */
        return;
    }
    if (action == OCTO_UI_ACTION_PERSONAL_REFRESH || action == OCTO_UI_ACTION_BACK || action == OCTO_UI_ACTION_PAGE_FIRST || action == OCTO_UI_ACTION_PAGE_NEXT || action == OCTO_UI_ACTION_HISTORY) {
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
    s_projection_mutex = xSemaphoreCreateMutex();
    s_assistant_mutex = xSemaphoreCreateMutex();
    if (s_action_queue == NULL || s_send_mutex == NULL || s_projection_mutex == NULL || s_assistant_mutex == NULL) {
        return ESP_ERR_NO_MEM;
    }
    oac_init(&s_assistant);
    octo_audio_set_done_cb(audio_done_cb, NULL);

    ESP_RETURN_ON_ERROR(initialize_nvs(), TAG, "NVS initialization failed");
    ESP_RETURN_ON_ERROR(load_device_token(), TAG, "NVS credential read failed");
    agent_pending_load();
    ESP_RETURN_ON_ERROR(start_wifi(), TAG, "Wi-Fi connection failed");
    ESP_RETURN_ON_ERROR(start_websocket(), TAG, "WebSocket startup failed");

    /* 快照页在本任务内完成 HTTP 读取、cJSON 解析与来源/用量行格式化（url/bearer/chunk/octo_page_t 同在栈上）；
     * 6144 在授权含来源条目时于 snprintf 处栈保护故障，真机每约 13 秒复位一次。 */
    if (xTaskCreate(action_task, "octo_actions", 12288, NULL, 5, NULL) != pdPASS) {
        return ESP_ERR_NO_MEM;
    }
    return ESP_OK;
}

bool octo_network_agent_listen(void) {
    /* UI holds LVGL; never wait for the opposite projection->LVGL lock order. */
    if (!s_projection_mutex || xSemaphoreTake(s_projection_mutex, 0) != pdTRUE) return false;
    const bool ready = s_authenticated && s_agent_result_ready && !s_agent_pending_valid;
    if (ready) octo_speech_result(s_agent_request_id, s_agent_msg_revision, s_device_token);
    xSemaphoreGive(s_projection_mutex);
    return ready;
}
