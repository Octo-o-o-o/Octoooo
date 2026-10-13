#include "octo_photos.h"

#include "octo_sd.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <dirent.h>
#include <sys/stat.h>

#include "driver/jpeg_decode.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

#define OCTO_PHOTOS_JPEG_MAX (1536 * 1024)
#define OCTO_PHOTOS_SRC_MAX_W 1920
#define OCTO_PHOTOS_SRC_MAX_H 1088
#define OCTO_PHOTOS_CANVAS_BYTES (OCTO_PHOTOS_WIDTH * OCTO_PHOTOS_HEIGHT * 2)

static const char *TAG = "octo_photos";

static SemaphoreHandle_t s_lock;
static jpeg_decoder_handle_t s_decoder;
static uint8_t *s_jpeg_buf;
static size_t s_jpeg_buf_size;
static uint8_t *s_decode_buf;
static size_t s_decode_buf_size;
static uint8_t *s_canvas[2];
static char s_names[OCTO_PHOTOS_MAX][OCTO_PHOTOS_NAME_MAX];
static size_t s_count;
static size_t s_index;
static uint8_t s_front;
static uint32_t s_generation;
static bool s_active;
static bool s_started;
static bool s_have_frame;

static void release_photo_resources(void)
{
    if (s_decoder != NULL) {
        (void)jpeg_del_decoder_engine(s_decoder);
        s_decoder = NULL;
    }
    if (s_jpeg_buf != NULL) {
        heap_caps_free(s_jpeg_buf);
        s_jpeg_buf = NULL;
        s_jpeg_buf_size = 0;
    }
    if (s_decode_buf != NULL) {
        heap_caps_free(s_decode_buf);
        s_decode_buf = NULL;
        s_decode_buf_size = 0;
    }
    if (s_canvas[0] != NULL) {
        heap_caps_free(s_canvas[0]);
        s_canvas[0] = NULL;
    }
    if (s_canvas[1] != NULL) {
        heap_caps_free(s_canvas[1]);
        s_canvas[1] = NULL;
    }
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

static bool is_jpeg_name(const char *name)
{
    const size_t length = strlen(name);
    return (length > 4 && strcasecmp(name + length - 4, ".jpg") == 0) ||
           (length > 5 && strcasecmp(name + length - 5, ".jpeg") == 0);
}

static int name_cmp(const void *left, const void *right)
{
    return strcasecmp((const char *)left, (const char *)right);
}

static size_t scan_photos(void)
{
    DIR *dir = opendir(OCTO_PHOTOS_ROOT);
    if (dir == NULL) {
        return 0;
    }
    size_t count = 0;
    struct dirent *entry;
    while ((entry = readdir(dir)) != NULL && count < OCTO_PHOTOS_MAX) {
        if (!octo_sd_valid_english_name(entry->d_name) || !is_jpeg_name(entry->d_name)) {
            continue;
        }
        char path[192];
        octo_sd_join2(path, sizeof(path), OCTO_PHOTOS_ROOT, entry->d_name);
        struct stat info;
        if (stat(path, &info) != 0 || S_ISDIR(info.st_mode) || info.st_size <= 0 ||
            info.st_size > OCTO_PHOTOS_JPEG_MAX) {
            continue;
        }
        strlcpy(s_names[count], entry->d_name, OCTO_PHOTOS_NAME_MAX);
        count += 1;
    }
    closedir(dir);
    if (count > 1) {
        qsort(s_names, count, OCTO_PHOTOS_NAME_MAX, name_cmp);
    }
    return count;
}

static uint32_t align16(uint32_t value)
{
    return (value + 15u) & ~15u;
}

static void blit_cover(const uint16_t *src, uint32_t src_w, uint32_t src_h, uint32_t src_stride,
                       uint16_t *dst)
{
    uint32_t crop_w;
    uint32_t crop_h;
    uint32_t crop_x;
    uint32_t crop_y;
    if ((uint64_t)src_w * OCTO_PHOTOS_HEIGHT > (uint64_t)src_h * OCTO_PHOTOS_WIDTH) {
        crop_h = src_h;
        crop_w = (uint32_t)((uint64_t)OCTO_PHOTOS_WIDTH * src_h / OCTO_PHOTOS_HEIGHT);
        if (crop_w > src_w) {
            crop_w = src_w;
        }
        crop_x = (src_w - crop_w) / 2;
        crop_y = 0;
    } else {
        crop_w = src_w;
        crop_h = (uint32_t)((uint64_t)OCTO_PHOTOS_HEIGHT * src_w / OCTO_PHOTOS_WIDTH);
        if (crop_h > src_h) {
            crop_h = src_h;
        }
        crop_x = 0;
        crop_y = (src_h - crop_h) / 2;
    }
    if (crop_w == 0 || crop_h == 0) {
        memset(dst, 0, OCTO_PHOTOS_CANVAS_BYTES);
        return;
    }

    for (uint32_t y = 0; y < OCTO_PHOTOS_HEIGHT; ++y) {
        const uint32_t sy = crop_y + (uint32_t)((uint64_t)y * crop_h / OCTO_PHOTOS_HEIGHT);
        const uint16_t *src_row = src + (size_t)sy * src_stride;
        uint16_t *dst_row = dst + (size_t)y * OCTO_PHOTOS_WIDTH;
        for (uint32_t x = 0; x < OCTO_PHOTOS_WIDTH; ++x) {
            const uint32_t sx = crop_x + (uint32_t)((uint64_t)x * crop_w / OCTO_PHOTOS_WIDTH);
            dst_row[x] = src_row[sx];
        }
    }
}

static bool decode_one(size_t index, uint8_t slot)
{
    char path[192];
    octo_sd_join2(path, sizeof(path), OCTO_PHOTOS_ROOT, s_names[index]);
    FILE *file = fopen(path, "rb");
    if (file == NULL) {
        ESP_LOGW(TAG, "Skip missing %s", path);
        return false;
    }
    if (fseek(file, 0, SEEK_END) != 0) {
        fclose(file);
        return false;
    }
    const long size = ftell(file);
    if (size <= 0 || (size_t)size > s_jpeg_buf_size) {
        fclose(file);
        ESP_LOGW(TAG, "Skip oversized %s", path);
        return false;
    }
    if (fseek(file, 0, SEEK_SET) != 0 || fread(s_jpeg_buf, 1, (size_t)size, file) != (size_t)size) {
        fclose(file);
        return false;
    }
    fclose(file);

    jpeg_decode_picture_info_t info = { 0 };
    if (jpeg_decoder_get_info(s_jpeg_buf, (uint32_t)size, &info) != ESP_OK || info.width == 0 ||
        info.height == 0 || info.width > OCTO_PHOTOS_SRC_MAX_W ||
        info.height > OCTO_PHOTOS_SRC_MAX_H) {
        ESP_LOGW(TAG, "Skip unsupported JPEG %s (%ux%u)", path, (unsigned)info.width,
                 (unsigned)info.height);
        return false;
    }

    const uint32_t aligned_w = align16(info.width);
    const uint32_t aligned_h = align16(info.height);
    const size_t need = (size_t)aligned_w * aligned_h * 2;
    if (need > s_decode_buf_size) {
        ESP_LOGW(TAG, "Skip JPEG that needs %u bytes out %s", (unsigned)need, path);
        return false;
    }

    jpeg_decode_cfg_t decode_cfg = {
        .output_format = JPEG_DECODE_OUT_FORMAT_RGB565,
        .rgb_order = JPEG_DEC_RGB_ELEMENT_ORDER_BGR,
        .conv_std = JPEG_YUV_RGB_CONV_STD_BT601,
    };
    uint32_t out_size = 0;
    if (jpeg_decoder_process(s_decoder, &decode_cfg, s_jpeg_buf, (uint32_t)size, s_decode_buf,
                             (uint32_t)s_decode_buf_size, &out_size) != ESP_OK) {
        ESP_LOGW(TAG, "JPEG decode failed %s", path);
        return false;
    }

    blit_cover((const uint16_t *)s_decode_buf, info.width, info.height, aligned_w,
               (uint16_t *)s_canvas[slot]);
    return true;
}

static void photos_task(void *argument)
{
    (void)argument;
    if (s_count > 0) {
        if (decode_one(0, 0)) {
            lock_state();
            s_front = 0;
            s_index = 0;
            s_have_frame = true;
            s_generation += 1;
            unlock_state();
        }
    }

    while (true) {
        lock_state();
        const bool active = s_active;
        const size_t count = s_count;
        unlock_state();
        if (!active || count == 0) {
            vTaskDelay(pdMS_TO_TICKS(200));
            continue;
        }

        for (int tick = 0; tick < OCTO_PHOTOS_INTERVAL_MS / 200; ++tick) {
            lock_state();
            const bool still = s_active;
            unlock_state();
            if (!still) {
                break;
            }
            vTaskDelay(pdMS_TO_TICKS(200));
        }

        lock_state();
        const bool run = s_active && s_count > 0;
        size_t next = 0;
        uint8_t back = 0;
        if (run) {
            next = (s_index + 1) % s_count;
            back = (uint8_t)(1 - s_front);
        }
        unlock_state();
        if (!run) {
            continue;
        }
        if (!decode_one(next, back)) {
            lock_state();
            s_index = next;
            unlock_state();
            continue;
        }
        lock_state();
        s_index = next;
        s_front = back;
        s_have_frame = true;
        s_generation += 1;
        unlock_state();
    }
}

esp_err_t octo_photos_start(void)
{
    if (s_started) {
        return ESP_OK;
    }
    if (octo_sd_mount() != ESP_OK || !octo_sd_dir_exists(OCTO_PHOTOS_ROOT)) {
        ESP_LOGI(TAG, "No photos folder, screensaver disabled");
        return ESP_ERR_NOT_FOUND;
    }

    s_lock = xSemaphoreCreateMutex();
    if (s_lock == NULL) {
        return ESP_ERR_NO_MEM;
    }

    jpeg_decode_memory_alloc_cfg_t tx_cfg = {
        .buffer_direction = JPEG_DEC_ALLOC_INPUT_BUFFER,
    };
    jpeg_decode_memory_alloc_cfg_t rx_cfg = {
        .buffer_direction = JPEG_DEC_ALLOC_OUTPUT_BUFFER,
    };
    s_jpeg_buf = jpeg_alloc_decoder_mem(OCTO_PHOTOS_JPEG_MAX, &tx_cfg, &s_jpeg_buf_size);
    s_decode_buf = jpeg_alloc_decoder_mem(
        OCTO_PHOTOS_SRC_MAX_W * OCTO_PHOTOS_SRC_MAX_H * 2, &rx_cfg, &s_decode_buf_size);
    s_canvas[0] = heap_caps_aligned_alloc(64, OCTO_PHOTOS_CANVAS_BYTES, MALLOC_CAP_SPIRAM);
    s_canvas[1] = heap_caps_aligned_alloc(64, OCTO_PHOTOS_CANVAS_BYTES, MALLOC_CAP_SPIRAM);
    if (s_jpeg_buf == NULL || s_decode_buf == NULL || s_canvas[0] == NULL || s_canvas[1] == NULL) {
        ESP_LOGE(TAG, "Photo buffers unavailable");
        release_photo_resources();
        return ESP_ERR_NO_MEM;
    }
    memset(s_canvas[0], 0, OCTO_PHOTOS_CANVAS_BYTES);
    memset(s_canvas[1], 0, OCTO_PHOTOS_CANVAS_BYTES);

    jpeg_decode_engine_cfg_t engine_cfg = {
        .intr_priority = 0,
        .timeout_ms = 200,
    };
    if (jpeg_new_decoder_engine(&engine_cfg, &s_decoder) != ESP_OK) {
        ESP_LOGE(TAG, "JPEG decoder unavailable");
        release_photo_resources();
        return ESP_FAIL;
    }

    s_count = scan_photos();
    if (s_count == 0) {
        ESP_LOGI(TAG, "Photos folder empty, screensaver disabled");
        release_photo_resources();
        return ESP_ERR_NOT_FOUND;
    }

    if (xTaskCreate(photos_task, "octo_photos", 8192, NULL, 4, NULL) != pdPASS) {
        release_photo_resources();
        return ESP_ERR_NO_MEM;
    }
    s_started = true;
    ESP_LOGI(TAG, "Photos ready, count=%u root=%s", (unsigned)s_count, OCTO_PHOTOS_ROOT);
    return ESP_OK;
}

bool octo_photos_available(void)
{
    return s_started && s_count > 0;
}

void octo_photos_set_active(bool active)
{
    lock_state();
    s_active = active;
    unlock_state();
}

bool octo_photos_take_frame(const uint8_t **pixels, uint32_t *generation)
{
    if (pixels == NULL || generation == NULL) {
        return false;
    }
    lock_state();
    const bool ok = s_have_frame;
    if (ok) {
        *pixels = s_canvas[s_front];
        *generation = s_generation;
    }
    unlock_state();
    return ok;
}
