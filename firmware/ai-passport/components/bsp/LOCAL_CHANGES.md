# Local BSP changes

Baseline remains the commit in `UPSTREAM`, with its MIT license retained.

2026-09-13: `include/bsp_audio.h` and `src/bsp_audio.c` add `bsp_audio_suspend()` to close the ES8311 codec and its data channels after a wake cue. A suspended flag allows `bsp_audio_set_format()` to re-enable the existing I2S channels before reopening the codec. No pin, battery profile, sample-clock register or other BSP defaults were changed.

Verified on ESP32-C3 by full playback, close, reopen, partial playback and close, with both results ESP_OK; details are in the firmware README.
