#include "octo_assistant_client.h"

#include <stdarg.h>
#include <stdio.h>
#include <string.h>

static const char BASE64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

typedef struct {
    char *buffer;
    size_t capacity;
    size_t length;
    bool ok;
} writer_t;

static void writer_init(writer_t *w, char *buffer, size_t capacity)
{
    w->buffer = buffer;
    w->capacity = capacity;
    w->length = 0;
    w->ok = buffer != NULL && capacity > 0;
    if (w->ok) buffer[0] = '\0';
}

static void writer_format(writer_t *w, const char *format, ...)
{
    if (!w->ok) return;
    va_list args;
    va_start(args, format);
    const int written = vsnprintf(w->buffer + w->length, w->capacity - w->length, format, args);
    va_end(args);
    if (written < 0 || (size_t)written >= w->capacity - w->length) {
        w->ok = false;
        return;
    }
    w->length += (size_t)written;
}

static void writer_escaped(writer_t *w, const char *text)
{
    for (const unsigned char *p = (const unsigned char *)text; w->ok && *p; ++p) {
        if (*p == '"' || *p == '\\') writer_format(w, "\\%c", *p);
        else if (*p < 0x20) writer_format(w, "\\u%04x", *p);
        else writer_format(w, "%c", *p);
    }
}

static int writer_finish(const writer_t *w)
{
    return w->ok ? (int)w->length : -1;
}

static void copy_utf8(char *dst, size_t capacity, const char *src)
{
    if (capacity == 0) return;
    if (src == NULL) {
        dst[0] = '\0';
        return;
    }
    size_t n = strlen(src);
    if (n >= capacity) {
        n = capacity - 1;
        while (n > 0 && ((unsigned char)src[n] & 0xC0) == 0x80) --n;
    }
    memcpy(dst, src, n);
    dst[n] = '\0';
}

static const char *json_string(const cJSON *object, const char *key)
{
    const cJSON *value = cJSON_GetObjectItemCaseSensitive(object, key);
    return cJSON_IsString(value) && value->valuestring != NULL ? value->valuestring : NULL;
}

static bool json_true(const cJSON *object, const char *key)
{
    return cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(object, key));
}

static bool same(const char *value, const char *expected)
{
    return value != NULL && expected[0] != '\0' && strcmp(value, expected) == 0;
}

static bool event_set(oac_client_t *client, oac_event_t *event, oac_event_kind_t kind, oac_phase_t phase,
                      const char *code, const char *text)
{
    client->phase = phase;
    event->kind = kind;
    event->phase = phase;
    copy_utf8(event->code, sizeof(event->code), code != NULL ? code : "");
    copy_utf8(event->text, sizeof(event->text), text != NULL ? text : "");
    return true;
}

static void event_clear(oac_event_t *event)
{
    event->kind = OAC_EVENT_NONE;
    event->phase = OAC_PHASE_IDLE;
    event->code[0] = '\0';
    event->text[0] = '\0';
    event->options[0][0] = '\0';
    event->options[1][0] = '\0';
    event->option_count = 0;
}

static bool drop(oac_client_t *client)
{
    ++client->stale_dropped;
    return false;
}

void oac_init(oac_client_t *client)
{
    memset(client, 0, sizeof(*client));
}

void oac_uuid4(char out[OAC_ID_LEN], const uint8_t random16[16])
{
    uint8_t b[16];
    memcpy(b, random16, sizeof(b));
    b[6] = (uint8_t)((b[6] & 0x0F) | 0x40);
    b[8] = (uint8_t)((b[8] & 0x3F) | 0x80);
    snprintf(out, OAC_ID_LEN, "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
             b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13],
             b[14], b[15]);
}

size_t oac_base64_encode(const uint8_t *data, size_t length, char *out, size_t capacity)
{
    const size_t need = 4 * ((length + 2) / 3);
    if (length == 0 || capacity < need + 1) return 0;
    size_t o = 0;
    for (size_t i = 0; i < length; i += 3) {
        uint32_t v = (uint32_t)data[i] << 16;
        if (i + 1 < length) v |= (uint32_t)data[i + 1] << 8;
        if (i + 2 < length) v |= data[i + 2];
        out[o++] = BASE64[(v >> 18) & 63];
        out[o++] = BASE64[(v >> 12) & 63];
        out[o++] = i + 1 < length ? BASE64[(v >> 6) & 63] : '=';
        out[o++] = i + 2 < length ? BASE64[v & 63] : '=';
    }
    out[o] = '\0';
    return o;
}

