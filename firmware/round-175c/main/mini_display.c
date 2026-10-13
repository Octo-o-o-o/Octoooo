#include "mini_display.h"

#include "mini_display_policy.h"

#include <stdbool.h>
#include <stdio.h>

#include "bsp/esp-bsp.h"
#include "bsp/touch.h"
#include "driver/spi_master.h"
#include "esp_err.h"
#include "esp_lcd_co5300.h"
#include "esp_lcd_panel_io.h"
#include "esp_lcd_panel_ops.h"
#include "esp_log.h"
#include "esp_lv_adapter.h"
#include "lvgl.h"

static const char *TAG = "mini_display";

static esp_lcd_panel_handle_t s_panel;
static esp_lcd_panel_io_handle_t s_io;
static mini_display_init_err_t s_last_err;

/* 与 BSP lcd_init_cmds 相同：本板 CO5300 厂商序列，含 column gap 起点。 */
static const co5300_lcd_init_cmd_t s_lcd_init_cmds[] = {
    {0xFE, (uint8_t[]){0x20}, 1, 0},
    {0x19, (uint8_t[]){0x10}, 1, 0},
    {0x1C, (uint8_t[]){0xA0}, 1, 0},
    {0xFE, (uint8_t[]){0x00}, 1, 0},
    {0xC4, (uint8_t[]){0x80}, 1, 0},
    {0x3A, (uint8_t[]){0x55}, 1, 0},
    {0x35, (uint8_t[]){0x00}, 1, 0},
    {0x53, (uint8_t[]){0x20}, 1, 0},
    {0x51, (uint8_t[]){0xFF}, 1, 0},
    {0x63, (uint8_t[]){0xFF}, 1, 0},
    {0x2A, (uint8_t[]){0x00, 0x06, 0x01, 0xD7}, 4, 0},
    {0x2B, (uint8_t[]){0x00, 0x00, 0x01, 0xD1}, 4, 600},
    {0x11, NULL, 0, 600},
    {0x29, NULL, 0, 0},
};

static void rounder_event_cb(lv_event_t *e)
{
    lv_area_t *area = (lv_area_t *)lv_event_get_param(e);
    if (area == NULL) {
        return;
    }
    area->x1 = (area->x1 >> 1) << 1;
    area->y1 = (area->y1 >> 1) << 1;
    area->x2 = ((area->x2 >> 1) << 1) + 1;
    area->y2 = ((area->y2 >> 1) << 1) + 1;
}

static bool init_token_ok(const char *s)
{
    if (s == NULL || s[0] == 0) {
        return false;
    }
    if (s[0] < 'a' || s[0] > 'z') {
        return false;
    }
    size_t n = 0;
    for (const char *p = s; *p; p++) {
        n++;
        if (n > 16) {
            return false;
        }
        if (!((*p >= 'a' && *p <= 'z') || (*p >= '0' && *p <= '9') || *p == '_')) {
            return false;
        }
    }
    return true;
}

static void mini_display_fail(const char *init, int err, size_t actual, size_t expected)
{
    s_last_err.init = init;
    s_last_err.err = err;
    s_last_err.actual = (unsigned)actual;
    s_last_err.expected = (unsigned)expected;
}

const mini_display_init_err_t *mini_display_last_error(void)
{
    return &s_last_err;
}

size_t mini_format_display_init_err(char *out, size_t cap, const mini_display_init_err_t *err)
{
    if (out == NULL || cap < 8 || err == NULL) {
        return 0;
    }
    const char *init = err->init;
    if (!init_token_ok(init)) {
        init = "unknown";
    }
    int n = snprintf(out, cap,
                     "MINI {\"t\":\"boot\",\"stage\":\"display_fail\",\"err\":%d,\"init\":\"%s\","
                     "\"actual\":%u,\"expected\":%u}\n",
                     err->err, init, err->actual, err->expected);
    if (n <= 0 || (size_t)n >= cap) {
        out[0] = 0;
        return 0;
    }
    return (size_t)n;
}

