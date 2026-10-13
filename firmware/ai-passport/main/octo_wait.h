#pragma once
#include "octo_ui.h"

void octo_ui_action_confirmed(octo_ui_action_t action, const char *activity_id);
void octo_ui_action_failed(octo_ui_action_t action, const char *message, bool uncertain);

void octo_ui_track_reply(const char *activity_id, const char *request_id);
void octo_ui_reply_confirmed(const char *activity_id, const char *request_id);

void octo_ui_invalidate_projection(void);