const char *oac_phase_name(oac_phase_t phase)
{
    static const char *const names[] = { "idle", "capturing", "uploaded", "recognizing", "processing",
                                         "confirming", "executing", "done", "failed", "cancelled" };
    return (unsigned)phase < sizeof(names) / sizeof(names[0]) ? names[phase] : "unknown";
}

bool oac_phase_waiting(oac_phase_t phase)
{
    return phase == OAC_PHASE_UPLOADED || phase == OAC_PHASE_RECOGNIZING ||
           phase == OAC_PHASE_PROCESSING || phase == OAC_PHASE_EXECUTING;
}

void oac_new_conversation(oac_client_t *client, const char *conversation_id)
{
    copy_utf8(client->conversation_id, sizeof(client->conversation_id), conversation_id);
    oac_abandon_turn(client);
}

void oac_begin_voice_turn(oac_client_t *client, const char *turn_id, const char *audio_id)
{
    copy_utf8(client->turn_id, sizeof(client->turn_id), turn_id);
    copy_utf8(client->audio_id, sizeof(client->audio_id), audio_id);
    client->confirmation_id[0] = '\0';
    client->transcribe_only = false;
    client->next_seq = 0;
    client->sent_bytes = 0;
    client->phase = OAC_PHASE_CAPTURING;
}

void oac_begin_transcribe_turn(oac_client_t *client, const char *turn_id, const char *audio_id)
{
    oac_begin_voice_turn(client, turn_id, audio_id);
    client->transcribe_only = true;
}

void oac_begin_text_turn(oac_client_t *client, const char *turn_id)
{
    copy_utf8(client->turn_id, sizeof(client->turn_id), turn_id);
    client->audio_id[0] = '\0';
    client->confirmation_id[0] = '\0';
    client->transcribe_only = false;
    client->phase = OAC_PHASE_PROCESSING;
}

void oac_abandon_turn(oac_client_t *client)
{
    client->turn_id[0] = '\0';
    client->audio_id[0] = '\0';
    client->confirmation_id[0] = '\0';
    client->transcribe_only = false;
    client->next_seq = 0;
    client->sent_bytes = 0;
    client->phase = OAC_PHASE_IDLE;
}

void oac_end_conversation(oac_client_t *client)
{
    oac_abandon_turn(client);
    client->conversation_id[0] = '\0';
}

size_t oac_chunk_frame_capacity(size_t pcm_bytes)
{
    return 4 * ((pcm_bytes + 2) / 3) + 112;
}

int oac_build_status(oac_client_t *client, char *out, size_t capacity, const char *request_id,
                     uint32_t max_duration_ms, bool streaming)
{
    writer_t w;
    writer_init(&w, out, capacity);
    writer_format(&w, "{\"type\":\"assistant.status\",\"request_id\":\"%s\",\"audio\":{\"codecs\":[\"pcm-s16le\"],"
                      "\"sample_rates\":[16000],\"channels\":[1],\"streaming\":%s,\"max_duration_ms\":%lu}}",
                  request_id, streaming ? "true" : "false", (unsigned long)max_duration_ms);
    if (w.ok) {
        copy_utf8(client->status_request_id, sizeof(client->status_request_id), request_id);
        client->status_pending = true;
    }
    return writer_finish(&w);
}

int oac_build_audio_begin(const oac_client_t *client, char *out, size_t capacity,
                          uint32_t sample_rate, uint8_t channels, uint32_t duration_ms)
{
    if (client->phase != OAC_PHASE_CAPTURING || !client->audio_id[0] || !client->conversation_id[0]) return -1;
    writer_t w;
    writer_init(&w, out, capacity);
    writer_format(&w, "{\"type\":\"%s\",\"audio_id\":\"%s\",\"codec\":\"pcm-s16le\",\"sample_rate\":%lu,"
                      "\"channels\":%u,\"duration_ms\":%lu,\"conversation_id\":\"%s\",\"turn_id\":\"%s\"}",
                  client->transcribe_only ? "agent-input.audio.begin" : "audio.begin",
                  client->audio_id, (unsigned long)sample_rate, (unsigned)channels, (unsigned long)duration_ms,
                  client->conversation_id, client->turn_id);
    return writer_finish(&w);
}