/* IDF 5.5.5：get_max 读 bus_driver_ctx，仅 spi_bus_add_device（panel io）后才有。 */
static esp_err_t mini_display_spi_setup(esp_lcd_panel_io_handle_t *io_out, size_t *actual_out)
{
    size_t max_xfer = mini_lcd_spi_max_transfer();
    const spi_bus_config_t buscfg = CO5300_PANEL_BUS_QSPI_CONFIG(
        BSP_LCD_PCLK, BSP_LCD_DATA0, BSP_LCD_DATA1, BSP_LCD_DATA2, BSP_LCD_DATA3, (int)max_xfer);
    esp_err_t err = spi_bus_initialize(BSP_LCD_SPI_NUM, &buscfg, SPI_DMA_CH_AUTO);
    if (err != ESP_OK) {
        mini_display_fail("spi_bus", err, 0, max_xfer);
        return err;
    }

    esp_lcd_panel_io_spi_config_t io_config = CO5300_PANEL_IO_QSPI_CONFIG(BSP_LCD_CS, NULL, NULL);
    io_config.trans_queue_depth = mini_lcd_spi_queue();
    io_config.flags.psram_dma_direct = mini_lcd_psram_dma_direct() ? 1 : 0;
    err = esp_lcd_new_panel_io_spi((esp_lcd_spi_bus_handle_t)BSP_LCD_SPI_NUM, &io_config, io_out);
    if (err != ESP_OK) {
        mini_display_fail("panel_io", err, 0, max_xfer);
        return err;
    }

    size_t actual = 0;
    size_t expected = mini_lcd_spi_actual_max_transfer(max_xfer);
    err = spi_bus_get_max_transaction_len(BSP_LCD_SPI_NUM, &actual);
    if (err != ESP_OK) {
        mini_display_fail("spi_max", err, actual, expected);
        return err;
    }
    if (actual != expected) {
        mini_display_fail("spi_max_mismatch", ESP_ERR_INVALID_SIZE, actual, expected);
        return ESP_ERR_INVALID_SIZE;
    }
    *actual_out = actual;
    return ESP_OK;
}

int mini_display_brightness_set(int percent)
{
    if (s_io == NULL) {
        return -1;
    }
    if (percent < 0 || percent > 100) {
        return -1;
    }
    uint8_t param = (uint8_t)(percent * 255 / 100);
    uint32_t lcd_cmd = 0x51;
    lcd_cmd &= 0xff;
    lcd_cmd <<= 8;
    lcd_cmd |= 0x02u << 24;
    if (esp_lcd_panel_io_tx_param(s_io, (int)lcd_cmd, &param, 1) != ESP_OK) {
        return -1;
    }
    return 0;
}

int mini_display_set_on(bool on)
{
    if (s_panel == NULL) {
        return -1;
    }
    if (!on) {
        (void)mini_display_brightness_set(0);
    }
    if (esp_lcd_panel_disp_on_off(s_panel, on) != ESP_OK) {
        return -1;
    }
    return 0;
}

