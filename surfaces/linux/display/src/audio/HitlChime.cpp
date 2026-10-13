#include "audio/HitlChime.h"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstddef>

namespace anyvia::display {
namespace {

constexpr int kRate = 48000;
constexpr double kPi = 3.14159265358979323846;

void append_u16(std::vector<unsigned char>& out, unsigned value) {
    out.push_back(static_cast<unsigned char>(value & 0xff));
    out.push_back(static_cast<unsigned char>((value >> 8) & 0xff));
}

void append_u32(std::vector<unsigned char>& out, unsigned value) {
    append_u16(out, value);
    append_u16(out, value >> 16);
}

void tone(std::vector<float>& samples, double freq, double start, double dur, double amp, double decay) {
    const int from = static_cast<int>(start * kRate);
    const int count = static_cast<int>(dur * kRate);
    if (from + count > static_cast<int>(samples.size())) samples.resize(static_cast<size_t>(from + count), 0);
    for (int i = 0; i < count; ++i) {
        const double t = i / static_cast<double>(kRate);
        const double attack = std::min(1.0, i / 120.0);
        samples[static_cast<size_t>(from + i)] += static_cast<float>(amp * attack * std::exp(-t / decay) * std::sin(2 * kPi * freq * t));
    }
}

std::vector<unsigned char> wav_from(const std::vector<float>& samples) {
    std::vector<unsigned char> out;
    out.reserve(44 + samples.size() * 2);
    const char riff[] = {'R', 'I', 'F', 'F'};
    const char wave[] = {'W', 'A', 'V', 'E', 'f', 'm', 't', ' '};
    out.insert(out.end(), riff, riff + 4);
    append_u32(out, 0);
    out.insert(out.end(), wave, wave + 8);
    append_u32(out, 16);
    append_u16(out, 1);
    append_u16(out, 1);
    append_u32(out, kRate);
    append_u32(out, kRate * 2);
    append_u16(out, 2);
    append_u16(out, 16);
    out.push_back('d');
    out.push_back('a');
    out.push_back('t');
    out.push_back('a');
    append_u32(out, static_cast<unsigned>(samples.size() * 2));
    for (float sample : samples) {
        const double clipped = std::max(-1.0, std::min(1.0, static_cast<double>(sample)));
        const int value = static_cast<int>(std::lrint(clipped * 32767.0));
        append_u16(out, static_cast<unsigned>(value));
    }
    const unsigned size = static_cast<unsigned>(out.size() - 8);
    out[4] = static_cast<unsigned char>(size & 0xff);
    out[5] = static_cast<unsigned char>((size >> 8) & 0xff);
    out[6] = static_cast<unsigned char>((size >> 16) & 0xff);
    out[7] = static_cast<unsigned char>((size >> 24) & 0xff);
    return out;
}

}  // namespace

bool hitl_chime_known(const std::string& id) {
    for (const auto& item : kHitlChimes) {
        if (id == item.id) return true;
    }
    return false;
}

const char* hitl_chime_label(const std::string& id) {
    for (const auto& item : kHitlChimes) {
        if (id == item.id) return item.label;
    }
    return kHitlChimes[0].label;
}

std::string cycle_hitl_chime(const std::string& id) {
    const int count = static_cast<int>(sizeof(kHitlChimes) / sizeof(kHitlChimes[0]));
    for (int i = 0; i < count; ++i) {
        if (id == kHitlChimes[i].id) return kHitlChimes[(i + 1) % count].id;
    }
    return kHitlChimes[0].id;
}

std::vector<unsigned char> synth_hitl_wav(const std::string& id) {
    std::vector<float> samples;
    if (id == "bell") {
        tone(samples, 880, 0, 0.72, 0.42, 0.22);
        tone(samples, 1320, 0.14, 0.7, 0.28, 0.24);
    } else if (id == "drop") {
        const int count = static_cast<int>(0.62 * kRate);
        samples.assign(static_cast<size_t>(count), 0);
        for (int i = 0; i < count; ++i) {
            const double t = i / static_cast<double>(kRate);
            const double freq = 920 - 640 * (t / 0.62);
            const double attack = std::min(1.0, i / 80.0);
            samples[static_cast<size_t>(i)] = static_cast<float>(0.46 * attack * std::exp(-t / 0.16) * std::sin(2 * kPi * freq * t));
        }
    } else if (id == "knock") {
        tone(samples, 196, 0.0, 0.09, 0.55, 0.025);
        tone(samples, 164, 0.18, 0.09, 0.5, 0.025);
        tone(samples, 220, 0.36, 0.14, 0.48, 0.04);
    } else {
        return {};
    }
    return wav_from(samples);
}

}  // namespace anyvia::display
