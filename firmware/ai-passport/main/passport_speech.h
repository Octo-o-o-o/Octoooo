#pragma once
void passport_speech_schedule(const char *turn, const char *token, const char *result_kind);
void passport_speech_cancel(void);

void passport_speech_assigned(const char *job, const char *token, unsigned client_generation, int device_generation);
