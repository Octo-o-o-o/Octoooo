#pragma once
void octo_sound_start(void);
void octo_sound_play(void);
void octo_sound_stop(void);

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
bool octo_sound_is_playing(void);
uint32_t octo_sound_completed(void);

void octo_sound_mic_start(void);
void octo_sound_mic_stop(void);
int octo_sound_mic_level(void);

/* 边录边传：麦克风 PCM（16 kHz / 16 bit / 单声道）写入有界静态缓冲，由网络任务读取。
 * 8000 字节约 250 ms；缓冲满时丢弃新样本并置 overflow，调用方应取消本轮而不是上传不完整音频。
 * C3 无 PSRAM，静态缓冲直接占用 Wi-Fi/TCP 可用堆，实测 16 KB 时发送缓冲分配失败。 */
#define OCTO_SOUND_STREAM_BYTES 8000
/* 每次打开 codec 后丢弃的 512 样本块数（4 块 = 128ms），覆盖实测约 80ms 的建立瞬态。 */
#define OCTO_SOUND_MIC_SETTLE_BLOCKS 4
bool octo_sound_mic_start_stream(void);
size_t octo_sound_mic_read(uint8_t *out, size_t capacity, uint32_t timeout_ms);
bool octo_sound_mic_busy(void);
bool octo_sound_mic_overflowed(void);
uint32_t octo_sound_mic_captured_bytes(void);
