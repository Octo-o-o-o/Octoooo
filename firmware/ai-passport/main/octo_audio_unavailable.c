#include "octo_audio.h"
esp_err_t octo_audio_init(void) { return ESP_ERR_NOT_SUPPORTED; }
esp_err_t octo_audio_start(const char *id) { (void)id; return ESP_ERR_NOT_SUPPORTED; }
void octo_audio_stop(void) {}
bool octo_audio_is_recording(void) { return false; }
const uint8_t *octo_audio_last_buffer(void) { return NULL; }
size_t octo_audio_last_len(void) { return 0; }
const char *octo_audio_activity_id(void) { return ""; }
void octo_audio_set_done_cb(octo_audio_done_cb_t cb, void *ctx) { (void)cb; (void)ctx; }