lv_display_t *mini_display_start(void)
{
    s_last_err = (mini_display_init_err_t){0};
    if (!mini_lcd_policy_ok()) {
        mini_display_fail("policy", ESP_ERR_INVALID_STATE, 0, 0);
        ESP_LOGE(TAG, "lcd policy rejected");
        return NULL;
    }

    size_t max_xfer = mini_lcd_spi_max_transfer();
    size_t actual_xfer = 0;
    if (mini_display_spi_setup(&s_io, &actual_xfer) != ESP_OK) {
        ESP_LOGE(TAG, "spi setup failed");
        return NULL;
    }

    co5300_vendor_config_t vendor_config = {
        .init_cmds = s_lcd_init_cmds,
        .init_cmds_size = (uint16_t)(sizeof(s_lcd_init_cmds) / sizeof(s_lcd_init_cmds[0])),
        .flags = {
            .use_qspi_interface = 1,
        },
    };
    const esp_lcd_panel_dev_config_t panel_config = {
        .reset_gpio_num = BSP_LCD_RST,
        .rgb_ele_order = LCD_RGB_ELEMENT_ORDER_RGB,
        .bits_per_pixel = BSP_LCD_BITS_PER_PIXEL,
        .vendor_config = &vendor_config,
    };
    if (esp_lcd_new_panel_co5300(s_io, &panel_config, &s_panel) != ESP_OK) {
        mini_display_fail("co5300", ESP_FAIL, actual_xfer, max_xfer);
        ESP_LOGE(TAG, "co5300 panel failed");
        return NULL;
    }
    (void)esp_lcd_panel_set_gap(s_panel, 0x06, 0);
    if (esp_lcd_panel_reset(s_panel) != ESP_OK || esp_lcd_panel_init(s_panel) != ESP_OK) {
        mini_display_fail("panel_init", ESP_FAIL, actual_xfer, max_xfer);
        ESP_LOGE(TAG, "panel reset/init failed");
        return NULL;
    }
    (void)esp_lcd_panel_disp_on_off(s_panel, true);

    esp_lv_adapter_config_t adapter_cfg = ESP_LV_ADAPTER_DEFAULT_CONFIG();
    adapter_cfg.stack_in_psram = true;
    if (esp_lv_adapter_init(&adapter_cfg) != ESP_OK) {
        mini_display_fail("lv_adapter", ESP_FAIL, actual_xfer, max_xfer);
        ESP_LOGE(TAG, "lv adapter init failed");
        return NULL;
    }

    esp_lv_adapter_display_config_t disp_cfg = {
        .panel = s_panel,
        .panel_io = s_io,
        .profile = {
            .interface = ESP_LV_ADAPTER_PANEL_IF_OTHER,
            .rotation = ESP_LV_ADAPTER_ROTATE_0,
            .hor_res = BSP_LCD_H_RES,
            .ver_res = BSP_LCD_V_RES,
            .buffer_height = mini_lcd_buffer_height(),
            .use_psram = mini_lcd_draw_use_psram(),
            .enable_ppa_accel = false,
            .require_double_buffer = false,
        },
        .tear_avoid_mode = ESP_LV_ADAPTER_TEAR_AVOID_MODE_NONE,
    };
    lv_display_t *disp = esp_lv_adapter_register_display(&disp_cfg);
    if (disp == NULL) {
        mini_display_fail("disp_reg", ESP_FAIL, actual_xfer, max_xfer);
        ESP_LOGE(TAG, "register display failed");
        return NULL;
    }
    lv_display_add_event_cb(disp, rounder_event_cb, LV_EVENT_INVALIDATE_AREA, NULL);

    bsp_display_cfg_t touch_cfg = {
        .rotation = ESP_LV_ADAPTER_ROTATE_0,
        .tear_avoid_mode = ESP_LV_ADAPTER_TEAR_AVOID_MODE_NONE,
        .touch_flags = {
            .swap_xy = 0,
            .mirror_x = 1,
            .mirror_y = 1,
        },
    };
    esp_lcd_touch_handle_t tp = NULL;
    if (bsp_touch_new(&touch_cfg, &tp) != ESP_OK || tp == NULL) {
        mini_display_fail("touch", ESP_FAIL, actual_xfer, max_xfer);
        ESP_LOGE(TAG, "touch init failed");
        return NULL;
    }
    const esp_lv_adapter_touch_config_t touch_indev = ESP_LV_ADAPTER_TOUCH_DEFAULT_CONFIG(disp, tp);
    if (esp_lv_adapter_register_touch(&touch_indev) == NULL) {
        mini_display_fail("touch_reg", ESP_FAIL, actual_xfer, max_xfer);
        ESP_LOGE(TAG, "touch register failed");
        return NULL;
    }

    if (esp_lv_adapter_start() != ESP_OK) {
        mini_display_fail("lv_start", ESP_FAIL, actual_xfer, max_xfer);
        ESP_LOGE(TAG, "lv adapter start failed");
        return NULL;
    }

    ESP_LOGI(TAG, "lcd max_xfer_req=%u actual=%u strip=%u queue=%u psram_dma_direct=%u draw_psram=%u",
             (unsigned)max_xfer,
             (unsigned)actual_xfer,
             (unsigned)mini_lcd_strip_bytes(MINI_WIDTH, mini_lcd_buffer_height(), MINI_BPP),
             (unsigned)mini_lcd_spi_queue(),
             mini_lcd_psram_dma_direct() ? 1u : 0u,
             mini_lcd_draw_use_psram() ? 1u : 0u);
    return disp;
}
