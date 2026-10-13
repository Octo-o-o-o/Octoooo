#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "mini_protocol.h"

#ifdef __cplusplus
extern "C" {
#endif

/* Adapter 对非 PPA 路径按 128 字节对齐分配 draw buffer（DEFAULT_PPA_ALIGNMENT）。 */
#define MINI_LCD_DMA_ALIGN 128u
/* 466×2 每行 932 字节；128 对齐要求高度为 32 的倍数。BSP 默认 50 行不齐。 */
#define MINI_LCD_BUFFER_HEIGHT 32u
/* IDF DMA_DESCRIPTOR_BUFFER_MAX_SIZE_4B_ALIGNED：单描述符 4095 向下 4 字节对齐。 */
#define MINI_LCD_SPI_DMA_DESC_MAX 4092u
/* 传给 spi_bus max_transfer_sz 的请求值。必须使 actual==request，避免 4096→8184。 */
#define MINI_LCD_SPI_MAX_TRANSFER MINI_LCD_SPI_DMA_DESC_MAX
/* 自建 panel IO 的队列深度。BSP 默认 10，最坏 10 份 bounce 并发。 */
#define MINI_LCD_SPI_QUEUE 4u
/* BSP I2S_CHANNEL_DEFAULT_CONFIG：6 desc × 240 frame × 4 slot 字节 × TX+RX。 */
#define MINI_I2S_DMA_DESC 6u
#define MINI_I2S_DMA_FRAMES 240u
#define MINI_I2S_DMA_SLOT_BYTES 4u
#define MINI_I2S_DMA_CHANS 2u
/* 测试用内部 DMA 地板：条带+I2S 必须低于此，整帧 bounce 必须高于此。
 * 实机 display 后 dma_max=81920，tasks 后 47104；32 行条带 29824 可放入。 */
#define MINI_LCD_INTERNAL_DMA_FLOOR 65536u
/* 生产路径：绘图条带走内部 DMA，禁止 PSRAM 直 DMA（实机 underflow）。 */
#define MINI_LCD_DRAW_USE_PSRAM 0
#define MINI_LCD_PSRAM_DMA_DIRECT 0

typedef struct {
    uint32_t dma_free;
    uint32_t dma_max;
    uint32_t int_free;
    uint32_t int_max;
    uint32_t ps_free;
    uint32_t ps_max;
} mini_mem_snap_t;

size_t mini_lcd_strip_bytes(uint16_t width, uint16_t height, uint8_t bpp);
size_t mini_lcd_full_frame_bytes(void);
bool mini_lcd_bytes_aligned(size_t bytes, size_t align);
size_t mini_lcd_spi_max_transfer(void);
size_t mini_lcd_spi_actual_max_transfer(size_t requested);
size_t mini_lcd_spi_queue(void);
uint16_t mini_lcd_buffer_height(void);
bool mini_lcd_draw_use_psram(void);
bool mini_lcd_psram_dma_direct(void);
size_t mini_i2s_dma_bytes(void);
size_t mini_lcd_bounce_worst(bool psram_dma_direct, bool strip_internal_dma, bool strip_aligned,
                             size_t strip_bytes, size_t max_transfer, size_t queue);
bool mini_lcd_policy_ok(void);
size_t mini_format_mem_line(char *out, size_t cap, const char *stage, const mini_mem_snap_t *snap);

#ifdef __cplusplus
}
#endif
