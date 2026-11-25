#pragma once
#if defined(_WIN32) && !defined(gmtime_r)
#include <time.h>
static inline struct tm *octo_win_gmtime_r(const time_t *timer, struct tm *buf) {
    return gmtime_s(buf, timer) == 0 ? buf : NULL;
}
#define gmtime_r octo_win_gmtime_r
#endif
#include "nvs.h"
