#include "octo_sd.h"

#include <ctype.h>
#include <string.h>
#include <sys/stat.h>

#include "bsp/esp-bsp.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"

#define OCTO_SD_DMA_BYTES 4096

static const char *TAG = "octo_sd";

static SemaphoreHandle_t s_lock;
static bool s_mounted;
static void *s_dma_buf;

/* SD 读未对齐缓冲时会每次 malloc DMA；播音乐会在约 18 秒后 OOM，fread 失败被当成切歌。 */
static void attach_sd_dma_buffer(void)
{
    sdmmc_card_t *card = bsp_sdcard_get_handle();
    if (card == NULL || card->host.dma_aligned_buffer != NULL) {
        return;
    }
    const size_t sector = card->csd.sector_size != 0 ? card->csd.sector_size : 512;
    size_t bytes = OCTO_SD_DMA_BYTES;
    if (bytes < sector) {
        bytes = sector;
    }
    bytes -= bytes % sector;
    s_dma_buf = heap_caps_aligned_calloc(64, 1, bytes, MALLOC_CAP_DMA);
    if (s_dma_buf == NULL) {
        s_dma_buf = heap_caps_calloc(1, bytes, MALLOC_CAP_DMA);
    }
    if (s_dma_buf == NULL) {
        ESP_LOGW(TAG, "SD DMA bounce unavailable");
        return;
    }
    card->host.dma_aligned_buffer = s_dma_buf;
    card->host.unaligned_multi_block_rw_max_chunk_size = bytes / sector;
    ESP_LOGI(TAG, "SD DMA bounce %u bytes sector=%u", (unsigned)bytes, (unsigned)sector);
}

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
        attach_sd_dma_buffer();
        unlock_state();
        ESP_LOGI(TAG, "SD mounted at %s", OCTO_SD_MOUNT_POINT);
        return ESP_OK;
    }

    /* 二次 mount 会 INVALID_STATE；卡已经挂上时按成功处理。 */
    if (octo_sd_dir_exists(OCTO_SD_MOUNT_POINT)) {
        s_mounted = true;
        attach_sd_dma_buffer();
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
