#include "audio/PcmMix.h"

#include <cmath>

namespace anyvia::display {

std::vector<std::int16_t> downmix_s16le(const std::int16_t* interleaved, std::size_t frames, int channels,
    int live_channels) {
    std::vector<std::int16_t> mono;
    if (interleaved == nullptr || frames == 0 || channels <= 0 || live_channels <= 0) return mono;
    const int used = live_channels < channels ? live_channels : channels;
    mono.resize(frames);
    for (std::size_t i = 0; i < frames; ++i) {
        int sum = 0;
        for (int ch = 0; ch < used; ++ch) sum += interleaved[i * static_cast<std::size_t>(channels) + static_cast<std::size_t>(ch)];
        mono[i] = static_cast<std::int16_t>(sum / used);
    }
    return mono;
}

std::vector<std::int16_t> drop_settle(const std::vector<std::int16_t>& mono, int sample_rate, int settle_ms) {
    if (sample_rate <= 0 || settle_ms <= 0) return mono;
    const std::size_t skip = static_cast<std::size_t>(sample_rate) * static_cast<std::size_t>(settle_ms) / 1000;
    if (skip >= mono.size()) return {};
    return std::vector<std::int16_t>(mono.begin() + static_cast<std::ptrdiff_t>(skip), mono.end());
}

double pcm_rms(const std::int16_t* samples, std::size_t count) {
    if (samples == nullptr || count == 0) return 0;
    long double squares = 0;
    for (std::size_t i = 0; i < count; ++i) {
        const long double v = samples[i];
        squares += v * v;
    }
    return static_cast<double>(std::sqrt(squares / static_cast<long double>(count)));
}

int pcm_peak(const std::int16_t* samples, std::size_t count) {
    int peak = 0;
    if (samples == nullptr) return 0;
    for (std::size_t i = 0; i < count; ++i) {
        const int mag = samples[i] < 0 ? -samples[i] : samples[i];
        if (mag > peak) peak = mag;
    }
    return peak;
}

bool pcm_silent(const std::int16_t* samples, std::size_t count) {
    return pcm_peak(samples, count) < kSilencePeak && pcm_rms(samples, count) < kSilenceRms;
}

int pcm_level(const std::int16_t* samples, std::size_t count) {
    return voice_meter(samples, count);
}

int voice_meter(const std::int16_t* samples, std::size_t count) {
    if (samples == nullptr || count == 0) return 0;
    long long sum = 0;
    int peak = 0;
    for (std::size_t i = 0; i < count; ++i) {
        const int amplitude = samples[i] < 0 ? -samples[i] : samples[i];
        if (amplitude > peak) peak = amplitude;
        sum += amplitude;
    }
    const int from_mean = static_cast<int>((sum / static_cast<long long>(count)) * 100 / 350);
    const int from_peak = peak * 100 / 8000;
    int level = from_mean > from_peak ? from_mean : from_peak;
    if (level < 0) level = 0;
    if (level > 100) level = 100;
    return level;
}

int smooth_level(int previous, int measured) {
    const int prev = previous < 0 ? 0 : previous > 100 ? 100 : previous;
    const int next = measured < 0 ? 0 : measured > 100 ? 100 : measured;
    return next >= prev ? (prev + next * 3) / 4 : (prev * 3 + next) / 4;
}

int duration_ms(std::size_t mono_samples, int sample_rate) {
    if (sample_rate <= 0) return 0;
    return static_cast<int>((mono_samples * 1000) / static_cast<std::size_t>(sample_rate));
}

}  // namespace anyvia::display
