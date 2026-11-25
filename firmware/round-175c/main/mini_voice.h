#pragma once
#include <stdbool.h>
#include <stdint.h>
#define MINI_VOICE_RECORD_FLAG 0x0004u
#define MINI_VOICE_SEND_FLAG 0x0010u
typedef bool (*mini_voice_emit_t)(const char *line);
bool mini_voice_init(mini_voice_emit_t emit);
void mini_voice_frame(uint16_t flags, uint32_t epoch, uint32_t deadline_ms, uint32_t sequence);
void mini_voice_invalidate(void);
bool mini_voice_press(void);
void mini_voice_release(void);
int mini_voice_level(void);
bool mini_voice_recording(void);
static inline bool mini_voice_active(void) { return mini_voice_recording(); }
bool mini_voice_send(void);
bool mini_voice_navigate(bool next);
