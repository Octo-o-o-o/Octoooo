#include "presentation_http_esp.h"

#include <stdio.h>
#include <stdlib.h>
#include "presentation_pull.h"
#include <string.h>
#include "esp_timer.h"

#include "esp_crt_bundle.h"
#include "esp_http_client.h"
#include "sdkconfig.h"

int presentation_http_prepare(presentation_http_auth_t *auth, const char *token) {
    const char *uri = CONFIG_OCTO_GATEWAY_WS_URL;
    const char *scheme = "http://";
    const char *slash;
    size_t host_len;
    if (strncmp(uri, "wss://", 6) == 0) {
        scheme = "https://";
        uri += 6;
    } else if (strncmp(uri, "ws://", 5) == 0) {
        uri += 5;
    } else {
        return -1;
    }
    slash = strchr(uri, '/');
    host_len = slash == NULL ? strlen(uri) : (size_t)(slash - uri);
    if (snprintf(auth->root, sizeof(auth->root), "%s%.*s", scheme, (int)host_len, uri) >= (int)sizeof(auth->root)) return -1;
    if (snprintf(auth->bearer, sizeof(auth->bearer), "Bearer %s", token) >= (int)sizeof(auth->bearer)) return -1;
    if (snprintf(auth->device_id, sizeof(auth->device_id), "%s", CONFIG_OCTO_DEVICE_ID) >= (int)sizeof(auth->device_id)) return -1;
    auth->deadline_ms = 0;
    auth->stop = NULL;
    auth->stop_ctx = NULL;
    return 0;
}

static long long http_now_ms(void) {
    return esp_timer_get_time() / 1000;
}

static int http_stopped(presentation_http_auth_t *auth) {
    if (auth->deadline_ms > 0 && http_now_ms() >= auth->deadline_ms) return 1;
    return auth->stop != NULL && auth->stop(auth->stop_ctx);
}

static int http_timeout_ms(presentation_http_auth_t *auth) {
    if (auth->deadline_ms <= 0) return 1000;
    const long long left = auth->deadline_ms - http_now_ms();
    if (left <= 0) return 0;
    if (left > 1000) return 1000;
    return (int)left;
}

static int arm_timeout(esp_http_client_handle_t client, presentation_http_auth_t *auth) {
    const int timeout_ms = http_timeout_ms(auth);
    if (timeout_ms <= 0 || http_stopped(auth)) return -1;
    esp_http_client_set_timeout_ms(client, timeout_ms);
    return 0;
}

static esp_http_client_handle_t open_client(presentation_http_auth_t *auth, const char *method_path, const char *body, int is_post) {
    char url[480];
    const int timeout_ms = http_timeout_ms(auth);
    esp_http_client_config_t config = {
        .timeout_ms = timeout_ms,
        .disable_auto_redirect = true,
        .crt_bundle_attach = strncmp(auth->root, "https://", 8) == 0 ? esp_crt_bundle_attach : NULL,
    };
    if (timeout_ms <= 0 || http_stopped(auth)) return NULL;
    if (snprintf(url, sizeof(url), "%s%s", auth->root, method_path) >= (int)sizeof(url)) return NULL;
    config.url = url;
    config.method = is_post ? HTTP_METHOD_POST : HTTP_METHOD_GET;
    esp_http_client_handle_t client = esp_http_client_init(&config);
    if (client == NULL) return NULL;
    esp_http_client_set_header(client, "Authorization", auth->bearer);
    esp_http_client_set_header(client, "x-octo-device-id", auth->device_id);
    if (is_post) esp_http_client_set_header(client, "Content-Type", "application/json");
    const int length = is_post && body != NULL ? (int)strlen(body) : 0;
    if (esp_http_client_open(client, length) != ESP_OK) {
        esp_http_client_cleanup(client);
        return NULL;
    }
    if (arm_timeout(client, auth) != 0 || (length > 0 && esp_http_client_write(client, body, length) != length)) {
        esp_http_client_close(client);
        esp_http_client_cleanup(client);
        return NULL;
    }
    if (arm_timeout(client, auth) != 0 || esp_http_client_fetch_headers(client) < 0) {
        esp_http_client_close(client);
        esp_http_client_cleanup(client);
        return NULL;
    }
    return client;
}

int presentation_http_exchange(void *auth_ptr, const char *method, const char *path, const char *body,
                               unsigned char *out, size_t cap, size_t *used, int *status) {
    presentation_http_auth_t *auth = auth_ptr;
    const int is_post = strcmp(method, "POST") == 0;
    if (cap < 2) return -1;
    esp_http_client_handle_t client = open_client(auth, path, body, is_post);
    size_t filled = 0;
    char scratch;
    int extra;
    if (client == NULL) return -1;
    *status = esp_http_client_get_status_code(client);
    while (filled + 1 < cap) {
        if (arm_timeout(client, auth) != 0) {
            esp_http_client_close(client);
            esp_http_client_cleanup(client);
            return -1;
        }
        const int got = esp_http_client_read(client, (char *)out + filled, (int)(cap - 1 - filled));
        if (got < 0) {
            esp_http_client_close(client);
            esp_http_client_cleanup(client);
            return -1;
        }
        if (got == 0) break;
        filled += (size_t)got;
    }
    extra = filled + 1 >= cap ? esp_http_client_read(client, &scratch, 1) : 0;
    esp_http_client_close(client);
    esp_http_client_cleanup(client);
    if (extra != 0) return -1;
    *used = filled;
    return 0;
}

int presentation_http_audio(void *auth_ptr, const char *path,
                            int (*on_chunk)(void *chunk_ctx, const unsigned char *data, size_t len),
                            void *chunk_ctx) {
    presentation_http_auth_t *auth = auth_ptr;
    esp_http_client_handle_t client = open_client(auth, path, NULL, 0);
    size_t total = 0;
    if (client == NULL) return -1;
    if (esp_http_client_get_status_code(client) != 200) {
        esp_http_client_close(client);
        esp_http_client_cleanup(client);
        return -1;
    }
    while (total < 1024 * 1024) {
        if (arm_timeout(client, auth) != 0) {
            esp_http_client_close(client);
            esp_http_client_cleanup(client);
            return -1;
        }
        unsigned char chunk[1024];
        const int room = (int)((1024 * 1024 - total) < sizeof(chunk) ? (1024 * 1024 - total) : sizeof(chunk));
        const int got = esp_http_client_read(client, (char *)chunk, room);
        if (got < 0) {
            esp_http_client_close(client);
            esp_http_client_cleanup(client);
            return -1;
        }
        if (got == 0) break;
        total += (size_t)got;
        if (on_chunk(chunk_ctx, chunk, (size_t)got) != 0) {
            esp_http_client_close(client);
            esp_http_client_cleanup(client);
            return -1;
        }
    }
    esp_http_client_close(client);
    esp_http_client_cleanup(client);
    return total < 1024 * 1024 ? 0 : -1;
}

int presentation_http_terminal(void *auth_ptr, const char *method, const char *path, const char *body,
                               unsigned char *out, size_t cap, size_t *used, int *status) {
    if (!pull_terminal_request(method, path, body)) return -1;
    presentation_http_auth_t *receipt = malloc(sizeof(*receipt));
    if (receipt == NULL) return -1;
    *receipt = *(presentation_http_auth_t *)auth_ptr;
    receipt->stop = NULL;
    receipt->stop_ctx = NULL;
    receipt->deadline_ms = http_now_ms() + 1500;
    const int rc = presentation_http_exchange(receipt, method, path, body, out, cap, used, status);
    memset(receipt->bearer, 0, sizeof(receipt->bearer));
    free(receipt);
    return rc;
}
