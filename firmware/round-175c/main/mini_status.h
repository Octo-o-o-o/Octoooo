#pragma once
#include <stdbool.h>
#include <stdint.h>
#include "lvgl.h"

/* Non-action frame metadata. Never grants recording or sending permission. */
#define MINI_FLAG_GATEWAY_KNOWN 0x0020u
#define MINI_FLAG_GATEWAY_OK 0x0040u

typedef struct {
    bool pmic_known, battery_present, battery_known, charging;
    uint8_t battery_percent;
    bool usb_connected, gateway_known, gateway_ok;
    uint32_t drawn;
} mini_status_t;

bool mini_status_start(void);
void mini_status_frame(uint16_t flags, uint64_t deadline_ms);
void mini_status_copy(mini_status_t *out);
void mini_status_draw(lv_event_t *event);
