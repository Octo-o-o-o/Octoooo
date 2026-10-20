#include "octo_ui.h"

#include "esp_err.h"
#include "esp_log.h"

#if CONFIG_OCTO_UI_STAGE_FULL
#include "octo_bgm.h"
#include "octo_device_status.h"
#include "octo_chime.h"
#include "octo_keys.h"
#include "octo_network.h"
#include "octo_photos.h"
#include "octo_shot.h"
#include "octo_theme.h"
#include "octo_weather.h"
#endif

static const char *TAG = "octoooo_tab5";

void app_main(void)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    const octo_ui_action_handler_t action_handler = octo_network_submit_action;
#else
    const octo_ui_action_handler_t action_handler = NULL;
#endif

#if CONFIG_OCTO_UI_STAGE_FULL
    octo_theme_start();
#endif

    esp_err_t err = octo_ui_start(action_handler);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "Display startup failed: %s", esp_err_to_name(err));
        return;
    }

#if CONFIG_OCTO_UI_STAGE_FULL
    err = octo_device_status_start();
    if (err != ESP_OK) {
        ESP_LOGW(TAG, "Device status sampling unavailable: %s", esp_err_to_name(err));
    }
    octo_shot_start();
    err = octo_keys_start();
    if (err != ESP_OK) {
        ESP_LOGW(TAG, "Keyboard startup failed: %s", esp_err_to_name(err));
    }
    err = octo_bgm_reserve();
    if (err != ESP_OK) {
        ESP_LOGW(TAG, "Background music reserve failed: %s", esp_err_to_name(err));
    }
    const esp_err_t net_err = octo_network_start();
    if (net_err != ESP_OK) {
        ESP_LOGE(TAG, "Network startup failed: %s", esp_err_to_name(net_err));
        octo_ui_set_status("网络启动失败，请检查本地配置", false);
    }
    err = octo_bgm_start();
    if (err == ESP_ERR_NOT_FOUND) {
        ESP_LOGI(TAG, "No music folder on SD, music feature disabled");
    } else if (err != ESP_OK) {
        ESP_LOGW(TAG, "Background music startup failed: %s", esp_err_to_name(err));
    }
    err = octo_chime_start();
    if (err == ESP_ERR_NOT_FOUND) {
        ESP_LOGI(TAG, "No notify.wav on SD, chime disabled");
    } else if (err != ESP_OK) {
        ESP_LOGW(TAG, "Notify chime startup failed: %s", esp_err_to_name(err));
    }
    err = octo_photos_start();
    if (err == ESP_ERR_NOT_FOUND) {
        ESP_LOGI(TAG, "No photos folder on SD, photo backdrop disabled");
    } else if (err != ESP_OK) {
        ESP_LOGW(TAG, "Photo screensaver startup failed: %s", esp_err_to_name(err));
    }
    if (net_err != ESP_OK) {
        return;
    }
    err = octo_weather_start();
    if (err != ESP_OK) {
        ESP_LOGW(TAG, "Weather startup failed: %s", esp_err_to_name(err));
    }
#endif
}
