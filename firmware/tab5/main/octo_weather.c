#include "octo_weather.h"

#include <ctype.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "cJSON.h"
#include "esp_crt_bundle.h"
#include "esp_http_client.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "sdkconfig.h"

#define OCTO_WEATHER_BODY_MAX 2048
#define OCTO_WEATHER_OK_MS (15 * 60 * 1000)
#define OCTO_WEATHER_RETRY_MS (2 * 60 * 1000)

static const char *TAG = "octo_weather";

static SemaphoreHandle_t s_lock;
static bool s_ready;
static TickType_t s_observed;
static char s_text[OCTO_WEATHER_TEXT_MAX];

static bool valid_coord(const char *text)
{
    if (text == NULL || text[0] == '\0') {
        return false;
    }
    size_t index = 0;
    size_t dots = 0;
    if (text[0] == '-' || text[0] == '+') {
        index = 1;
    }
    if (text[index] == '\0') {
        return false;
    }
    for (; text[index] != '\0'; ++index) {
        if (text[index] == '.') {
            if (++dots > 1) {
                return false;
            }
        } else if (!isdigit((unsigned char)text[index])) {
            return false;
        }
    }
    return true;
}

static const char *weather_word(int code)
{
    if (code == 0 || code == 1) {
        return "晴";
    }
    if (code == 2) {
        return "多云";
    }
    if (code == 3) {
        return "阴";
    }
    if (code == 45 || code == 48) {
        return "雾";
    }
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
        return "雨";
    }
    if ((code >= 71 && code <= 77) || code == 85 || code == 86) {
        return "雪";
    }
    if (code >= 95 && code <= 99) {
        return "雷";
    }
    return "风";
}

static bool wait_for_ip(void)
{
    for (;;) {
        esp_netif_t *netif = esp_netif_get_handle_from_ifkey("WIFI_STA_DEF");
        esp_netif_ip_info_t info;
        if (netif != NULL && esp_netif_get_ip_info(netif, &info) == ESP_OK &&
            info.ip.addr != 0) {
            return true;
        }
        vTaskDelay(pdMS_TO_TICKS(2000));
    }
}

static bool fetch_weather(char *out, size_t out_size)
{
    if (!valid_coord(CONFIG_OCTO_WEATHER_LAT) || !valid_coord(CONFIG_OCTO_WEATHER_LON)) {
        ESP_LOGW(TAG, "Weather coordinates are not numeric");
        return false;
    }

    char url[192];
    snprintf(url, sizeof(url),
             "https://api.open-meteo.com/v1/forecast?latitude=%s&longitude=%s"
             "&current=temperature_2m,weather_code&forecast_days=1",
             CONFIG_OCTO_WEATHER_LAT, CONFIG_OCTO_WEATHER_LON);

    const esp_http_client_config_t config = {
        .url = url,
        .method = HTTP_METHOD_GET,
        .timeout_ms = 10000,
        .disable_auto_redirect = true,
        .crt_bundle_attach = esp_crt_bundle_attach,
    };
    esp_http_client_handle_t client = esp_http_client_init(&config);
    if (client == NULL) {
        return false;
    }

    bool ok = esp_http_client_open(client, 0) == ESP_OK;
    int status = 0;
    char *body = NULL;
    size_t used = 0;
    if (ok) {
        (void)esp_http_client_fetch_headers(client);
        status = esp_http_client_get_status_code(client);
        ok = status == 200;
    }
    if (ok) {
        char chunk[256];
        for (;;) {
            const int got = esp_http_client_read(client, chunk, sizeof(chunk));
            if (got < 0) {
                ok = false;
                break;
            }
            if (got == 0) {
                ok = esp_http_client_is_complete_data_received(client);
                break;
            }
            if (used + (size_t)got > OCTO_WEATHER_BODY_MAX) {
                ok = false;
                break;
            }
            char *grown = realloc(body, used + (size_t)got + 1);
            if (grown == NULL) {
                ok = false;
                break;
            }
            body = grown;
            memcpy(body + used, chunk, (size_t)got);
            used += (size_t)got;
            body[used] = '\0';
        }
    }
    esp_http_client_cleanup(client);

    cJSON *json = ok && body != NULL ? cJSON_Parse(body) : NULL;
    free(body);
    const cJSON *current = json != NULL ? cJSON_GetObjectItemCaseSensitive(json, "current") : NULL;
    const cJSON *temp = current != NULL
                            ? cJSON_GetObjectItemCaseSensitive(current, "temperature_2m")
                            : NULL;
    const cJSON *code = current != NULL
                            ? cJSON_GetObjectItemCaseSensitive(current, "weather_code")
                            : NULL;
    ok = cJSON_IsNumber(temp) && cJSON_IsNumber(code);
    if (ok) {
        const double raw = temp->valuedouble;
        const int rounded = (int)(raw + (raw >= 0 ? 0.5 : -0.5));
        snprintf(out, out_size, "%s %d度", weather_word(code->valueint), rounded);
    }
    cJSON_Delete(json);
    return ok;
}

static void weather_task(void *argument)
{
    (void)argument;
    wait_for_ip();
    for (;;) {
        char text[OCTO_WEATHER_TEXT_MAX];
        text[0] = '\0';
        const bool ok = fetch_weather(text, sizeof(text));
        if (ok) {
            xSemaphoreTake(s_lock, portMAX_DELAY);
            strlcpy(s_text, text, sizeof(s_text));
            s_ready = true;
            s_observed = xTaskGetTickCount();
            xSemaphoreGive(s_lock);
            ESP_LOGI(TAG, "Weather ready: %s", text);
            vTaskDelay(pdMS_TO_TICKS(OCTO_WEATHER_OK_MS));
        } else {
            ESP_LOGW(TAG, "Weather fetch failed, retry later");
            vTaskDelay(pdMS_TO_TICKS(OCTO_WEATHER_RETRY_MS));
        }
    }
}

esp_err_t octo_weather_start(void)
{
    if (s_lock != NULL) {
        return ESP_OK;
    }
    s_lock = xSemaphoreCreateMutex();
    if (s_lock == NULL) {
        return ESP_ERR_NO_MEM;
    }
    if (xTaskCreate(weather_task, "octo_weather", 8192, NULL, 3, NULL) != pdPASS) {
        vSemaphoreDelete(s_lock);
        s_lock = NULL;
        return ESP_ERR_NO_MEM;
    }
    return ESP_OK;
}

bool octo_weather_copy(char *out, size_t out_size)
{
    bool ready = false;
    if (s_lock == NULL || out == NULL || out_size == 0) {
        return false;
    }
    xSemaphoreTake(s_lock, portMAX_DELAY);
    ready = s_ready && s_text[0] != '\0' && (TickType_t)(xTaskGetTickCount()-s_observed) < pdMS_TO_TICKS(1800000);
    if (ready) {
        strlcpy(out, s_text, out_size);
    }
    xSemaphoreGive(s_lock);
    return ready;
}
