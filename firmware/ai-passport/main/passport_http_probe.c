#include "esp_http_client.h"

/* 只在 OCTO_PASSPORT_HTTP_PROBE 构建里被引用，用来测量 HTTP 客户端的真实链接增量。默认固件不调用。 */
void passport_http_probe(void) {
    esp_http_client_config_t config = {
        .url = "https://127.0.0.1/",
        .timeout_ms = 1000,
        .disable_auto_redirect = true,
    };
    esp_http_client_handle_t client = esp_http_client_init(&config);
    if (client != NULL) esp_http_client_cleanup(client);
}
