#pragma once

#include <stdbool.h>
#include <stddef.h>

#include "lvgl.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    const char *init;
    int err;
    unsigned actual;
    unsigned expected;
} mini_display_init_err_t;

lv_display_t *mini_display_start(void);
int mini_display_brightness_set(int percent);
int mini_display_set_on(bool on);
const mini_display_init_err_t *mini_display_last_error(void);
size_t mini_format_display_init_err(char *out, size_t cap, const mini_display_init_err_t *err);

#ifdef __cplusplus
}
#endif
