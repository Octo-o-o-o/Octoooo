#pragma once

#include <stdbool.h>
#include <stdint.h>
#include "esp_err.h"

/* 1 Gbit GD5F1GM7 SPI NAND（MOSI=GPIO21 MISO=GPIO22 CLK=GPIO20 CS=GPIO23
 * HOLD=GPIO24 WP=GPIO25），独立 SPI 主机，不与 QSPI 屏（SPI2）冲突。
 * 首版只探测芯片存在与容量；FAT/损耗均衡挂载待真机验证后再启用。 */
esp_err_t mosaico_nand_init(void);
bool mosaico_nand_mounted(void);
uint32_t mosaico_nand_capacity_mb(void);
