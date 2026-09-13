#include "octo_sd.h"

#include <ctype.h>
#include <string.h>
#include <sys/stat.h>

#include "bsp/esp-bsp.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"

static const char *TAG = "octo_sd";

static SemaphoreHandle_t s_lock;
static bool s_mounted;

static void lock_state(void)
{
    if (s_lock != NULL) {
        xSemaphoreTake(s_lock, portMAX_DELAY);
    }
}

static void unlock_state(void)
{
    if (s_lock != NULL) {
        xSemaphoreGive(s_lock);
    }
}

bool octo_sd_dir_exists(const char *path)
{
    if (path == NULL || path[0] == '\0') {
        return false;
    }
    struct stat info;
    return stat(path, &info) == 0 && S_ISDIR(info.st_mode);
}

bool octo_sd_file_exists(const char *path)
{
    if (path == NULL || path[0] == '\0') {
        return false;
    }
    struct stat info;
    return stat(path, &info) == 0 && S_ISREG(info.st_mode);
}

bool octo_sd_valid_english_name(const char *name)
{
    if (name == NULL) {
        return false;
    }
    const size_t length = strnlen(name, OCTO_SD_NAME_MAX);
    if (length == 0 || length >= OCTO_SD_NAME_MAX || name[0] == '.') {
        return false;
    }
    if (strcmp(name, ".") == 0 || strcmp(name, "..") == 0) {
        return false;
    }
    for (size_t index = 0; index < length; ++index) {
        const unsigned char ch = (unsigned char)name[index];
        if (!(isalnum(ch) || ch == '.' || ch == '_' || ch == '-')) {
            return false;
        }
    }
    return true;
}

void octo_sd_join2(char *out, size_t out_size, const char *left, const char *right)
{
    if (out == NULL || out_size == 0) {
        return;
    }
    strlcpy(out, left != NULL ? left : "", out_size);
    strlcat(out, "/", out_size);
    strlcat(out, right != NULL ? right : "", out_size);
}

void octo_sd_join3(char *out, size_t out_size, const char *a, const char *b, const char *c)
{
    octo_sd_join2(out, out_size, a, b);
    strlcat(out, "/", out_size);
    strlcat(out, c != NULL ? c : "", out_size);
}

esp_err_t octo_sd_mount(void)
{
    if (s_lock == NULL) {
        s_lock = xSemaphoreCreateMutex();
        if (s_lock == NULL) {
            return ESP_ERR_NO_MEM;
        }
    }

    lock_state();
    if (s_mounted) {
        unlock_state();
        return ESP_OK;
    }

    const esp_err_t err = bsp_sdcard_mount();
    if (err == ESP_OK) {
        s_mounted = true;
        unlock_state();
        ESP_LOGI(TAG, "SD mounted at %s", OCTO_SD_MOUNT_POINT);
        return ESP_OK;
    }

    /* 二次 mount 会 INVALID_STATE；卡已经挂上时按成功处理。 */
    if (octo_sd_dir_exists(OCTO_SD_MOUNT_POINT)) {
        s_mounted = true;
        unlock_state();
        ESP_LOGW(TAG, "SD mount returned %s, reuse existing %s", esp_err_to_name(err),
                 OCTO_SD_MOUNT_POINT);
        return ESP_OK;
    }

    unlock_state();
    ESP_LOGW(TAG, "SD mount failed: %s", esp_err_to_name(err));
    return err;
}

bool octo_sd_mounted(void)
{
    return s_mounted;
}
