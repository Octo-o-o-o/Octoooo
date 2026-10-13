#pragma once

#include <stddef.h>
#include <stdint.h>

typedef struct {
    uint32_t sample_rate;
    uint16_t channels;
    uint16_t bits;
    size_t data_offset;
    size_t data_bytes;
} pull_wav_t;

typedef struct pull_ops {
    int (*http)(void *ctx, const char *method, const char *path, const char *body,
                unsigned char *out, size_t cap, size_t *used, int *status);
    int (*audio)(void *ctx, const char *path,
                 int (*on_chunk)(void *chunk_ctx, const unsigned char *data, size_t len),
                 void *chunk_ctx);
    int (*begin)(void *ctx, uint32_t sample_rate, unsigned channels);
    int (*write)(void *ctx, const unsigned char *pcm, size_t len);
    void (*cancel)(void *ctx);
    int (*stopped)(void *ctx);
    long long (*now_ms)(void *ctx);
    void (*sleep_ms)(void *ctx, int ms);
} pull_ops_t;

int pull_terminal_request(const char *method, const char *path, const char *body);
int pull_tts_desired(const char *json);
int pull_ref_for_turn(const char *json, const char *turn, const char *result_kind, char *out, size_t cap);
int pull_json_id(const char *json, const char *key, char *out, size_t cap);
int pull_json_state(const char *json, char *out, size_t cap);
int pull_may_play(const char *json);
int pull_expires_at(const char *json, long long *out);
int pull_lease_deadline(const char *json, long long requested_at, long long *out);
int pull_wav_layout(const unsigned char *buf, size_t len, pull_wav_t *out);

/* 1 已开始写 PCM，0 跳过，-1 失败并已要求停止。 */
int pull_speak(const pull_ops_t *ops, void *ctx, const char *turn, const char *result_kind, size_t pcm_chunk);
/* Explicit user action; opaque reference and fresh nonce are validated, never raw text. */
int pull_speak_reference(const pull_ops_t *ops, void *ctx, const char *reference, const char *nonce, size_t pcm_chunk);

/* Consume a newly assigned job without creating another billable job. */
int pull_play_job(const pull_ops_t *ops, void *ctx, const char *id, unsigned generation, size_t pcm_chunk);
