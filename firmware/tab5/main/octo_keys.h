#pragma once

#include <stdbool.h>

#include "esp_err.h"

typedef enum {
    OCTO_KEY_NONE = 0,
    OCTO_KEY_UP,
    OCTO_KEY_DOWN,
    OCTO_KEY_LEFT,
    OCTO_KEY_RIGHT,
    OCTO_KEY_ENTER,
    OCTO_KEY_ESC,
    OCTO_KEY_BACKSPACE,
    OCTO_KEY_TAB,
    OCTO_KEY_SPACE,
    OCTO_KEY_PAGE_UP,
    OCTO_KEY_PAGE_DOWN,
    OCTO_KEY_HOME,
    OCTO_KEY_END,
    OCTO_KEY_CHAR,
    OCTO_KEY_VOL_UP,
    OCTO_KEY_VOL_DOWN,
    OCTO_KEY_PLAY,
} octo_key_id_t;

typedef struct {
    octo_key_id_t id;
    char ch;
    bool shift;
} octo_key_event_t;

/* 官方键盘走 Ext.Port1 I2C；USB-A HID 仍可用。失败只记日志，不挡住触摸。 */
esp_err_t octo_keys_start(void);
bool octo_keys_take(octo_key_event_t *out);
