#include "mini_display_policy.h"

#include <stdio.h>
#include <string.h>

static bool token_ok(const char *s)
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

size_t mini_lcd_strip_bytes(uint16_t width, uint16_t height, uint8_t bpp)
{
    return (size_t)width * (size_t)height * (size_t)bpp;
}

size_t mini_lcd_full_frame_bytes(void)
{
    return mini_lcd_strip_bytes(MINI_WIDTH, MINI_HEIGHT, MINI_BPP);
}

bool mini_lcd_bytes_aligned(size_t bytes, size_t align)
{
    if (align == 0) {
        return false;
    }
    return (bytes % align) == 0;
}

size_t mini_lcd_spi_max_transfer(void)
{
    return MINI_LCD_SPI_MAX_TRANSFER;
}

size_t mini_lcd_spi_actual_max_transfer(size_t requested)
{
    /* 与 IDF spicommon_dma_desc_alloc 相同：按 4092 上取整描述符条数。 */
    size_t desc_max = MINI_LCD_SPI_DMA_DESC_MAX;
    size_t n = (requested + desc_max - 1u) / desc_max;
    if (n == 0) {
        n = 1;
    }
    return n * desc_max;
}

size_t mini_lcd_spi_queue(void)
{
    return MINI_LCD_SPI_QUEUE;
}

uint16_t mini_lcd_buffer_height(void)
{
    return (uint16_t)MINI_LCD_BUFFER_HEIGHT;
}

bool mini_lcd_draw_use_psram(void)
{
    return MINI_LCD_DRAW_USE_PSRAM != 0;
}

bool mini_lcd_psram_dma_direct(void)
{
    return MINI_LCD_PSRAM_DMA_DIRECT != 0;
}

size_t mini_i2s_dma_bytes(void)
{
    return (size_t)MINI_I2S_DMA_DESC * (size_t)MINI_I2S_DMA_FRAMES * (size_t)MINI_I2S_DMA_SLOT_BYTES *
           (size_t)MINI_I2S_DMA_CHANS;
}

size_t mini_lcd_bounce_worst(bool psram_dma_direct, bool strip_internal_dma, bool strip_aligned,
                             size_t strip_bytes, size_t max_transfer, size_t queue)
{
    if (strip_internal_dma && strip_aligned) {
        return 0;
    }
    if (psram_dma_direct && strip_aligned) {
        return 0;
    }
    if (max_transfer == 0 || queue == 0) {
        return strip_bytes;
    }
    size_t chunk = max_transfer;
    if (strip_bytes < chunk) {
        chunk = strip_bytes;
    }
    return chunk * queue;
}

bool mini_lcd_policy_ok(void)
{
    size_t full = mini_lcd_full_frame_bytes();
    size_t strip = mini_lcd_strip_bytes(MINI_WIDTH, mini_lcd_buffer_height(), MINI_BPP);
    size_t req = mini_lcd_spi_max_transfer();
    size_t actual = mini_lcd_spi_actual_max_transfer(req);
    size_t queue = mini_lcd_spi_queue();
    bool aligned = mini_lcd_bytes_aligned(strip, MINI_LCD_DMA_ALIGN);
    bool draw_psram = mini_lcd_draw_use_psram();
    bool direct = mini_lcd_psram_dma_direct();
    bool strip_internal = !draw_psram;
    if (req == 0 || req >= full || actual == 0 || actual >= full) {
        return false;
    }
    if (actual != req) {
        return false;
    }
    if (!aligned || direct || draw_psram) {
        return false;
    }
    size_t bounce = mini_lcd_bounce_worst(direct, strip_internal, aligned, strip, actual, queue);
    if (bounce != 0) {
        return false;
    }
    if (strip + bounce + mini_i2s_dma_bytes() >= MINI_LCD_INTERNAL_DMA_FLOOR) {
        return false;
    }
    size_t fallback = mini_lcd_bounce_worst(false, false, aligned, strip, actual, queue);
    if (fallback + mini_i2s_dma_bytes() >= MINI_LCD_INTERNAL_DMA_FLOOR) {
        return false;
    }
    return true;
}

size_t mini_format_mem_line(char *out, size_t cap, const char *stage, const mini_mem_snap_t *snap)
{
    if (out == NULL || cap < 8 || snap == NULL || !token_ok(stage)) {
        return 0;
    }
    int n = snprintf(out, cap,
                     "MINI {\"t\":\"mem\",\"stage\":\"%s\",\"dma_free\":%u,\"dma_max\":%u,"
                     "\"int_free\":%u,\"int_max\":%u,\"ps_free\":%u,\"ps_max\":%u}\n",
                     stage, (unsigned)snap->dma_free, (unsigned)snap->dma_max, (unsigned)snap->int_free,
                     (unsigned)snap->int_max, (unsigned)snap->ps_free, (unsigned)snap->ps_max);
    if (n <= 0 || (size_t)n >= cap) {
        out[0] = 0;
        return 0;
    }
    return (size_t)n;
}
