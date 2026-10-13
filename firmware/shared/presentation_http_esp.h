#pragma once

#include <stddef.h>

typedef struct presentation_http_auth {
    char root[320];
    char bearer[280];
    char device_id[80];
    long long deadline_ms; /* esp_timer monotonic milliseconds; zero means unset. */
    int (*stop)(void *ctx);
    void *stop_ctx;
} presentation_http_auth_t;

int presentation_http_prepare(presentation_http_auth_t *auth, const char *token);
int presentation_http_exchange(void *auth, const char *method, const char *path, const char *body,
                               unsigned char *out, size_t cap, size_t *used, int *status);
int presentation_http_audio(void *auth, const char *path,
                            int (*on_chunk)(void *chunk_ctx, const unsigned char *data, size_t len),
                            void *chunk_ctx);

/* Terminal receipts retain authentication but have their own bounded cleanup deadline. */
int presentation_http_terminal(void *auth, const char *method, const char *path, const char *body,
                               unsigned char *out, size_t cap, size_t *used, int *status);
