#include "presentation_pull.h"

#include <stdio.h>
#include <errno.h>
#include <limits.h>
#include <stdlib.h>
#include <string.h>

static const char *jp_ws(const char *p, const char *end) {
    while (p < end && (*p == ' ' || *p == '\t' || *p == '\n' || *p == '\r')) p += 1;
    return p;
}

static const char *jp_string(const char *p, const char *end, char *out, size_t cap, int *fit) {
    size_t n = 0;
    if (fit != NULL) *fit = 1;
    if (p >= end || *p != '"') return NULL;
    for (p += 1; p < end; p += 1) {
        unsigned char ch = (unsigned char)*p;
        if (ch == '"') {
            if (out != NULL && cap > 0) out[n < cap ? n : cap - 1] = '\0';
            return p + 1;
        }
        if (ch == '\\') {
            if (p + 1 >= end) return NULL;
            p += 1;
            ch = (unsigned char)*p;
            if (ch == 'u') {
                if ((size_t)(end - p) < 5) return NULL;
                for (int i = 1; i <= 4; i++) {
                    char h = p[i];
                    if (!((h >= '0' && h <= '9') || (h >= 'a' && h <= 'f') || (h >= 'A' && h <= 'F'))) return NULL;
                }
                p += 4;
                ch = '?';
            } else if (ch == 'b') ch = '\b';
            else if (ch == 'f') ch = '\f';
            else if (ch == 'n') ch = '\n';
            else if (ch == 'r') ch = '\r';
            else if (ch == 't') ch = '\t';
            else if (ch != '"' && ch != '\\' && ch != '/') return NULL;
        } else if (ch < 0x20) {
            return NULL;
        }
        if (out != NULL && n + 1 < cap) out[n] = (char)ch;
        else if (fit != NULL) *fit = 0;
        n += 1;
    }
    return NULL;
}

static const char *jp_skip(const char *p, const char *end, int depth);

static const char *jp_skip_container(const char *p, const char *end, int depth, char open, char close) {
    if (depth > 8 || p >= end || *p != open) return NULL;
    p = jp_ws(p + 1, end);
    if (p < end && *p == close) return p + 1;
    while (p < end) {
        if (open == '{') {
            p = jp_string(p, end, NULL, 0, NULL);
            if (p == NULL) return NULL;
            p = jp_ws(p, end);
            if (p >= end || *p != ':') return NULL;
            p += 1;
        }
        p = jp_skip(p, end, depth + 1);
        if (p == NULL) return NULL;
        p = jp_ws(p, end);
        if (p < end && *p == ',') {
            p = jp_ws(p + 1, end);
            continue;
        }
        if (p < end && *p == close) return p + 1;
        return NULL;
    }
    return NULL;
}

static const char *jp_skip(const char *p, const char *end, int depth) {
    const char *lit;
    p = jp_ws(p, end);
    if (p >= end) return NULL;
    if (*p == '"') return jp_string(p, end, NULL, 0, NULL);
    if (*p == '{') return jp_skip_container(p, end, depth, '{', '}');
    if (*p == '[') return jp_skip_container(p, end, depth, '[', ']');
    lit = *p == 't' ? "true" : *p == 'f' ? "false" : *p == 'n' ? "null" : NULL;
    if (lit != NULL) {
        const size_t n = strlen(lit);
        if ((size_t)(end - p) < n || memcmp(p, lit, n) != 0) return NULL;
        return p + n;
    }
    if (*p == '-' || (*p >= '0' && *p <= '9')) {
        if (*p == '-') p += 1;
        if (p >= end || *p < '0' || *p > '9') return NULL;
        if (*p == '0') p += 1;
        else while (p < end && *p >= '0' && *p <= '9') p += 1;
        if (p < end && *p == '.') {
            p += 1;
            if (p >= end || *p < '0' || *p > '9') return NULL;
            while (p < end && *p >= '0' && *p <= '9') p += 1;
        }
        if (p < end && (*p == 'e' || *p == 'E')) {
            p += 1;
            if (p < end && (*p == '+' || *p == '-')) p += 1;
            if (p >= end || *p < '0' || *p > '9') return NULL;
            while (p < end && *p >= '0' && *p <= '9') p += 1;
        }
        return p;
    }
    return NULL;
}

