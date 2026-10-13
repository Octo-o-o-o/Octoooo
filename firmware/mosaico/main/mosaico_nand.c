#include "mosaico_nand.h"

#include <string.h>

#include "driver/gpio.h"
#include "driver/spi_master.h"
#include "esp_log.h"
#include "spi_nand_flash.h"

/* 用户手册 NAND 引脚表：NAND_CLK=20, NAND_D(DI)=21, NAND_Q(DO)=22,
 * NAND_CS=23, NAND_HOLD=24, NAND_WP=25。注释里的 SD_Dx 是 SoC 信号复用名。 */
#define NAND_PIN_CLK   20
#define NAND_PIN_MOSI  21   /* DI / SIO0 */
#define NAND_PIN_MISO  22   /* DO / SIO1 */
#define NAND_PIN_CS    23
#define NAND_PIN_HOLD  24   /* SIO3 */
#define NAND_PIN_WP    25   /* SIO2 */

static const char *TAG = "mosaico_nand";

static spi_nand_flash_device_t *s_nand;
static uint32_t s_sectors;

esp_err_t mosaico_nand_init(void)
{
#if !CONFIG_OCTO_NAND_ENABLE
    return ESP_ERR_NOT_SUPPORTED;
#endif
    if (s_nand != NULL) {
        return ESP_OK;
    }

    const gpio_config_t hold_wp = {
        .pin_bit_mask = (1ULL << NAND_PIN_HOLD) | (1ULL << NAND_PIN_WP),
        .mode = GPIO_MODE_OUTPUT,
        .pull_up_en = GPIO_PULLUP_DISABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type = GPIO_INTR_DISABLE,
    };
    esp_err_t err = gpio_config(&hold_wp);
    if (err != ESP_OK) {
        return err;
    }
    /* HOLD/WP 拉高：不占用总线期间保持可写可连续读。 */
    gpio_set_level(NAND_PIN_HOLD, 1);
    gpio_set_level(NAND_PIN_WP, 1);

    const spi_bus_config_t bus = {
        .mosi_io_num = NAND_PIN_MOSI,
        .miso_io_num = NAND_PIN_MISO,
        .sclk_io_num = NAND_PIN_CLK,
        .quadwp_io_num = -1,
        .quadhd_io_num = -1,
        .max_transfer_sz = 4096 + 16,
    };
    err = spi_bus_initialize(SPI3_HOST, &bus, SPI_DMA_CH_AUTO);
    if (err != ESP_OK) {
        ESP_LOGW(TAG, "NAND SPI bus init failed: %s", esp_err_to_name(err));
        return err;
    }

    const spi_device_interface_config_t dev = {
        .clock_speed_hz = 40 * 1000 * 1000,
        .mode = 0,
        .spics_io_num = NAND_PIN_CS,
        .queue_size = 4,
        .flags = SPI_DEVICE_HALFDUPLEX,
    };
    spi_device_handle_t spi = NULL;
    err = spi_bus_add_device(SPI3_HOST, &dev, &spi);
    if (err != ESP_OK) {
        ESP_LOGW(TAG, "NAND SPI device add failed: %s", esp_err_to_name(err));
        spi_bus_free(SPI3_HOST);
        return err;
    }

    spi_nand_flash_config_t cfg = {
        .device_handle = spi,
        .io_mode = SPI_NAND_IO_MODE_SIO,
        .gc_factor = 32,
        .flags = SPI_DEVICE_HALFDUPLEX,
    };
    err = spi_nand_flash_init_device(&cfg, &s_nand);
    if (err != ESP_OK) {
        ESP_LOGW(TAG, "NAND chip not detected: %s", esp_err_to_name(err));
        spi_bus_remove_device(spi);
        spi_bus_free(SPI3_HOST);
        return err;
    }
    uint32_t sector_size = 0;
    spi_nand_flash_get_capacity(s_nand, &s_sectors);
    spi_nand_flash_get_sector_size(s_nand, &sector_size);
    ESP_LOGI(TAG, "SPI NAND detected: %u sectors x %u B = %u MB",
             (unsigned)s_sectors, (unsigned)sector_size,
             (unsigned)(s_sectors * sector_size / 1024 / 1024));
    return ESP_OK;
}

bool mosaico_nand_mounted(void)
{
    return s_nand != NULL;
}

uint32_t mosaico_nand_capacity_mb(void)
{
    uint32_t sector_size = 0;
    if (s_nand == NULL || spi_nand_flash_get_sector_size(s_nand, &sector_size) != ESP_OK) {
        return 0;
    }
    return s_sectors * sector_size / 1024 / 1024;
}
