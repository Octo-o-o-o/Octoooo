#pragma once

/*
 * 真机抓屏：把当前 LVGL 画面（设备正在合成的像素）经 USB-C JTAG 拉回主机。
 * 这是帧缓冲抓屏，不是相机拍屏，也不是主机 tab5-render。
 */

void octo_shot_start(void);
