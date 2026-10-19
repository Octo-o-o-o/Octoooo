#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

namespace anyvia::display {

constexpr int kCaptureChannels = 4;
constexpr int kLiveChannels = 2;
constexpr int kSampleRate = 16000;
constexpr int kSettleMs = 250;
constexpr int kMinVoiceMs = 300;
constexpr int kMaxVoiceMs = 180000;
constexpr int kSilencePeak = 300;
constexpr int kSilenceRms = 50;

std::vector<std::int16_t> downmix_s16le(const std::int16_t* interleaved, std::size_t frames, int channels,
    int live_channels = kLiveChannels);
std::vector<std::int16_t> drop_settle(const std::vector<std::int16_t>& mono, int sample_rate = kSampleRate,
    int settle_ms = kSettleMs);
double pcm_rms(const std::int16_t* samples, std::size_t count);
int pcm_peak(const std::int16_t* samples, std::size_t count);
bool pcm_silent(const std::int16_t* samples, std::size_t count);
int pcm_level(const std::int16_t* samples, std::size_t count);
int voice_meter(const std::int16_t* samples, std::size_t count);
int smooth_level(int previous, int measured);
int duration_ms(std::size_t mono_samples, int sample_rate = kSampleRate);

}  // namespace anyvia::display