int oac_build_audio_chunk(oac_client_t *client, char *out, size_t capacity, const uint8_t *pcm, size_t length)
{
    if (client->phase != OAC_PHASE_CAPTURING || length == 0 || capacity < oac_chunk_frame_capacity(length)) return -1;
    writer_t w;
    writer_init(&w, out, capacity);
    writer_format(&w, "{\"type\":\"audio.chunk\",\"audio_id\":\"%s\",\"seq\":%lu,\"data\":\"", client->audio_id,
                  (unsigned long)client->next_seq);
    if (!w.ok) return -1;
    const size_t encoded = oac_base64_encode(pcm, length, w.buffer + w.length, w.capacity - w.length);
    if (encoded == 0) return -1;
    w.length += encoded;
    writer_format(&w, "\"}");
    if (!w.ok) return -1;
    ++client->next_seq;
    client->sent_bytes += (uint32_t)length;
    return (int)w.length;
}

int oac_build_audio_end(oac_client_t *client, char *out, size_t capacity)
{
    if (client->phase != OAC_PHASE_CAPTURING) return -1;
    writer_t w;
    writer_init(&w, out, capacity);
    writer_format(&w, "{\"type\":\"audio.end\",\"audio_id\":\"%s\"}", client->audio_id);
    if (w.ok) client->phase = OAC_PHASE_UPLOADED;
    return writer_finish(&w);
}

int oac_build_audio_cancel(const oac_client_t *client, char *out, size_t capacity)
{
    if (!client->audio_id[0]) return -1;
    writer_t w;
    writer_init(&w, out, capacity);
    writer_format(&w, "{\"type\":\"audio.cancel\",\"audio_id\":\"%s\"}", client->audio_id);
    return writer_finish(&w);
}

int oac_build_turn(oac_client_t *client, char *out, size_t capacity, const char *text)
{
    if (client->phase != OAC_PHASE_PROCESSING || !client->turn_id[0] || text == NULL || !text[0]) return -1;
    writer_t w;
    writer_init(&w, out, capacity);
    writer_format(&w, "{\"type\":\"assistant.turn\",\"conversation_id\":\"%s\",\"turn_id\":\"%s\",\"text\":\"",
                  client->conversation_id, client->turn_id);
    writer_escaped(&w, text);
    writer_format(&w, "\"}");
    return writer_finish(&w);
}

int oac_build_confirm(oac_client_t *client, char *out, size_t capacity, bool accept)
{
    if (client->phase != OAC_PHASE_CONFIRMING || !client->confirmation_id[0]) return -1;
    writer_t w;
    writer_init(&w, out, capacity);
    writer_format(&w, "{\"type\":\"assistant.confirm\",\"conversation_id\":\"%s\",\"turn_id\":\"%s\","
                      "\"confirmation_id\":\"%s\",\"option\":\"%s\"}",
                  client->conversation_id, client->turn_id, client->confirmation_id, accept ? "confirm" : "cancel");
    if (w.ok) client->phase = OAC_PHASE_EXECUTING;
    return writer_finish(&w);
}

int oac_build_cancel(oac_client_t *client, char *out, size_t capacity)
{
    if (!client->conversation_id[0] || !client->turn_id[0]) return -1;
    writer_t w;
    writer_init(&w, out, capacity);
    writer_format(&w, "{\"type\":\"assistant.cancel\",\"conversation_id\":\"%s\",\"turn_id\":\"%s\"}",
                  client->conversation_id, client->turn_id);
    if (w.ok) client->phase = OAC_PHASE_CANCELLED;
    return writer_finish(&w);
}

