#pragma once
#include <stdbool.h>
#include <stdint.h>
#include <stddef.h>
#define OCTO_GLANCE_SOURCES 8
#define OCTO_GLANCE_DAYS 30
typedef struct { bool tokens_known, cost_known; uint64_t tokens, usd_micro; char date[11]; } octo_glance_day_t;
typedef struct {
 char tool[33], time_zone[40]; bool stale, partial, failed;
 octo_glance_day_t days[OCTO_GLANCE_DAYS];
} octo_glance_source_t;
typedef struct { bool authorized, configured; unsigned count; octo_glance_source_t sources[OCTO_GLANCE_SOURCES]; } octo_glance_t;
void octo_glance_number(char *out, size_t size, uint64_t value, bool money);
#ifdef ESP_PLATFORM
void octo_glance_bind(const char *ws_url, const char *id, const char *token);
#endif
void octo_ui_consumption_update(const octo_glance_t *snapshot);