static const char *jp_origin(const char *p, const char *end, char *kind, char *result_kind, char *turn_value) {
    int fit = 0;
    char key[32];
    kind[0] = result_kind[0] = turn_value[0] = '\0';
    if (p >= end || *p != '{') return NULL;
    p = jp_ws(p + 1, end);
    if (p < end && *p == '}') return p + 1;
    while (p < end) {
        p = jp_string(p, end, key, sizeof(key), &fit);
        if (p == NULL) return NULL;
        p = jp_ws(p, end);
        if (p >= end || *p != ':') return NULL;
        p = jp_ws(p + 1, end);
        if (fit && (strcmp(key, "kind") == 0 || strcmp(key, "result_kind") == 0 || strcmp(key, "turn") == 0)) {
            char *dest = strcmp(key, "kind") == 0 ? kind : strcmp(key, "result_kind") == 0 ? result_kind : turn_value;
            if (p >= end || *p != '"') return NULL;
            p = jp_string(p, end, dest, strcmp(key, "turn") == 0 ? 80 : 32, &fit);
            if (p == NULL || !fit) return NULL;
        } else {
            p = jp_skip(p, end, 3);
            if (p == NULL) return NULL;
        }
        p = jp_ws(p, end);
        if (p < end && *p == ',') {
            p = jp_ws(p + 1, end);
            continue;
        }
        if (p < end && *p == '}') return p + 1;
        return NULL;
    }
    return NULL;
}

static const char *jp_reference(const char *p, const char *end, const char *turn, const char *result_kind, char *matched) {
    int fit = 0;
    int usable = 1;
    char key[32];
    char opaque[40];
    char kind[32];
    char result[32];
    char turn_value[80];
    opaque[0] = kind[0] = result[0] = turn_value[0] = '\0';
    if (p >= end || *p != '{') return NULL;
    p = jp_ws(p + 1, end);
    if (p < end && *p == '}') return p + 1;
    while (p < end) {
        p = jp_string(p, end, key, sizeof(key), &fit);
        if (p == NULL) return NULL;
        p = jp_ws(p, end);
        if (p >= end || *p != ':') return NULL;
        p = jp_ws(p + 1, end);
        if (fit && strcmp(key, "opaque_ref") == 0) {
            if (p >= end || *p != '"') return NULL;
            p = jp_string(p, end, opaque, sizeof(opaque), &fit);
            if (p == NULL) return NULL;
            if (!fit) usable = 0;
        } else if (fit && strcmp(key, "origin") == 0) {
            p = jp_origin(p, end, kind, result, turn_value);
            if (p == NULL) return NULL;
        } else {
            p = jp_skip(p, end, 2);
            if (p == NULL) return NULL;
        }
        p = jp_ws(p, end);
        if (p < end && *p == ',') {
            p = jp_ws(p + 1, end);
            continue;
        }
        if (p < end && *p == '}') {
            if (usable && strcmp(kind, "assistant_reply") == 0 && strcmp(result, result_kind) == 0 && strcmp(turn_value, turn) == 0 && strlen(opaque) == 32) {
                memcpy(matched, opaque, 33);
            }
            return p + 1;
        }
        return NULL;
    }
    return NULL;
}

int pull_ref_for_turn(const char *json, const char *turn, const char *result_kind, char *out, size_t cap) {
    const char *end;
    const char *p;
    int fit = 0;
    char key[32];
    char matched[40];
    if (json == NULL || turn == NULL || result_kind == NULL || out == NULL || cap < 33) return 0;
    end = json + strlen(json);
    const char *validated = jp_skip(json, end, 0);
    if (validated == NULL || jp_ws(validated, end) != end) return 0;
    matched[0] = '\0';
    p = jp_ws(json, end);
    if (p >= end || *p != '{') return 0;
    p = jp_ws(p + 1, end);
    if (p < end && *p == '}') return 0;
    while (p < end) {
        p = jp_string(p, end, key, sizeof(key), &fit);
        if (p == NULL) return 0;
        p = jp_ws(p, end);
        if (p >= end || *p != ':') return 0;
        p = jp_ws(p + 1, end);
        if (fit && strcmp(key, "references") == 0) {
            if (p >= end || *p != '[') return 0;
            p = jp_ws(p + 1, end);
            if (p < end && *p == ']') p += 1;
            else {
                while (p < end) {
                    p = jp_reference(p, end, turn, result_kind, matched);
                    if (p == NULL) return 0;
                    p = jp_ws(p, end);
                    if (p < end && *p == ',') {
                        p = jp_ws(p + 1, end);
                        continue;
                    }
                    if (p < end && *p == ']') {
                        p += 1;
                        break;
                    }
                    return 0;
                }
            }
        } else {
            p = jp_skip(p, end, 1);
            if (p == NULL) return 0;
        }
        p = jp_ws(p, end);
        if (p < end && *p == ',') {
            p = jp_ws(p + 1, end);
            continue;
        }
        if (p < end && *p == '}') {
            p = jp_ws(p + 1, end);
            break;
        }
        return 0;
    }
    if (p != end || matched[0] == '\0') return 0;
    memcpy(out, matched, 33);
    return 1;
}

