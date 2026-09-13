#pragma once
void octo_sound_start(void);
void octo_sound_play(void);
void octo_sound_stop(void);

#include <stdbool.h>
#include <stdint.h>
bool octo_sound_is_playing(void);
uint32_t octo_sound_completed(void);