static bool handle_status(oac_client_t *client, const cJSON *message, oac_event_t *event)
{
    if (!client->status_pending || !same(json_string(message, "request_id"), client->status_request_id)) {
        return drop(client);
    }
    client->status_pending = false;
    oac_status_t *status = &client->status;
    memset(status, 0, sizeof(*status));
    status->received = true;
    status->supported = true;
    const cJSON *service = cJSON_GetObjectItemCaseSensitive(message, "service");
    const cJSON *stt = cJSON_GetObjectItemCaseSensitive(service, "stt");
    const char *state = json_string(stt, "state");
    status->stt_configured = state != NULL && strcmp(state, "configured") == 0;
    const cJSON *permissions = cJSON_GetObjectItemCaseSensitive(message, "permissions");
    status->voice_input = json_true(permissions, "voice_input");
    status->assistant_query = json_true(permissions, "assistant_query");
    status->activity_actions = json_true(permissions, "activity_actions");
    const char *tasks = json_string(permissions, "task_sources");
    status->task_sources_granted = tasks != NULL && strcmp(tasks, "granted") == 0;
    const cJSON *audio = cJSON_GetObjectItemCaseSensitive(message, "audio");
    const cJSON *compatible = cJSON_GetObjectItemCaseSensitive(audio, "compatible");
    status->audio_compatible = compatible == NULL || cJSON_IsTrue(compatible);
    const cJSON *selected = cJSON_GetObjectItemCaseSensitive(audio, "selected");
    const cJSON *limit = cJSON_GetObjectItemCaseSensitive(selected, "max_duration_ms");
    if (!cJSON_IsNumber(limit)) limit = cJSON_GetObjectItemCaseSensitive(audio, "max_duration_ms");
    status->max_duration_ms = cJSON_IsNumber(limit) && limit->valuedouble > 0 ? (uint32_t)limit->valuedouble : 0;
    event->kind = OAC_EVENT_STATUS;
    event->phase = client->phase;
    return true;
}

static bool handle_audio(oac_client_t *client, const char *type, const cJSON *message, oac_event_t *event)
{
    if (!same(json_string(message, "audio_id"), client->audio_id)) return drop(client);
    const bool open = client->phase == OAC_PHASE_CAPTURING || client->phase == OAC_PHASE_UPLOADED ||
                      client->phase == OAC_PHASE_RECOGNIZING;
    if (strcmp(type, "audio.accepted") == 0) {
        if (client->phase != OAC_PHASE_UPLOADED) return drop(client);
        return event_set(client, event, OAC_EVENT_ACCEPTED, OAC_PHASE_RECOGNIZING, NULL, NULL);
    }
    const char *status = json_string(message, "status");
    if (!open || status == NULL) return drop(client);
    if (strcmp(status, "recognized") == 0) {
        const char *turn = json_string(message, "turn_id");
        if (turn != NULL && !same(turn, client->turn_id)) return drop(client);
        if (client->transcribe_only) {
            return event_set(client, event, OAC_EVENT_TRANSCRIBED, OAC_PHASE_DONE, NULL, json_string(message, "text"));
        }
        return event_set(client, event, OAC_EVENT_RECOGNIZED, OAC_PHASE_PROCESSING, NULL, json_string(message, "text"));
    }
    if (strcmp(status, "unconfigured") == 0) {
        return event_set(client, event, OAC_EVENT_UNCONFIGURED, OAC_PHASE_FAILED, "stt_unconfigured", "语音识别服务未配置");
    }
    if (strcmp(status, "cancelled") == 0) {
        return event_set(client, event, OAC_EVENT_CANCELLED, OAC_PHASE_CANCELLED, json_string(message, "code"), "已取消");
    }
    const char *error = json_string(message, "error");
    return event_set(client, event, OAC_EVENT_FAILED, OAC_PHASE_FAILED, json_string(message, "code"),
                     error != NULL ? error : "语音识别失败");
}

