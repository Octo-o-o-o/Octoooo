#pragma once

#include <stdbool.h>
#include <stdint.h>
#include "esp_err.h"

typedef struct {
    bool battery_known;
    bool charging;
    uint8_t battery_percent; /* Voltage estimate for the Tab5's 2S pack. */
    bool wifi_known;
    bool wifi_connected;
    int8_t wifi_rssi;
} octo_device_status_t;

/* Sampling runs outside the LVGL task; copy never performs I/O. */
esp_err_t octo_device_status_start(void);
void octo_device_status_copy(octo_device_status_t *out);

static inline unsigned octo_device_status_wifi_bars(const octo_device_status_t *status)
{
    if (!status->wifi_known || !status->wifi_connected) return 0;
    return status->wifi_rssi >= -55 ? 3 : status->wifi_rssi >= -67 ? 2 : 1;
}
