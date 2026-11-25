#pragma once
#include <assert.h>
#ifdef _WIN32
#include <stddef.h>
#include <string.h>
#include <time.h>
static inline size_t octo_win_strlcpy(char *dst, const char *src, size_t size) {
    size_t len = strlen(src);
    if (size > 0) {
        size_t copy = len >= size ? size - 1 : len;
        memcpy(dst, src, copy);
        dst[copy] = '\0';
    }
    return len;
}
static inline size_t octo_win_strlcat(char *dst, const char *src, size_t size) {
    size_t dlen = strnlen(dst, size);
    size_t slen = strlen(src);
    if (dlen < size) {
        size_t copy = slen >= size - dlen ? size - dlen - 1 : slen;
        memcpy(dst + dlen, src, copy);
        dst[dlen + copy] = '\0';
    }
    return dlen + slen;
}
static inline struct tm *octo_win_gmtime_r(const time_t *timer, struct tm *buf) {
    return gmtime_s(buf, timer) == 0 ? buf : NULL;
}
#define strlcpy octo_win_strlcpy
#define strlcat octo_win_strlcat
#define gmtime_r octo_win_gmtime_r
#endif
typedef int esp_err_t;
#define ESP_OK 0
#define ESP_FAIL -1
#define ESP_ERR_TIMEOUT -2
#define ESP_ERROR_CHECK(value) assert((value)==ESP_OK)