static bool handle_reply(oac_client_t *client, const cJSON *message, oac_event_t *event)
{
    if (!same(json_string(message, "conversation_id"), client->conversation_id) ||
        !same(json_string(message, "turn_id"), client->turn_id) || client->phase != OAC_PHASE_PROCESSING) {
        return drop(client);
    }
    const char *status = json_string(message, "status");
    const char *text = json_string(message, "text");
    if (status == NULL) return drop(client);
    if (strcmp(status, "completed") == 0) {
        return event_set(client, event, OAC_EVENT_REPLY, OAC_PHASE_DONE, NULL, text);
    }
    if (strcmp(status, "needs_confirmation") == 0) {
        const cJSON *confirmation = cJSON_GetObjectItemCaseSensitive(message, "confirmation");
        const char *id = json_string(confirmation, "id");
        const cJSON *options = cJSON_GetObjectItemCaseSensitive(confirmation, "options");
        if (id == NULL || strlen(id) != OAC_ID_LEN - 1 || !cJSON_IsArray(options)) {
            return event_set(client, event, OAC_EVENT_FAILED, OAC_PHASE_FAILED, "invalid_confirmation", "确认信息无效，未执行任何操作");
        }
        copy_utf8(client->confirmation_id, sizeof(client->confirmation_id), id);
        event_set(client, event, OAC_EVENT_CONFIRM, OAC_PHASE_CONFIRMING, NULL, text);
        const cJSON *option;
        cJSON_ArrayForEach(option, options) {
            const char *option_id = json_string(option, "id");
            const char *label = json_string(option, "label");
            if (option_id == NULL || label == NULL) continue;
            const int slot = strcmp(option_id, "confirm") == 0 ? 0 : strcmp(option_id, "cancel") == 0 ? 1 : -1;
            if (slot < 0) continue;
            copy_utf8(event->options[slot], sizeof(event->options[slot]), label);
            ++event->option_count;
        }
        if (!event->options[0][0]) copy_utf8(event->options[0], sizeof(event->options[0]), "确认");
        if (!event->options[1][0]) copy_utf8(event->options[1], sizeof(event->options[1]), "取消");
        return true;
    }
    if (strcmp(status, "cancelled") == 0) {
        return event_set(client, event, OAC_EVENT_CANCELLED, OAC_PHASE_CANCELLED, "cancelled", text);
    }
    const cJSON *error = cJSON_GetObjectItemCaseSensitive(message, "error");
    return event_set(client, event, OAC_EVENT_FAILED, OAC_PHASE_FAILED, json_string(error, "code"),
                     text != NULL ? text : "处理失败");
}

static bool handle_action(oac_client_t *client, const cJSON *message, oac_event_t *event)
{
    if (!same(json_string(message, "conversation_id"), client->conversation_id) ||
        !same(json_string(message, "confirmation_id"), client->confirmation_id) ||
        client->phase != OAC_PHASE_EXECUTING) {
        return drop(client);
    }
    const char *status = json_string(message, "status");
    const bool failed = status == NULL || strcmp(status, "failed") == 0;
    client->confirmation_id[0] = '\0';
    return event_set(client, event, OAC_EVENT_ACTION_RESULT, failed ? OAC_PHASE_FAILED : OAC_PHASE_DONE,
                     status != NULL ? status : "failed", json_string(message, "text"));
}

bool oac_handle_message(oac_client_t *client, const cJSON *message, oac_event_t *event)
{
    event_clear(event);
    const char *type = json_string(message, "type");
    if (type == NULL) return false;
    if (strcmp(type, "assistant.status") == 0) return handle_status(client, message, event);
    if (strcmp(type, "audio.accepted") == 0 || strcmp(type, "audio.result") == 0) {
        return handle_audio(client, type, message, event);
    }
    if (strcmp(type, "assistant.reply") == 0) return handle_reply(client, message, event);
    if (strcmp(type, "assistant.action_result") == 0) return handle_action(client, message, event);
    return false;
}

bool oac_handle_error(oac_client_t *client, const char *error, oac_event_t *event)
{
    event_clear(event);
    if (client->status_pending) {
        client->status_pending = false;
        memset(&client->status, 0, sizeof(client->status));
        client->status.received = true;
        client->status.supported = error == NULL || strstr(error, "未知 WS 消息类型") == NULL;
        event->kind = OAC_EVENT_STATUS;
        event->phase = client->phase;
        return true;
    }
    if (client->phase == OAC_PHASE_CAPTURING || oac_phase_waiting(client->phase)) {
        return event_set(client, event, OAC_EVENT_FAILED, OAC_PHASE_FAILED, "gateway_error",
                         error != NULL ? error : "网关返回错误");
    }
    return false;
}

bool oac_handle_disconnect(oac_client_t *client, oac_event_t *event)
{
    event_clear(event);
    client->status_pending = false;
    memset(&client->status, 0, sizeof(client->status));
    if (client->phase == OAC_PHASE_CAPTURING || client->phase == OAC_PHASE_CONFIRMING ||
        oac_phase_waiting(client->phase)) {
        client->confirmation_id[0] = '\0';
        return event_set(client, event, OAC_EVENT_FAILED, OAC_PHASE_FAILED, "disconnected", "连接已中断，请重试");
    }
    return false;
}