typedef struct { const char *start; const char *end; } json_span_t;

static int json_field(json_span_t object, const char *key, json_span_t *value) {
    const char *p = jp_ws(object.start, object.end);
    const char *checked = jp_skip(p, object.end, 0);
    int found = 0;
    if (checked == NULL || jp_ws(checked, object.end) != object.end || *p != '{') return 0;
    p = jp_ws(p + 1, object.end);
    while (p < object.end && *p != '}') {
        char name[48];
        int fit;
        p = jp_string(p, object.end, name, sizeof(name), &fit);
        if (p == NULL) return 0;
        p = jp_ws(p, object.end);
        if (p >= object.end || *p != ':') return 0;
        const char *start = jp_ws(p + 1, object.end);
        p = jp_skip(start, object.end, 1);
        if (p == NULL) return 0;
        if (fit && strcmp(name, key) == 0) {
            if (found) return 0;
            value->start = start; value->end = p; found = 1;
        }
        p = jp_ws(p, object.end);
        if (p < object.end && *p == ',') p = jp_ws(p + 1, object.end);
    }
    return found;
}

static int root_field(const char *json, const char *key, json_span_t *value) {
    if (json == NULL) return 0;
    const json_span_t root = { json, json + strlen(json) };
    return json_field(root, key, value);
}

static int span_true(json_span_t value) {
    return value.end - value.start == 4 && memcmp(value.start, "true", 4) == 0;
}

int pull_terminal_request(const char *method, const char *path, const char *body) {
    const char *prefix = "/v2/presentation/speech-jobs/";
    if (method == NULL || path == NULL || body == NULL || strcmp(method, "POST") != 0) return 0;
    const size_t offset = strlen(prefix);
    if (strncmp(path, prefix, offset) != 0 || strlen(path) < offset + 32) return 0;
    for (size_t i = offset; i < offset + 32; i++) {
        if (!((path[i] >= '0' && path[i] <= '9') || (path[i] >= 'a' && path[i] <= 'f'))) return 0;
    }
    const char *action = path + offset + 32;
    if (strcmp(action, "/cancel") == 0) return strcmp(body, "{}") == 0;
    return strcmp(action, "/playback") == 0 &&
        (strcmp(body, "{\"state\":\"cancelled\"}") == 0 || strcmp(body, "{\"state\":\"done\"}") == 0);
}

int pull_tts_desired(const char *json) {
    json_span_t tts, desired;
    return root_field(json, "tts", &tts) && json_field(tts, "desired_enabled", &desired) && span_true(desired);
}

static int json_string(const char *json, const char *key, char *out, size_t cap) {
    json_span_t value;
    int fit = 0;
    if (out == NULL || cap == 0 || !root_field(json, key, &value)) return 0;
    return jp_string(value.start, value.end, out, cap, &fit) == value.end && fit;
}

int pull_json_id(const char *json, const char *key, char *out, size_t cap) {
    return json_string(json, key, out, cap) && strlen(out) == 32;
}

int pull_json_state(const char *json, char *out, size_t cap) {
    return json_string(json, "state", out, cap) && out[0] != '\0';
}

int pull_may_play(const char *json) {
    json_span_t value;
    return root_field(json, "may_play", &value) && span_true(value);
}

