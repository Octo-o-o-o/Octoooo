#include "octo_ui.h"
#include "octo_power.h"
#include "octo_sound.h"
#include "octo_network.h"
#include "esp_log.h"
#include "esp_system.h"
#ifdef OCTO_PASSPORT_SELFTEST
void octo_selftest_start(void);
#endif
#ifdef OCTO_PASSPORT_HTTP_PROBE
void passport_http_probe(void);
#endif
void app_main(void) {
    octo_sound_start();
    ESP_ERROR_CHECK(octo_ui_start(octo_network_submit_action));
    octo_power_start();
    esp_err_t err = octo_network_start();
    if (err != ESP_OK) octo_ui_set_status("网络启动失败，请重启", false);
#ifdef OCTO_PASSPORT_SELFTEST
    octo_selftest_start();
#endif
#ifdef OCTO_PASSPORT_HTTP_PROBE
    passport_http_probe();
#endif
    ESP_LOGI("passport", "startup=%s free_heap=%lu", esp_err_to_name(err), (unsigned long)esp_get_free_heap_size());
}
