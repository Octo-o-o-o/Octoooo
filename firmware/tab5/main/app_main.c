#include "octo_ui.h"

#include "esp_err.h"
#include "esp_log.h"

#if CONFIG_OCTO_UI_STAGE_FULL
#include "octo_network.h"
#endif

static const char *TAG = "octoooo_tab5";

void app_main(void)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    const octo_ui_action_handler_t action_handler = octo_network_submit_action;
#else
    const octo_ui_action_handler_t action_handler = NULL;
#endif

    esp_err_t err = octo_ui_start(action_handler);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "Display startup failed: %s", esp_err_to_name(err));
        return;
    }

#if CONFIG_OCTO_UI_STAGE_FULL
    err = octo_network_start();
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "Network startup failed: %s", esp_err_to_name(err));
        octo_ui_set_status("网络启动失败，请检查本地配置", false);
        return;
    }
#endif
}
