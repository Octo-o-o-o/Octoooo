#pragma once

#include <stdbool.h>
#include "esp_err.h"

/* Mosaico 板载传感器轮询：BMI270(IMU 0x69) / BMM150 x2(0x11/0x12) /
 * BQ27220(电量计 0x55)，全部挂在共享 I2C0 上。
 * 结果喂给 UI 诊断页与状态条；均为 best-effort，失败不阻塞主流程。 */
esp_err_t mosaico_sensors_start(void);
