#pragma once

#include <stdbool.h>
#include <stddef.h>

#include "esp_err.h"

typedef enum {
    OCTO_UI_ACTION_OPEN,
    OCTO_UI_ACTION_BACK,
    OCTO_UI_ACTION_READ,
    OCTO_UI_ACTION_DISMISS,
    OCTO_UI_ACTION_REPLY,
    OCTO_UI_ACTION_REPLY_2,
} octo_ui_action_t;

typedef struct {
    const char *id;
    const char *title;
    const char *created_at;
} octo_ui_activity_summary_t;

typedef void (*octo_ui_action_handler_t)(octo_ui_action_t action, const char *activity_id);

esp_err_t octo_ui_start(octo_ui_action_handler_t action_handler);
void octo_ui_set_status(const char *status, bool online);
void octo_ui_show_pairing(const char *code, const char *expires_at);
void octo_ui_show_list(const octo_ui_activity_summary_t *items, size_t count);
void octo_ui_show_detail(const char *id, const char *title, const char *body, const char *created_at);
void octo_ui_show_empty(void);
void octo_ui_show_feedback(const char *message);
void octo_ui_restore_action(octo_ui_action_t action, const char *status);