static int positive_integer(const char *json, const char *field, long long *out) {
    json_span_t value;
    if (out == NULL || !root_field(json, field, &value)) return 0;
    char *end = NULL;
    errno = 0;
    const long long parsed = strtoll(value.start, &end, 10);
    if (end != value.end || errno == ERANGE || parsed <= 0) return 0;
    *out = parsed;
    return 1;
}

int pull_expires_at(const char *json, long long *out) {
    return positive_integer(json, "expires_at", out);
}

int pull_lease_deadline(const char *json, long long requested_at, long long *out) {
    long long expires, issued;
    json_span_t field;
    if (out == NULL || requested_at < 0 || !pull_expires_at(json, &expires)) return 0;
    if (!root_field(json, "issued_at", &field)) { *out = expires; return 1; }
    if (!positive_integer(json, "issued_at", &issued) || expires <= issued || expires - issued > 5000 || requested_at > LLONG_MAX - (expires - issued)) return 0;
    /* Start the local lease before the request, subtracting the full round trip. */
    *out = requested_at + (expires - issued);
    return 1;
}

static uint16_t read_u16(const unsigned char *p) {
    return (uint16_t)(p[0] | (p[1] << 8));
}

static uint32_t read_u32(const unsigned char *p) {
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

int pull_wav_layout(const unsigned char *buf, size_t len, pull_wav_t *out) {
    if (len < 12 || memcmp(buf, "RIFF", 4) != 0 || memcmp(buf + 8, "WAVE", 4) != 0) return 0;
    size_t cursor = 12;
    int have_fmt = 0;
    memset(out, 0, sizeof(*out));
    while (cursor + 8 <= len) {
        const uint32_t size = read_u32(buf + cursor + 4);
        if (memcmp(buf + cursor, "fmt ", 4) == 0) {
            if (size < 16 || cursor + 8 + 16 > len) return 0;
            if (read_u16(buf + cursor + 8) != 1) return 0;
            out->channels = read_u16(buf + cursor + 10);
            out->sample_rate = read_u32(buf + cursor + 12);
            out->bits = read_u16(buf + cursor + 22);
            if (have_fmt || out->channels != 1 || out->bits != 16 || out->sample_rate < 8000 || out->sample_rate > 48000 || read_u16(buf + cursor + 20) != 2 || read_u32(buf + cursor + 16) != out->sample_rate * 2) return 0;
            have_fmt = 1;
        } else if (memcmp(buf + cursor, "data", 4) == 0) {
            if (!have_fmt) return 0;
            out->data_offset = cursor + 8;
            out->data_bytes = size;
            return 1;
        }
        const uint64_t step = 8ull + (uint64_t)size + (size & 1u);
        if (step > len - cursor) return 0;
        cursor += (size_t)step;
    }
    return 0;
}

typedef struct {
    const pull_ops_t *ops;
    void *ctx;
    size_t pcm_chunk;
    char job[40];
    unsigned char head[512];
    size_t head_len;
    size_t total;
    int parsed;
    int begun;
    int started;
    unsigned client_generation;
    int failed;
    int head_emitted;
    pull_wav_t wav;
    char fence[40];
    long long expires;
    long long budget_end;
    unsigned char pending[4096];
    size_t pending_len;
} pull_audio_t;

static int http_text(pull_audio_t *audio, const char *method, const char *path, const char *body,
                     char *out, size_t cap, int *status) {
    size_t used = 0;
    if (!audio->begun && audio->budget_end > 0 && audio->ops->now_ms(audio->ctx) >= audio->budget_end) return -1;
    unsigned char *raw = malloc(cap);
    if (raw == NULL) return -1;
    const int rc = audio->ops->http(audio->ctx, method, path, body, raw, cap, &used, status);
    if (rc != 0 || used >= cap) {
        free(raw);
        return -1;
    }
    memcpy(out, raw, used);
    out[used] = '\0';
    free(raw);
    return 0;
}

static int renew_if_due(pull_audio_t *audio) {
    if (audio->ops->now_ms(audio->ctx) >= audio->expires) return -1;
    if (audio->ops->now_ms(audio->ctx) + 1000 < audio->expires) return 0;
    char path[96];
    char body[80];
    char response[512];
    int status = 0;
    snprintf(path, sizeof(path), "/v2/presentation/speech-jobs/%s/renew", audio->job);
    snprintf(body, sizeof(body), "{\"fence_id\":\"%s\"}", audio->fence);
    const long long requested_at = audio->ops->now_ms(audio->ctx);
    if (http_text(audio, "POST", path, body, response, sizeof(response), &status) != 0 || status != 200) return -1;
    if (!pull_lease_deadline(response, requested_at, &audio->expires)) return -1;
    if (audio->ops->now_ms(audio->ctx) >= audio->expires) return -1;
    return 0;
}

static int flush_pending(pull_audio_t *audio, int final) {
    while (audio->pending_len >= audio->pcm_chunk || (final && audio->pending_len > 0)) {
        if (audio->ops->stopped(audio->ctx) || renew_if_due(audio) != 0) {
            audio->ops->cancel(audio->ctx);
            audio->failed = 1;
            return -1;
        }
        size_t n = audio->pending_len >= audio->pcm_chunk ? audio->pcm_chunk : audio->pending_len;
        if (!final && n < audio->pcm_chunk) break;
        if (audio->ops->write(audio->ctx, audio->pending, n) != 0) {
            audio->ops->cancel(audio->ctx);
            audio->failed = 1;
            return -1;
        }
        memmove(audio->pending, audio->pending + n, audio->pending_len - n);
        audio->pending_len -= n;
    }
    return 0;
}

static int queue_pcm(pull_audio_t *audio, const unsigned char *pcm, size_t len) {
    size_t offset = 0;
    while (offset < len) {
        const size_t room = sizeof(audio->pending) - audio->pending_len;
        if (room == 0) {
            if (flush_pending(audio, 0) != 0) return -1;
            continue;
        }
        const size_t n = len - offset < room ? len - offset : room;
        memcpy(audio->pending + audio->pending_len, pcm + offset, n);
        audio->pending_len += n;
        offset += n;
        if (audio->pending_len >= audio->pcm_chunk && flush_pending(audio, 0) != 0) return -1;
    }
    return 0;
}

static int emit_span(pull_audio_t *audio, const unsigned char *bytes, size_t len) {
    return len == 0 ? 0 : queue_pcm(audio, bytes, len);
}

static int on_audio(void *chunk_ctx, const unsigned char *data, size_t len) {
    pull_audio_t *audio = chunk_ctx;
    const size_t abs_start = audio->total;
    size_t copied = 0;
    if (audio->failed) return -1;
    audio->total += len;
    if (!audio->parsed) {
        const size_t room = sizeof(audio->head) - audio->head_len;
        copied = len < room ? len : room;
        memcpy(audio->head + audio->head_len, data, copied);
        audio->head_len += copied;
        if (pull_wav_layout(audio->head, audio->head_len, &audio->wav)) {
            char path[96];
            char response[512];
            int status = 0;
            char start_body[64];
            const size_t pcm_end = audio->wav.data_offset + audio->wav.data_bytes;
            const size_t from = audio->wav.data_offset < audio->head_len ? audio->wav.data_offset : audio->head_len;
            audio->parsed = 1;
            snprintf(path, sizeof(path), "/v2/presentation/speech-jobs/%s/start", audio->job);
            snprintf(start_body, sizeof(start_body), "{\"client_generation\":%u}", audio->client_generation);
            const long long requested_at = audio->ops->now_ms(audio->ctx);
            if (http_text(audio, "POST", path, start_body, response, sizeof(response), &status) != 0
                || status != 200 || !pull_may_play(response) || !pull_json_id(response, "fence_id", audio->fence, sizeof(audio->fence))
                || !pull_lease_deadline(response, requested_at, &audio->expires)) {
                audio->failed = 1;
                return -1;
            }
            audio->started = 1;
            if (audio->ops->stopped(audio->ctx) || audio->ops->now_ms(audio->ctx) >= audio->budget_end || (audio->ops->now_ms(audio->ctx) >= audio->expires || audio->expires - audio->ops->now_ms(audio->ctx) > 5000) || audio->wav.bits != 16 || audio->wav.data_bytes == 0 || audio->wav.data_bytes % (audio->wav.channels * 2u) != 0 || audio->ops->begin(audio->ctx, audio->wav.sample_rate, audio->wav.channels) != 0) {
                audio->failed = 1;
                return -1;
            }
            audio->begun = 1;
            if (from < audio->head_len && from < pcm_end && emit_span(audio, audio->head + from, (audio->head_len < pcm_end ? audio->head_len : pcm_end) - from) != 0) return -1;
            audio->head_emitted = 1;
        } else if (audio->head_len == sizeof(audio->head)) {
            audio->failed = 1;
            return -1;
        }
    }
    if (!audio->begun) return 0;
    if (copied < len) {
        const size_t tail_abs = abs_start + copied;
        const size_t pcm_end = audio->wav.data_offset + audio->wav.data_bytes;
        const size_t from = tail_abs > audio->wav.data_offset ? tail_abs : audio->wav.data_offset;
        const size_t to = audio->total < pcm_end ? audio->total : pcm_end;
        if (to > from && emit_span(audio, data + (from - abs_start), to - from) != 0) return -1;
    }
    return 0;
}

static void nonce_from_turn(const char *turn, const char *result_kind, char *out, size_t cap) {
    size_t n = 0;
    if (cap < 4) return;
    out[n++] = 'a';
    out[n++] = result_kind != NULL && strcmp(result_kind, "action_result") == 0 ? 'x' : 'r';
    for (size_t i = 0; turn[i] != '\0' && n + 1 < cap; i += 1) {
        if (turn[i] != '-') out[n++] = turn[i];
    }
    out[n] = '\0';
}

static int play_job(pull_audio_t *audio, char *page) {
    const pull_ops_t *ops = audio->ops;
    void *ctx = audio->ctx;
    int status = 0;
    for (int attempt = 0; attempt < 48; attempt += 1) {
        char path[80];
        char state[32];
        snprintf(path, sizeof(path), "/v2/presentation/speech-jobs/%s", audio->job);
        if (ops->stopped(ctx)) return -1;
        if (http_text(audio, "GET", path, NULL, page, 4096, &status) != 0 || status != 200 || !pull_json_state(page, state, sizeof(state))) return -1;
        if (strcmp(state, "ready") == 0) break;
        if (strcmp(state, "queued") != 0 && strcmp(state, "submitting") != 0) return -1;
        if (attempt == 47) return -1;
        ops->sleep_ms(ctx, 500);
    }
    {
        char path[80];
        snprintf(path, sizeof(path), "/v2/presentation/audio/%s", audio->job);
        if (ops->stopped(ctx) || ops->audio(ctx, path, on_audio, audio) != 0 || audio->failed || !audio->begun) return -1;
        if (audio->total != audio->wav.data_offset + audio->wav.data_bytes) return -1;
        if (flush_pending(audio, 1) != 0) return -1;
        return 1;
    }
    return -1;
}

static void settle_job(pull_audio_t *audio, int result) {
    if (result != 1 && audio->begun) audio->ops->cancel(audio->ctx);
    if (audio->job[0] == '\0') return;
    char path[96], response[512];
    size_t used = 0;
    int status = 0;
    snprintf(path, sizeof(path), "/v2/presentation/speech-jobs/%s/%s", audio->job,
             audio->started ? "playback" : "cancel");
    const char *body = audio->started ? (result == 1 ? "{\"state\":\"done\"}" : "{\"state\":\"cancelled\"}") : "{}";
    (void)audio->ops->http(audio->ctx, "POST", path, body, (unsigned char *)response, sizeof(response), &used, &status);
}

int pull_play_job(const pull_ops_t *ops, void *ctx, const char *id, unsigned generation, size_t pcm_chunk) {
    pull_audio_t *audio = NULL;
    if (ops == NULL || id == NULL || strlen(id) != 32 || pcm_chunk == 0 || pcm_chunk > sizeof(((pull_audio_t *)0)->pending)) return -1;
    for (int i = 0; i < 32; i++) if (!((id[i] >= '0' && id[i] <= '9') || (id[i] >= 'a' && id[i] <= 'f'))) return -1;
    if (ops->stopped(ctx)) return 0;
    audio = calloc(1, sizeof(*audio));
    if (audio == NULL) return 0;
    audio->ops = ops; audio->ctx = ctx; audio->pcm_chunk = pcm_chunk;
    audio->client_generation = generation; audio->budget_end = ops->now_ms(ctx) + 8000;
    memcpy(audio->job, id, 33);
    char *page = malloc(4096);
    if (page == NULL) { free(audio); return 0; }
    const int result = play_job(audio, page);
    settle_job(audio, result);
    free(page);
    free(audio);
    return result;
}

int pull_speak_reference(const pull_ops_t *ops, void *ctx, const char *reference, const char *nonce, size_t pcm_chunk) {
    if (!ops || !reference || !nonce || strlen(reference) != 32 || strlen(nonce) != 32 ||
        !pcm_chunk || pcm_chunk > sizeof(((pull_audio_t *)0)->pending)) return -1;
    for (unsigned i = 0; i < 32; ++i) {
        if (!((reference[i] >= '0' && reference[i] <= '9') || (reference[i] >= 'a' && reference[i] <= 'f')) ||
            !((nonce[i] >= '0' && nonce[i] <= '9') || (nonce[i] >= 'a' && nonce[i] <= 'f'))) return -1;
    }
    pull_audio_t *audio = calloc(1, sizeof(*audio));
    char *page = malloc(4096);
    if (!audio || !page) { free(audio); free(page); return 0; }
    audio->ops = ops; audio->ctx = ctx; audio->pcm_chunk = pcm_chunk;
    audio->client_generation = 1; audio->budget_end = ops->now_ms(ctx) + 8000;
    int status = 0, result = -1; char body[180];
    if (ops->stopped(ctx)) goto done;
    snprintf(body, sizeof(body), "{\"opaque_ref\":\"%s\",\"nonce\":\"%s\",\"client_generation\":1,\"intent\":\"manual\"}", reference, nonce);
    if (http_text(audio, "POST", "/v2/presentation/speech-jobs", body, page, 4096, &status) != 0 ||
        (status != 200 && status != 202) || !pull_json_id(page, "id", audio->job, sizeof(audio->job))) goto done;
    result = play_job(audio, page);
done:
    settle_job(audio, result); free(page); free(audio); return result;
}

int pull_speak(const pull_ops_t *ops, void *ctx, const char *turn, const char *result_kind, size_t pcm_chunk) {
    pull_audio_t *audio = NULL;
    char *page = NULL;
    char ref[40];
    char body[180];
    char nonce[48];
    int status = 0;
    int result = -1;
    if (ops == NULL || turn == NULL || turn[0] == '\0' || pcm_chunk == 0 || pcm_chunk > sizeof(((pull_audio_t *)0)->pending)) return -1;
    audio = calloc(1, sizeof(*audio));
    if (audio == NULL) return 0;
    audio->ops = ops;
    audio->ctx = ctx;
    audio->pcm_chunk = pcm_chunk;
    audio->client_generation = 1;
    audio->budget_end = ops->now_ms(ctx) + 8000;
    page = malloc(24576);
    if (page == NULL) { free(audio); return 0; }
    if (http_text(audio, "GET", "/v2/presentation/bootstrap", NULL, page, 4096, &status) != 0 || status != 200) goto done;
    if (!pull_tts_desired(page)) {
        result = 0;
        goto done;
    }
    if (http_text(audio, "GET", "/v2/presentation/references", NULL, page, 24576, &status) != 0 || status != 200) goto done;
    if (result_kind == NULL || result_kind[0] == '\0') result_kind = "reply";
    if (!pull_ref_for_turn(page, turn, result_kind, ref, sizeof(ref))) {
        result = 0;
        goto done;
    }
    nonce_from_turn(turn, result_kind, nonce, sizeof(nonce));
    if (ops->stopped(ctx)) goto done;
    snprintf(body, sizeof(body),
             "{\"opaque_ref\":\"%s\",\"nonce\":\"%s\",\"client_generation\":1,\"intent\":\"auto\"}", ref, nonce);
    if (http_text(audio, "POST", "/v2/presentation/speech-jobs", body, page, 4096, &status) != 0
        || (status != 200 && status != 202) || !pull_json_id(page, "id", audio->job, sizeof(audio->job))) goto done;
    result = play_job(audio, page);
done:
    settle_job(audio, result);
    free(page);
    free(audio);
    return result;
}
