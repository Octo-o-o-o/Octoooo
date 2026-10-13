#pragma once

#include "esp_err.h"
#include "octo_ui.h"

esp_err_t octo_network_start(void);
void octo_network_submit_action(octo_ui_action_t action, const char *activity_id,
                                const char *text);

bool octo_network_agent_listen(void);
